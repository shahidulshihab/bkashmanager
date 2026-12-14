import {
  normalizeDigits,
  parseBkashSms,
  parseMoney,
  type LedgerTransactionType,
} from "@/lib/ledger-parser";

export type ReceiptDraft = {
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

const MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  জানু: 1,
  জানুয়ারি: 1,
  জানুয়ারি: 1,
  feb: 2,
  february: 2,
  ফেব: 2,
  ফেব্রুয়ারি: 2,
  ফেব্রুয়ারি: 2,
  mar: 3,
  march: 3,
  মার্চ: 3,
  apr: 4,
  april: 4,
  এপ্রিল: 4,
  may: 5,
  মে: 5,
  jun: 6,
  june: 6,
  জুন: 6,
  jul: 7,
  july: 7,
  জুলাই: 7,
  aug: 8,
  august: 8,
  আগস্ট: 8,
  অগাস্ট: 8,
  sep: 9,
  sept: 9,
  september: 9,
  সেপ্টেম্বর: 9,
  oct: 10,
  october: 10,
  অক্টোবর: 10,
  nov: 11,
  november: 11,
  নভেম্বর: 11,
  dec: 12,
  december: 12,
  ডিসেম্বর: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function buildDhakaIso(
  year: number,
  month: number,
  day: number,
  hours: number,
  minutes: number,
  seconds: number,
): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hours < 0 || hours > 23) return null;
  if (minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}+06:00`;
}

function parseTimeParts(text: string): { hours: number; minutes: number; seconds: number } {
  const match = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (!match) return { hours: 0, minutes: 0, seconds: 0 };
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  const meridiem = match[4]?.toLowerCase();
  if (meridiem === "pm" && hours < 12) hours += 12;
  if (meridiem === "am" && hours === 12) hours = 0;
  return { hours, minutes, seconds };
}

/** Parse Bangladesh receipt date/time (DD/MM/YY, DD-MMM-YY, or Bengali month names) to ISO +06:00. */
export function parseReceiptDateTime(raw: string): string | null {
  const text = normalizeDigits(raw).replace(/\s+/g, " ").trim();
  if (!text) return null;

  const { hours, minutes, seconds } = parseTimeParts(text);

  const numericDate = text.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (numericDate) {
    const day = Number(numericDate[1]);
    const month = Number(numericDate[2]);
    let year = Number(numericDate[3]);
    if (year < 100) year += 2000;
    return buildDhakaIso(year, month, day, hours, minutes, seconds);
  }

  const namedDate = text.match(/(\d{1,2})[\s,-]+([A-Za-z\u0980-\u09FF]{2,15})[\s,-]+(\d{2,4})/);
  if (namedDate) {
    const day = Number(namedDate[1]);
    const monthToken = (namedDate[2] ?? "").toLowerCase();
    const month = MONTH_MAP[monthToken];
    let year = Number(namedDate[3]);
    if (year < 100) year += 2000;
    if (month) return buildDhakaIso(year, month, day, hours, minutes, seconds);
  }

  return null;
}

function cleanPhone(raw: string): string {
  const compact = normalizeDigits(raw).replace(/[\s-]/g, "");
  const unmasked = compact.match(/^(?:\+?88)?(01[3-9]\d{8})$/);
  if (unmasked?.[1]) return unmasked[1];
  return compact;
}

function matchLabeledMoney(text: string, labelPattern: string): number | null {
  const regex = new RegExp(
    `(?:${labelPattern})\\s*[:：\\-]?\\s*(?:tk\\.?|৳|bdt)?\\s*([\\d,]+(?:\\.\\d{1,2})?)`,
    "i",
  );
  const match = text.match(regex);
  return match?.[1] ? parseMoney(match[1]) : null;
}

function detectReceiptType(text: string): LedgerTransactionType | null {
  if (/mobile\s*recharge|top\s*-?\s*up|মোবাইল\s*রিচার্জ|রিচার্জ/i.test(text)) {
    return "mobile_recharge";
  }
  if (/pay\s*bill|bill\s*pay(?:ment)?|পে\s*বিল|বিল\s*পে/i.test(text)) return "bill_payment";
  if (/cash\s*out|ক্যাশ\s*আউট/i.test(text)) return "cash_out";
  if (/send\s*money|sent\s*money|you\s+have\s+sent|সেন্ড\s*মানি/i.test(text)) return "send_money";
  if (
    /cash\s*in|ক্যাশ\s*ইন|money\s*received|received\s*money|you\s+have\s+received|পেয়েছেন|পেয়েছেন/i.test(
      text,
    )
  ) {
    return "received";
  }
  if (/make\s*payment|merchant\s*payment|payment|পেমেন্ট/i.test(text)) return "payment";
  return null;
}

function extractLabeledPhone(text: string, labelPattern: string): string | null {
  const regex = new RegExp(
    `(?:${labelPattern})\\s*[:：\\-]?\\s*((?:\\+?88\\s*)?01[\\d*xX\\s-]{7,14})`,
    "i",
  );
  const match = text.match(regex);
  if (!match?.[1]) return null;
  const cleaned = cleanPhone(match[1]);
  return cleaned.length >= 9 ? cleaned : null;
}

/** Extract structured bKash receipt fields from raw OCR text (English or Bengali). */
export function parseBkashReceiptText(rawText: string): ReceiptDraft | null {
  const normalized = normalizeDigits(rawText).replace(/\u00a0/g, " ");
  const trimmed = normalized.trim();
  if (!trimmed) return null;

  const smsFallback = parseBkashSms(trimmed);
  const type = detectReceiptType(trimmed) ?? smsFallback?.type ?? null;

  const labeledAmount = matchLabeledMoney(trimmed, "পরিমাণ|amount");
  const totalAmount = matchLabeledMoney(trimmed, "সর্বমোট|total");

  let fee = matchLabeledMoney(trimmed, "চার্জ|ফি|charge|fee");
  if (fee === null && /(?:চার্জ|charge|fee)\s*[:：-]?\s*(?:ফ্রি|free)\b/i.test(trimmed)) {
    fee = 0;
  }
  if (fee === null && smsFallback) {
    fee = smsFallback.fee;
  }

  let amount: number | null = null;
  if (labeledAmount !== null && fee !== null && fee > 0) {
    amount = labeledAmount;
  } else {
    amount =
      totalAmount ??
      labeledAmount ??
      smsFallback?.amount ??
      (() => {
        const stripped = trimmed
          .split(/\r?\n/)
          .filter((line) => !/ব্যালেন্স|balance|চার্জ|charge|fee|ফি/i.test(line))
          .join("\n");
        const m = stripped.match(/(?:tk\.?|৳)\s*([\d,]+(?:\.\d{1,2})?)/i);
        return m?.[1] ? parseMoney(m[1]) : null;
      })();
  }

  const bkashBalance =
    matchLabeledMoney(trimmed, "নতুন\\s*ব্যালেন্স|new\\s*balance|ব্যালেন্স|balance") ??
    smsFallback?.bkashBalance ??
    null;

  const trxMatch = trimmed.match(
    /(?:ট্রানজেকশন\s*আইডি|transaction\s*id|trx\s*id|trxid)\s*[:：#-]?\s*([A-Z0-9]{5,20})/i,
  );
  const trxId = (trxMatch?.[1] ?? smsFallback?.trxId ?? "").trim().toUpperCase() || null;

  const senderPhone = extractLabeledPhone(trimmed, "প্রেরক|sender|from");
  const recipientPhone = extractLabeledPhone(
    trimmed,
    "প্রাপক|recipient|to|এজেন্ট|agent|মার্চেন্ট|merchant|নম্বর|number",
  );

  const allUnmaskedPhones = Array.from(
    trimmed.matchAll(/(?:\+?88[\s-]*)?(01[3-9]\d{2}[\s-]?\d{6})/g),
    (m) => cleanPhone(m[1] ?? ""),
  ).filter((p) => /^01[3-9]\d{8}$/.test(p));

  const primaryCounterparty =
    type === "received"
      ? (senderPhone ?? allUnmaskedPhones[0] ?? smsFallback?.rawPhoneNumber ?? null)
      : (recipientPhone ??
        allUnmaskedPhones.find((p) => p !== senderPhone) ??
        allUnmaskedPhones[0] ??
        smsFallback?.rawPhoneNumber ??
        null);

  const timeLineMatch = trimmed.match(/(?:সময়|সময়|time|date)\s*[:：-]?\s*([^\n]+)/i)?.[1];
  const transactionTime =
    (timeLineMatch ? parseReceiptDateTime(timeLineMatch) : null) ??
    parseReceiptDateTime(trimmed) ??
    smsFallback?.transactionTime ??
    null;

  const refMatch = trimmed.match(/(?:রেফারেন্স|reference|ref)\s*[:：-]\s*([^\n]+)/i)?.[1]?.trim();
  const reference =
    refMatch && !/^(?:-|n\/a|none)$/i.test(refMatch) ? refMatch.slice(0, 240) : null;

  if (!type && amount === null && !trxId) {
    return null;
  }

  return {
    type,
    amount,
    fee,
    bkashBalance,
    trxId,
    rawPhoneNumber: primaryCounterparty || null,
    senderPhone,
    recipientPhone,
    transactionTime,
    reference,
    rawText: rawText.trim().slice(0, 5000) || null,
  };
}
