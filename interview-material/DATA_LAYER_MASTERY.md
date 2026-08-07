# Data Layer Mastery: SQL & the ORM Decision

**You've used three different data-access strategies across four real projects** — raw SQL /
Supabase query builder (transcriber, 21 migrations, verified in this repo), Prisma (CareNexus),
and Drizzle (LeetCode tracker). That's not scattered — it's a genuine, defensible answer to
"why do you use different ORMs," and this file is built around making that answer sharp. SQL
fundamentals are grounded in this repo; Prisma/Drizzle specifics are standard practice,
unverified against those other repos (same caveat as `RESUME_DEFENSE_PACK_2.md`).

---

# 1. SQL you should be able to write live, not just recognize

## Joins — precisely, not "it combines tables"
```sql
-- INNER: only rows with a match on both sides
SELECT s.id, p.name FROM sessions s
JOIN patients p ON p.id = s.patient_id;

-- LEFT: every row from sessions, even with no matching patient (NULL columns)
SELECT s.id, p.name FROM sessions s
LEFT JOIN patients p ON p.id = s.patient_id;
```
**The interview trap:** a `WHERE` clause filtering the right-side table after a `LEFT JOIN`
silently turns it back into an `INNER JOIN` — `WHERE p.name = 'X'` excludes the NULL rows a
`LEFT JOIN` was meant to keep. The fix is moving that condition into the `ON` clause instead.

