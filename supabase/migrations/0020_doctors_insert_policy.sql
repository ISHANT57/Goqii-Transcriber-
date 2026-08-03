-- 0020_doctors_insert_policy.sql
--
-- 0010_rls.sql enabled RLS on `doctors` with SELECT and UPDATE policies but
-- no INSERT policy. That's silently fine today because the API always
-- writes via the service-role key, which bypasses RLS entirely — but
-- ensureDoctor() (apps/api/src/middleware/auth.ts) upserts a `doctors` row
-- on a doctor's first request, and that specific call would be rejected by
-- RLS the day anything queries this table under a non-service-role
-- (anon/authenticated) client. Found while evaluating a move to per-request,
-- RLS-enforced clients as defense-in-depth (see docs/DESIGN_DECISIONS.md /
-- conversation history) — closing it now regardless of whether that broader
-- migration happens, since it's a real gap either way.
--
-- A doctor may only ever insert a row for their own auth id (id = auth.uid()),
-- matching the existing SELECT/UPDATE policies' ownership rule.
CREATE POLICY doctors_insert_own ON doctors
  FOR INSERT WITH CHECK (id = auth.uid());
