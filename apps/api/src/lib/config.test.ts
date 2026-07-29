import { describe, expect, it } from "vitest";
import { envSchema, missingProviderKeys } from "./config.js";

const BASE_ENV = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-key",
  GEMINI_API_KEY: "gemini-key",
};

describe("envSchema", () => {
  it("accepts the minimal valid env and applies defaults", () => {
    const parsed = envSchema.safeParse(BASE_ENV);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.ASR_PROVIDER).toBe("mock");
    expect(parsed.data.WEB_ORIGIN).toBe("http://localhost:3000");
    expect(parsed.data.API_PORT).toBe(4000);
  });

  it("rejects a missing SUPABASE_URL", () => {
    const { SUPABASE_URL, ...rest } = BASE_ENV;
    void SUPABASE_URL;
    const parsed = envSchema.safeParse(rest);
    expect(parsed.success).toBe(false);
  });

  it("rejects a non-URL SUPABASE_URL", () => {
    const parsed = envSchema.safeParse({ ...BASE_ENV, SUPABASE_URL: "not-a-url" });
    expect(parsed.success).toBe(false);
  });

  it("rejects a missing GEMINI_API_KEY — note generation always needs it regardless of ASR_PROVIDER", () => {
    const { GEMINI_API_KEY, ...rest } = BASE_ENV;
    void GEMINI_API_KEY;
    const parsed = envSchema.safeParse(rest);
    expect(parsed.success).toBe(false);
  });

  it("rejects an unknown ASR_PROVIDER value", () => {
    const parsed = envSchema.safeParse({ ...BASE_ENV, ASR_PROVIDER: "chatgpt" });
    expect(parsed.success).toBe(false);
  });
});

describe("missingProviderKeys", () => {
  it("requires nothing extra for the mock provider", () => {
    const parsed = envSchema.parse(BASE_ENV);
    expect(missingProviderKeys(parsed)).toEqual([]);
  });

  it("flags the missing key when a real provider is selected without its credentials", () => {
    const parsed = envSchema.parse({ ...BASE_ENV, ASR_PROVIDER: "deepgram" });
    expect(missingProviderKeys(parsed)).toEqual(["DEEPGRAM_API_KEY"]);
  });

  it("is satisfied once the provider-specific key is present", () => {
    const parsed = envSchema.parse({ ...BASE_ENV, ASR_PROVIDER: "deepgram", DEEPGRAM_API_KEY: "dg-key" });
    expect(missingProviderKeys(parsed)).toEqual([]);
  });

  it("flags BOTH required keys for a provider that needs a pair", () => {
    const parsed = envSchema.parse({ ...BASE_ENV, ASR_PROVIDER: "goqii_vertex" });
    expect(missingProviderKeys(parsed)).toEqual(["GOQII_VERTEX_CLIENT_ID", "GOQII_VERTEX_CLIENT_SECRET"]);
  });
});
