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

export type OcrWordBox = {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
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

function parseReceiptMoney(value: string): number | null {
  const cleaned = normalizeDigits(value)
    .replace(/[,\s৳$]/g, "")
    .replace(/^Tk\.?/i, "");
  return parseMoney(cleaned);
}

function matchLabeledMoney(text: string, labelPattern: string): number | null {
  const regex = new RegExp(
    `(?:${labelPattern})\\s*[:：-]?\\s*(?:tk\\.?|৳|\\$|bdt)?\\s*([\\d,]+(?:\\.\\d{1,2})?)`,
    "i",
  );
  const match = text.match(regex);
  return match?.[1] ? parseReceiptMoney(match[1]) : null;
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
    `(?:${labelPattern})\\s*[:：-]?\\s*((?:\\+?88\\s*)?01[\\d*xX\\s-]{7,14})`,
    "i",
  );
  const match = text.match(regex);
  if (!match?.[1]) return null;
  const cleaned = cleanPhone(match[1]);
  return cleaned.length >= 9 ? cleaned : null;
}

function extractStandaloneTrxId(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    // Skip phone lines and time lines
    const tokens = line.match(/\b[A-Z0-9]{8,14}\b/g) ?? [];
    for (const token of tokens) {
      if (/^01\d{9}$/.test(token)) continue;
      if (/^\d+$/.test(token)) continue;
      if (/[A-Z]/.test(token)) return token;
    }
  }
  return null;
}

/**
 * Normalize two-column bKash confirmation OCR lines into single-column "Label: Value" lines
 * when both labels appear on one line and both values appear on the next line.
 */
function unfoldTwoColumnLines(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: string[] = [];

  const isAmountHeader = (l: string) =>
    /(?:সর্বমোট|পরিমাণ|total|amount)/i.test(l) &&
    /(?:নতুন\s*ব্যালেন্স|ব্যালেন্স|new\s*balance|balance|চার্জ|charge|fee)/i.test(l);
  const isTimeTrxHeader = (l: string) =>
    /(?:সময়|সময়|time|date)/i.test(l) &&
    /(?:ট্রানজেকশন\s*আইডি|transaction\s*id|trx\s*id|trxid)/i.test(l);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const next = lines[i + 1] ?? "";

    if (isTimeTrxHeader(line) && next) {
      const timeMatch = next.match(
        /(\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?\s+\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:am|pm)?)/i,
      );
      const trxMatch = next
        .match(/\b([A-Z0-9]{7,16})\b/g)
        ?.find((t) => /[A-Z]/.test(t) && !/^(?:am|pm)$/i.test(t));
      if (timeMatch?.[1]) out.push(`সময়: ${timeMatch[1]}`);
      if (trxMatch) out.push(`ট্রানজেকশন আইডি: ${trxMatch}`);
      if (timeMatch || trxMatch) {
        i++;
        continue;
      }
    }

    if (isAmountHeader(line) && next) {
      const nums = Array.from(
        next.matchAll(/(?:৳|\$|Tk\.?)?\s*([\d,]+(?:\.\d{1,2})?)/gi),
        (m) => m[1] ?? "",
      ).filter(Boolean);
      if (nums.length >= 2) {
        const leftLabel = /(?:পরিমাণ|amount)/i.test(line) ? "পরিমাণ" : "সর্বমোট";
        const rightLabel = /(?:ব্যালেন্স|balance)/i.test(line) ? "নতুন ব্যালেন্স" : "চার্জ";
        out.push(`${leftLabel}: ৳${nums[0]}`);
        out.push(`${rightLabel}: ৳${nums[1]}`);
        i++;
        continue;
      }
    }

    out.push(line);
  }

  return out.join("\n");
}

