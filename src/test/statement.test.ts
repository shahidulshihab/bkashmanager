import { describe, expect, it } from "vitest";
import { mapStatementRow, recentEntries } from "@/lib/statement";

const base = { details: "01613167592 / TRX ID: DF5003NUHM", fee: null, balance: 64068.67, transactionTime: "2026-06-05T09:46:07+06:00" };

describe("statement import", () => {
  it("money in on a Send Money row is saved as received", () => {
    expect(mapStatementRow({ ...base, typeText: "Send Money", trxId: "DF5003NUHM", out: null, in: 30000 })?.type).toBe("received");
  });
  it("cash out keeps fee as a positive charge", () => {
    const e = mapStatementRow({ ...base, typeText: "Cash Out", trxId: "DF39V513JP", out: 1370, in: null, fee: -25.34, balance: 35068.67 });
    expect(e).toMatchObject({ type: "cash_out", amount: 1370, fee: 25.34, bkashBalance: 35068.67 });
  });
  it("mobile recharge maps to mobile_recharge", () => {
    expect(mapStatementRow({ ...base, typeText: "Mobile Recharge", trxId: "DF44W638UA", out: 1000, in: null })?.type).toBe("mobile_recharge");
  });
  it("rows without TrxID are skipped", () => {
    expect(mapStatementRow({ ...base, typeText: "Send Money", trxId: null, out: 10, in: null })).toBeNull();
  });
  it("keeps only the last 7 days", () => {
    const mk = (d: string) => mapStatementRow({ ...base, typeText: "Send Money", trxId: d, out: 1, in: null, transactionTime: d })!;
    expect(recentEntries([mk("2026-06-01T00:00:00Z"), mk("2026-06-10T00:00:00Z"), mk("2026-06-04T00:00:00Z")]).length).toBe(2);
  });
});
