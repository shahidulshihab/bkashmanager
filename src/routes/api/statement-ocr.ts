import { Output, streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";

import { createLovableAiGatewayRunIdFetch, getLovableAiGatewayRunId } from "@/lib/ai/run-id.server";

const rowSchema = z.object({
  transactionTime: z.string().max(80).nullable(),
  typeText: z.string().max(80),
  details: z.string().max(400).nullable(),
  trxId: z.string().max(80).nullable(),
  out: z.number().nullable(),
  in: z.number().nullable(),
  fee: z.number().nullable(),
  balance: z.number().nullable(),
});
const statementSchema = z.object({ rows: z.array(rowSchema).max(300) });

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export const Route = createFileRoute("/api/statement-ocr")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authorization = request.headers.get("authorization");
        const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
        const supabaseUrl = process.env["SUPABASE_URL"];
        const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!token || !supabaseUrl || !publishableKey) {
          return Response.json({ error: "Please sign in before reading a statement." }, { status: 401 });
        }
        const userClient = createClient(supabaseUrl, publishableKey, {
          global: {
            headers: { Authorization: `Bearer ${token}` },
            fetch: (input, init) => {
              const headers = new Headers(init?.headers);
              headers.set("apikey", publishableKey);
              return fetch(input, { ...init, headers });
            },
          },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { data: claims, error: authError } = await userClient.auth.getClaims(token);
        if (authError || !claims?.claims?.sub) {
          return Response.json({ error: "Your sign-in has expired. Please sign in again." }, { status: 401 });
        }

        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return Response.json({ error: "Choose a statement to continue." }, { status: 400 });
        }
        const file = form.get("image");
        if (!(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024) {
          return Response.json({ error: "Choose an image smaller than 10 MB." }, { status: 400 });
        }
        if (!new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]).has(file.type)) {
          return Response.json({ error: "Use a JPG, PNG, WebP screenshot or a PDF statement." }, { status: 400 });
        }
        const apiKey = process.env["LOVABLE_API_KEY"];
        if (!apiKey) return Response.json({ error: "Lovable AI is not configured for receipt reading." }, { status: 401 });

        const runIdFetch = createLovableAiGatewayRunIdFetch(getLovableAiGatewayRunId(request));
        const openai = createOpenAI({
          baseURL: "https://ai.gateway.lovable.dev/v1",
          apiKey,
          headers: { "Lovable-API-Key": apiKey, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
          fetch: runIdFetch.fetch,
        });
        const bytes = new Uint8Array(await file.arrayBuffer());
        const dataUrl = `data:${file.type};base64,${toBase64(bytes)}`;

        try {
          const result = streamText({
            model: openai.responses("openai/gpt-6-astra"),
            instructions:
              "Read a bKash account statement (table with Date & Time, Transaction Type, Transaction Details, Out, In, Charge/Fee, Balance). Return every visible row in order. Dates are day-month-year like 02-Jun-26 12:29:43 AM in Bangladesh time; output transactionTime as ISO 8601 with +06:00 offset (convert 12-hour time carefully: 12:xx AM is 00:xx, 12:xx PM is 12:xx). typeText is the Transaction Type exactly. details is the full Transaction Details text. trxId is the value after TRX ID. out/in/fee/balance are plain numbers without commas; null when the cell is empty. Do not guess values that are not visible.",
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: "Extract all statement rows." },
                  file.type === "application/pdf"
                    ? { type: "file", data: bytes, mediaType: "application/pdf", filename: file.name || "statement.pdf" }
                    : { type: "image", image: new URL(dataUrl) },
                ],
              },
            ],
            output: Output.object({ schema: statementSchema }),
            providerOptions: {
              openai: {
                forceReasoning: true,
                reasoningEffort: "low",
                reasoningSummary: "auto",
                store: false,
                include: ["reasoning.encrypted_content"],
              },
            },
          });
          const extracted = await result.output;
          if (!extracted) return Response.json({ error: "No clear transaction details were found. Enter them manually." }, { status: 422 });
          return Response.json({ rows: extracted.rows });
        } catch (error) {
          const candidate = error as { statusCode?: number; status?: number; message?: string };
          const status = candidate.statusCode ?? candidate.status ?? 500;
          const safeStatus = [401, 402, 429].includes(status) ? status : 422;
          console.error(error);
          const safeMessage = status === 400 ? "This file could not be read. Try a clear screenshot or a different PDF." : "Statement reading failed. Please try again.";
          return Response.json({ error: safeMessage }, { status: safeStatus });
        }
      },
    },
  },
});