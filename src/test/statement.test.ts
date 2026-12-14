import { describe, expect, it } from "vitest";
import {
  mapStatementRow,
  parseStatementDateTime,
  parseStatementPdfLines,
  parseStatementText,
  recentEntries,
} from "@/lib/statement";

const base = {
  details: "01613167592 / TRX ID: DF5003NUHM",
  fee: null,
  balance: 64068.67,
  transactionTime: "2026-06-05T09:46:07+06:00",
};

describe("statement import", () => {
  it("money in on a Send Money row is saved as received", () => {
    expect(
      mapStatementRow({
        ...base,
        typeText: "Send Money",
        trxId: "DF5003NUHM",
        out: null,
        in: 30000,
      })?.type,
    ).toBe("received");
  });

  it("cash out keeps fee as a positive charge", () => {
    const e = mapStatementRow({
      ...base,
      typeText: "Cash Out",
      trxId: "DF39V513JP",
      out: 1370,
      in: null,
      fee: -25.34,
      balance: 35068.67,
    });
    expect(e).toMatchObject({ type: "cash_out", amount: 1370, fee: 25.34, bkashBalance: 35068.67 });
  });

  it("mobile recharge maps to mobile_recharge", () => {
    expect(
      mapStatementRow({
        ...base,
        typeText: "Mobile Recharge",
        trxId: "DF44W638UA",
        out: 1000,
        in: null,
      })?.type,
    ).toBe("mobile_recharge");
  });

  it("rows without TrxID are skipped", () => {
    expect(
      mapStatementRow({ ...base, typeText: "Send Money", trxId: null, out: 10, in: null }),
    ).toBeNull();
  });

  it("keeps only the last 7 days", () => {
    const mk = (d: string) =>
      mapStatementRow({
        ...base,
        typeText: "Send Money",
        trxId: d,
        out: 1,
        in: null,
        transactionTime: d,
      })!;
    expect(
      recentEntries([
        mk("2026-06-01T00:00:00Z"),
        mk("2026-06-10T00:00:00Z"),
        mk("2026-06-04T00:00:00Z"),
      ]).length,
    ).toBe(2);
  });

  it("parses 12-hour statement timestamps in +06:00", () => {
    expect(parseStatementDateTime("02-Jun-26 12:29:43 AM")).toBe("2026-06-02T00:29:43+06:00");
    expect(parseStatementDateTime("05-Jun-26 12:15:00 PM")).toBe("2026-06-05T12:15:00+06:00");
  });

  it("parses coordinate-aware PDF lines using Out/In/Fee/Balance column anchors", () => {
    const rows = parseStatementPdfLines([
      {
        text: "Date & Time Transaction Type Transaction Details Out In Charge/Fee Balance",
        items: [
          { str: "Date & Time", x: 30 },
          { str: "Transaction Type", x: 130 },
          { str: "Transaction Details", x: 220 },
          { str: "Out", x: 390 },
          { str: "In", x: 440 },
          { str: "Charge/Fee", x: 490 },
          { str: "Balance", x: 550 },
        ],
      },
      {
        text: "05-Jun-26 09:46:07 AM Send Money 01613167592 / TRX ID: DF5003NUHM 30,000.00 64,068.67",
        items: [
          { str: "05-Jun-26 09:46:07 AM", x: 30 },
          { str: "Send Money", x: 130 },
          { str: "01613167592 / TRX ID: DF5003NUHM", x: 220 },
          { str: "30,000.00", x: 440 },
          { str: "64,068.67", x: 550 },
        ],
      },
      {
        text: "04-Jun-26 03:12:00 PM Cash Out 01922223333 / TRX ID: DF39V513JP -1,370.00 -25.34 34,068.67",
        items: [
          { str: "04-Jun-26 03:12:00 PM", x: 30 },
          { str: "Cash Out", x: 130 },
          { str: "01922223333 / TRX ID: DF39V513JP", x: 220 },
          { str: "-1,370.00", x: 390 },
          { str: "-25.34", x: 490 },
          { str: "34,068.67", x: 550 },
        ],
      },
    ]);

    expect(rows).toHaveLength(2);
    expect(mapStatementRow(rows[0]!)).toMatchObject({
      type: "received",
      amount: 30000,
      trxId: "DF5003NUHM",
      rawPhoneNumber: "01613167592",
      bkashBalance: 64068.67,
    });
    expect(mapStatementRow(rows[1]!)).toMatchObject({
      type: "cash_out",
      amount: 1370,
      fee: 25.34,
      trxId: "DF39V513JP",
      rawPhoneNumber: "01922223333",
      bkashBalance: 34068.67,
    });
  });

  it("parses plain OCR statement text and infers Send Money In vs Out from balance progression", () => {
    const raw = `
      Date & Time Transaction Type Transaction Details Out In Charge/Fee Balance
      01-Jun-26 10:00:00 AM Cash In 01711111111 / TRX ID: TXN000001 10,000.00 10,000.00
      02-Jun-26 11:00:00 AM Send Money 01822222222 / TRX ID: TXN000002 5,000.00 15,000.00
      03-Jun-26 02:30:00 PM Send Money 01933333333 / TRX ID: TXN000003 2,000.00 5.00 12,995.00
    `;

    const rows = parseStatementText(raw);
    expect(rows).toHaveLength(3);
    expect(mapStatementRow(rows[0]!)).toMatchObject({
      type: "received",
      amount: 10000,
      trxId: "TXN000001",
    });
    expect(mapStatementRow(rows[1]!)).toMatchObject({
      type: "received",
      amount: 5000,
      trxId: "TXN000002",
    });
    expect(mapStatementRow(rows[2]!)).toMatchObject({
      type: "send_money",
      amount: 2000,
      fee: 5,
      trxId: "TXN000003",
    });
  });
});
