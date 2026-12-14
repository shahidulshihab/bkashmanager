import type Tesseract from "tesseract.js";

import {
  extractReceiptFromWordBoxes,
  parseBkashReceiptText,
  type OcrWordBox,
  type ReceiptDraft,
} from "@/lib/receipt-ocr";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type OcrInput = File | Blob | HTMLCanvasElement;

export type OcrSession = {
  recognize: (input: OcrInput) => Promise<string>;
  recognizeDetailed: (input: OcrInput) => Promise<{ text: string; words: OcrWordBox[] }>;
  terminate: () => Promise<void>;
};

function extractWordBoxes(blocks: Tesseract.Block[] | null): OcrWordBox[] {
  if (!blocks) return [];
  const words: OcrWordBox[] = [];
  for (const block of blocks) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        for (const word of line.words) {
          const text = word.text.trim();
          if (!text) continue;
          words.push({
            text,
            x0: word.bbox.x0,
            y0: word.bbox.y0,
            x1: word.bbox.x1,
            y1: word.bbox.y1,
          });
        }
      }
    }
  }
  return words;
}

/** Create a reusable browser-only Tesseract.js worker session. */
export async function createOcrSession(options?: {
  langs?: string[];
  preserveSpaces?: boolean;
  dpi?: string;
  onProgress?: (progress: number) => void;
}): Promise<OcrSession> {
  const { createWorker } = await import("tesseract.js");
  const langs = options?.langs ?? ["eng", "ben"];
  const worker = await createWorker(langs, undefined, {
    logger: (message) => {
      if (message.status === "recognizing text" && typeof message.progress === "number") {
        options?.onProgress?.(Math.round(message.progress * 100));
      }
    },
  });

  const params: Record<string, string> = {};
  if (options?.preserveSpaces) params["preserve_interword_spaces"] = "1";
  if (options?.dpi) params["user_defined_dpi"] = options.dpi;
  if (Object.keys(params).length > 0) {
    await worker.setParameters(params);
  }

  return {
    recognize: async (input: OcrInput) => {
      const result = await worker.recognize(input);
      return result.data.text ?? "";
    },
    recognizeDetailed: async (input: OcrInput) => {
      const result = await worker.recognize(input, {}, { text: true, blocks: true });
      return {
        text: result.data.text ?? "",
        words: extractWordBoxes(result.data.blocks),
      };
    },
    terminate: async () => {
      await worker.terminate();
    },
  };
}

/** Run one-off client-side OCR on an image or canvas and return recognized text. */
export async function recognizeImageText(
  input: OcrInput,
  options?: {
    langs?: string[];
    preserveSpaces?: boolean;
    onProgress?: (progress: number) => void;
  },
): Promise<string> {
  const session = await createOcrSession(options);
  try {
    return await session.recognize(input);
  } finally {
    await session.terminate();
  }
}

async function prepareReceiptInput(file: File): Promise<{ input: OcrInput; width?: number }> {
  if (typeof document === "undefined" || typeof createImageBitmap !== "function") {
    return { input: file };
  }
  try {
    const bitmap = await createImageBitmap(file);
    try {
      const scale = bitmap.width < 1100 ? Math.min(3, 1200 / Math.max(1, bitmap.width)) : 1;
      const width = Math.round(bitmap.width * scale);
      const height = Math.round(bitmap.height * scale);
      if (scale <= 1) return { input: file, width: bitmap.width };

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return { input: file, width: bitmap.width };

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
      return { input: canvas, width };
    } finally {
      bitmap.close();
    }
  } catch {
    return { input: file };
  }
}

/**
 * Read a bKash receipt photo/screenshot on-device with dual-pass Tesseract.js:
 * 1) `eng+ben` for Bengali/English labels and layout boxes
 * 2) `eng` for sharp numeric amounts, currency symbols (`৳`), dates, and TrxIDs
 */
export async function readReceiptImage(
  file: File,
  onProgress?: (progress: number) => void,
): Promise<ReceiptDraft | null> {
  if (file.size < 1 || file.size > MAX_FILE_BYTES) {
    throw new Error("Choose an image smaller than 10 MB.");
  }
  if (file.type && !ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Use a JPG, PNG, or WebP receipt image.");
  }

  const { input, width } = await prepareReceiptInput(file);

  const benEngSession = await createOcrSession({
    langs: ["eng", "ben"],
    preserveSpaces: true,
    dpi: "300",
    onProgress: (pct) => onProgress?.(Math.round(pct * 0.65)),
  });

  let pass1: { text: string; words: OcrWordBox[] };
  try {
    pass1 = await benEngSession.recognizeDetailed(input);
  } finally {
    await benEngSession.terminate();
  }

  const engSession = await createOcrSession({
    langs: ["eng"],
    preserveSpaces: true,
    dpi: "300",
    onProgress: (pct) => onProgress?.(65 + Math.round(pct * 0.35)),
  });

  let pass2: { text: string; words: OcrWordBox[] };
  try {
    pass2 = await engSession.recognizeDetailed(input);
  } finally {
    await engSession.terminate();
  }

  if (pass1.words.length > 0) {
    const spatial = extractReceiptFromWordBoxes(pass1.words, pass2.words, width);
    if (spatial) return spatial;
  }

  return parseBkashReceiptText(pass1.text);
}
