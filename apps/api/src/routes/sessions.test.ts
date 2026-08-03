/**
 * Integration tests for the highest-consequence session lifecycle endpoints:
 * consent-gated creation, finalise-audio, retry, signoff, and the abandon
 * transition guard. Runs the real Express router + real error middleware +
 * real validation/state-machine logic over HTTP (supertest) — only the DB
 * (Supabase), object storage, and job queue are test doubles. See
 * testUtils/fakeSupabase.ts for why the DB double is queue-based rather than
 * a real filtering engine.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";
import { errorMiddleware } from "../middleware/error.js";
import type { FakeSupabase } from "./testUtils/fakeSupabase.js";

const TEST_DOCTOR_ID = vi.hoisted(() => "doctor-test-1");

vi.mock("../lib/supabase.js", async () => {
  const { createFakeSupabase } = await import("./testUtils/fakeSupabase.js");
  return { supabase: createFakeSupabase(), AUDIO_BUCKET: "session-audio" };
});

vi.mock("../lib/storageProvider.js", () => ({
  audioStorage: {
    upload: vi.fn().mockResolvedValue(undefined),
    uploadStream: vi.fn().mockResolvedValue(undefined),
    download: vi.fn(),
    remove: vi.fn().mockResolvedValue(undefined),
    getSignedUrl: vi.fn(),
  },
}));

vi.mock("../lib/deletion.js", () => ({
  deleteSessionCascade: vi.fn().mockResolvedValue(undefined),
  eraseSessionAudio: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./analytics.js", () => ({
  invalidateAnalyticsCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/queue.js", () => ({
  enqueueTranscription: vi.fn().mockResolvedValue(undefined),
  enqueueSummary: vi.fn().mockResolvedValue(undefined),
  enqueueNoteGeneration: vi.fn().mockResolvedValue(undefined),
  enqueueRetryExtraction: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.doctorId = TEST_DOCTOR_ID;
    req.userEmail = "doctor@test.com";
    next();
  },
  ensureDoctor: vi.fn().mockResolvedValue(undefined),
}));

// Imported AFTER the mocks above (vi.mock calls are hoisted by vitest, so
// this binds to the mocked modules regardless of declaration order).
const { sessionsRouter } = await import("./sessions.js");
// Statically typed as the real SupabaseClient by ../lib/supabase.js's own
// declared export — cast to what vi.mock actually substitutes at runtime.
const supabase = (await import("../lib/supabase.js")).supabase as unknown as FakeSupabase;
const { audioStorage } = await import("../lib/storageProvider.js");
const { enqueueTranscription, enqueueNoteGeneration, enqueueRetryExtraction } = await import("../lib/queue.js");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api", sessionsRouter);
  app.use(errorMiddleware);
  return app;
}

const app = buildApp();

beforeEach(() => {
  supabase.reset();
  vi.clearAllMocks();
});

describe("POST /api/sessions — consent gate", () => {
  it("rejects session creation when consent.agreed is not literally true", async () => {
    const res = await request(app)
      .post("/api/sessions")
      .send({ patient: { name: "Test Patient" }, consent: { agreed: false } });

    expect(res.status).toBe(400);
    // Never reaches the DB — validateBody rejects before the handler runs.
  });

  it("rejects a missing patient name", async () => {
    const res = await request(app)
      .post("/api/sessions")
      .send({ patient: { name: "" }, consent: { agreed: true } });

    expect(res.status).toBe(400);
  });

  it("creates a patient + session once consent is agreed", async () => {
    supabase.queue("patients", { data: [], error: null }); // no existing patient match
    supabase.queue("patients", {
      data: { id: "patient-1", doctor_id: TEST_DOCTOR_ID, name: "Test Patient", phone: null },
      error: null,
    });
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("consent_log", { data: null, error: null });

    const res = await request(app)
      .post("/api/sessions")
      .send({ patient: { name: "Test Patient" }, consent: { agreed: true, language: "en" } });

    expect(res.status).toBe(201);
    expect(res.body.session.id).toBe("session-1");
    expect(res.body.patient.id).toBe("patient-1");
  });
});

describe("POST /api/sessions/:id/finalise-audio", () => {
  it("409s when there are no uploaded chunks", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("audio_chunks", { data: [], error: null });

    const res = await request(app).post("/api/sessions/session-1/finalise-audio").send({});

    expect(res.status).toBe(409);
    expect(res.body.missingIndices).toEqual([0]);
  });

  it("409s when chunks are missing in the middle (not contiguous)", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("audio_chunks", {
      data: [
        { chunk_index: 0, storage_path: "sessions/session-1/chunks/0.webm" },
        { chunk_index: 2, storage_path: "sessions/session-1/chunks/2.webm" },
      ],
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/finalise-audio").send({});

    expect(res.status).toBe(409);
    expect(res.body.missingIndices).toEqual([1]);
  });

  it("assembles + enqueues transcription on a contiguous chunk set", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("audio_chunks", {
      data: [{ chunk_index: 0, storage_path: "sessions/session-1/chunks/0.webm" }],
      error: null,
    });
    supabase.queue("sessions", { data: null, error: null }); // status -> audio_uploaded

    const res = await request(app)
      .post("/api/sessions/session-1/finalise-audio")
      .send({ audio_duration_ms: 5000 });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("audio_uploaded");
    expect(audioStorage.uploadStream).toHaveBeenCalledTimes(1);
    expect(enqueueTranscription).toHaveBeenCalledWith("session-1");
  });

  it("marks the session transcription_failed (not a 500) when the queue is unreachable", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("audio_chunks", {
      data: [{ chunk_index: 0, storage_path: "sessions/session-1/chunks/0.webm" }],
      error: null,
    });
    supabase.queue("sessions", { data: null, error: null }); // status -> audio_uploaded
    supabase.queue("sessions", { data: null, error: null }); // status -> transcription_failed (catch branch)
    vi.mocked(enqueueTranscription).mockRejectedValueOnce(new Error("queue down"));

    const res = await request(app).post("/api/sessions/session-1/finalise-audio").send({});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("transcription_failed");
    expect(res.body.warning).toBeTruthy();
  });

  it("404s when the session belongs to a different doctor", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: "someone-else", status: "recording" },
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/finalise-audio").send({});

    expect(res.status).toBe(404);
  });
});

describe("POST /api/sessions/:id/retry", () => {
  it("re-enqueues transcription from transcription_failed", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "transcription_failed" },
      error: null,
    });
    supabase.queue("sessions", { data: null, error: null }); // status -> audio_uploaded

    const res = await request(app).post("/api/sessions/session-1/retry").send({});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("audio_uploaded");
    expect(enqueueTranscription).toHaveBeenCalledWith("session-1");
  });

  it("re-enqueues note generation from note_failed using the latest transcript", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "note_failed" },
      error: null,
    });
    supabase.queue("transcripts", { data: { id: "transcript-1" }, error: null });
    supabase.queue("sessions", { data: null, error: null }); // status -> generating_note

    const res = await request(app).post("/api/sessions/session-1/retry").send({});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("generating_note");
    expect(enqueueNoteGeneration).toHaveBeenCalledWith("session-1", "transcript-1");
  });

  it("409s a retry on a non-retryable status instead of silently no-op'ing", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "final" },
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/retry").send({});

    expect(res.status).toBe(409);
  });

  it("re-enqueues extraction for a draft session with a failed prescriptions sub-step", async () => {
    supabase.queue("sessions", {
      data: {
        id: "session-1",
        doctor_id: TEST_DOCTOR_ID,
        status: "draft",
        failure_reason: "prescriptions_extraction_failed: 429 quota exceeded",
      },
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/retry").send({});

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("draft");
    expect(enqueueRetryExtraction).toHaveBeenCalledWith("session-1");
  });

  it("409s a draft session with no failure_reason (nothing to retry)", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "draft", failure_reason: null },
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/retry").send({});

    expect(res.status).toBe(409);
    expect(enqueueRetryExtraction).not.toHaveBeenCalled();
  });
});

describe("PATCH /api/sessions/:id — abandon transition guard", () => {
  it("allows abandoning an in-progress recording", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    supabase.queue("sessions", {
      data: [{ id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "abandoned" }],
      error: null,
      count: 1,
    });

    const res = await request(app).patch("/api/sessions/session-1").send({ status: "abandoned" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("abandoned");
  });

  it("refuses to abandon an already-signed (final) session — the case this guard exists for", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "final" },
      error: null,
    });

    const res = await request(app).patch("/api/sessions/session-1").send({ status: "abandoned" });

    expect(res.status).toBe(409);
  });

  it("409s on a concurrent status change (optimistic-lock race)", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "recording" },
      error: null,
    });
    // Someone else changed the row between the read and the write — the
    // conditional update matches zero rows.
    supabase.queue("sessions", { data: null, error: null, count: 0 });

    const res = await request(app).patch("/api/sessions/session-1").send({ status: "abandoned" });

    expect(res.status).toBe(409);
  });
});

/** verifyReauth requires a JWT-*shaped* token with a recent `iat` — it never
 * verifies the signature (Supabase's getUser() call does that), so a
 * well-formed-but-unsigned token is enough to exercise the success path. */
