-- 0018_transactional_deletes.sql
-- Transactional session deletion / audio erasure.
--
-- PROBLEM: apps/api/src/lib/deletion.ts previously issued one Supabase REST
-- call per child table (prescriptions, clinical_notes, transcripts,
-- audio_chunks, visit_summaries) then the session row — five+ separate
-- network round-trips with no transaction wrapping any of them. A failure
-- partway through (a network blip between deleting clinical_notes and
-- transcripts, say) left orphaned partial state with no automatic rollback.
--
-- FIX: a single Postgres function per operation. A plpgsql function body is
-- ONE implicit transaction — if any statement inside fails, everything the
-- function did rolls back atomically, and the caller sees one clean error
-- instead of a half-deleted session. This is the "distributed transaction"
-- problem solved with the tool actually available here: there's one
-- database, so a single function call gives full ACID atomicity with no
-- coordinator, no saga pattern, no two-phase commit needed.
--
-- Storage objects (the audio files) live outside Postgres entirely, so they
-- can never be part of this transaction — that boundary is inherent to using
-- object storage next to a relational DB, not something a transaction can
-- paper over. The API calls storage removal separately (best-effort, as
-- before) and only wraps the DB rows in the atomic function.

CREATE OR REPLACE FUNCTION delete_session_cascade(p_session_id UUID)
RETURNS void AS $$
BEGIN
  DELETE FROM prescriptions WHERE session_id = p_session_id;
  DELETE FROM clinical_notes WHERE session_id = p_session_id;
  DELETE FROM transcripts WHERE session_id = p_session_id;
  DELETE FROM audio_chunks WHERE session_id = p_session_id;
  DELETE FROM visit_summaries WHERE session_id = p_session_id;
  -- consent_log is intentionally NOT deleted (its FKs were dropped in 0014)
  -- so the consent audit trail survives deletion of the clinical data.
  DELETE FROM sessions WHERE id = p_session_id;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION erase_session_audio(p_session_id UUID)
RETURNS void AS $$
BEGIN
  DELETE FROM audio_chunks WHERE session_id = p_session_id;
  UPDATE sessions
  SET audio_url = NULL, audio_purged_at = now()
  WHERE id = p_session_id;
END;
$$ LANGUAGE plpgsql;
