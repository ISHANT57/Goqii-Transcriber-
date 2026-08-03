/**
 * Unit tests for processRetryExtraction — the retry path for a note whose
 * prescriptions and/or vitals extraction failed (typically a transient LLM
 * rate limit) without failing note generation overall. Written without a
 * live Gemini call (mocked), unlike the manual verification done for the
 * underlying extraction prompts themselves — this only covers the new
 * branching/gating logic: which failure gets retried, what happens when the
 * preserved note text has nothing to retry from, and that failure_reason is
 * updated to reflect only what's still actually failing afterward.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FakeSupabase } from "../routes/testUtils/fakeSupabase.js";

vi.mock("./supabase.js", async () => {
  const { createFakeSupabase } = await import("../routes/testUtils/fakeSupabase.js");
  return { supabase: createFakeSupabase() };
});

vi.mock("./storageProvider.js", () => ({
  audioStorage: {
    upload: vi.fn(),
    uploadStream: vi.fn(),
    download: vi.fn(),
    remove: vi.fn(),
    getSignedUrl: vi.fn(),
  },
}));

vi.mock("./geminiProvider.js", () => ({
  geminiProvider: { generateStructured: vi.fn() },
}));

const { processRetryExtraction } = await import("./processor.js");
const supabase = (await import("./supabase.js")).supabase as unknown as FakeSupabase;
const { geminiProvider } = await import("./geminiProvider.js");

beforeEach(() => {
  supabase.reset();
  vi.clearAllMocks();
});

describe("processRetryExtraction", () => {
  it("throws without touching anything when the session names no known partial failure", async () => {
    supabase.queue("sessions", {
      data: { patient_id: "patient-1", doctor_id: "doctor-1", failure_reason: null },
      error: null,
    });

    await expect(processRetryExtraction("session-1")).rejects.toThrow(/nothing retryable/);
  });

  it("re-flags (doesn't silently swallow) when the note has no preserved Prescriptions line", async () => {
    supabase.queue("sessions", {
      data: { patient_id: "patient-1", doctor_id: "doctor-1", failure_reason: "prescriptions_extraction_failed: 429 quota" },
      error: null,
    });
    // No "Prescriptions: ..." line in the stored plan text.
    supabase.queue("clinical_notes", { data: { id: "note-1", plan: "Treatment Plan: rest and fluids.", objective: null }, error: null });
    supabase.queue("sessions", { data: null, error: null }); // failure_reason re-written

    await expect(processRetryExtraction("session-1")).rejects.toThrow(/no prescriptions text preserved/);
    expect(geminiProvider.generateStructured).not.toHaveBeenCalled();
  });

  it("extracts and persists prescriptions from the preserved plan text, clearing failure_reason on success", async () => {
    supabase.queue("sessions", {
      data: { patient_id: "patient-1", doctor_id: "doctor-1", failure_reason: "prescriptions_extraction_failed: 429 quota" },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: { id: "note-1", plan: "Treatment Plan: rest.\nPrescriptions: Paracetamol 500 mg", objective: null },
      error: null,
    });
    vi.mocked(geminiProvider.generateStructured).mockResolvedValueOnce({
      args: {
        prescriptions: [
          { drug_name: "Paracetamol", dosage: "500 mg", frequency: null, route: null, duration: null, instructions: null, quantity: null },
        ],
      },
      truncated: false,
    });
    supabase.queue("prescriptions", { data: null, error: null });
    supabase.queue("sessions", { data: null, error: null }); // failure_reason -> null

    await expect(processRetryExtraction("session-1")).resolves.toBeUndefined();
    expect(geminiProvider.generateStructured).toHaveBeenCalledTimes(1);
  });

  it("retries only vitals when only vitals failed, leaving prescriptions untouched", async () => {
    supabase.queue("sessions", {
      data: { patient_id: "patient-1", doctor_id: "doctor-1", failure_reason: "vitals_extraction_failed: 429 quota" },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: { id: "note-1", plan: "Treatment Plan: rest.", objective: "Vital Signs: BP 120/80, HR 76" },
      error: null,
    });
    vi.mocked(geminiProvider.generateStructured).mockResolvedValueOnce({
      args: { blood_pressure: "120/80", heart_rate_bpm: 76, body_temp_f: null, spo2_percent: null, weight_kg: null },
      truncated: false,
    });
    supabase.queue("vitals", { data: null, error: null });
    supabase.queue("sessions", { data: null, error: null });

    await expect(processRetryExtraction("session-1")).resolves.toBeUndefined();
    expect(geminiProvider.generateStructured).toHaveBeenCalledTimes(1);
  });

  it("keeps the still-failing reason and drops the now-fixed one when only one of two retries succeeds", async () => {
    supabase.queue("sessions", {
      data: {
        patient_id: "patient-1",
        doctor_id: "doctor-1",
        failure_reason: "prescriptions_extraction_failed: 429; vitals_extraction_failed: 429",
      },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: {
        id: "note-1",
        plan: "Treatment Plan: rest.\nPrescriptions: Paracetamol 500 mg",
        objective: "Vital Signs: BP 120/80",
      },
      error: null,
    });
    // Prescriptions retry succeeds.
    vi.mocked(geminiProvider.generateStructured).mockResolvedValueOnce({
      args: {
        prescriptions: [
          { drug_name: "Paracetamol", dosage: "500 mg", frequency: null, route: null, duration: null, instructions: null, quantity: null },
        ],
      },
      truncated: false,
    });
    supabase.queue("prescriptions", { data: null, error: null });
    // Vitals retry fails again (still rate-limited).
    vi.mocked(geminiProvider.generateStructured).mockRejectedValueOnce(new Error("429 quota exceeded"));
    supabase.queue("sessions", { data: null, error: null }); // failure_reason rewritten

    const err: Error = await processRetryExtraction("session-1").catch((e) => e);
    expect(err.message).toMatch(/vitals_extraction_failed/);
    // The now-fixed prescriptions reason must NOT reappear in what's thrown/rewritten.
    expect(err.message).not.toMatch(/prescriptions_extraction_failed/);
  });
});