function fakeReauthToken(): string {
  const header = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ iat: Math.floor(Date.now() / 1000) })).toString("base64url");
  return `${header}.${payload}.sig`;
}

describe("POST /api/sessions/:id/signoff", () => {
  it("requires a fresh re-authentication token", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "draft" },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: { id: "note-1", chief_complaint: "Fever", primary_diagnosis: "Viral fever", no_medication: true },
      error: null,
    });

    const res = await request(app).post("/api/sessions/session-1/signoff").send({});

    expect(res.status).toBe(401);
  });

  it("signs off once re-auth and required note fields are present", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "draft" },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: { id: "note-1", chief_complaint: "Fever", primary_diagnosis: "Viral fever", no_medication: true },
      error: null,
    });
    vi.mocked(supabase.auth.getUser).mockResolvedValueOnce({
      data: { user: { id: TEST_DOCTOR_ID } },
      error: null,
    } as never);
    supabase.queue("clinical_notes", {
      data: { id: "note-1", chief_complaint: "Fever", primary_diagnosis: "Viral fever", no_medication: true },
      error: null,
    });
    supabase.queue("prescriptions", { data: [], error: null });
    supabase.queue("sessions", { data: null, error: null }); // status -> final

    const res = await request(app)
      .post("/api/sessions/session-1/signoff")
      .send({ reauth_access_token: fakeReauthToken(), reauth_method: "password" });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("final");
  });

  it("400s sign-off when the note is missing a required field (no prescriptions, no_medication not set)", async () => {
    supabase.queue("sessions", {
      data: { id: "session-1", doctor_id: TEST_DOCTOR_ID, status: "draft" },
      error: null,
    });
    supabase.queue("clinical_notes", {
      data: { id: "note-1", chief_complaint: "Fever", primary_diagnosis: "Viral fever", no_medication: false },
      error: null,
    });
    vi.mocked(supabase.auth.getUser).mockResolvedValueOnce({
      data: { user: { id: TEST_DOCTOR_ID } },
      error: null,
    } as never);
    supabase.queue("clinical_notes", {
      data: { id: "note-1", chief_complaint: "Fever", primary_diagnosis: "Viral fever", no_medication: false },
      error: null,
    });
    supabase.queue("prescriptions", { data: [], error: null });

    const res = await request(app)
      .post("/api/sessions/session-1/signoff")
      .send({ reauth_access_token: fakeReauthToken() });

    expect(res.status).toBe(400);
  });
});
