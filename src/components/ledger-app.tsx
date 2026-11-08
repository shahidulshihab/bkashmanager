import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BadgeCheck,
  Camera,
  Check,
  ChevronRight,
  CircleAlert,
  Clipboard,
  Clock3,
  FileText,
  History,
  Home,
  LoaderCircle,
  LogOut,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  UserRound,
  UsersRound,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { StatementImport } from "@/components/statement-import";
import { InstallApp } from "@/components/install-app";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { addClient, assignTransaction, createTransaction, getLedger } from "@/lib/ledger.functions";
import { nextBalance, isDuplicateTransactionError, parseBkashSms, parseMoney, type LedgerTransactionType } from "@/lib/ledger-parser";
import type { Tables } from "@/integrations/supabase/types";

type ClientRow = Tables<"clients">;
type TransactionRow = Tables<"transactions">;
type AllocationRow = Tables<"transaction_allocations">;
type OwnerSplit = { key: string; clientId: string; isPersonal: boolean; amount: string };
type ReceiptDraft = {
  type: LedgerTransactionType | null;
  amount: number | null;
  fee: number | null;
  bkashBalance: number | null;
  trxId: string | null;
  rawPhoneNumber: string | null;
  senderPhone: string | null;
  recipientPhone: string | null;
  transactionTime: string | null;
  reference: string | null;
  rawText: string | null;
};
type SessionUser = { id: string; email?: string | undefined };
type LedgerData = { clients: ClientRow[]; transactions: TransactionRow[]; allocations: AllocationRow[] };
type Screen = "home" | "capture" | "clients" | "history";
type CaptureMode = "sms" | "photo" | "statement";

const EMPTY_LEDGER: LedgerData = { clients: [], transactions: [], allocations: [] };
const EMPTY_OWNER = "__unassigned";
const PERSONAL_OWNER = "__personal";

const money = (value: number) =>
  new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 2 }).format(value);
const shortMoney = (value: number) =>
  new Intl.NumberFormat("en-BD", { style: "currency", currency: "BDT", maximumFractionDigits: 0 }).format(value);
const dateTime = (value: string) =>
  new Intl.DateTimeFormat("en-BD", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" }).format(new Date(value));
const dateOnly = (value: string) =>
  new Intl.DateTimeFormat("en-BD", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Dhaka" }).format(new Date(value));
const typeLabel: Record<LedgerTransactionType, string> = {
  received: "Money received",
  send_money: "Send Money",
  cash_out: "Cash Out",
  payment: "Payment",
  mobile_recharge: "Mobile Recharge",
  bill_payment: "Pay Bill",
};
const isInflow = (type: LedgerTransactionType) => type === "received";
const asLabel = (value: unknown) => (typeof value === "string" ? value : "");

function googleMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] shrink-0">
      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
      <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
    </svg>
  );
}

function errorCopy(error: unknown): string {
  const message = error instanceof Error ? error.message : "Something went wrong. Please try again.";
  if (isDuplicateTransactionError(message)) {
    const [, recordedDate = "date unavailable", ownerName = "an owner"] = message.split("|");
    return `TrxID already recorded on ${recordedDate} for ${ownerName}.`;
  }
  return message;
}

function newSplit(clientId = "", amount = ""): OwnerSplit {
  return { key: `${Date.now()}-${Math.random()}`, clientId, isPersonal: false, amount };
}

