/**
 * Gemini implementation of the provider-neutral LLMProvider (packages/shared).
 * All retry/backoff/timeout/circuit-breaking is inherited from the base
 * class — this file's only job is the actual API call and classifying
 * Gemini's specific error shapes into LLMTransientError / LLMPermanentError,
 * exactly the way each ASR provider classifies its own HTTP responses.
 */
import { LLMProvider, LLMErrorCode, LLMPermanentError, LLMTransientError } from "@gooqi/shared";
import type { LLMGenerateOptions, LLMGenerateResult } from "@gooqi/shared";
import { getGemini, toGeminiSchema, NOTE_MODEL } from "./gemini.js";

export class GeminiLLMProvider extends LLMProvider {
  getName(): string {
    return "Gemini";
  }

  protected async doGenerate(opts: LLMGenerateOptions): Promise<LLMGenerateResult> {
    const { system, tool, prompt } = opts;

    let response: Awaited<ReturnType<ReturnType<typeof getGemini>["models"]["generateContent"]>>;
    try {
      response = await getGemini().models.generateContent({
        model: NOTE_MODEL,
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        config: {
          systemInstruction: system,
          maxOutputTokens: 4096,
          thinkingConfig: { thinkingBudget: 0 },
          tools: [
            {
              functionDeclarations: [
                {
                  name: tool.name,
                  description: tool.description,
                  parameters: toGeminiSchema(tool.input_schema) as never,
                },
              ],
            },
          ],
          toolConfig: {
            functionCallingConfig: {
              mode: "ANY" as never,
              allowedFunctionNames: [tool.name],
            },
          },
        },
      });
    } catch (err) {
      throw this.classifyError(err);
    }

    const finishReason = response.candidates?.[0]?.finishReason;
    const truncated = finishReason === "MAX_TOKENS";
    const calls = response.functionCalls ?? [];
    const args = calls.length > 0 ? (calls[0]!.args ?? null) : null;

    return { args, truncated };
  }

  /** Classify a raw @google/genai SDK error the same way each ASR provider classifies its HTTP response. */
  private classifyError(err: unknown): LLMTransientError | LLMPermanentError {
    const anyErr = err as { status?: number; code?: number; message?: string } | undefined;
    const status = anyErr?.status ?? anyErr?.code;
    const message = String(anyErr?.message ?? err ?? "");

    if (status === 401 || status === 403) {
      return new LLMPermanentError(message || "Gemini auth failure", LLMErrorCode.AUTH_FAILURE, this.getName());
    }
    if (
      (status === 400 || status === 413) &&
      /context|token count|too long|exceeds the maximum|max.*token/i.test(message)
    ) {
      return new LLMPermanentError(message, LLMErrorCode.CONTEXT_LENGTH_EXCEEDED, this.getName());
    }
    if (status === 400 || status === 422) {
      return new LLMPermanentError(message || "Malformed Gemini request", LLMErrorCode.INVALID_REQUEST, this.getName());
    }
    if (status === 429) {
      return new LLMTransientError(message || "Gemini rate limited", LLMErrorCode.RATE_LIMIT, this.getName());
    }
    if (typeof status === "number" && status >= 500) {
      return new LLMTransientError(message || `Gemini upstream ${status}`, LLMErrorCode.SERVER_ERROR, this.getName());
    }
    // Network errors (fetch failure, DNS, etc.) surface with no HTTP status at all.
    if (status === undefined) {
      return new LLMTransientError(message || "Gemini network error", LLMErrorCode.NETWORK, this.getName());
    }
    return new LLMTransientError(message || "Unknown Gemini error", LLMErrorCode.UNKNOWN, this.getName());
  }
}

/** Process-wide singleton — one circuit breaker shared across all callers, matching the ASR providers' pattern of one instance per process. */
export const geminiProvider = new GeminiLLMProvider();
