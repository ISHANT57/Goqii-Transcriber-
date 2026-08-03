/**
 * Integration tests for the new vitals endpoints on /api/patients — real
 * vitals now live in the database (see migration 0021) instead of the web
 * app's old localStorage-only mock. Mock setup mirrors sessions.test.ts:
 * importing patients.ts transitively imports sessions.ts (for
 * getLatestNotesBySession), which needs the same module mocks regardless of
 * which routes this file actually exercises.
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
  deletePatientCascade: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./analytics.js", () => ({
  invalidateAnalyticsCache: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/queue.js", () => ({
  enqueueTranscription: vi.fn().mockResolvedValue(undefined),
  enqueueSummary: vi.fn().mockResolvedValue(undefined),
  enqueueNoteGeneration: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    req.doctorId = TEST_DOCTOR_ID;
    req.userEmail = "doctor@test.com";
    next();
  },
  ensureDoctor: vi.fn().mockResolvedValue(undefined),
}));

const { patientsRouter } = await import("./patients.js");
const supabase = (await import("../lib/supabase.js")).supabase as unknown as FakeSupabase;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api", patientsRouter);
  app.use(errorMiddleware);
  return app;
}

const app = buildApp();

beforeEach(() => {
  supabase.reset();
  vi.clearAllMocks();
});

describe("GET /api/patients/:id/vitals", () => {
  it("404s when the patient belongs to a different doctor", async () => {
    supabase.queue("patients", { data: { id: "patient-1", doctor_id: "someone-else" }, error: null });

    const res = await request(app).get("/api/patients/patient-1/vitals");

    expect(res.status).toBe(404);
  });

  it("returns the vitals history ordered by recorded_at (as the DB already sorted it)", async () => {
    supabase.queue("patients", { data: { id: "patient-1", doctor_id: TEST_DOCTOR_ID }, error: null });
    supabase.queue("vitals", {
      data: [{ id: "v1", blood_pressure: "120/80", heart_rate_bpm: 72, source: "manual" }],
      error: null,
    });

    const res = await request(app).get("/api/patients/patient-1/vitals");

    expect(res.status).toBe(200);
    expect(res.body.vitals).toHaveLength(1);
    expect(res.body.vitals[0].blood_pressure).toBe("120/80");
  });
});

describe("POST /api/patients/:id/vitals", () => {
  it("400s when no vital reading is provided at all", async () => {
    supabase.queue("patients", { data: { id: "patient-1", doctor_id: TEST_DOCTOR_ID }, error: null });

    const res = await request(app).post("/api/patients/patient-1/vitals").send({});

    expect(res.status).toBe(400);
  });

  it("records a manual vitals entry", async () => {
    supabase.queue("patients", { data: { id: "patient-1", doctor_id: TEST_DOCTOR_ID }, error: null });
    supabase.queue("vitals", {
      data: { id: "v1", patient_id: "patient-1", blood_pressure: "120/80", source: "manual" },
      error: null,
    });

    const res = await request(app)
      .post("/api/patients/patient-1/vitals")
      .send({ blood_pressure: "120/80", heart_rate_bpm: "72" });

    expect(res.status).toBe(201);
    expect(res.body.vitals.blood_pressure).toBe("120/80");
  });

  it("400s a non-numeric heart_rate_bpm instead of silently coercing it", async () => {
    supabase.queue("patients", { data: { id: "patient-1", doctor_id: TEST_DOCTOR_ID }, error: null });

    const res = await request(app)
      .post("/api/patients/patient-1/vitals")
      .send({ heart_rate_bpm: "not-a-number" });

    expect(res.status).toBe(400);
  });
});
