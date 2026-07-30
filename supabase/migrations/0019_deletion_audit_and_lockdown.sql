-- 0019_deletion_audit_and_lockdown.sql
--
-- Closes three gaps found reviewing the deletion workflow against a real
-- production incident pattern (deleted data lingering in exports/caches, no
-- deletion evidence for legal/compliance, a rushed direct-DB fix breaking FK
-- references):
--
--   1. No deletion audit trail existed at all. consent_log proves *consent*
--      was given; nothing proved a *deletion* actually happened, when, or by
--      whom — an immediate problem if DPDP/legal ever asks "prove this was
--      erased." Fixed with an append-only deletion_log, same pattern as
--      consent_log (0009): a DB trigger blocks UPDATE/DELETE unconditionally,
--      so not even the service-role key can tamper with deletion evidence.
--
--   2. Patient deletion never went through a single atomic transaction — it
--      looped calling delete_session_cascade() once per session (each its own
--      transaction) then deleted the patient row with a separate raw DELETE.
--      A failure partway through the loop left a patient with some sessions
--      gone and others not. Fixed with delete_patient_cascade(): one
--      transaction for the whole patient, all sessions, and the patient row.
--
--   3. Nothing stopped a future rushed fix from bypassing these functions
--      entirely and running a raw DELETE against sessions/patients/etc.
--      directly — exactly the failure mode ("a developer removes records
--      directly from the primary database and breaks foreign-key
--      references") this whole review was about. Fixed by revoking DELETE on
--      the tables that should ONLY ever be touched via these functions, and
--      making the functions SECURITY DEFINER so they still work despite the
--      revoked grant on the calling role (service_role).
--
--   NOT locked down: `prescriptions` and `visit_summaries` still allow direct
--   DELETE — both have legitimate, frequent, non-account-deletion delete
--   paths (replacing a note's prescription list on edit; clearing a stale
--   visit summary before regenerating one) that would break if revoked.
--   Locking down "everything" without checking for this would have silently
--   broken real features — the exact caution this migration is enforcing.

-- ─────────────────────────────────────────────────────────────────────────
-- 1. Append-only deletion audit log
-- ─────────────────────────────────────────────────────────────────────────
CREATE TABLE deletion_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id UUID NOT NULL REFERENCES doctors(id),
  entity_type TEXT NOT NULL CHECK (entity_type IN ('session', 'patient', 'session_audio')),
  -- No FK to sessions/patients: by definition the referenced row is gone by
  -- the time (or in the same transaction as) this log row is written — same
  -- reasoning as consent_log's FK detachment in 0014.
  entity_id UUID NOT NULL,
  reason TEXT,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_deletion_log_doctor ON deletion_log(doctor_id);
CREATE INDEX idx_deletion_log_entity ON deletion_log(entity_type, entity_id);

CREATE OR REPLACE FUNCTION deletion_log_immutable() RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'deletion_log is append-only: UPDATE and DELETE are not permitted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_deletion_log_immutable
  BEFORE UPDATE OR DELETE ON deletion_log
  FOR EACH ROW EXECUTE FUNCTION deletion_log_immutable();

ALTER TABLE deletion_log ENABLE ROW LEVEL SECURITY;
-- No policies: locked to the service role, same convention as processing_jobs (0015).

-- ─────────────────────────────────────────────────────────────────────────
-- 2. Cascade-delete functions: now log, and now SECURITY DEFINER (required
--    for step 4's privilege lockdown to still let these functions work).
--
--    The new signatures below add p_doctor_id/p_reason — a different
--    argument list from the 0018 originals, so `CREATE OR REPLACE FUNCTION`
--    would NOT replace them; it would silently create a second overload and
--    leave the old 1-arg, non-SECURITY-DEFINER version callable too. That
--    old version deletes as the invoker (service_role), which step 3 below
--    strips of DELETE privilege — so leaving it in place would turn every
--    call made with the old signature into a permission error instead of a
--    working delete. Drop it explicitly first.
-- ─────────────────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS delete_session_cascade(UUID);
DROP FUNCTION IF EXISTS erase_session_audio(UUID);

CREATE OR REPLACE FUNCTION delete_session_cascade(
  p_session_id UUID,
  p_doctor_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS void
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM prescriptions WHERE session_id = p_session_id;
  DELETE FROM clinical_notes WHERE session_id = p_session_id;
  DELETE FROM transcripts WHERE session_id = p_session_id;
  DELETE FROM audio_chunks WHERE session_id = p_session_id;
  DELETE FROM visit_summaries WHERE session_id = p_session_id;
  -- consent_log is intentionally NOT deleted (FKs detached in 0014) so the
  -- consent audit trail survives deletion of the clinical data.
  DELETE FROM sessions WHERE id = p_session_id;

  INSERT INTO deletion_log (doctor_id, entity_type, entity_id, reason)
  VALUES (p_doctor_id, 'session', p_session_id, p_reason);
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION erase_session_audio(
  p_session_id UUID,
  p_doctor_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS void
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM audio_chunks WHERE session_id = p_session_id;
  UPDATE sessions
  SET audio_url = NULL, audio_purged_at = now()
  WHERE id = p_session_id;

  INSERT INTO deletion_log (doctor_id, entity_type, entity_id, reason)
  VALUES (p_doctor_id, 'session_audio', p_session_id, p_reason);
END;
$$ LANGUAGE plpgsql;

-- New: patient deletion, previously a per-session loop of separate
-- transactions from the API + a raw DELETE on patients — now one atomic
-- transaction covering every session and the patient row.
CREATE OR REPLACE FUNCTION delete_patient_cascade(
  p_patient_id UUID,
  p_doctor_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS INT
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_id UUID;
  v_count INT := 0;
BEGIN
  FOR v_session_id IN
    SELECT id FROM sessions WHERE patient_id = p_patient_id AND doctor_id = p_doctor_id
  LOOP
    DELETE FROM prescriptions WHERE session_id = v_session_id;
    DELETE FROM clinical_notes WHERE session_id = v_session_id;
    DELETE FROM transcripts WHERE session_id = v_session_id;
    DELETE FROM audio_chunks WHERE session_id = v_session_id;
    DELETE FROM visit_summaries WHERE session_id = v_session_id;
    DELETE FROM sessions WHERE id = v_session_id;

    INSERT INTO deletion_log (doctor_id, entity_type, entity_id, reason)
    VALUES (p_doctor_id, 'session', v_session_id, p_reason);

    v_count := v_count + 1;
  END LOOP;

  DELETE FROM patients WHERE id = p_patient_id AND doctor_id = p_doctor_id;

  INSERT INTO deletion_log (doctor_id, entity_type, entity_id, reason)
  VALUES (p_doctor_id, 'patient', p_patient_id, p_reason);

  RETURN v_count;
END;
$$ LANGUAGE plpgsql;

-- ─────────────────────────────────────────────────────────────────────────
-- 3. Privilege lockdown: these 5 tables are ONLY ever deleted from via the
--    functions above (verified against every call site as of this
--    migration) — direct DELETE is revoked from service_role, the role the
--    API authenticates as. A rushed future fix that bypasses these
--    functions with a raw `.delete()` call now fails at the database level
--    instead of partially succeeding.
--
--    prescriptions and visit_summaries are deliberately EXCLUDED — both
--    have legitimate direct-delete call sites unrelated to account/session
--    deletion (replacing a note's prescriptions on edit; clearing a stale
--    summary before regenerating), which would break if locked down here.
-- ─────────────────────────────────────────────────────────────────────────
REVOKE DELETE ON sessions FROM service_role;
REVOKE DELETE ON patients FROM service_role;
REVOKE DELETE ON clinical_notes FROM service_role;
REVOKE DELETE ON transcripts FROM service_role;
REVOKE DELETE ON audio_chunks FROM service_role;

GRANT EXECUTE ON FUNCTION delete_session_cascade(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION erase_session_audio(UUID, UUID, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION delete_patient_cascade(UUID, UUID, TEXT) TO service_role;
