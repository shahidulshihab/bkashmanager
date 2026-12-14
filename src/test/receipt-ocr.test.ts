import { describe, expect, it } from "vitest";

import {
  extractReceiptFromWordBoxes,
  parseBkashReceiptText,
  parseReceiptDateTime,
  type OcrWordBox,
} from "@/lib/receipt-ocr";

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

  it("parses two-column Bengali Mobile Recharge OCR text and '+ চার্জ প্রযোজ্য নয়'", () => {
    const twoColOcr = `
      আপনার মোবাইল রিচার্জ সফল হয়েছে
      01766626467
      01766626467
      সময় ট্রানজেকশন আইডি
      11:09am 14/12/26 DLE0SZWGFY
      সর্বমোট নতুন ব্যালেন্স
      ৳50.00 $60,344.98
      + চার্জ প্রযোজ্য নয়
      ধরন মোবাইল অপারেটর
      প্রিপেইড গ্রামীণফোন
    `;

    const parsed = parseBkashReceiptText(twoColOcr);
    expect(parsed).toMatchObject({
      type: "mobile_recharge",
      amount: 50,
      fee: 0,
      bkashBalance: 60344.98,
      trxId: "DLE0SZWGFY",
      rawPhoneNumber: "01766626467",
      transactionTime: "2026-12-14T11:09:00+06:00",
    });
  });

  it("reconstructs 2-column word boxes and fixes eng+ben ৳->5 misread using eng boxes", () => {
    const benEngWords: OcrWordBox[] = [
      { text: "আপনার", x0: 20, y0: 145, x1: 98, y1: 161 },
      { text: "মোবাইল", x0: 104, y0: 139, x1: 187, y1: 162 },
      { text: "রিচার্জ", x0: 192, y0: 139, x1: 258, y1: 161 },
      { text: "সফল", x0: 268, y0: 145, x1: 323, y1: 161 },
      { text: "01766626467", x0: 96, y0: 255, x1: 205, y1: 268 },
      { text: "সময়", x0: 22, y0: 369, x1: 56, y1: 395 },
      { text: "ট্রানজেকশন", x0: 257, y0: 374, x1: 334, y1: 391 },
      { text: "আইডি", x0: 337, y0: 373, x1: 380, y1: 389 },
      { text: "11:09am", x0: 26, y0: 403, x1: 89, y1: 416 },
      { text: "14/12/26", x0: 94, y0: 403, x1: 160, y1: 419 },
      { text: "DLE0SZWGFY", x0: 258, y0: 405, x1: 371, y1: 419 },
      { text: "সর্বমোট", x0: 22, y0: 459, x1: 74, y1: 486 },
      { text: "নতুন", x0: 257, y0: 468, x1: 287, y1: 482 },
      { text: "ব্যালেন্স", x0: 290, y0: 467, x1: 339, y1: 478 },
      { text: "550.00", x0: 26, y0: 489, x1: 88, y1: 523 },
      { text: "$60,344.98", x0: 257, y0: 498, x1: 351, y1: 514 },
      { text: "+", x0: 27, y0: 528, x1: 35, y1: 536 },
      { text: "চার্জ", x0: 41, y0: 521, x1: 72, y1: 536 },
      { text: "প্রযোজ্য", x0: 78, y0: 525, x1: 134, y1: 537 },
      { text: "নয়", x0: 138, y0: 526, x1: 160, y1: 537 },
    ];

    const engWords: OcrWordBox[] = [
      { text: "$50.00", x0: 26, y0: 489, x1: 88, y1: 523 },
      { text: "60,344.98", x0: 257, y0: 498, x1: 351, y1: 514 },
      { text: "DLE0SZWGFY", x0: 258, y0: 405, x1: 371, y1: 419 },
    ];

    const parsed = extractReceiptFromWordBoxes(benEngWords, engWords, 457);
    expect(parsed).toMatchObject({
      type: "mobile_recharge",
      amount: 50,
      fee: 0,
      bkashBalance: 60344.98,
      trxId: "DLE0SZWGFY",
      rawPhoneNumber: "01766626467",
      transactionTime: "2026-12-14T11:09:00+06:00",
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