export function LedgerApp() {
  const loadLedger = useServerFn(getLedger);
  const saveClient = useServerFn(addClient);
  const saveTransaction = useServerFn(createTransaction);
  const saveAssignment = useServerFn(assignTransaction);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [ledger, setLedger] = useState<LedgerData>(EMPTY_LEDGER);
  const [screen, setScreen] = useState<Screen>("home");
  const [loading, setLoading] = useState(false);
  const [captureMode, setCaptureMode] = useState<CaptureMode>("sms");
  const [sms, setSms] = useState("");
  const [draft, setDraft] = useState<ReceiptDraft | null>(null);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [receiptPreview, setReceiptPreview] = useState("");
  const [ocrBusy, setOcrBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [detectedSms, setDetectedSms] = useState<{ raw: string; parsed: NonNullable<ReturnType<typeof parseBkashSms>> } | null>(null);
  const dismissedTrxRef = useRef<Set<string>>(new Set());
  const [type, setType] = useState<LedgerTransactionType>("received");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("0");
  const [bkashBalance, setBkashBalance] = useState("");
  const [trxId, setTrxId] = useState("");
  const [rawPhone, setRawPhone] = useState("");
  const [actualOwnerPhone, setActualOwnerPhone] = useState("");
  const [transactionTime, setTransactionTime] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"settled" | "pending_return" | "disputed">("settled");
  const [splits, setSplits] = useState<OwnerSplit[]>([]);
  const [personalAll, setPersonalAll] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [saving, setSaving] = useState(false);
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [clientNotes, setClientNotes] = useState("");
  const [clientBusy, setClientBusy] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [assignmentTxn, setAssignmentTxn] = useState<TransactionRow | null>(null);
  const [assignmentOwner, setAssignmentOwner] = useState("");
  const [assignmentPhone, setAssignmentPhone] = useState("");
  const [assignmentNote, setAssignmentNote] = useState("");
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [unassignedOnly, setUnassignedOnly] = useState(false);

  const refreshLedger = async () => {
    setLoading(true);
    try {
      const result = await loadLedger();
      setLedger(result);
    } catch (error) {
      setFormError(errorCopy(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      const current = data.session?.user;
      setUser(current ? { id: current.id, email: current.email } : null);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      const current = session?.user;
      setUser(current ? { id: current.id, email: current.email } : null);
      if (event === "SIGNED_OUT") setLedger(EMPTY_LEDGER);
    });
    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user) void refreshLedger();
  }, [user?.id]);

  useEffect(() => {
    if (!receiptFile) {
      setReceiptPreview("");
      return;
    }
    const url = URL.createObjectURL(receiptFile);
    setReceiptPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [receiptFile]);

  const clientById = useMemo(() => new Map(ledger.clients.map((client) => [client.id, client])), [ledger.clients]);
  const transactionOwner = (transactionId: string) =>
    ledger.allocations
      .filter((allocation) => allocation.transaction_id === transactionId && allocation.client_id)
      .map((allocation) => clientById.get(allocation.client_id ?? "")?.name)
      .filter((name): name is string => Boolean(name));
  const transactionSign = (transaction: TransactionRow) => (isInflow(transaction.type) ? 1 : -1);
  const clientBalance = (clientId: string) =>
    ledger.allocations.reduce((total, allocation) => {
      if (allocation.client_id !== clientId) return total;
      const transaction = ledger.transactions.find((row) => row.id === allocation.transaction_id);
      return total + (transaction ? Number(allocation.amount) * transactionSign(transaction) : 0);
    }, 0);
  const clientActivity = (clientId: string) =>
    ledger.transactions.filter((transaction) =>
      ledger.allocations.some((allocation) => allocation.transaction_id === transaction.id && allocation.client_id === clientId),
    );
  const accountBalance = useMemo(() => {
    const ordered = [...ledger.transactions].sort((a, b) => new Date(a.transaction_time).getTime() - new Date(b.transaction_time).getTime());
    let balance = 0;
    for (const t of ordered) {
      balance = t.bkash_balance !== null ? Number(t.bkash_balance) : nextBalance(balance, t.type, Number(t.amount), Number(t.fee));
    }
    return balance;
  }, [ledger.transactions]);
  const autoBalance = useMemo(() => {
    const a = parseMoney(amount);
    if (a === null || a <= 0) return null;
    return nextBalance(accountBalance, type, a, parseMoney(fee) ?? 0);
  }, [accountBalance, amount, fee, type]);
  const holdings = ledger.clients.reduce((total, client) => total + clientBalance(client.id), 0);
  const personalBalance = accountBalance - holdings;
  const unassigned = ledger.transactions.filter(
    (transaction) => !ledger.allocations.some((allocation) => allocation.transaction_id === transaction.id),
  );
  const recentTransactions = [...ledger.transactions].slice(0, 5);
  const filteredTransactions = ledger.transactions.filter((transaction) => {
    const ownerNames = transactionOwner(transaction.id).join(" ").toLocaleLowerCase();
    const haystack = [transaction.trx_id, transaction.raw_phone_number, transaction.actual_owner_phone, ownerNames].join(" ").toLocaleLowerCase();
    return (
      (!query || haystack.includes(query.toLocaleLowerCase())) &&
      (typeFilter === "all" || transaction.type === typeFilter) &&
      (statusFilter === "all" || transaction.status === statusFilter) &&
      (!unassignedOnly || unassigned.some((row) => row.id === transaction.id))
    );
  });

  const resetCapture = () => {
    setSms("");
    setDraft(null);
    setReceiptFile(null);
    setAmount("");
    setFee("0");
    setBkashBalance("");
    setTrxId("");
    setRawPhone("");
    setActualOwnerPhone("");
    setTransactionTime("");
    setReference("");
    setNote("");
    setStatus("settled");
    setSplits([]);
    setPersonalAll(false);
    setFormError("");
  };

  const applyParsed = (parsed: ReceiptDraft) => {
    setDraft(parsed);
    setType(parsed.type ?? "send_money");
    setAmount(parsed.amount === null ? "" : String(parsed.amount));
    setFee(parsed.fee === null ? "0" : String(parsed.fee));
    setBkashBalance(parsed.bkashBalance === null ? "" : String(parsed.bkashBalance));
    setTrxId(parsed.trxId ?? "");
    setRawPhone(parsed.rawPhoneNumber || parsed.recipientPhone || parsed.senderPhone || "");
    setActualOwnerPhone("");
    setTransactionTime(parsed.transactionTime ? parsed.transactionTime.slice(0, 16) : "");
    setReference(parsed.reference ?? "");
    if (parsed.amount !== null && ledger.clients.length === 1) {
      setSplits([newSplit(ledger.clients[0]?.id ?? "", String(parsed.amount))]);
    } else {
      setSplits([]);
    }
  };

  const handlePaste = async () => {
    setFormError("");
    try {
      const pasted = await navigator.clipboard.readText();
      if (pasted) {
        setSms(pasted);
        const parsed = parseBkashSms(pasted);
        if (!parsed) setFormError("I couldn’t recognize this SMS. You can fill in the details manually.");
        else {
          applyParsed({
            ...parsed,
            senderPhone: parsed.type === "received" ? parsed.rawPhoneNumber : null,
            recipientPhone: parsed.type === "received" ? null : parsed.rawPhoneNumber,
            reference: null,
            rawText: pasted,
          });
        }
      } else {
        setFormError("Your clipboard is empty. Paste the bKash message in the box below.");
      }
    } catch {
      setFormError("Tap the message box and paste the bKash SMS.");
    }
  };

  const importFromText = (text: string) => {
    const parsed = parseBkashSms(text);
    resetCapture();
    setCaptureMode("sms");
    setScreen("capture");
    setSms(text);
    if (!parsed) { setFormError("I couldn’t recognize this SMS. You can fill in the details manually."); return; }
    applyParsed({ ...parsed, senderPhone: parsed.type === "received" ? parsed.rawPhoneNumber : null, recipientPhone: parsed.type === "received" ? null : parsed.rawPhoneNumber, reference: null, rawText: text });
  };

  const quickPaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text?.trim()) { toast.error("Your clipboard is empty. Copy a bKash SMS first."); return; }
      setDetectedSms(null);
      importFromText(text);
    } catch {
      resetCapture(); setCaptureMode("sms"); setScreen("capture");
      setFormError("Tap the message box and paste the bKash SMS.");
    }
  };

  useEffect(() => {
    if (!user) return;
    const check = async () => {
      if (document.visibilityState !== "visible" || !navigator.clipboard?.readText) return;
      try {
        const text = await navigator.clipboard.readText();
        const parsed = text ? parseBkashSms(text) : null;
        if (!parsed || !parsed.trxId || parsed.amount === null) return;
        if (dismissedTrxRef.current.has(parsed.trxId)) return;
        if (ledger.transactions.some((row) => row.trx_id === parsed.trxId)) return;
        setDetectedSms((current) => (current?.parsed.trxId === parsed.trxId ? current : { raw: text, parsed }));
      } catch { /* clipboard blocked without a tap; Paste SMS button covers it */ }
    };
    void check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [user, ledger.transactions]);

  const parseCurrentSms = () => {
    const parsed = parseBkashSms(sms);
    if (!parsed) {
      setFormError("I couldn’t recognize this SMS. You can fill in the details manually.");
      return;
    }
    setFormError("");
    applyParsed({
      ...parsed,
      senderPhone: parsed.type === "received" ? parsed.rawPhoneNumber : null,
      recipientPhone: parsed.type === "received" ? null : parsed.rawPhoneNumber,
      reference: null,
      rawText: sms,
    });
  };

  const readReceipt = async () => {
    if (!receiptFile) {
      setFormError("Choose a receipt photo first.");
      return;
    }
    setOcrBusy(true);
    setFormError("");
    try {
      const sessionResult = await supabase.auth.getSession();
      const token = sessionResult.data.session?.access_token;
      if (!token) throw new Error("Please sign in again before reading a receipt.");
      const body = new FormData();
      body.set("image", receiptFile);
      const response = await fetch("/api/receipt-ocr", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body });
      const payload = (await response.json()) as { error?: string; fields?: ReceiptDraft };
      if (!response.ok) throw new Error(payload.error ?? "Could not read this receipt. Enter the details manually.");
      if (!payload.fields) throw new Error("No clear transaction details were found. Enter them manually.");
      applyParsed(payload.fields);
    } catch (error) {
      setFormError(errorCopy(error));
    } finally {
      setOcrBusy(false);
    }
  };

  const updateSplit = (key: string, field: "clientId" | "isPersonal" | "amount", value: string | boolean) => {
    setSplits((current) => current.map((split) => {
      if (split.key !== key) return split;
      if (field === "clientId" && typeof value === "string") {
        return { ...split, clientId: value === PERSONAL_OWNER || value === EMPTY_OWNER ? "" : value, isPersonal: value === PERSONAL_OWNER };
      }
      if (field === "isPersonal" && typeof value === "boolean") return { ...split, isPersonal: value, clientId: value ? "" : split.clientId };
      return { ...split, amount: typeof value === "string" ? value : split.amount };
    }));
  };

  const addQuickOwner = async () => {
    if (!newClientName.trim()) return;
    setSaving(true);
    setFormError("");
    try {
      const created = await saveClient({ data: { name: newClientName.trim(), phone: newClientPhone.trim() || null, notes: null } });
      setLedger((current) => ({ ...current, clients: [...current.clients, created].sort((a, b) => a.name.localeCompare(b.name)) }));
      const currentAmount = parseMoney(amount) ?? 0;
      setSplits((current) => [...current, newSplit(created.id, current.length === 0 ? String(currentAmount) : "")]);
      setNewClientName("");
      setNewClientPhone("");
    } catch (error) {
      setFormError(errorCopy(error));
    } finally {
      setSaving(false);
    }
  };

  const storeReceipt = async () => {
    if (!receiptFile || !user) return null;
    const extension = receiptFile.type === "image/png" ? "png" : receiptFile.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error } = await supabase.storage.from("bkash-receipts").upload(path, receiptFile, {
      contentType: receiptFile.type,
      upsert: false,
    });
    if (error) throw new Error("The transaction details were read, but the receipt photo could not be saved. Try again.");
    return path;
  };

  const saveCurrentTransaction = async () => {
    const parsedAmount = parseMoney(amount);
    if (parsedAmount === null || parsedAmount <= 0 || !trxId.trim() || !transactionTime) {
      setFormError("Enter the amount, TrxID, and transaction date and time before saving.");
      return;
    }
    const normalizedSplits = personalAll
      ? [{ clientId: null, isPersonal: true, amount: parsedAmount }]
      : splits.flatMap((split) => {
          const splitAmount = parseMoney(split.amount);
          return splitAmount !== null && splitAmount > 0
            ? [{ clientId: split.isPersonal ? null : split.clientId || null, isPersonal: split.isPersonal, amount: splitAmount }]
            : [];
        });
    if (normalizedSplits.reduce((total, split) => total + split.amount, 0) > parsedAmount + 0.001) {
      setFormError("The owner amounts can’t add up to more than the transaction amount.");
      return;
    }
    setSaving(true);
    setFormError("");
    let receiptImagePath: string | null = null;
    try {
      receiptImagePath = await storeReceipt();
      await saveTransaction({
        data: {
          type,
          amount: parsedAmount,
          fee: parseMoney(fee) ?? 0,
          bkashBalance: bkashBalance.trim() ? parseMoney(bkashBalance) : autoBalance,
          trxId: trxId.trim(),
          rawPhoneNumber: rawPhone.trim() || null,
          actualOwnerPhone: actualOwnerPhone.trim() || null,
          transactionTime: new Date(transactionTime).toISOString(),
          reference: reference.trim() || null,
          note: note.trim() || null,
          rawInputText: sms.trim() || draft?.rawText || null,
          receiptImagePath,
          status,
          allocations: normalizedSplits,
        },
      });
      toast.success("Transaction saved to your ledger");
      resetCapture();
      setScreen("home");
      await refreshLedger();
    } catch (error) {
      setFormError(errorCopy(error));
    } finally {
      setSaving(false);
    }
  };

  const saveNewClient = async () => {
    if (!clientName.trim()) return;
    setClientBusy(true);
    try {
      const created = await saveClient({ data: { name: clientName.trim(), phone: clientPhone.trim() || null, notes: clientNotes.trim() || null } });
      setLedger((current) => ({ ...current, clients: [...current.clients, created].sort((a, b) => a.name.localeCompare(b.name)) }));
      setClientName("");
      setClientPhone("");
      setClientNotes("");
      toast.success("Owner added");
    } catch (error) {
      toast.error(errorCopy(error));
    } finally {
      setClientBusy(false);
    }
  };

  const quickAssign = async () => {
    if (!assignmentTxn) return;
    const isPersonal = assignmentOwner === PERSONAL_OWNER;
    if (!assignmentOwner) {
      setFormError("Choose an owner or mark this as your personal money.");
      return;
    }
    setAssignmentBusy(true);
    try {
      await saveAssignment({
        data: {
          transactionId: assignmentTxn.id,
          actualOwnerPhone: assignmentPhone.trim() || null,
          note: assignmentNote.trim() || null,
          allocations: [{
            clientId: isPersonal ? null : assignmentOwner,
            isPersonal,
            amount: Number(assignmentTxn.amount),
          }],
        },
      });
      setAssignmentTxn(null);
      setAssignmentOwner("");
      setAssignmentPhone("");
      setAssignmentNote("");
      await refreshLedger();
      toast.success("Owner assignment saved");
    } catch (error) {
      setFormError(errorCopy(error));
    } finally {
      setAssignmentBusy(false);
    }
  };

  const signIn = async (provider: "google" | "lovable") => {
    setAuthBusy(true);
    setAuthMessage("");
    try {
      const result = await lovable.auth.signInWithOAuth(provider, { redirect_uri: window.location.origin });
      if (result.error) throw result.error;
    } catch (error) {
      setAuthMessage(errorCopy(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const submitEmailAuth = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAuthBusy(true);
    setAuthMessage("");
    try {
      if (register) {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: window.location.origin } });
        if (error) throw error;
        if (!data.session) setAuthMessage("Check your email to confirm your account, then return here to sign in.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (error) {
      setAuthMessage(errorCopy(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const signOut = async () => {
    setLedger(EMPTY_LEDGER);
    await supabase.auth.signOut();
  };

  const launchUnassigned = () => {
    setUnassignedOnly(true);
    setScreen("history");
  };

  const navItems: { id: Screen; label: string; icon: typeof Home }[] = [
    { id: "home", label: "Home", icon: Home },
    { id: "capture", label: "Add / Scan", icon: Plus },
    { id: "clients", label: "Clients", icon: UsersRound },
    { id: "history", label: "History", icon: History },
  ];

  if (!authReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><LoaderCircle className="size-6 animate-spin text-primary" /></div>;
  }

  if (!user) {
    return (
      <main className="auth-page min-h-screen bg-background px-5 py-10">
        <div className="mx-auto flex min-h-[calc(100vh-5rem)] max-w-md flex-col justify-center">
          <div className="flex justify-end"><InstallApp /></div>
          <div className="mb-10">
            <div className="mb-5 grid size-14 place-items-center rounded-2xl bg-secondary text-primary"><Wallet className="size-7" /></div>
            <p className="text-sm font-semibold text-primary">MONEY, ACCOUNTED FOR.</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">Your bKash ledger, at last.</h1>
            <p className="mt-3 max-w-sm text-muted-foreground">Keep each person’s money separate. Know what belongs to your clients and what is yours.</p>
          </div>
          <form onSubmit={submitEmailAuth} className="space-y-4">
            <div className="space-y-2"><Label htmlFor="login-email">Email address</Label><Input id="login-email" type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} className="h-12 rounded-lg bg-card" /></div>
            <div className="space-y-2"><Label htmlFor="login-password">Password</Label><Input id="login-password" type="password" required minLength={8} autoComplete={register ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} className="h-12 rounded-lg bg-card" /></div>
            {authMessage && <p role="alert" className="rounded-lg bg-secondary px-4 py-3 text-sm text-secondary-foreground">{authMessage}</p>}
            <Button type="submit" disabled={authBusy} className="h-12 w-full rounded-lg text-base">{authBusy ? <LoaderCircle className="size-4 animate-spin" /> : register ? "Create my ledger" : "Sign in"}</Button>
          </form>
          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />OR CONTINUE WITH<span className="h-px flex-1 bg-border" /></div>
          <Button type="button" variant="outline" onClick={() => void signIn("google")} disabled={authBusy} className="h-12 w-full rounded-lg border-[#747775] bg-white text-sm font-medium text-[#1f1f1f] hover:bg-muted"><span className="mr-1">{googleMark()}</span>Continue with Google</Button>
          <Button type="button" variant="outline" onClick={() => void signIn("lovable")} disabled={authBusy} className="mt-3 h-12 w-full rounded-lg">Continue with Lovable</Button>
          <button type="button" onClick={() => { setRegister((value) => !value); setAuthMessage(""); }} className="mt-6 min-h-12 text-sm text-muted-foreground">
            {register ? "Already have an account? " : "New here? "}<span className="font-semibold text-primary">{register ? "Sign in" : "Create your ledger"}</span>
          </button>
          <p className="mt-7 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-success" />Your ledger is private to your account.</p>
        </div>
      </main>
    );
  }

  const transactionForm = (
    <div className="space-y-5">
      {draft && (
        <div className="flex items-start gap-3 rounded-lg border border-success/25 bg-success-soft p-4 text-sm text-success-foreground">
          <BadgeCheck className="mt-0.5 size-5 shrink-0 text-success" />
          <div><p className="font-semibold text-foreground">Receipt details ready for review</p><p className="mt-1 text-muted-foreground">Confirm every amount, number, and TrxID before adding it to your ledger.</p></div>
          <Button type="button" size="icon" variant="ghost" aria-label="Clear extracted fields" onClick={() => setDraft(null)} className="ml-auto size-9 shrink-0"><X className="size-4" /></Button>
        </div>
      )}

      <div className="space-y-2">
        <Label>Transaction type</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(["received", "send_money", "cash_out", "payment", "mobile_recharge", "bill_payment"] as const).map((item) => (
            <Button key={item} type="button" variant={type === item ? "secondary" : "outline"} onClick={() => setType(item)} className={`h-12 whitespace-normal text-center text-xs ${type === item ? "border-primary/30 ring-1 ring-primary/25" : ""}`}>{typeLabel[item]}</Button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="amount">Amount (Tk)</Label><Input id="amount" inputMode="decimal" type="number" min="0.01" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" className="h-12 bg-card" /></div>
        <div className="space-y-2"><Label htmlFor="fee">Fee (Tk)</Label><Input id="fee" inputMode="decimal" type="number" min="0" step="0.01" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0.00" className="h-12 bg-card" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="trxid">TrxID</Label><Input id="trxid" value={trxId} onChange={(event) => setTrxId(event.target.value)} placeholder="Required" className="h-12 bg-card uppercase" /></div>
        <div className="space-y-2"><Label htmlFor="time">Date & time</Label><Input id="time" type="datetime-local" value={transactionTime} onChange={(event) => setTransactionTime(event.target.value)} className="h-12 bg-card" /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="counterparty">bKash phone</Label><Input id="counterparty" inputMode="tel" value={rawPhone} onChange={(event) => setRawPhone(event.target.value)} placeholder="Sender or receiver" className="h-12 bg-card" /></div>
        <div className="space-y-2"><Label htmlFor="balance">New bKash balance</Label><Input id="balance" inputMode="decimal" type="number" min="0" step="0.01" value={bkashBalance} onChange={(event) => setBkashBalance(event.target.value)} placeholder={autoBalance !== null ? `Auto: ${autoBalance.toFixed(2)}` : "Auto-calculated"} className="h-12 bg-card" />{autoBalance !== null && !bkashBalance.trim() && <p className="text-xs text-muted-foreground">Will save as {money(autoBalance)} (current {money(accountBalance)})</p>}</div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3"><div><Label>Assign money owner</Label><p className="mt-1 text-xs text-muted-foreground">The bKash number and the real money owner can be different.</p></div>{!personalAll && <Button type="button" variant="ghost" size="sm" onClick={() => setSplits((current) => [...current, newSplit("", "")])} className="min-h-10 shrink-0 text-primary"><Plus className="size-4" />Split</Button>}</div>
        <div className="space-y-3 rounded-lg border border-border bg-card p-3">
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium"><input type="checkbox" checked={personalAll} onChange={(event) => { setPersonalAll(event.target.checked); if (event.target.checked) setSplits([]); }} className="size-5 accent-primary" />This is all my personal money</label>
          {!personalAll && <>
            {splits.length === 0 && <p className="rounded-md bg-muted/70 px-3 py-3 text-sm text-muted-foreground">No owner assigned yet. This transaction will be flagged for follow-up.</p>}
            {splits.map((split, index) => (
              <div key={split.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                <Select value={split.isPersonal ? PERSONAL_OWNER : split.clientId || EMPTY_OWNER} onValueChange={(value) => updateSplit(split.key, "clientId", value)}>
                  <SelectTrigger aria-label={`Owner ${index + 1}`} className="h-12 min-w-0"><SelectValue placeholder="Choose owner" /></SelectTrigger>
                  <SelectContent><SelectItem value={EMPTY_OWNER}>Choose owner</SelectItem>{ledger.clients.map((client) => <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>)}<SelectItem value={PERSONAL_OWNER}>My personal money</SelectItem></SelectContent>
                </Select>
                <div className="flex items-center gap-1"><Input aria-label={`Owner ${index + 1} amount`} inputMode="decimal" type="number" min="0" step="0.01" value={split.amount} onChange={(event) => updateSplit(split.key, "amount", event.target.value)} placeholder="Tk" className="h-12 w-24 bg-background" /><Button type="button" size="icon" variant="ghost" aria-label={`Remove owner ${index + 1}`} onClick={() => setSplits((current) => current.filter((item) => item.key !== split.key))} className="size-11 shrink-0"><X className="size-4" /></Button></div>
              </div>
            ))}
            <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border pt-3">
              <Input aria-label="New owner name" value={newClientName} onChange={(event) => setNewClientName(event.target.value)} placeholder="Quick-add owner" className="h-11 bg-background" />
              <Button type="button" variant="outline" disabled={saving || !newClientName.trim()} onClick={() => void addQuickOwner()} className="h-11"><Plus className="size-4" /><span className="hidden sm:inline">Add owner</span></Button>
            </div>
            {newClientName.trim() && <Input aria-label="New owner phone" inputMode="tel" value={newClientPhone} onChange={(event) => setNewClientPhone(event.target.value)} placeholder="Owner’s phone (optional)" className="h-11 bg-background" />}
          </>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="owner-phone">Actual owner phone</Label><Input id="owner-phone" inputMode="tel" value={actualOwnerPhone} onChange={(event) => setActualOwnerPhone(event.target.value)} placeholder="Optional" className="h-12 bg-card" /></div>
        <div className="space-y-2"><Label>Status</Label><Select value={status} onValueChange={(value) => setStatus(value as typeof status)}><SelectTrigger className="h-12 bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="settled">Settled</SelectItem><SelectItem value="pending_return">Pending return</SelectItem><SelectItem value="disputed">Disputed</SelectItem></SelectContent></Select></div>
      </div>
      <div className="space-y-2"><Label htmlFor="reference">Reference</Label><Input id="reference" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Optional" className="h-12 bg-card" /></div>
      <div className="space-y-2"><Label htmlFor="note">Note / purpose</Label><Textarea id="note" value={note} onChange={(event) => setNote(event.target.value)} placeholder="For example: advance for goods" maxLength={600} className="min-h-[76px] bg-card" /></div>
      {formError && <p role="alert" className="flex items-start gap-2 rounded-md bg-danger-soft p-3 text-sm text-destructive"><CircleAlert className="mt-0.5 size-4 shrink-0" />{formError}</p>}
      <Button type="button" onClick={() => void saveCurrentTransaction()} disabled={saving} className="h-12 w-full rounded-lg text-base">{saving ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}Save transaction</Button>
    </div>
  );

  return (
    <div className="ledger-shell min-h-screen bg-background text-foreground">
      <header className="ledger-topbar sticky top-0 z-30 border-b border-border/70 bg-background/95 backdrop-blur">
        <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:px-7">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><Wallet className="size-5" /></div>
            <div className="min-w-0"><p className="truncate text-base font-bold">bKash Ledger</p><p className="truncate text-xs text-muted-foreground">Custodial money manager</p></div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <InstallApp />
            <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:inline">{user.email}</span>
            <Button type="button" variant="ghost" size="icon" aria-label="Sign out" title="Sign out" onClick={() => void signOut()} className="size-11"><LogOut className="size-4" /></Button>
          </div>
        </div>
      </header>

      <main className="mx-auto min-h-[calc(100vh-9rem)] max-w-6xl px-4 pb-28 pt-5 sm:px-7 sm:pb-12 sm:pt-8">
        {screen === "home" && <>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
            <div className="min-w-0"><p className="text-xs font-semibold uppercase text-primary">YOUR LEDGER</p><h1 className="mt-1 truncate text-2xl font-bold">Money, accounted for.</h1><p className="mt-1 text-sm text-muted-foreground">A clear picture of what’s in your bKash account.</p></div>
            <div className="flex shrink-0 gap-2"><Button type="button" variant="outline" onClick={() => void quickPaste()} className="h-12 rounded-lg px-3"><Clipboard className="size-4" /><span className="hidden sm:inline">Paste SMS</span><span className="sm:hidden">Paste</span></Button><Button type="button" onClick={() => { resetCapture(); setScreen("capture"); }} className="h-12 rounded-lg px-4"><Plus className="size-4" /><span className="hidden sm:inline">Add transaction</span><span className="sm:hidden">Add</span></Button></div>
          </div>
          {detectedSms && <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-primary/40 bg-secondary p-3 animate-in fade-in slide-in-from-top-2">
            <Sparkles className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1"><p className="font-semibold">bKash SMS copied</p><p className="truncate text-sm text-muted-foreground">{detectedSms.parsed.type.replace(/_/g, " ")} ৳{detectedSms.parsed.amount?.toLocaleString("en-IN")}{detectedSms.parsed.rawPhoneNumber ? ` · ${detectedSms.parsed.rawPhoneNumber}` : ""}</p><p className="truncate font-mono text-xs text-muted-foreground">TrxID {detectedSms.parsed.trxId}</p></div>
            <Button type="button" size="sm" onClick={() => { const raw = detectedSms.raw; setDetectedSms(null); importFromText(raw); }} className="h-10 shrink-0">Import</Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Dismiss copied SMS" onClick={() => { dismissedTrxRef.current.add(detectedSms.parsed.trxId); setDetectedSms(null); }} className="size-10 shrink-0"><X className="size-4" /></Button>
          </div>}

          <section aria-label="Ledger balances" className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="balance-card balance-card-primary rounded-xl bg-primary p-5 text-primary-foreground sm:col-span-2 lg:col-span-1"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-primary-foreground/80">Total in bKash</p><Wallet className="size-5 shrink-0" /></div><p className="mt-4 text-3xl font-bold">{shortMoney(accountBalance)}</p><p className="mt-2 text-xs text-primary-foreground/75">{ledger.transactions.some((row) => row.bkash_balance !== null) ? "Last balance recorded" : "Calculated from saved transactions"}</p></div>
            <div className="balance-card rounded-xl border border-border bg-card p-5"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-muted-foreground">Held for others</p><UsersRound className="size-5 shrink-0 text-success" /></div><p className="mt-4 text-3xl font-bold">{shortMoney(holdings)}</p><p className="mt-2 text-xs text-muted-foreground">Across {ledger.clients.length} {ledger.clients.length === 1 ? "owner" : "owners"}</p></div>
            <div className="balance-card rounded-xl border border-border bg-card p-5"><div className="flex items-center justify-between gap-3"><p className="text-sm font-medium text-muted-foreground">My personal share</p><UserRound className="size-5 shrink-0 text-primary" /></div><p className={`mt-4 text-3xl font-bold ${personalBalance < 0 ? "text-destructive" : ""}`}>{shortMoney(personalBalance)}</p><p className="mt-2 text-xs text-muted-foreground">Account total minus client holdings</p></div>
          </section>

          <button type="button" onClick={launchUnassigned} className={`unassigned-banner mt-5 grid min-h-[76px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-lg border px-4 text-left transition-colors ${unassigned.length ? "border-warning/30 bg-warning-soft hover:bg-warning-soft/70" : "border-border bg-card hover:bg-muted"}`}>
            <span className={`grid size-11 place-items-center rounded-full ${unassigned.length ? "bg-card text-warning" : "bg-success-soft text-success"}`}>{unassigned.length ? <CircleAlert className="size-5" /> : <Check className="size-5" />}</span>
            <span className="min-w-0"><span className="block truncate font-semibold">{unassigned.length ? `${unassigned.length} transaction${unassigned.length === 1 ? "" : "s"} need an owner` : "Every transaction has an owner"}</span><span className="mt-1 block text-xs text-muted-foreground">{unassigned.length ? "Assign them so your client balances stay accurate." : "Unassigned activity will show up here."}</span></span><ChevronRight className="size-5 shrink-0 text-muted-foreground" />
          </button>

          <section className="mt-8">
            <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-semibold uppercase text-muted-foreground">LATEST MOVEMENT</p><h2 className="mt-1 text-lg font-bold">Recent activity</h2></div><Button type="button" variant="ghost" onClick={() => { setUnassignedOnly(false); setScreen("history"); }} className="min-h-11 shrink-0 text-primary">All history<ChevronRight className="size-4" /></Button></div>
            <div className="mt-3 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {loading && ledger.transactions.length === 0 && <div className="grid min-h-32 place-items-center text-sm text-muted-foreground"><LoaderCircle className="size-5 animate-spin" /></div>}
              {!loading && recentTransactions.length === 0 && <div className="px-5 py-10 text-center"><p className="font-semibold">Your ledger starts here</p><p className="mt-1 text-sm text-muted-foreground">Add your first transaction to track money by its real owner.</p><Button type="button" variant="ghost" onClick={() => setScreen("capture")} className="mt-3 min-h-11 text-primary"><Plus className="size-4" />Add transaction</Button></div>}
              {recentTransactions.map((transaction) => <TransactionRowView key={transaction.id} transaction={transaction} ownerNames={transactionOwner(transaction.id)} onAssign={() => { setAssignmentTxn(transaction); setAssignmentOwner(""); setAssignmentNote(transaction.note ?? ""); setAssignmentPhone(transaction.actual_owner_phone ?? ""); setFormError(""); }} />)}
            </div>
          </section>
        </>}

        {screen === "capture" && <section className="mx-auto max-w-3xl">
          <div className="mb-5 flex items-start gap-3"><Button type="button" variant="ghost" size="icon" aria-label="Back to home" onClick={() => setScreen("home")} className="mt-0.5 size-11 shrink-0"><ArrowLeft className="size-5" /></Button><div className="min-w-0"><p className="text-xs font-semibold uppercase text-primary">ADD TO LEDGER</p><h1 className="mt-1 text-2xl font-bold">Capture transaction</h1><p className="mt-1 text-sm text-muted-foreground">Read a bKash SMS or receipt, then review before saving.</p></div></div>
          <div className="capture-tabs mb-5 grid grid-cols-3 gap-2 rounded-lg bg-muted p-1">
            <Button type="button" variant={captureMode === "sms" ? "default" : "ghost"} onClick={() => { setCaptureMode("sms"); setFormError(""); }} className="h-12"><Clipboard className="size-4" />SMS</Button>
            <Button type="button" variant={captureMode === "photo" ? "default" : "ghost"} onClick={() => { setCaptureMode("photo"); setFormError(""); }} className="h-12"><Camera className="size-4" />Screenshot</Button>
            <Button type="button" variant={captureMode === "statement" ? "default" : "ghost"} onClick={() => { setCaptureMode("statement"); setFormError(""); }} className="h-12"><FileText className="size-4" />Statement</Button>
          </div>
          {captureMode === "statement" ? <StatementImport knownTrxIds={new Set(ledger.transactions.map((row) => row.trx_id))} onImported={() => { void refreshLedger(); setScreen("home"); }} /> : captureMode === "sms" ? <div className="mb-6 space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Paste bKash SMS</p><p className="mt-1 text-xs text-muted-foreground">We’ll fill in the details we recognize.</p></div><Button type="button" variant="outline" onClick={() => void handlePaste()} className="h-11 shrink-0"><Clipboard className="size-4" />Paste SMS</Button></div>
            <Textarea aria-label="bKash SMS message" value={sms} onChange={(event) => setSms(event.target.value)} placeholder="Paste the full bKash message here…" className="min-h-28 bg-background" />
            <Button type="button" variant="secondary" onClick={parseCurrentSms} disabled={!sms.trim()} className="h-[52px] w-full"><Sparkles className="size-4" />Read message</Button>
          </div> : <div className="mb-6 space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
            <div><p className="font-semibold">Read a receipt photo</p><p className="mt-1 text-xs text-muted-foreground">English and Bengali confirmation screens are supported.</p></div>
            <div className="receipt-drop flex min-h-36 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-input bg-background px-4 py-5 text-center">
              {receiptPreview ? <img src={receiptPreview} alt="Selected bKash receipt preview" className="max-h-52 max-w-full rounded-md object-contain" /> : <><span className="font-medium">Upload a screenshot or take a photo</span><span className="text-xs text-muted-foreground">JPG, PNG, or WebP · up to 10 MB</span></>}
              <div className="grid w-full grid-cols-2 gap-2">
                <label className="inline-flex h-[52px] cursor-pointer items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground"><FileText className="size-4" />Upload screenshot<input type="file" accept="image/*" onChange={(event) => { setReceiptFile(event.target.files?.[0] ?? null); setFormError(""); event.target.value = ""; }} className="sr-only" aria-label="Upload bKash screenshot" /></label>
                <label className="inline-flex h-[52px] cursor-pointer items-center justify-center gap-2 rounded-md border border-input bg-card px-3 text-sm font-medium"><Camera className="size-4" />Take photo<input type="file" accept="image/*" capture="environment" onChange={(event) => { setReceiptFile(event.target.files?.[0] ?? null); setFormError(""); event.target.value = ""; }} className="sr-only" aria-label="Take bKash receipt photo" /></label>
              </div>
            </div>
            {receiptFile && <div className="flex min-h-11 items-center justify-between gap-2 text-sm"><span className="min-w-0 truncate">{receiptFile.name}</span><Button type="button" variant="ghost" size="icon" aria-label="Remove image" onClick={() => setReceiptFile(null)} className="size-10 shrink-0"><X className="size-4" /></Button></div>}
            <Button type="button" variant="secondary" onClick={() => void readReceipt()} disabled={!receiptFile || ocrBusy} className="h-[52px] w-full">{ocrBusy ? <><LoaderCircle className="size-4 animate-spin" />Reading receipt…</> : <><Sparkles className="size-4" />Read receipt</>}</Button>
          </div>}
          <div className="mb-4 flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="size-4 shrink-0 text-success" />Confirm every parsed value before saving; your original message stays with the transaction.</div>
          {transactionForm}
        </section>}

        {screen === "clients" && <section>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4"><div className="min-w-0"><p className="text-xs font-semibold uppercase text-primary">MONEY OWNERS</p><h1 className="mt-1 text-2xl font-bold">Clients & balances</h1><p className="mt-1 text-sm text-muted-foreground">Each person’s balance, separate from their bKash number.</p></div></div>
          <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
              {ledger.clients.length === 0 && <div className="px-5 py-12 text-center"><UsersRound className="mx-auto size-8 text-muted-foreground" /><p className="mt-3 font-semibold">Add the people whose money you hold</p><p className="mt-1 text-sm text-muted-foreground">They’re tracked separately from your own account.</p></div>}
              {ledger.clients.map((client) => { const balance = clientBalance(client.id); const active = selectedClientId === client.id; return (
                <button key={client.id} type="button" onClick={() => setSelectedClientId(active ? null : client.id)} className={`client-row grid min-h-[76px] w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 text-left transition-colors hover:bg-muted/70 ${active ? "bg-secondary/60" : ""}`}>
                  <span className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary text-sm font-bold text-primary">{client.name.trim().slice(0, 1).toUpperCase()}</span>
                  <span className="min-w-0"><span className="block truncate font-semibold">{client.name}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{client.phone || "No owner phone saved"} · {clientActivity(client.id).length} transactions</span></span>
                  <span className="text-right"><span className={`block font-semibold ${balance < 0 ? "text-destructive" : "text-success"}`}>{money(balance)}</span><span className="text-xs text-muted-foreground">{balance >= 0 ? "in your care" : "returned"}</span></span>
                </button>
              ); })}
            </div>
            <aside className="h-fit rounded-xl border border-border bg-card p-4">
              <h2 className="font-semibold">Add an owner</h2><p className="mt-1 text-sm text-muted-foreground">Save the person the money belongs to.</p>
              <div className="mt-4 space-y-3"><div className="space-y-2"><Label htmlFor="client-name">Name</Label><Input id="client-name" value={clientName} onChange={(event) => setClientName(event.target.value)} placeholder="Owner name" className="h-11" /></div><div className="space-y-2"><Label htmlFor="client-phone">Actual owner phone</Label><Input id="client-phone" inputMode="tel" value={clientPhone} onChange={(event) => setClientPhone(event.target.value)} placeholder="Optional" className="h-11" /></div><div className="space-y-2"><Label htmlFor="client-notes">Notes</Label><Textarea id="client-notes" value={clientNotes} onChange={(event) => setClientNotes(event.target.value)} placeholder="Optional" className="min-h-[70px]" /></div><Button type="button" disabled={clientBusy || !clientName.trim()} onClick={() => void saveNewClient()} className="h-11 w-full">{clientBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}Add owner</Button></div>
            </aside>
          </div>
          {selectedClientId && <ClientStatement client={clientById.get(selectedClientId)} transactions={clientActivity(selectedClientId)} allocations={ledger.allocations} balance={clientBalance(selectedClientId)} />}
        </section>}

        {screen === "history" && <section>
          <div className="flex items-start gap-3"><Button type="button" variant="ghost" size="icon" aria-label="Clear unassigned filter" onClick={() => { setUnassignedOnly(false); setScreen("home"); }} className="mt-0.5 size-11 shrink-0"><ArrowLeft className="size-5" /></Button><div className="min-w-0"><p className="text-xs font-semibold uppercase text-primary">ACCOUNT ACTIVITY</p><h1 className="mt-1 text-2xl font-bold">Transaction history</h1><p className="mt-1 text-sm text-muted-foreground">Search TrxID, phone number, or owner name.</p></div></div>
          <div className="mt-5 space-y-3">
            {unassignedOnly && <div className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-warning-soft px-3 text-sm"><span className="font-medium">Showing unassigned transactions</span><Button type="button" variant="ghost" onClick={() => setUnassignedOnly(false)} className="min-h-10 text-primary">Show all</Button></div>}
            <div className="relative"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input aria-label="Search transactions" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search TrxID, phone or owner" className="h-12 bg-card pl-10" /></div>
            <div className="grid grid-cols-2 gap-2"><Select value={typeFilter} onValueChange={setTypeFilter}><SelectTrigger aria-label="Filter by transaction type" className="h-11 bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All types</SelectItem><SelectItem value="received">Received</SelectItem><SelectItem value="send_money">Send Money</SelectItem><SelectItem value="cash_out">Cash Out</SelectItem><SelectItem value="payment">Payment</SelectItem><SelectItem value="mobile_recharge">Mobile Recharge</SelectItem><SelectItem value="bill_payment">Pay Bill</SelectItem></SelectContent></Select><Select value={statusFilter} onValueChange={setStatusFilter}><SelectTrigger aria-label="Filter by status" className="h-11 bg-card"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">All statuses</SelectItem><SelectItem value="settled">Settled</SelectItem><SelectItem value="pending_return">Pending return</SelectItem><SelectItem value="disputed">Disputed</SelectItem></SelectContent></Select></div>
          </div>
          <div className="mt-4 divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {filteredTransactions.length === 0 && <div className="px-5 py-12 text-center text-sm text-muted-foreground">No transactions match these filters.</div>}
            {filteredTransactions.map((transaction) => <TransactionRowView key={transaction.id} transaction={transaction} ownerNames={transactionOwner(transaction.id)} onAssign={() => { setAssignmentTxn(transaction); setAssignmentOwner(""); setAssignmentPhone(transaction.actual_owner_phone ?? ""); setAssignmentNote(transaction.note ?? ""); setFormError(""); }} />)}
          </div>
        </section>}
      </main>

      <nav className="bottom-navigation fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:static sm:border-0 sm:bg-transparent sm:pb-0" aria-label="Main navigation">
        <div className="mx-auto grid max-w-6xl grid-cols-4 px-2 py-1.5 sm:mt-4 sm:rounded-lg sm:border sm:border-border sm:bg-card sm:px-3 sm:py-2">
          {navItems.map(({ id, label, icon: Icon }) => {
            const selected = screen === id;
            return <Button key={id} type="button" variant="ghost" aria-current={selected ? "page" : undefined} onClick={() => { setScreen(id); setUnassignedOnly(false); if (id === "capture") resetCapture(); }} className={`nav-item flex h-[58px] min-w-0 flex-col gap-1 rounded-lg px-1 py-1.5 text-[11px] sm:h-12 sm:flex-row sm:gap-2 sm:px-3 sm:text-sm ${selected ? "bg-secondary text-primary" : "text-muted-foreground"}`}><Icon className="size-5 shrink-0" /><span className="truncate">{label}</span>{id === "history" && unassigned.length > 0 && <span className="sr-only">{unassigned.length} unassigned</span>}</Button>;
          })}
        </div>
      </nav>

      {assignmentTxn && <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/35 p-0 sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) setAssignmentTxn(null); }}>
        <section role="dialog" aria-modal="true" aria-labelledby="assignment-title" className="assignment-sheet w-full max-w-lg rounded-t-2xl border border-border bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl sm:rounded-xl">
          <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border sm:hidden" />
          <div className="flex items-start justify-between gap-3"><div><h2 id="assignment-title" className="text-lg font-bold">Assign money owner</h2><p className="mt-1 text-sm text-muted-foreground">{money(Number(assignmentTxn.amount))} · TrxID {assignmentTxn.trx_id}</p></div><Button type="button" size="icon" variant="ghost" aria-label="Close owner assignment" onClick={() => setAssignmentTxn(null)} className="size-10 shrink-0"><X className="size-4" /></Button></div>
          <div className="mt-4 space-y-4"><div className="space-y-2"><Label htmlFor="assign-owner">Actual owner</Label><Select value={assignmentOwner} onValueChange={setAssignmentOwner}><SelectTrigger id="assign-owner" className="h-12"><SelectValue placeholder="Choose an owner" /></SelectTrigger><SelectContent>{ledger.clients.map((client) => <SelectItem key={client.id} value={client.id}>{client.name}</SelectItem>)}<SelectItem value={PERSONAL_OWNER}>My personal money</SelectItem></SelectContent></Select></div><div className="space-y-2"><Label htmlFor="assign-phone">Actual owner phone</Label><Input id="assign-phone" inputMode="tel" value={assignmentPhone} onChange={(event) => setAssignmentPhone(event.target.value)} className="h-12" /></div><div className="space-y-2"><Label htmlFor="assign-note">Note / purpose</Label><Input id="assign-note" value={assignmentNote} onChange={(event) => setAssignmentNote(event.target.value)} placeholder="Optional" className="h-12" /></div>{formError && <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-destructive">{formError}</p>}<Button type="button" disabled={assignmentBusy} onClick={() => void quickAssign()} className="h-12 w-full">{assignmentBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Check className="size-4" />}Save owner</Button></div>
        </section>
      </div>}

      {loading && <div aria-live="polite" className="sr-only">Refreshing ledger</div>}
    </div>
  );
}

function TransactionRowView({ transaction, ownerNames, onAssign }: { transaction: TransactionRow; ownerNames: string[]; onAssign: () => void }) {
  const incoming = isInflow(transaction.type);
  return (
    <article className="transaction-row grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5">
      <span className={`grid size-10 shrink-0 place-items-center rounded-full ${incoming ? "bg-success-soft text-success" : "bg-danger-soft text-destructive"}`}>{incoming ? <ArrowDownLeft className="size-5" /> : <ArrowUpRight className="size-5" />}</span>
      <div className="min-w-0"><p className="truncate text-sm font-semibold">{ownerNames.length ? ownerNames.join(", ") : transaction.raw_phone_number || "No owner assigned"}</p><p className="mt-1 truncate text-xs text-muted-foreground">{typeLabel[transaction.type]} · {transaction.trx_id}</p><p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="size-3" />{dateTime(transaction.transaction_time)}</p><span className={`mt-2 inline-flex min-h-7 items-center rounded-md px-2 text-[11px] font-medium ${transaction.status === "settled" ? "bg-success-soft text-success" : transaction.status === "disputed" ? "bg-danger-soft text-destructive" : "bg-warning-soft text-warning"}`}>{transaction.status.replaceAll("_", " ")}</span></div>
      <div className="text-right"><p className={`font-bold ${incoming ? "text-success" : "text-destructive"}`}>{incoming ? "+" : "−"}{shortMoney(Number(transaction.amount))}</p>{!ownerNames.length && <Button type="button" variant="ghost" onClick={onAssign} className="mt-1 h-9 px-2 text-xs text-primary">Assign owner</Button>}</div>
    </article>
  );
}

function ClientStatement({ client, transactions, allocations, balance }: { client?: ClientRow | undefined; transactions: TransactionRow[]; allocations: AllocationRow[]; balance: number }) {
  const [copied, setCopied] = useState(false);
  if (!client) return null;
  const copyStatement = async () => {
    const rows = transactions.map((transaction) => {
      const allocation = allocations.find((item) => item.transaction_id === transaction.id && item.client_id === client.id);
      const amount = Number(allocation?.amount ?? transaction.amount);
      const signed = isInflow(transaction.type) ? amount : -amount;
      return `${dateOnly(transaction.transaction_time)} · ${typeLabel[transaction.type]} · ${money(signed)} · TrxID ${transaction.trx_id}`;
    });
    const content = [`Statement: ${client.name}`, ...(client.phone ? [`Owner phone: ${client.phone}`] : []), ...rows.reverse(), `Current net holding: ${money(balance)}`].join("\n");
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      toast.success("Client statement copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy the statement.");
    }
  };
  return <section className="client-statement mt-5 overflow-hidden rounded-xl border border-border bg-card">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border p-4"><div className="min-w-0"><p className="text-xs font-semibold uppercase text-muted-foreground">CLIENT STATEMENT</p><h2 className="mt-1 truncate text-lg font-bold">{client.name}</h2></div><Button type="button" variant="outline" onClick={() => void copyStatement()} className="h-11 shrink-0">{copied ? <Check className="size-4" /> : <Clipboard className="size-4" />}Copy statement</Button></div>
    <div className="flex flex-wrap items-end justify-between gap-3 p-4"><div><p className="text-sm text-muted-foreground">Net amount in your care</p><p className={`mt-1 text-2xl font-bold ${balance < 0 ? "text-destructive" : "text-success"}`}>{money(balance)}</p></div><span className="text-xs text-muted-foreground">{transactions.length} transactions</span></div>
    <div className="divide-y divide-border">{transactions.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No transactions recorded for this owner.</p>}{[...transactions].sort((a, b) => new Date(a.transaction_time).getTime() - new Date(b.transaction_time).getTime()).map((transaction) => { const allocation = allocations.find((item) => item.transaction_id === transaction.id && item.client_id === client.id); const signed = Number(allocation?.amount ?? transaction.amount) * (isInflow(transaction.type) ? 1 : -1); return <div key={transaction.id} className="grid min-h-[68px] grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium">{typeLabel[transaction.type]} · {transaction.trx_id}</p><p className="mt-1 text-xs text-muted-foreground">{dateTime(transaction.transaction_time)}{transaction.note ? ` · ${transaction.note}` : ""}</p></div><p className={`font-semibold ${signed >= 0 ? "text-success" : "text-destructive"}`}>{signed >= 0 ? "+" : "−"}{shortMoney(Math.abs(signed))}</p></div>; })}</div>
  </section>;
}