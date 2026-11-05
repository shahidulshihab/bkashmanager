import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const allocationSchema = z.object({
  clientId: z.string().uuid().nullable(),
  isPersonal: z.boolean(),
  amount: z.number().positive().max(1_000_000_000),
});

const transactionSchema = z.object({
  type: z.enum(["received", "send_money", "cash_out", "payment", "mobile_recharge", "bill_payment"]),
  amount: z.number().positive().max(1_000_000_000),
  fee: z.number().min(0).max(100_000),
  bkashBalance: z.number().min(0).max(1_000_000_000).nullable(),
  trxId: z.string().trim().min(1).max(80),
  rawPhoneNumber: z.string().max(40).nullable(),
  actualOwnerPhone: z.string().max(40).nullable(),
  transactionTime: z.string().datetime({ offset: true }),
  reference: z.string().max(240).nullable(),
  note: z.string().max(600).nullable(),
  rawInputText: z.string().max(12_000).nullable(),
  receiptImagePath: z.string().max(240).nullable(),
  status: z.enum(["settled", "pending_return", "disputed"]),
  allocations: z.array(allocationSchema).max(20),
});

const clientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().max(40).nullable(),
  notes: z.string().max(600).nullable(),
});

const assignmentSchema = z.object({
  transactionId: z.string().uuid(),
  actualOwnerPhone: z.string().max(40).nullable(),
  note: z.string().max(600).nullable(),
  allocations: z.array(allocationSchema).max(20),
});

export const getLedger = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [clients, transactions, allocations] = await Promise.all([
      context.supabase.from("clients").select("*").order("name").range(0, 999),
      context.supabase.from("transactions").select("*").order("transaction_time", { ascending: false }).range(0, 999),
      context.supabase.from("transaction_allocations").select("*").order("created_at").range(0, 999),
    ]);
    const error = clients.error ?? transactions.error ?? allocations.error;
    if (error) throw new Error("Could not load the ledger. Please try again.");
    return {
      clients: clients.data ?? [],
      transactions: transactions.data ?? [],
      allocations: allocations.data ?? [],
    };
  });

export const addClient = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => clientSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: client, error } = await context.supabase
      .from("clients")
      .insert({ user_id: context.userId, name: data.name, phone: data.phone, notes: data.notes })
      .select("*")
      .single();
    if (error || !client) throw new Error("Could not add this owner. Please try again.");
    return client;
  });

export const createTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => transactionSchema.parse(input))
  .handler(async ({ data, context }) => {
    if (data.allocations.reduce((total, item) => total + item.amount, 0) > data.amount + 0.001) {
      throw new Error("Owner allocations cannot be greater than the transaction amount.");
    }
    if (data.receiptImagePath && !data.receiptImagePath.startsWith(`${context.userId}/`)) {
      throw new Error("This receipt does not belong to your account.");
    }
    const { data: duplicate } = await context.supabase
      .from("transactions")
      .select("transaction_time,client_id")
      .eq("trx_id", data.trxId)
      .maybeSingle();
    if (duplicate) {
      let ownerName = "Unassigned";
      if (duplicate.client_id) {
        const { data: owner } = await context.supabase
          .from("clients")
          .select("name")
          .eq("id", duplicate.client_id)
          .maybeSingle();
        ownerName = owner?.name ?? ownerName;
      }
      const recordedAt = new Date(duplicate.transaction_time).toLocaleDateString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
      throw new Error(`TRX_DUPLICATE|${recordedAt}|${ownerName}`);
    }

    const { data: transactionId, error } = await context.supabase.rpc("create_bkash_transaction_with_allocations", ({
      p_type: data.type,
      p_amount: data.amount,
      p_fee: data.fee,
      p_bkash_balance: data.bkashBalance,
      p_trx_id: data.trxId,
      p_raw_phone_number: data.rawPhoneNumber,
      p_actual_owner_phone: data.actualOwnerPhone,
      p_transaction_time: data.transactionTime,
      p_reference: data.reference,
      p_note: data.note,
      p_raw_input_text: data.rawInputText,
      p_receipt_image_path: data.receiptImagePath,
      p_status: data.status,
      p_allocations: data.allocations.map((item) => ({
        client_id: item.clientId,
        is_personal: item.isPersonal,
        amount: item.amount,
      })),
    }) as never);
    if (error || !transactionId) {
      if (error?.code === "23505") throw new Error(`TRX_DUPLICATE|Unknown date|Unassigned`);
      throw new Error("Could not save this transaction. Check the details and try again.");
    }
    return { id: transactionId };
  });

export const assignTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => assignmentSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: transaction } = await context.supabase
      .from("transactions")
      .select("amount")
      .eq("id", data.transactionId)
      .maybeSingle();
    if (!transaction) throw new Error("Transaction not found.");
    if (data.allocations.reduce((total, item) => total + item.amount, 0) > transaction.amount + 0.001) {
      throw new Error("Owner allocations cannot be greater than the transaction amount.");
    }
    const { error } = await context.supabase.rpc("assign_bkash_transaction_allocations", ({
      p_transaction_id: data.transactionId,
      p_allocations: data.allocations.map((item) => ({
        client_id: item.clientId,
        is_personal: item.isPersonal,
        amount: item.amount,
      })),
      p_actual_owner_phone: data.actualOwnerPhone,
      p_note: data.note,
    }) as never);
    if (error) throw new Error("Could not update this owner assignment. Please try again.");
    return { ok: true };
  });
const importSchema = z.object({
  entries: z.array(z.object({
    type: z.enum(["received", "send_money", "cash_out", "payment", "mobile_recharge", "bill_payment"]),
    amount: z.number().positive().max(1_000_000_000),
    fee: z.number().min(0).max(100_000),
    bkashBalance: z.number().min(0).max(1_000_000_000).nullable(),
    trxId: z.string().trim().min(1).max(80),
    rawPhoneNumber: z.string().max(40).nullable(),
    transactionTime: z.string().datetime({ offset: true }),
    reference: z.string().max(240).nullable(),
  })).min(1).max(300),
});

/** Saves statement rows without owners; rows whose TrxID already exists are skipped. */
export const importStatement = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => importSchema.parse(input))
  .handler(async ({ data, context }) => {
    const ids = data.entries.map((e) => e.trxId);
    const { data: existing } = await context.supabase.from("transactions").select("trx_id").in("trx_id", ids);
    const known = new Set((existing ?? []).map((r) => r.trx_id));
    let added = 0;
    let failed = 0;
    for (const e of data.entries) {
      if (known.has(e.trxId)) continue;
      known.add(e.trxId);
      const { error } = await context.supabase.rpc("create_bkash_transaction_with_allocations", ({
        p_type: e.type, p_amount: e.amount, p_fee: e.fee, p_bkash_balance: e.bkashBalance, p_trx_id: e.trxId,
        p_raw_phone_number: e.rawPhoneNumber, p_actual_owner_phone: null, p_transaction_time: e.transactionTime,
        p_reference: e.reference, p_note: "Imported from statement", p_raw_input_text: null, p_receipt_image_path: null,
        p_status: "settled", p_allocations: [],
      }) as never);
      if (error) failed++; else added++;
    }
    return { added, skipped: data.entries.length - added - failed, failed };
  });
