-- 0021_vitals.sql
--
-- Real, database-backed vitals — replaces the browser-localStorage-only
-- "Record Patient Vitals" feature on the patient profile page (previously
-- stored under `patient_ext_info_${id}` in localStorage: not synced across
-- devices, not part of the actual clinical record, lost on cache clear).
--
-- `source` distinguishes a doctor's manual entry from a reading the AI
-- extracted from a consultation transcript (see processGenerateNote in
-- apps/api/src/lib/processor.ts) — same review-after-storage pattern already
-- used for AI-drafted prescriptions: the doctor sees it on the patient page
-- and can correct/remove it, rather than it silently overwriting anything.
CREATE TABLE vitals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  -- Nullable: a manual entry from the patient page isn't tied to any one
  -- consultation; an AI-extracted reading always is.
  session_id UUID REFERENCES sessions(id),
  blood_pressure TEXT,
  heart_rate_bpm INT,
  body_temp_f NUMERIC,
  spo2_percent INT,
  weight_kg NUMERIC,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai_extracted')),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_vitals_patient ON vitals(patient_id);
CREATE INDEX idx_vitals_session ON vitals(session_id);

ALTER TABLE vitals ENABLE ROW LEVEL SECURITY;

CREATE POLICY vitals_own ON vitals
  FOR ALL
  USING (doctor_id = auth.uid())
  WITH CHECK (doctor_id = auth.uid());
