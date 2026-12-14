import { parseBkashReceiptText, type ReceiptDraft } from "@/lib/receipt-ocr";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export type OcrInput = File | Blob | HTMLCanvasElement;

export type OcrSession = {
  recognize: (input: OcrInput) => Promise<string>;
  terminate: () => Promise<void>;
};

/** Create a reusable browser-only Tesseract.js worker session. */
export async function createOcrSession(options?: {
  langs?: string[];
  preserveSpaces?: boolean;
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

  if (options?.preserveSpaces) {
    await worker.setParameters({ preserve_interword_spaces: "1" });
  }

  return {
    recognize: async (input: OcrInput) => {
      const result = await worker.recognize(input);
      return result.data.text ?? "";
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

/** Read a bKash receipt photo/screenshot on-device with Tesseract.js (English + Bengali). */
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

  const text = await recognizeImageText(file, {
    langs: ["eng", "ben"],
    ...(onProgress ? { onProgress } : {}),
  });

  return parseBkashReceiptText(text);
}
