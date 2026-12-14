import { describe, expect, it } from "vitest";

import { parseBkashReceiptText, parseReceiptDateTime } from "@/lib/receipt-ocr";

describe("bKash receipt OCR parser", () => {
  it("parses Bengali Send Money confirmation screen with সর্বমোট and masked প্রেরক", () => {
    const ocrText = `
      সেন্ড মানি সফল হয়েছে
      রহিম উদ্দিন
      ০১৭১২৩৪৫৬৭৮
      সময়: ০৫/১১/২৬ ০৯:৫৮ PM
      ট্রানজেকশন আইডি: BH89XYZ123
      সর্বমোট: ৳১,০৫০.০০
      প্রেরক: ০১৮****৫৬৭৮
      নতুন ব্যালেন্স: ৳১২,৩৪৫.০০
      রেফারেন্স: দোকানের বাকি
    `;

    const parsed = parseBkashReceiptText(ocrText);
    expect(parsed).toMatchObject({
      type: "send_money",
      amount: 1050,
      bkashBalance: 12345,
      trxId: "BH89XYZ123",
      rawPhoneNumber: "01712345678",
      senderPhone: "018****5678",
      transactionTime: "2026-11-05T21:58:00+06:00",
      reference: "দোকানের বাকি",
    });
  });

  it("uses পরিমাণ + চার্জ when both are present on a receipt", () => {
    const ocrText = `
      Your Send Money is successful
      Recipient: 01711223344
      Time: 02/06/2026 12:29 AM
      TrxID: DF5003NUHM
      Amount: Tk 1,000.00
      Charge: Tk 5.00
      Total: Tk 1,005.00
      New Balance: Tk 64,068.67
    `;

    const parsed = parseBkashReceiptText(ocrText);
    expect(parsed).toMatchObject({
      type: "send_money",
      amount: 1000,
      fee: 5,
      bkashBalance: 64068.67,
      trxId: "DF5003NUHM",
      rawPhoneNumber: "01711223344",
      recipientPhone: "01711223344",
      transactionTime: "2026-06-02T00:29:00+06:00",
    });
  });

  it("identifies Mobile Recharge, Pay Bill, Cash Out, and Cash In receipts", () => {
    expect(
      parseBkashReceiptText("মোবাইল রিচার্জ সফল\nনম্বর: ০১৭১১২২৩৩৪৪\nসর্বমোট: ৳৫০\nTrxID: RC998877"),
    ).toMatchObject({
      type: "mobile_recharge",
      amount: 50,
      trxId: "RC998877",
      rawPhoneNumber: "01711223344",
    });

    expect(
      parseBkashReceiptText(
        "Pay Bill Successful\nAmount: ৳1,250.00\nCharge: Free\nTrxID: BP445566",
      ),
    ).toMatchObject({
      type: "bill_payment",
      amount: 1250,
      fee: 0,
      trxId: "BP445566",
    });

    expect(
      parseBkashReceiptText(
        "ক্যাশ আউট সফল\nএজেন্ট: 01922223333\nপরিমাণ: ৳২,০০০\nচার্জ: ৳৩৭\nTrxID: CO112233",
      ),
    ).toMatchObject({
      type: "cash_out",
      amount: 2000,
      fee: 37,
      rawPhoneNumber: "01922223333",
      trxId: "CO112233",
    });
  });

  it("parses English and Bengali named-month receipt dates", () => {
    expect(parseReceiptDateTime("05 Nov 2026, 09:58 PM")).toBe("2026-11-05T21:58:00+06:00");
    expect(parseReceiptDateTime("০৫ নভেম্বর ২০২৬ ১২:১৫ AM")).toBe("2026-11-05T00:15:00+06:00");
  });

  it("returns null for empty or unrecognized noise", () => {
    expect(parseBkashReceiptText("")).toBeNull();
    expect(parseBkashReceiptText("hello world random photo")).toBeNull();
  });
});
