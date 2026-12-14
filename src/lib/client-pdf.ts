import { createOcrSession, type OcrSession } from "@/lib/client-ocr";
import {
  parseStatementPdfLines,
  parseStatementText,
  type PdfTextItem,
  type PdfTextLine,
  type StatementRow,
} from "@/lib/statement";

const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const LINE_Y_TOLERANCE = 3;

type RawPdfTextItem = {
  str: string;
  transform: number[];
};

function isPdfTextItem(candidate: unknown): candidate is RawPdfTextItem {
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    "str" in candidate &&
    typeof (candidate as { str: unknown }).str === "string" &&
    "transform" in candidate &&
    Array.isArray((candidate as { transform: unknown }).transform)
  );
}

function groupPdfItemsIntoLines(rawItems: unknown[]): PdfTextLine[] {
  const positioned: Array<{ str: string; x: number; y: number }> = [];
  for (const item of rawItems) {
    if (!isPdfTextItem(item)) continue;
    const text = item.str.trim();
    if (!text) continue;
    const x = Number(item.transform[4] ?? 0);
    const y = Number(item.transform[5] ?? 0);
    positioned.push({ str: text, x, y });
  }

  positioned.sort((a, b) => b.y - a.y || a.x - b.x);

  const buckets: Array<{ y: number; items: PdfTextItem[] }> = [];
  for (const item of positioned) {
    const existing = buckets.find((bucket) => Math.abs(bucket.y - item.y) <= LINE_Y_TOLERANCE);
    if (existing) {
      existing.items.push({ str: item.str, x: item.x });
    } else {
      buckets.push({ y: item.y, items: [{ str: item.str, x: item.x }] });
    }
  }

  return buckets.map((bucket) => {
    bucket.items.sort((a, b) => a.x - b.x);
    return {
      text: bucket.items.map((item) => item.str).join(" "),
      items: bucket.items,
    };
  });
}

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  const workerModule = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerModule.default;
  return pdfjs;
}

/** Extract bKash statement rows from a PDF client-side, falling back to OCR if scanned. */
export async function extractStatementRowsFromPdf(
  file: File,
  getOcrSession: () => Promise<OcrSession>,
  onStatus?: (message: string) => void,
): Promise<StatementRow[]> {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const doc = await loadingTask.promise;

  try {
    const allLines: PdfTextLine[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      onStatus?.(`Reading PDF page ${pageNumber} of ${doc.numPages}…`);
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      allLines.push(...groupPdfItemsIntoLines(content.items));
    }

    const parsed = parseStatementPdfLines(allLines);
    if (parsed.length > 0) return parsed;

    // Fallback for image-only / scanned PDFs: render each page to canvas and OCR it.
    const ocrRows: StatementRow[] = [];
    const session = await getOcrSession();
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      onStatus?.(`Scanning PDF page ${pageNumber} of ${doc.numPages}…`);
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const text = await session.recognize(canvas);
      ocrRows.push(...parseStatementText(text));
    }
    return ocrRows;
  } finally {
    await loadingTask.destroy();
  }
}

/** Read one or more bKash statement files (PDF or screenshots) 100% client-side. */
export async function readStatementFiles(
  files: File[],
  onStatus?: (message: string) => void,
): Promise<StatementRow[]> {
  const rows: StatementRow[] = [];
  const ocrHolder: { promise: Promise<OcrSession> | null } = { promise: null };

  const getOcrSession = () => {
    if (!ocrHolder.promise) {
      ocrHolder.promise = createOcrSession({
        langs: ["eng"],
        preserveSpaces: true,
        onProgress: (pct) => onStatus?.(`Reading image text… ${pct}%`),
      });
    }
    return ocrHolder.promise;
  };

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i]!;
      if (file.size < 1 || file.size > MAX_FILE_BYTES) {
        throw new Error(`"${file.name}" is larger than 10 MB.`);
      }
      const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
      const isImage = ALLOWED_IMAGE_TYPES.has(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name);

      if (!isPdf && !isImage) {
        throw new Error("Use a JPG, PNG, WebP screenshot or a PDF statement.");
      }

      if (isPdf) {
        const pdfRows = await extractStatementRowsFromPdf(file, getOcrSession, onStatus);
        rows.push(...pdfRows);
      } else {
        onStatus?.(
          files.length > 1
            ? `Reading screenshot ${i + 1} of ${files.length}…`
            : "Reading statement screenshot…",
        );
        const session = await getOcrSession();
        const text = await session.recognize(file);
        rows.push(...parseStatementText(text));
      }
    }
  } finally {
    if (ocrHolder.promise) {
      const session = await ocrHolder.promise.catch(() => null);
      await session?.terminate();
    }
  }

  return rows;
}
