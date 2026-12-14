import { normalizeDigits, type LedgerTransactionType } from "@/lib/ledger-parser";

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

export type PdfTextItem = {
  str: string;
  x: number;
};

export type PdfTextLine = {
  text: string;
  items: PdfTextItem[];
};

const STATEMENT_MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const STATEMENT_DATE_REGEX =
  /(?:(\d{1,2})[-/\s]([A-Za-z]{3,9})[-/\s](\d{2,4})|(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})|(\d{4})-(\d{2})-(\d{2}))(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i;

const KNOWN_TYPES = [
  "Mobile Recharge",
  "Send Money",
  "Cash Out",
  "Cash In",
  "Pay Bill",
  "Bill Payment",
  "Merchant Payment",
  "Make Payment",
  "Received Money",
  "Add Money",
  "Bank to bKash",
  "bKash to Bank",
  "Payment",
  "Remittance",
  "Cashback",
  "Interest",
  "Savings",
  "Donation",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Parse bKash statement timestamp (Bangladesh +06:00) into ISO 8601 string. */
export function parseStatementDateTime(raw: string): string | null {
  const text = normalizeDigits(raw).replace(/\s+/g, " ").trim();
  const m = text.match(STATEMENT_DATE_REGEX);
  if (!m) return null;

  let day: number;
  let month: number;
  let year: number;

  if (m[1] && m[2] && m[3]) {
    day = Number(m[1]);
    month = STATEMENT_MONTHS[m[2].toLowerCase()] ?? 0;
    year = Number(m[3]);
  } else if (m[4] && m[5] && m[6]) {
    day = Number(m[4]);
    month = Number(m[5]);
    year = Number(m[6]);
  } else if (m[7] && m[8] && m[9]) {
    year = Number(m[7]);
    month = Number(m[8]);
    day = Number(m[9]);
  } else {
    return null;
  }

  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  let hours = Number(m[10] ?? 0);
  const minutes = Number(m[11] ?? 0);
  const seconds = Number(m[12] ?? 0);
  const meridiem = m[13]?.toUpperCase();
  if (meridiem === "PM" && hours < 12) hours += 12;
  if (meridiem === "AM" && hours === 12) hours = 0;
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
    return null;
  }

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

function parseStatementAmount(token: string): number | null {
  const cleaned = normalizeDigits(token)
    .replace(/[,\s৳]/g, "")
    .replace(/^Tk\.?/i, "");
  if (!cleaned || cleaned === "-" || cleaned === "—") return null;
  const negParen = cleaned.match(/^\(([\d.]+)\)$/);
  const numStr = negParen?.[1] ? `-${negParen[1]}` : cleaned;
  const value = Number(numStr);
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function isLikelyPhoneNumber(token: string): boolean {
  const compact = token.replace(/[,.\s৳-]/g, "");
  return /^01[3-9]\d{8}$/.test(compact) && !token.includes(".") && !token.includes(",");
}

function isInflowType(typeText: string): boolean {
  return /cash\s*in|received|add\s*money|cashback|interest|remittance|bank\s*to\s*bkash/i.test(
    typeText,
  );
}

function extractTypeAndRemainder(body: string): { typeText: string; rest: string } {
  for (const candidate of KNOWN_TYPES) {
    const regex = new RegExp(`\\b(${candidate.replace(/\s+/g, "\\s+")})\\b`, "i");
    const match = body.match(regex);
    if (match && match.index !== undefined) {
      const before = body.slice(0, match.index).trim();
      const after = body.slice(match.index + match[0].length).trim();
      const rest = [before, after].filter(Boolean).join(" ").trim();
      return { typeText: match[1] ?? candidate, rest };
    }
  }
  return { typeText: "Send Money", rest: body };
}

function extractTrxAndDetails(rest: string): {
  trxId: string | null;
  details: string | null;
  numericTail: string;
} {
  const trxMatch = rest.match(/(?:TRX\s*ID|TrxID|Transaction\s*ID)\s*[:：-]?\s*([A-Z0-9]{6,20})/i);
  if (trxMatch && trxMatch.index !== undefined) {
    const trxId = (trxMatch[1] ?? "").toUpperCase();
    const endOfTrx = trxMatch.index + trxMatch[0].length;
    const afterTrx = rest.slice(endOfTrx).trim();
    const detailsText = rest.slice(0, endOfTrx).trim();
    return {
      trxId,
      details: detailsText || null,
      numericTail: afterTrx,
    };
  }

  const standaloneTrx = rest.match(/\b([A-Z0-9]{8,14})\b/);
  const candidateTrx =
    standaloneTrx?.[1] && /[A-Z]/.test(standaloneTrx[1]) && /\d/.test(standaloneTrx[1])
      ? standaloneTrx[1].toUpperCase()
      : null;

  return {
    trxId: candidateTrx,
    details: rest.trim() || null,
    numericTail: rest,
  };
}

function parseNumericTokens(tail: string): (number | null)[] {
  const tokenRegex = /(?:[-(]?\s*(?:৳|Tk\.?)?\s*[\d,]+(?:\.\d{1,2})?\)?|\s-\s|^-|\s-$)/gi;
  const rawTokens = tail.match(tokenRegex) ?? [];
  const parsed: (number | null)[] = [];
  for (const raw of rawTokens) {
    const t = raw.trim();
    if (t === "-" || t === "—") {
      parsed.push(null);
      continue;
    }
    if (isLikelyPhoneNumber(t)) continue;
    const val = parseStatementAmount(t);
    if (val !== null) parsed.push(val);
  }
  return parsed;
}

function assignColumnsFromTail(
  tail: string,
  typeText: string,
): { out: number | null; in: number | null; fee: number | null; balance: number | null } {
  const tokens = parseNumericTokens(tail);
  if (!tokens.length) return { out: null, in: null, fee: null, balance: null };

  // If 4+ tokens (with possible '-' placeholders): [..., out, in, fee, balance]
  if (tokens.length >= 4) {
    const last4 = tokens.slice(-4);
    return {
      out: last4[0] ?? null,
      in: last4[1] ?? null,
      fee: last4[2] ?? null,
      balance: last4[3] ?? null,
    };
  }

  const numbers = tokens.filter((v): v is number => v !== null);
  if (!numbers.length) return { out: null, in: null, fee: null, balance: null };

  if (numbers.length === 1) {
    const amt = numbers[0] ?? null;
    return isInflowType(typeText)
      ? { out: null, in: amt, fee: null, balance: null }
      : { out: amt, in: null, fee: null, balance: null };
  }

  if (numbers.length === 2) {
    const first = numbers[0]!;
    const balance = numbers[1]!;
    if (first < 0 || !isInflowType(typeText)) {
      return { out: first, in: null, fee: null, balance };
    }
    return { out: null, in: first, fee: null, balance };
  }

  // 3 numbers: [amount, fee, balance]
  const first = numbers[0]!;
  const second = numbers[1]!;
  const balance = numbers[2]!;
  if (first < 0 || !isInflowType(typeText)) {
    return { out: first, in: null, fee: second, balance };
  }
  return { out: null, in: first, fee: second, balance };
}

type ColumnAnchors = {
  outX: number;
  inX: number;
  feeX: number | null;
  balanceX: number;
};

function detectColumnAnchors(lines: PdfTextLine[]): ColumnAnchors | null {
  for (const line of lines.slice(0, 25)) {
    const joined = line.text.toLowerCase();
    if (!joined.includes("balance") || (!joined.includes("out") && !joined.includes("in"))) {
      continue;
    }
    let outX: number | null = null;
    let inX: number | null = null;
    let feeX: number | null = null;
    let balanceX: number | null = null;

    for (const item of line.items) {
      const t = item.str.trim().toLowerCase();
      if (!t) continue;
      if (t === "out" || t.startsWith("out(") || t === "debit") outX = item.x;
      else if (t === "in" || t.startsWith("in(") || t === "credit") inX = item.x;
      else if (t.includes("charge") || t.includes("fee")) feeX = item.x;
      else if (t.includes("balance")) balanceX = item.x;
    }

    if (outX !== null && inX !== null && balanceX !== null) {
      return { outX, inX, feeX, balanceX };
    }
  }
  return null;
}

function assignColumnsFromAnchors(
  items: PdfTextItem[],
  anchors: ColumnAnchors,
): { out: number | null; in: number | null; fee: number | null; balance: number | null } | null {
  const minMoneyX = Math.min(anchors.outX, anchors.inX) - 35;
  const cols: Array<{ key: "out" | "in" | "fee" | "balance"; x: number }> = [
    { key: "out", x: anchors.outX },
    { key: "in", x: anchors.inX },
    { key: "balance", x: anchors.balanceX },
  ];
  if (anchors.feeX !== null) cols.push({ key: "fee", x: anchors.feeX });

  const result: {
    out: number | null;
    in: number | null;
    fee: number | null;
    balance: number | null;
  } = {
    out: null,
    in: null,
    fee: null,
    balance: null,
  };

  let assignedAny = false;
  for (const item of items) {
    if (item.x < minMoneyX) continue;
    const trimmed = item.str.trim();
    if (!trimmed || trimmed === "-" || trimmed === "—") continue;
    if (isLikelyPhoneNumber(trimmed)) continue;
    const val = parseStatementAmount(trimmed);
    if (val === null) continue;

    let best = cols[0]!;
    let bestDist = Math.abs(item.x - best.x);
    for (const col of cols.slice(1)) {
      const dist = Math.abs(item.x - col.x);
      if (dist < bestDist) {
        best = col;
        bestDist = dist;
      }
    }
    result[best.key] = val;
    assignedAny = true;
  }

  return assignedAny ? result : null;
}

function isNoiseLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  return /^(?:page\s+\d+\s+of\s+\d+|date\s*&?\s*time|transaction\s+type|opening\s+balance|closing\s+balance|account\s+statement|bkash\s+statement)/i.test(
    trimmed,
  );
}

function groupBlocksByDate(lines: PdfTextLine[]): Array<{ text: string; items: PdfTextItem[] }> {
  const blocks: Array<{ text: string; items: PdfTextItem[] }> = [];
  for (const line of lines) {
    const trimmed = normalizeDigits(line.text).trim();
    if (isNoiseLine(trimmed)) continue;

    const startsWithDate = new RegExp(`^${STATEMENT_DATE_REGEX.source}`, "i").test(trimmed);
    if (startsWithDate) {
      blocks.push({ text: trimmed, items: [...line.items] });
    } else if (blocks.length > 0) {
      const prev = blocks[blocks.length - 1]!;
      prev.text = `${prev.text} ${trimmed}`;
      prev.items.push(...line.items);
    }
  }
  return blocks;
}

/**
 * Disambiguate Send Money rows without explicit column anchors by checking balance progression.
 * Statements can be ordered newest-first or oldest-first.
 */
function refineInOutFromBalances(rows: StatementRow[]): void {
  if (rows.length < 2) return;
  const firstBal = rows[0]?.balance;
  const lastBal = rows[rows.length - 1]?.balance;
  const firstTime = rows[0]?.transactionTime ? new Date(rows[0].transactionTime).getTime() : 0;
  const lastTime = rows[rows.length - 1]?.transactionTime
    ? new Date(rows[rows.length - 1]!.transactionTime!).getTime()
    : 0;
  const isNewestFirst = firstTime > lastTime;

  if (firstBal === null && lastBal === null) return;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    if (!/send\s*money/i.test(row.typeText)) continue;
    if (row.balance === null) continue;
    const amt = Math.abs(row.out ?? row.in ?? 0);
    if (!amt) continue;
    const fee = Math.abs(row.fee ?? 0);

    const prevRow = isNewestFirst ? rows[i + 1] : rows[i - 1];
    if (!prevRow || prevRow.balance === null) continue;

    const delta = Math.round((row.balance - prevRow.balance) * 100) / 100;
    if (Math.abs(delta - amt) < 0.02 || Math.abs(delta - (amt - fee)) < 0.02) {
      row.in = amt;
      row.out = null;
    } else if (Math.abs(delta + amt + fee) < 0.02 || Math.abs(delta + amt) < 0.02) {
      row.out = amt;
      row.in = null;
    }
  }
}

/** Parse coordinate-aware PDF lines into structured StatementRow items. */
export function parseStatementPdfLines(lines: PdfTextLine[]): StatementRow[] {
  const anchors = detectColumnAnchors(lines);
  const blocks = groupBlocksByDate(lines);
  const rows: StatementRow[] = [];

  for (const block of blocks) {
    const dateMatch = block.text.match(STATEMENT_DATE_REGEX);
    if (!dateMatch || dateMatch.index === undefined) continue;
    const transactionTime = parseStatementDateTime(dateMatch[0]);
    if (!transactionTime) continue;

    const body = block.text.slice(dateMatch.index + dateMatch[0].length).trim();
    const { typeText, rest } = extractTypeAndRemainder(body);
    const { trxId, details, numericTail } = extractTrxAndDetails(rest);

    const anchorCols = anchors ? assignColumnsFromAnchors(block.items, anchors) : null;
    const cols = anchorCols ?? assignColumnsFromTail(numericTail, typeText);

    rows.push({
      transactionTime,
      typeText,
      details,
      trxId,
      out: cols.out,
      in: cols.in,
      fee: cols.fee,
      balance: cols.balance,
    });
  }

  if (!anchors) {
    refineInOutFromBalances(rows);
  }
  return rows;
}

/** Parse plain OCR or text-extracted statement content into StatementRow items. */
export function parseStatementText(rawText: string): StatementRow[] {
  const lines: PdfTextLine[] = rawText.split(/\r?\n/).map((line) => ({ text: line, items: [] }));
  return parseStatementPdfLines(lines);
}

/** Map one bKash statement row to a ledger entry. Money in = received; the rest follow the row's type. */
export function mapStatementRow(row: StatementRow): StatementEntry | null {
  const out = Math.abs(row.out ?? 0);
  const inflow = Math.abs(row.in ?? 0);
  const amount = out > 0 ? out : inflow;
  const trxId = row.trxId?.trim();
  if (
    !amount ||
    !trxId ||
    !row.transactionTime ||
    Number.isNaN(new Date(row.transactionTime).getTime())
  )
    return null;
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
