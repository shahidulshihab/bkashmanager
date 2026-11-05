import type { LedgerTransactionType } from "@/lib/ledger-parser";

export type StatementRow = {
  transactionTime: string | null;
  typeText: string;
  details: string | null;
  trxId: string | null;
  out: number | null;
  in: number | null;
  fee: number | null;
  balance: number | null;
};

export type StatementEntry = {
  type: LedgerTransactionType;
  amount: number;
  fee: number;
  bkashBalance: number | null;
  trxId: string;
  rawPhoneNumber: string | null;
  transactionTime: string;
  reference: string | null;
};

/** Map one bKash statement row to a ledger entry. Money in = received; the rest follow the row's type. */
export function mapStatementRow(row: StatementRow): StatementEntry | null {
  const out = Math.abs(row.out ?? 0);
  const inflow = Math.abs(row.in ?? 0);
  const amount = out > 0 ? out : inflow;
  const trxId = row.trxId?.trim();
  if (!amount || !trxId || !row.transactionTime || Number.isNaN(new Date(row.transactionTime).getTime())) return null;
  const t = row.typeText.toLowerCase();
  let type: LedgerTransactionType;
  if (out === 0 && inflow > 0) type = "received";
  else if (/recharge|top.?up/.test(t)) type = "mobile_recharge";
  else if (/bill/.test(t)) type = "bill_payment";
  else if (/cash\s*out/.test(t)) type = "cash_out";
  else if (/payment|merchant/.test(t)) type = "payment";
  else type = "send_money";
  const phone = row.details?.match(/01\d{9}/)?.[0] ?? null;
  const reference = row.details?.split("/").slice(2).join("/").trim() || null;
  return {
    type,
    amount: Math.round(amount * 100) / 100,
    fee: Math.round(Math.abs(row.fee ?? 0) * 100) / 100,
    bkashBalance: row.balance !== null && row.balance >= 0 ? row.balance : null,
    trxId,
    rawPhoneNumber: phone,
    transactionTime: new Date(row.transactionTime).toISOString(),
    reference,
  };
}

/** Keep entries within `days` of the newest entry. */
export function recentEntries(entries: StatementEntry[], days = 7): StatementEntry[] {
  if (!entries.length) return [];
  const newest = Math.max(...entries.map((e) => new Date(e.transactionTime).getTime()));
  const cutoff = newest - days * 86_400_000;
  return entries.filter((e) => new Date(e.transactionTime).getTime() >= cutoff);
}
