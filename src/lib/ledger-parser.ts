export type LedgerTransactionType = "received" | "send_money" | "cash_out" | "payment" | "mobile_recharge" | "bill_payment";

/** Signed balance change: inflow adds amount, everything else subtracts amount + fee. */
export function balanceDelta(type: LedgerTransactionType, amount: number, fee: number): number {
  return type === "received" ? amount - fee : -(amount + fee);
}

/** Next balance after a transaction, rounded to paisa. */
export function nextBalance(previous: number, type: LedgerTransactionType, amount: number, fee: number): number {
  return Math.round((previous + balanceDelta(type, amount, fee)) * 100) / 100;
}

export type ParsedBkashSms = {
  type: LedgerTransactionType;
  amount: number | null;
  fee: number;
  bkashBalance: number | null;
  trxId: string;
  rawPhoneNumber: string;
  transactionTime: string | null;
};

const bengaliDigits = "০১২৩৪৫৬৭৮৯";

export function normalizeDigits(value: string): string {
  return value.replace(/[০-৯]/g, (digit) => String(bengaliDigits.indexOf(digit)));
}

export function parseMoney(value: string | number | null | undefined): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const normalized = normalizeDigits(value).replace(/[,	\s৳]/g, "").replace(/^Tk\.?/i, "");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.round(parsed * 100) / 100 : null;
}

function matchNumber(text: string, expression: RegExp): number | null {
  const match = text.match(expression);
  return match?.[1] ? parseMoney(match[1]) : null;
}

function dateToIso(value: string): string | null {
  const normalized = normalizeDigits(value).trim();
  const dayFirst = normalized.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  const time = normalized.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM|am|pm)?/);
  if (dayFirst) {
    const day = Number(dayFirst[1]);
    const month = Number(dayFirst[2]);
    let year = Number(dayFirst[3]);
    if (year < 100) year += 2000;
    if (day < 1 || day > 31 || month < 1 || month > 12) return null;
    let hours = Number(time?.[1] ?? 0);
    const minutes = Number(time?.[2] ?? 0);
    const seconds = Number(time?.[3] ?? 0);
    if (time?.[4]?.toLowerCase() === "pm" && hours < 12) hours += 12;
    if (time?.[4]?.toLowerCase() === "am" && hours === 12) hours = 0;
    const date = new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));
    if (date.getUTCDate() !== day || date.getUTCMonth() !== month - 1) return null;
    return date.toISOString();
  }
  const candidate = new Date(normalized);
  return Number.isNaN(candidate.getTime()) ? null : candidate.toISOString();
}

export function parseBkashSms(rawText: string): ParsedBkashSms | null {
  const text = normalizeDigits(rawText).replace(/\u00a0/g, " ");
  if (!text.trim()) return null;

  let type: LedgerTransactionType | null = null;
  if (/recharge|top\s*-?\s*up|রিচার্জ/i.test(text)) type = "mobile_recharge";
  else if (/bill\s*pay|pay\s*bill|বিল/i.test(text)) type = "bill_payment";
  else if (/cash\s*out|ক্যাশ\s*আউট/i.test(text)) type = "cash_out";
  else if (/you\s+have\s+sent|send\s*money|সেন্ড\s*মানি/i.test(text)) type = "send_money";
  else if (/you\s+have\s+received|cash\s*in|ক্যাশ\s*ইন|received|পেয়েছেন|পেয়েছেন/i.test(text)) type = "received";
  else if (/payment|পেমেন্ট/i.test(text)) type = "payment";
  if (!type) return null;

  const amount =
    matchNumber(text, /([\d,]+(?:\.\d{1,2})?)\s*টাকা\s+(?:পেয়েছেন|পেয়েছেন|পাঠিয়েছেন|পাঠিয়েছেন)/) ??
    matchNumber(text, /(?:you\s+have\s+received\s+tk\.?|you\s+have\s+sent\s+tk\.?|cash\s*out\s+tk\.?|cash\s*in\s+tk\.?|(?:সর্বমোট|পরিমাণ|টাকা)\s*[:：]?\s*(?:৳\s*)?|(?:received|paid|payment)\s+(?:tk\.?\s*)?|(?:টাকা\s+পেয়েছেন|টাকা\s+পেয়েছেন)\s*(?:৳\s*)?)([\d,]+(?:\.\d{1,2})?)/i) ??
    matchNumber(text, /(?:tk\.?|৳)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const fee = matchNumber(text, /(?:fee|চার্জ)\s*(?:tk\.?|৳)?\s*([\d,]+(?:\.\d{1,2})?)/i) ?? 0;
  const bkashBalance = matchNumber(text, /(?:balance|ব্যালেন্স)\s*(?:tk\.?|৳)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  const trxId = text.match(/(?:trx\s*id|trxid|transaction\s*id|ট্রানজেকশন\s*আইডি)\s*[:：]?\s*([A-Z0-9-]+)/i)?.[1] ?? "";

  const phoneExpression =
    type === "received"
      ? /\bfrom\s+([+\d*]{7,18})/i
      : /\bto\s+([+\d*]{7,18})/i;
  const rawPhoneNumber = text.match(phoneExpression)?.[1] ?? "";
  const timeMatch = text.match(/(?:at|সময়|সময়)\s*[:：]?\s*([^\n.]+(?:\d{2,4}))/i)?.[1]?.trim() ?? "";
  const transactionTime = timeMatch ? dateToIso(timeMatch) : null;

  return { type, amount, fee, bkashBalance, trxId, rawPhoneNumber, transactionTime };
}

export function isDuplicateTransactionError(message: string): boolean {
  return message.startsWith("TRX_DUPLICATE|") || /duplicate key value.*trx_id/i.test(message);
}