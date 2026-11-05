import { describe, expect, it } from "vitest";

import { isDuplicateTransactionError, parseBkashSms, parseMoney } from "@/lib/ledger-parser";

describe("bKash SMS parser", () => {
  it("extracts the received amount, sender, fee, balance, TrxID, and date", () => {
    const parsed = parseBkashSms(
      "You have received Tk 5,000.00 from 01712345678. Fee Tk 5.00. Balance Tk 12,345.00. TrxID AB12CD34 at 09:58pm 05/11/26",
    );

    expect(parsed).toMatchObject({
      type: "received",
      amount: 5000,
      fee: 5,
      bkashBalance: 12345,
      trxId: "AB12CD34",
      rawPhoneNumber: "01712345678",
      transactionTime: "2026-11-05T21:58:00.000Z",
    });
  });

  it("distinguishes sent money from cash out and reads each counterparty", () => {
    const sent = parseBkashSms("You have sent Tk 1,100 to 01811112222. Fee Tk 10. Balance Tk 9,000. TrxID SND123 at 4:15pm 03/11/26");
    const cashOut = parseBkashSms("Cash Out Tk 2,000 to 01922223333. Fee Tk 18. Balance Tk 6,982. TrxID CO123 at 10:30am 04/11/26");

    expect(sent).toMatchObject({ type: "send_money", amount: 1100, rawPhoneNumber: "01811112222", trxId: "SND123" });
    expect(cashOut).toMatchObject({ type: "cash_out", amount: 2000, rawPhoneNumber: "01922223333", trxId: "CO123" });
  });

  it("normalizes Bengali numerals and identifies a duplicate warning", () => {
    const parsed = parseBkashSms("আপনি ২,৫০০ টাকা পেয়েছেন ০১৭১২৩৪৫৬৭৮ থেকে। ফি ৫ টাকা। ব্যালেন্স ৯,৯৯৫ টাকা। ট্রানজেকশন আইডি BN123 at 09:30pm 05/11/26");

    expect(parsed?.amount).toBe(2500);
    expect(parseMoney("৳ ১১,০০০.০০")).toBe(11000);
    expect(isDuplicateTransactionError("TRX_DUPLICATE|05 Nov 2026|Rahim")).toBe(true);
    expect(isDuplicateTransactionError("network unavailable")).toBe(false);
  });
});
import { nextBalance } from "@/lib/ledger-parser";

describe("auto balance", () => {
  it("adds received money minus fee and subtracts every outflow plus fee", () => {
    expect(nextBalance(1000, "received", 500, 0)).toBe(1500);
    expect(nextBalance(1000, "send_money", 200, 5)).toBe(795);
    expect(nextBalance(1000, "mobile_recharge", 50, 0)).toBe(950);
    expect(nextBalance(1000, "bill_payment", 300, 0)).toBe(700);
    expect(nextBalance(1000, "cash_out", 1000, 18.5)).toBe(-18.5);
  });

  it("detects recharge and bill pay messages", () => {
    expect(parseBkashSms("Mobile Recharge Tk 50 to 01711111111 successful. Balance Tk 950. TrxID RC1")?.type).toBe("mobile_recharge");
    expect(parseBkashSms("Bill payment Tk 300 for DESCO. Balance Tk 700. TrxID BP1")?.type).toBe("bill_payment");
  });
});