/** Extract structured bKash receipt fields from raw OCR text (English or Bengali). */
export function parseBkashReceiptText(rawText: string): ReceiptDraft | null {
  const normalized = normalizeDigits(rawText).replace(/\u00a0/g, " ");
  const trimmed = unfoldTwoColumnLines(normalized).trim();
  if (!trimmed) return null;

  const smsFallback = parseBkashSms(trimmed);
  const type = detectReceiptType(trimmed) ?? smsFallback?.type ?? null;

  const labeledAmount = matchLabeledMoney(trimmed, "পরিমাণ|amount");
  const totalAmount = matchLabeledMoney(trimmed, "সর্বমোট|total");

  let fee = matchLabeledMoney(trimmed, "চার্জ|ফি|charge|fee");
  if (
    fee === null &&
    /(?:চার্জ\s*প্রযোজ্য\s*নয়|চার্জ\s*প্রযোজ্য\s*নয়|(?:চার্জ|charge|fee)\s*[:：-]?\s*(?:ফ্রি|free|no\s*charge|0))/i.test(
      trimmed,
    )
  ) {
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
        const m = stripped.match(/(?:tk\.?|৳|\$)\s*([\d,]+(?:\.\d{1,2})?)/i);
        return m?.[1] ? parseReceiptMoney(m[1]) : null;
      })();
  }

  const bkashBalance =
    matchLabeledMoney(trimmed, "নতুন\\s*ব্যালেন্স|new\\s*balance|ব্যালেন্স|balance") ??
    smsFallback?.bkashBalance ??
    null;

  const trxMatch = trimmed.match(
    /(?:ট্রানজেকশন\s*আইডি|transaction\s*id|trx\s*id|trxid)\s*[:：#-]?\s*([A-Z0-9]{5,20})/i,
  );
  const rawTrxCandidate = trxMatch?.[1]?.trim().toUpperCase() ?? "";
  const validLabeledTrx =
    rawTrxCandidate && /[A-Z]/.test(rawTrxCandidate) && !/^\d{1,2}$/.test(rawTrxCandidate)
      ? rawTrxCandidate
      : "";
  const trxId =
    (
      validLabeledTrx ||
      smsFallback?.trxId ||
      extractStandaloneTrxId(trimmed) ||
      ""
    ).toUpperCase() || null;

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

function boxOverlapArea(a: OcrWordBox, b: OcrWordBox): number {
  const xOverlap = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const yOverlap = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  return xOverlap * yOverlap;
}

function resolveWordText(word: OcrWordBox, engWords: OcrWordBox[]): string {
  if (!engWords.length) return word.text;
  // Keep Bengali-only labels untouched; refine ASCII numbers, currency, times, and TrxIDs using eng pass
  const hasBengaliLetters = /[\u0980-\u09E5\u09F0-\u09FF]/.test(word.text);
  const hasBengaliDigits = /[০-৯]/.test(word.text);
  if (hasBengaliLetters) return word.text;

  const overlapping = engWords.filter((e) => {
    const area = boxOverlapArea(word, e);
    const minArea = Math.min(
      Math.max(1, (word.x1 - word.x0) * (word.y1 - word.y0)),
      Math.max(1, (e.x1 - e.x0) * (e.y1 - e.y0)),
    );
    return area / minArea > 0.35;
  });

  if (!overlapping.length) return word.text;
  const engJoined = overlapping
    .sort((a, b) => a.x0 - b.x0)
    .map((e) => e.text)
    .join(" ")
    .trim();

  if (!engJoined) return word.text;
  // Prefer eng pass when it avoids Bengali-model misreads of '৳' as '5'/'৮' or improves numeric/ID tokens
  if (!hasBengaliDigits && (/[\d.,:$]/.test(engJoined) || /^[A-Z0-9]{6,16}$/i.test(engJoined))) {
    return engJoined;
  }
  return word.text;
}

function groupWordsIntoRows(words: OcrWordBox[]): OcrWordBox[][] {
  if (!words.length) return [];
  const heights = words.map((w) => Math.max(8, w.y1 - w.y0)).sort((a, b) => a - b);
  const medianHeight = heights[Math.floor(heights.length / 2)] ?? 14;
  const yTolerance = Math.max(8, medianHeight * 0.7);

  const sorted = [...words].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2 || a.x0 - b.x0);
  const rows: Array<{ yMid: number; words: OcrWordBox[] }> = [];

  for (const word of sorted) {
    const yMid = (word.y0 + word.y1) / 2;
    const match = rows.find((r) => Math.abs(r.yMid - yMid) <= yTolerance);
    if (match) {
      match.words.push(word);
    } else {
      rows.push({ yMid, words: [word] });
    }
  }

  return rows.map((r) => r.words.sort((a, b) => a.x0 - b.x0));
}

