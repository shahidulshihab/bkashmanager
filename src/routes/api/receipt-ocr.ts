import { Output, streamText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createFileRoute } from "@tanstack/react-router";

import { createLovableAiGatewayRunIdFetch, getLovableAiGatewayRunId } from "@/lib/ai/run-id.server";

const receiptSchema = z.object({
  type: z.enum(["received", "send_money", "cash_out", "payment", "mobile_recharge", "bill_payment"]).nullable(),
  amount: z.number().nonnegative().nullable(),
  fee: z.number().nonnegative().nullable(),
  bkashBalance: z.number().nonnegative().nullable(),
  trxId: z.string().max(80).nullable(),
  rawPhoneNumber: z.string().max(40).nullable(),
  senderPhone: z.string().max(40).nullable(),
  recipientPhone: z.string().max(40).nullable(),
  transactionTime: z.string().max(80).nullable(),
  reference: z.string().max(240).nullable(),
  rawText: z.string().max(5000).nullable(),
});

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

export const Route = createFileRoute("/api/receipt-ocr")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authorization = request.headers.get("authorization");
        const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
        const supabaseUrl = process.env["SUPABASE_URL"];
        const publishableKey = process.env["SUPABASE_PUBLISHABLE_KEY"];
        if (!token || !supabaseUrl || !publishableKey) {
          return Response.json({ error: "Please sign in before reading a receipt." }, { status: 401 });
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
          return Response.json({ error: "Choose a receipt image to continue." }, { status: 400 });
        }
        const file = form.get("image");
        if (!(file instanceof File) || file.size < 1 || file.size > 10 * 1024 * 1024) {
          return Response.json({ error: "Choose an image smaller than 10 MB." }, { status: 400 });
        }
        if (!new Set(["image/jpeg", "image/png", "image/webp"]).has(file.type)) {
          return Response.json({ error: "Use a JPG, PNG, or WebP receipt image." }, { status: 400 });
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
        const dataUrl = `data:${file.type};base64,${toBase64(new Uint8Array(await file.arrayBuffer()))}`;

        try {
          const result = streamText({
            model: openai.responses("openai/gpt-6-astra"),
            instructions:
              "Read a bKash transaction confirmation screenshot. It may use Bengali or English. Extract only clearly visible data. Do not guess missing values. The screenshot is a Send Money screen when it says সেন্ড মানি. For that screen, the recipient shown near the top is the counterparty (rawPhoneNumber), and the masked প্রেরক field is senderPhone. Read সর্বমোট as the transaction amount. Mobile Recharge / মোবাইল রিচার্জ is mobile_recharge; Pay Bill / পে বিল is bill_payment. Read the new balance (ব্যালেন্স / Balance / New Balance) into bkashBalance when shown. Preserve the date and time text as shown in rawText. Convert a date to ISO transactionTime only when the date and time are clear; Bangladesh receipt dates are day/month/year. All fields must be present in the requested schema; return null when a field is absent or ambiguous.",
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: "Extract the bKash receipt fields for user review. Do not treat the receipt as saved until confirmed." },
                  { type: "image", image: new URL(dataUrl) },
                ],
              },
            ],
            output: Output.object({ schema: receiptSchema }),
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
          return Response.json({ fields: extracted });
        } catch (error) {
          const candidate = error as { statusCode?: number; status?: number; message?: string };
          const status = candidate.statusCode ?? candidate.status ?? 500;
          const safeStatus = [400, 401, 402, 403, 404, 429].includes(status) || status >= 500 ? status : 500;
          const safeMessage = typeof candidate.message === "string" ? candidate.message : "Receipt reading failed. Please enter the details manually.";
          return Response.json({ error: safeMessage }, { status: safeStatus });
        }
      },
    },
  },
});