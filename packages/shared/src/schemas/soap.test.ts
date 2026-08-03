import { describe, expect, it } from "vitest";
import { SOAPNoteZod, PrescriptionListZod, PatientInfoZod, VitalsExtractionZod } from "./soap.js";

const validNote = {
  chief_complaint: "Fever for 3 days",
  patient_info: { gender: null, phone: null },
  subjective: {
    history_of_present_illness: "Fever, headache",
    past_medical_history: null,
    medications_reported_by_patient: null,
    allergies: null,
    review_of_systems: null,
  },
  objective: {
    vital_signs: null,
    physical_examination: null,
    investigations_ordered: null,
    investigations_reported: null,
  },
  assessment: {
    primary_diagnosis: "Viral fever",
    differential_diagnoses: null,
    clinical_impression: null,
  },
  plan: {
    treatment_plan: "Rest and fluids",
    prescriptions_raw: null,
    referrals: null,
    patient_education: null,
    follow_up: null,
  },
  note_language: "en",
  transcript_duration_seconds: 42,
};

describe("SOAPNoteZod", () => {
  it("accepts a well-formed note", () => {
    expect(SOAPNoteZod.safeParse(validNote).success).toBe(true);
  });

  it("allows grounding-critical fields to be null", () => {
    const nulled = {
      ...validNote,
      chief_complaint: null,
      assessment: { ...validNote.assessment, primary_diagnosis: null },
    };
    expect(SOAPNoteZod.safeParse(nulled).success).toBe(true);
  });

  it("rejects an invalid note_language", () => {
    const bad = { ...validNote, note_language: "fr" };
    expect(SOAPNoteZod.safeParse(bad).success).toBe(false);
  });

  it("rejects a negative duration", () => {
    const bad = { ...validNote, transcript_duration_seconds: -1 };
    expect(SOAPNoteZod.safeParse(bad).success).toBe(false);
  });
});

describe("PrescriptionListZod", () => {
  it("requires a non-empty drug_name", () => {
    const bad = { prescriptions: [{ drug_name: "", dosage: null, frequency: null, route: null, duration: null, instructions: null, quantity: null }] };
    expect(PrescriptionListZod.safeParse(bad).success).toBe(false);
  });
});

describe("PatientInfoZod", () => {
  it("accepts both fields null (the common case — nothing stated)", () => {
    expect(PatientInfoZod.safeParse({ gender: null, phone: null }).success).toBe(true);
  });

  it("rejects a gender outside the fixed enum", () => {
    expect(PatientInfoZod.safeParse({ gender: "unspecified", phone: null }).success).toBe(false);
  });
});

describe("VitalsExtractionZod", () => {
  it("accepts a fully null reading (nothing mentioned)", () => {
    const empty = { blood_pressure: null, heart_rate_bpm: null, body_temp_f: null, spo2_percent: null, weight_kg: null };
    expect(VitalsExtractionZod.safeParse(empty).success).toBe(true);
  });

  it("rejects an spo2_percent above 100", () => {
    const bad = { blood_pressure: null, heart_rate_bpm: null, body_temp_f: null, spo2_percent: 101, weight_kg: null };
    expect(VitalsExtractionZod.safeParse(bad).success).toBe(false);
  });
});
