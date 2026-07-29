-- 0017_notes_optimistic_locking.sql
-- Optimistic concurrency control for clinical_notes edits.
--
-- PROBLEM: PATCH /api/sessions/:id/note updates the latest clinical_notes row
-- in place (autosave every 30s + save-on-blur). Two browser tabs (or a doctor
-- editing on a laptop while a colleague/assistant edits the same session
-- elsewhere) editing the same note concurrently would silently last-write-wins
-- clobber each other with no warning.
--
-- FIX: an `updated_at` column, bumped by trigger on every UPDATE. The API
-- requires the client to echo back the `updated_at` it last saw and
-- conditions its UPDATE on that value still matching — if another writer got
-- there first, zero rows match and the API returns 409 Conflict instead of
-- silently overwriting.

ALTER TABLE clinical_notes ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION bump_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_clinical_notes_updated_at
  BEFORE UPDATE ON clinical_notes
  FOR EACH ROW EXECUTE FUNCTION bump_updated_at();
