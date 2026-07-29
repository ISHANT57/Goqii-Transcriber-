/**
 * Google Gemini client + JSON-Schema translation (low-level helpers).
 * The actual generation call, retry/backoff/timeout/circuit-breaking live in
 * geminiProvider.ts (GeminiLLMProvider), which is the LLMProvider
 * implementation processor.ts actually calls — this file only holds the
 * pieces specific to talking to the Gemini SDK.
 */
import { GoogleGenAI } from "@google/genai";

export const NOTE_MODEL = "gemini-2.5-flash";

let client: GoogleGenAI | null = null;

export function getGemini(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

/** Translate an Anthropic/JSON-Schema node into a Gemini-compatible Schema. */
export function toGeminiSchema(node: unknown): Record<string, unknown> {
  if (!node || typeof node !== "object") return node as Record<string, unknown>;
  const n = node as Record<string, unknown>;
  const out: Record<string, unknown> = {};

  let type = n.type as string | string[] | undefined;
  let nullable = false;
  if (Array.isArray(type)) {
    nullable = type.includes("null");
    type = type.find((t) => t !== "null");
  }
  if (typeof type === "string") out.type = type.toUpperCase();
  if (nullable) out.nullable = true;
  if (typeof n.description === "string") out.description = n.description;
  if (Array.isArray(n.enum)) out.enum = n.enum;
  if (Array.isArray(n.required)) out.required = n.required;

  if (n.properties && typeof n.properties === "object") {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(n.properties as Record<string, unknown>)) {
      props[k] = toGeminiSchema(v);
    }
    out.properties = props;
  }
  if (n.items) out.items = toGeminiSchema(n.items);

  return out;
}