## Window functions — the thing that separates "knows SQL" from "knows SELECT"
Unlike `GROUP BY`, a window function computes across a set of rows **without collapsing them**
— each row keeps its identity, with an aggregate/ranking value attached.
```sql
SELECT id, doctor_id, created_at,
       ROW_NUMBER() OVER (PARTITION BY doctor_id ORDER BY created_at DESC) AS rn
FROM sessions;
```
This gives you "the most recent session per doctor" — `WHERE rn = 1` — a query that's
genuinely awkward to express with `GROUP BY` alone (you'd need a subquery joined back to the
main table). Also know `RANK()`, `DENSE_RANK()`, and `LAG()`/`LEAD()` (compare a row to the
previous/next row in an ordered set — useful for anything like "time since the previous
session").

## CTEs — readability, and one real trap
```sql
WITH recent AS (
  SELECT * FROM sessions WHERE created_at > now() - interval '7 days'
)
SELECT doctor_id, count(*) FROM recent GROUP BY doctor_id;
```
A CTE (`WITH`) names a subquery for readability and reuse within one statement. **The trap:**
in Postgres ≥12, CTEs are no longer automatically an "optimization fence" (they used to always
materialize, forcing separate execution) — the planner can now inline them like a subquery.
Worth knowing this changed, since older answers online assume the pre-12 behavior.

## JSONB — Postgres's actual advantage over a plain relational store
`jsonb` stores JSON in a decomposed binary format — indexable and queryable, unlike plain
`json` (which stores an exact text copy and re-parses on every access).
```sql
SELECT * FROM sessions WHERE metadata @> '{"status": "reviewed"}';
CREATE INDEX idx_metadata_gin ON sessions USING GIN (metadata);
```
**Why this matters for a system like yours:** semi-structured data (a note's raw LLM output
before/alongside its normalized fields) can live in a `jsonb` column without a full schema
migration for every new field, while still being indexable and queryable — a middle ground
between a rigid relational schema and a schemaless document store.

## Your actual query pattern, and the SQL it compiles to
```ts
// apps/api/src/routes/sessions.ts
await supabase.from("patients").select("*")
  .eq("doctor_id", doctorId)
  .eq("name", patientInput.name)
```
This is Supabase's query builder — a thin, typed layer over PostgREST, which itself translates
to filtered `SELECT` statements against Postgres. **Know what it becomes**, roughly
`SELECT * FROM patients WHERE doctor_id = $1 AND name = $2` — being able to translate your own
query-builder calls back to the SQL they generate is exactly the skill an interviewer is
checking when they ask you to "write the query" instead of "call the function."

---

# 2. Migrations — the discipline behind your 21 files

A migration is a versioned, ordered, **incremental** change to the schema — never edit an old
migration once it's shipped; write a new one. This is what makes schema history reproducible
across every environment (local, CI, staging, production) instead of "however someone happened
to click through a GUI."

**Forward-only vs reversible:** some migration tools generate an `up`/`down` pair per change;
plain numbered SQL files (your approach — `0001_doctors.sql`, `0002_patients.sql`, ...) are
forward-only by convention — rolling back means writing a new migration that undoes the
previous one, not literally reversing it. **Why forward-only is often the safer default in
practice:** a naive `down` migration silently drops a column and its data — running it against
production is genuinely more dangerous than writing a careful new forward migration.

**The hard case — a migration touching live data, not just schema:** adding a `NOT NULL`
column to a populated table needs a backfill step first (or a default), or the migration
itself locks/fails against existing rows. This is where "database fundamentals" and
"migration discipline" are really the same skill wearing two names.

---

# 3. ORM philosophy — comparing what you've actually used

## Raw SQL / query builder (transcriber)
**What you get:** full control, zero abstraction leakage — the query you write is close to
the query that runs, easy to reason about `EXPLAIN ANALYZE` output against. **What you give
up:** no compile-time guarantee the query matches your schema; a renamed column doesn't fail
until runtime.

## Prisma (CareNexus)
A schema-first ORM — you define models in `schema.prisma`, and it generates a fully-typed
client plus migrations. **Strengths:** genuinely excellent TypeScript inference (the client is
generated from your actual schema, so it can't drift), migration tooling built in.
**Weaknesses:** an abstraction layer between you and the SQL — a naive relation fetch can
generate an N+1 query pattern (see `BACKEND_FUNDAMENTALS.md` §4.1) if you don't explicitly
`include` related data; complex queries (multi-CTE, window functions) sometimes need to drop
to `$queryRaw` anyway, so the abstraction isn't total.

## Drizzle (LeetCode tracker)
A newer, lighter-weight TypeScript ORM — the query builder API is deliberately close to SQL
itself (its own docs describe it as "if you know SQL, you know Drizzle"), with no separate
code-generation step or schema DSL — the schema **is** TypeScript. Smaller runtime footprint
than Prisma, since there's no separate query engine binary.

## The actual interview-worthy synthesis
**"Why three different approaches?"** — because they were the right fit for three different
constraints, and being able to articulate *which* constraint drove *which* choice is the
real answer:
- **Raw SQL/query builder** for the transcriber: the schema and query patterns are
  performance- and compliance-sensitive (RLS, audit trails) — full visibility into the exact
  SQL running against a clinical dataset mattered more than developer convenience.
- **Prisma** for CareNexus: a more conventional CRUD-heavy multi-tenant app, where fast
  iteration and strong TypeScript inference across a growing schema paid off more than raw
  query control.
- **Drizzle** for the LeetCode tracker: a smaller, simpler service where a lightweight,
  SQL-close tool was enough — no need for Prisma's heavier tooling.

**This is a stronger answer than defending one ORM as universally correct** — it demonstrates
you're choosing tools based on the problem's actual constraints, not habit.

---

# 4. Normalization — and when you'd deliberately break it

**Normal forms, briefly:** 1NF (atomic columns, no repeating groups), 2NF (no partial
dependency on a composite key), 3NF (no transitive dependency — a non-key column shouldn't
depend on another non-key column). Most application schemas target 3NF by default.

**Denormalization is a deliberate tradeoff, not a mistake:** duplicating data (e.g., storing a
patient's name directly on a session row instead of always joining) trades write complexity
and storage for read speed — worth it when reads vastly outnumber writes and the join cost is
measured, not assumed. **Never denormalize preemptively** — start normalized, denormalize
specific hot paths once you've actually measured the join cost.

---

# Exit check

- [ ] Write a query using a window function to get "most recent row per group," and explain
      why `GROUP BY` alone can't express it as directly
- [ ] Explain the `LEFT JOIN` + `WHERE` trap and how to fix it
- [ ] Explain why migrations are forward-only by convention, and what a risky migration
      (adding `NOT NULL` to a populated table) actually requires
- [ ] Defend using three different data-access tools across three projects, tying each choice
      to a real constraint of that project
- [ ] Explain when you would deliberately denormalize, and what you'd need to measure first