/**
 * Reconstruct clean single-column text from 2-column bKash receipt bounding boxes,
 * refining numeric/TrxID cells with the English OCR pass so `৳` isn't misread as `5` or `৮`.
 */
export function buildColumnAwareReceiptText(
  benEngWords: OcrWordBox[],
  engWords: OcrWordBox[] = [],
  imageWidth?: number,
): string {
  const maxRight = benEngWords.reduce((m, w) => Math.max(m, w.x1), 0);
  const minLeft = benEngWords.reduce((m, w) => Math.min(m, w.x0), maxRight);
  const spanWidth = imageWidth ?? maxRight + minLeft;
  const midX = spanWidth * 0.5;
  const gapThreshold = spanWidth * 0.08;

  const rows = groupWordsIntoRows(benEngWords);
  const fullHeaderLines: string[] = [];
  const leftColumnLines: string[] = [];
  const rightColumnLines: string[] = [];

  for (const row of rows) {
    // Check if this row has a wide gap separating left and right columns
    let splitIdx = -1;
    for (let i = 0; i < row.length - 1; i++) {
      const curr = row[i]!;
      const next = row[i + 1]!;
      if (next.x0 - curr.x1 >= gapThreshold && curr.x1 < midX * 1.05 && next.x0 > midX * 0.85) {
        splitIdx = i + 1;
        break;
      }
    }

    if (splitIdx !== -1) {
      const leftText = row
        .slice(0, splitIdx)
        .map((w) => resolveWordText(w, engWords))
        .join(" ")
        .trim();
      const rightText = row
        .slice(splitIdx)
        .map((w) => resolveWordText(w, engWords))
        .join(" ")
        .trim();
      if (leftText) leftColumnLines.push(leftText);
      if (rightText) rightColumnLines.push(rightText);
    } else if (leftColumnLines.length > 0 || rightColumnLines.length > 0) {
      // Single-column line inside the 2-column section (e.g., "+ চার্জ প্রযোজ্য নয়" or bottom footer)
      const lineText = row
        .map((w) => resolveWordText(w, engWords))
        .join(" ")
        .trim();
      if (!lineText) continue;
      const firstX = row[0]?.x0 ?? 0;
      const lastX = row[row.length - 1]?.x1 ?? 0;
      if (lastX < midX * 1.05) {
        leftColumnLines.push(lineText);
      } else if (firstX >= midX * 0.85) {
        rightColumnLines.push(lineText);
      } else {
        fullHeaderLines.push(lineText);
      }
    } else {
      const lineText = row
        .map((w) => resolveWordText(w, engWords))
        .join(" ")
        .trim();
      if (lineText) fullHeaderLines.push(lineText);
    }
  }

  return [...fullHeaderLines, ...leftColumnLines, ...rightColumnLines].join("\n");
}

/** Parse structured bKash receipt fields using bounding-box columns from dual-pass OCR. */
export function extractReceiptFromWordBoxes(
  benEngWords: OcrWordBox[],
  engWords: OcrWordBox[] = [],
  imageWidth?: number,
): ReceiptDraft | null {
  if (!benEngWords.length) return null;
  const reconstructed = buildColumnAwareReceiptText(benEngWords, engWords, imageWidth);
  return parseBkashReceiptText(reconstructed);
}
