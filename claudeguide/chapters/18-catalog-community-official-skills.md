# Chapter 18 — A Catalog of Community & Official Skills (Verified vs Unverified)

> **Part V — Chapter 18 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Distinguish the **verifiable core** of the skills ecosystem (official skills, the
   `SKILL.md` pattern, the Skills API) from the **fast-moving, unverifiable periphery**
   of community-named skills — and treat each with the right level of trust.
2. Navigate the ecosystem by **capability category** (code review, testing, docs, infra/
   DevOps, framework experts, research, knowledge graphs, context compression, multi-agent
   roles) rather than by memorizing brand names that change monthly.
3. For any category, know **what a good skill looks like, how to evaluate it, and how to
   build your own** if nothing trustworthy exists.
4. Apply a repeatable **"vet before install"** checklist to any community skill.
5. Read a clearly-labeled table of circulating community **names** and understand *why*
   each is marked **[UNVERIFIED]** and what to do about it.

## Prerequisites
- Chapter 17 (skill structure, progressive disclosure, token cost, security). This chapter
  assumes you know what a `SKILL.md` is and why a skill is instructions you trust.

## Estimated study time
- **Reading:** 45–60 minutes. **With the projects and exercises:** ~2 hours.

## Practical projects
- **P18.1** — For one category you care about, find or author a skill, run the vetting
  checklist against it, and write the verdict.
- **P18.2** — Build a small internal "skill index": a table of the categories your team
  needs, whether an official/trusted skill exists, and where a custom one is warranted.

## Exercises
Six, from recall to a build-vs-adopt judgment call.

## Common mistakes this chapter inoculates against
- Treating a **name** you saw in a list or a tweet as a documented, trustworthy product.
- Assuming a skill does what its name implies without reading it.
- Installing broadly from "awesome skills" lists without provenance checks.
- Reinventing an official skill (pptx/xlsx/docx/pdf) because you didn't know it existed.
- Confusing "popular" with "safe."

---

## 18.1 A necessary honesty about this chapter

The skills ecosystem in early 2026 has two very different halves, and conflating them is
the central error this chapter prevents.

**The verifiable half** is small and stable: the **official skills** Anthropic ships
(**pptx, xlsx, docx, pdf**), the `SKILL.md` structure, progressive disclosure, and the
**Skills API** for creating and managing custom skills. These are documented facts you can
build on.

**The unverifiable half** is large, community-created, and changes fast: named skills that
circulate in lists, repos, and social posts. **Skill names like these are community
artifacts. Anyone can publish one, names collide, projects get renamed or abandoned, and a
name tells you nothing about what the skill actually contains or whether it is safe.**

> **The governing rule of this chapter:** *a skill's name is a rumor until you have read
> its `SKILL.md` and confirmed its source.* We therefore teach the ecosystem by
> **capability category** — which is durable — and mark every specific community name as
> **[UNVERIFIED]**, because the honest thing to say about most of them is "confirm the real
> repo before relying on it."

This is not pedantry. A skill runs its instructions automatically on a task match
(Chapter 17), so trusting a name you can't verify is a genuine security mistake.

---

## 18.2 The verifiable core: official skills

Anthropic's pre-built skills cover the fiddly, reusable work of producing common document
formats. These are your safe defaults:

| Official skill | What it packages | Reach for it when |
|---|---|---|
| **pptx** | Building/manipulating PowerPoint decks | You need generated or restyled slides |
| **xlsx** | Spreadsheet creation/formulas/formatting | You need generated or transformed spreadsheets |
| **docx** | Word document authoring/formatting | You need structured Word output |
| **pdf** | PDF generation/extraction/manipulation | You need to produce or process PDFs |

Because several of these *run code* to produce their output, on the Messages API they pair
with the **code-execution container** and the **skills beta** (Chapter 17, §17.5). The
practical lesson: **before building a custom skill for a common format, check whether an
official one already exists.** Reinventing pptx is wasted effort and a new maintenance and
security burden you didn't need.

---

## 18.3 The ecosystem by capability category

Below is the durable map. For each category we give the **pattern** (what such skills do),
**what to look for**, **how to evaluate**, and **how to build your own**. Specific circulating
names are collected — and cautioned — in §18.5.

```mermaid
flowchart TD
    A[A repeated task in your workflow] --> B{Official skill<br/>covers it?}
    B -- yes --> C[Use official<br/>pptx/xlsx/docx/pdf]
    B -- no --> D{Trusted, readable<br/>community skill?}
    D -- yes, and it passes vetting --> E[Adopt, scoped narrowly]
    D -- no / unverifiable --> F[Build your own custom skill]
```

### Code review
- **Pattern:** a skill packaging review instructions — what to flag (correctness bugs,
  security, style), what severity, and how to report.
- **What to look for:** a clear rubric, a bounded scope (it reviews a *diff*, not "all
  code"), and no instruction to exfiltrate code or call external services.
- **How to evaluate:** run it on a diff with a *known* planted bug; does it find it without
  drowning you in noise? Check for adversarial/fresh-context framing (Chapter 2).
- **Build your own:** a `SKILL.md` whose body is your team's review checklist, referencing a
  `severity-rubric.md`. This is one of the highest-value custom skills a team can own.

### Testing
- **Pattern:** instructions for generating tests, choosing cases (edge/boundary/error), and
  matching your framework and conventions.
- **What to look for:** framework-specificity, coverage philosophy, no blind "assert
  everything" bloat.
- **How to evaluate:** point it at a function and judge whether the generated tests are
  meaningful (boundaries, failure paths) rather than tautological.
- **Build your own:** reference your fixtures/conventions; keep the body lean and push
  framework specifics into a reference file.

### Documentation
- **Pattern:** turning code/specs into docs in your house style and structure.
- **What to look for:** a concrete style guide, not generic "write good docs."
- **How to evaluate:** does output match your existing docs' voice and structure?
- **Build your own:** put the style guide in `references/`; the body orients and points.

### Infrastructure / DevOps
- **Pattern:** conventions for IaC, containers, orchestration, CI pipelines — the
  boilerplate and gotchas of a given tool.
- **What to look for — and the biggest risk:** these often bundle **scripts**. Assume any
  bundled script executes with your environment's privileges. This category demands the
  most careful audit.
- **How to evaluate:** read every script line by line; run in a sandbox first; check for
  anything touching credentials, cloud APIs, or the network.
- **Build your own:** encode *your* pipeline conventions; keep executable content minimal
  and reviewed.

### Framework experts
- **Pattern:** deep conventions for a specific framework or library (idioms, project layout,
  common pitfalls).
- **What to look for:** version-awareness — a framework skill rots fast as the framework
  evolves.
- **How to evaluate:** does its advice match the framework version *you* use, today?
- **Build your own:** pin the version in the description; schedule re-review.

### Research
- **Pattern:** structured multi-source investigation, source-tracking, synthesis, citation
  discipline.
- **What to look for:** whether it merely *instructs* research or assumes live tools. If it
  needs to actually fetch the web, that capability comes from tools/MCP, not the skill — the
  skill supplies the *method*.
- **How to evaluate:** does the method produce cited, verifiable output rather than confident
  synthesis with no sourcing?
- **Build your own:** encode your verification standard (adversarial checking, Chapter 2).

### Knowledge graphs
- **Pattern:** extracting entities/relationships from text into a graph representation.
- **What to look for:** a defined schema and output format; determinism about what counts as
  an entity/edge.
- **How to evaluate:** feed known text; is the extracted graph correct and stable across runs?
- **Build your own:** pin the schema in a reference file; the body describes the extraction
  procedure.

### Context compression
- **Pattern:** summarizing/condensing large context to fit budgets (relates to compaction,
  Chapters 7 and 22).
- **What to look for:** fidelity guarantees — what it promises to preserve vs. drop.
- **How to evaluate:** compress then test whether the answers you needed survived. Compression
  that loses the load-bearing detail is worse than none.
- **Build your own:** specify *what must never be dropped* for your domain.

### Multi-agent roles
- **Pattern:** packaging a role (planner, executor, critic, researcher) so an agent adopts a
  consistent persona/procedure — the moves from Chapter 2 as reusable skills.
- **What to look for:** a crisp, single responsibility per role; skills that pair with the
  multi-agent architecture of Part XII.
- **How to evaluate:** does the role stay in its lane and hand off cleanly?
- **Build your own:** one skill per role, tight descriptions so the right role loads.

---

## 18.4 What makes a good skill in *any* category

A category-independent quality bar you can apply to anything you adopt or build:

| Signal | Good | Bad |
|---|---|---|
| **Description** | Specific, trigger-worded ("use when…") | Vague ("helps with code") |
| **Scope** | One clear job | Sprawls across unrelated tasks |
| **Body size** | Lean, points to references | Monolithic dump (kills progressive disclosure) |
| **Executable content** | Minimal, readable, justified | Opaque scripts you can't follow |
| **Provenance** | Inspectable repo, history, maintainer | Anonymous, no source |
| **Freshness** | Version-aware, maintained | Stale runbook that now misleads |
| **Safety** | No exfiltration/network surprises | Instructions beyond its stated purpose |

---

## 18.5 The community-name table — clearly labeled [UNVERIFIED]

The following names circulate in community lists. **They are reproduced here only to teach
you how to treat such lists — not as documentation.** For every name, the honest status is
the same: *the name alone does not confirm the skill exists, who made it, what it contains,
or whether it is safe.* Before relying on any of them you must locate its **real source**,
read its `SKILL.md`, and run the vetting checklist (§18.6).

> ⚠️ **Read this before the table.** Each entry is marked **[UNVERIFIED — name from a
> community list; confirm the real skill/repo before relying on it]**. The "plausible
> purpose" column describes only what a skill *by that name* would likely do *by category* —
> it is an inference from the name, **not** a verified fact about any real project. Do not
> quote these as documented capabilities.

| Community name | Plausible category (inferred from name) | Status |
|---|---|---|
| Graphify | Knowledge graphs (graph building) | [UNVERIFIED] |
| Ponytail | Unclear — category not inferable from name | [UNVERIFIED] |
| Headroom | Context compression (freeing context budget) | [UNVERIFIED] |
| Gilfoyle | Unclear — likely a persona/role skill | [UNVERIFIED] |
| Brainspike | Unclear — possibly reasoning/ideation | [UNVERIFIED] |
| Caveman | Unclear — possibly a minimalist/simplify role | [UNVERIFIED] |
| Mnemo | Memory / knowledge retention | [UNVERIFIED] |
| Claude-Mem | Memory / context persistence | [UNVERIFIED] |
| Tapestry | Unclear — possibly synthesis/weaving context | [UNVERIFIED] |
| Superpowers | Broad multi-capability bundle | [UNVERIFIED] |
| Superpowers Lab | Broad multi-capability bundle (experimental) | [UNVERIFIED] |
| Skill Seekers | Skill discovery/management | [UNVERIFIED] |
| Defense in Depth | Security review (layered defense) | [UNVERIFIED] |
| Code Review | Code review (generic) | [UNVERIFIED] |
| Bug Hunter | Bug-finding review | [UNVERIFIED] |
| Refactor | Refactoring guidance | [UNVERIFIED] |
| Architecture Review | Architecture review | [UNVERIFIED] |
| API Designer | API design conventions | [UNVERIFIED] |
| Performance Optimizer | Performance analysis/tuning | [UNVERIFIED] |
| Test Generator | Testing (test generation) | [UNVERIFIED] |
| Documentation Generator | Documentation | [UNVERIFIED] |
| Knowledge Graph Builder | Knowledge graphs | [UNVERIFIED] |
| Context Compressor | Context compression | [UNVERIFIED] |
| Multi-Agent | Multi-agent orchestration | [UNVERIFIED] |
| Planner | Multi-agent role (plan) | [UNVERIFIED] |
| Executor | Multi-agent role (execute) | [UNVERIFIED] |
| Reflection | Multi-agent role (reflect) | [UNVERIFIED] |
| Critic | Multi-agent role (critique) | [UNVERIFIED] |
| Research Assistant | Research | [UNVERIFIED] |
| Playwright Testing | Testing (browser/E2E via Playwright) | [UNVERIFIED] |
| MCP Builder | Tooling (building MCP servers) | [UNVERIFIED] |
| Docker | Infra/DevOps (containers) | [UNVERIFIED] |
| Kubernetes | Infra/DevOps (orchestration) | [UNVERIFIED] |
| Terraform | Infra/DevOps (IaC) | [UNVERIFIED] |
| GitHub Actions | Infra/DevOps (CI) | [UNVERIFIED] |
| Redis | Data/infra (Redis usage) | [UNVERIFIED] |
| Kafka | Data/infra (streaming) | [UNVERIFIED] |
| Prisma Optimization | Framework expert (Prisma/ORM) | [UNVERIFIED] |
| Next.js Expert | Framework expert (Next.js) | [UNVERIFIED] |
| React Expert | Framework expert (React) | [UNVERIFIED] |
| UI Review | Docs/review (UI/UX review) | [UNVERIFIED] |
| Lighthouse Optimizer | Performance (web/Lighthouse) | [UNVERIFIED] |

**How to use this table correctly:** as a *shopping list of capabilities to go verify*, not
as a catalog of products. If "Bug Hunter" solves a real need, your next step is to find a
*real, inspectable* bug-finding skill (or build one), not to install the first repo that
claims the name. Names collide and get squatted; only the `SKILL.md` and its provenance are
real.

---

## 18.6 How to vet a skill before installing — the checklist

This is the operational heart of the chapter. Apply it to **every** non-official skill,
without exception.

1. **Read the whole `SKILL.md`.** Confirm the body matches the name and description — no
   more, no less.
2. **Open every bundled file.** Scripts, templates, references. Assume scripts execute with
   your privileges.
3. **Verify provenance.** Who published it? Is there an inspectable repo with history and a
   real maintainer? No source = do not install.
4. **Hunt for exfiltration and network reach.** Any instruction to send data out, fetch
   remote content, or run networked commands is a red flag until justified.
5. **Check scope creep.** Does it do anything beyond its stated purpose? Hidden instructions
   are the classic attack.
6. **Confirm freshness.** Is it maintained and version-appropriate for your stack, or a stale
   runbook that will mislead?
7. **Install least-privilege.** Narrowest scope (project, not global); run first in a sandbox.
8. **Pin and re-audit on update.** Treat updates like dependency bumps.

> **The one-line policy:** *if you can't read it and can't source it, don't install it —
> build your own instead.* Building a small, honest custom skill you fully understand almost
> always beats trusting an unverifiable name.

---

## Summary

- The skills ecosystem splits into a **small verifiable core** (official pptx/xlsx/docx/pdf,
  the `SKILL.md` pattern, the Skills API) and a **large, fast-moving community periphery**
  whose **names tell you nothing** about contents or safety.
- Navigate by **capability category** — code review, testing, docs, infra/DevOps, framework
  experts, research, knowledge graphs, context compression, multi-agent roles — because
  categories are durable while names are not.
- For each category you now have a **pattern / evaluate / build-your-own** playbook and a
  category-independent **quality bar**.
- Every circulating community name in §18.5 is **[UNVERIFIED]** on purpose: confirm the real
  repo, read the `SKILL.md`, and vet before relying on any of them.
- The **vetting checklist** (§18.6) is mandatory for non-official skills. If you can't read
  and source it, build your own.

## Key takeaways
1. A skill name is a rumor until you've read its `SKILL.md` and confirmed its source.
2. Prefer official skills for generic work; build custom for what's yours; distrust the rest.
3. Categories are stable knowledge; brand names are disposable.
4. Vetting a skill is a security task — convenience is not consent.

## Cheat sheet

| Need | Move |
|---|---|
| Common doc format (slides/sheets/docs/pdf) | **Official skill** — don't reinvent |
| A capability from a community list | Find the **real repo**, read `SKILL.md`, vet — don't trust the name |
| No trustworthy skill exists | **Build your own** custom skill |
| Any non-official skill | Run the **8-step vetting checklist** |
| Infra/DevOps skill with scripts | Audit every script; sandbox first |
| Framework-expert skill | Confirm it matches *your* version, today |
| To evaluate quality fast | Description sharp? scope tight? body lean? provenance real? fresh? safe? |

## Quiz (answers below)
1. Which skills are the "verifiable core," and why can you trust them more?
2. Why does this chapter organize by category instead of by skill name?
3. What does the **[UNVERIFIED]** label mean for the names in §18.5?
4. Which category most demands script-level auditing, and why?
5. A framework-expert skill gives advice that doesn't match your app. What's the likely cause?
6. Give the one-line policy for a skill you can neither read nor source.

## Interview questions (what a strong answer covers)
1. **"How do you decide whether to adopt a community skill?"** — Read `SKILL.md` + all files;
   verify provenance; check scope creep/exfiltration; least-privilege; build your own if
   unverifiable.
2. **"Why is a skill's *name* not enough to rely on it?"** — Names are community artifacts;
   they collide, get squatted, and reveal nothing about contents or safety; only the file +
   source are real.
3. **"You need a code-review skill. Walk me through your options."** — Check official/trusted
   first; evaluate with a planted-bug diff; if nothing safe exists, build one from your review
   rubric with fresh-context/adversarial framing.
4. **"What's the highest-risk category of skill to install and how do you handle it?"** —
   Infra/DevOps, because it bundles executable scripts running with your privileges; audit
   line by line and sandbox.
5. **"How do you keep skills from rotting?"** — Version-aware descriptions, scheduled
   re-review, treat updates as dependency bumps and re-audit.

## Practice exercises
1. **(Recall)** List the official skills and the parts of the ecosystem you can actually
   verify.
2. **(Reasoning)** Explain why "Bug Hunter" appearing in a community list is not evidence a
   safe bug-finding skill exists.
3. **(Evaluation)** Design a test that tells you whether a testing skill produces *meaningful*
   tests rather than tautological ones.
4. **(Security)** You're given an infra skill bundling three shell scripts. Describe your exact
   audit steps before it runs anything.
5. **(Build)** Draft the description + body outline for a custom code-review skill for your
   team, referencing a severity rubric.
6. **(Judgment)** A teammate wants to install ten skills from an "awesome-skills" repo tonight.
   Give your recommendation and the checklist you'd insist on first.

## Mini-project — "Category-first skill index"
Build the table from P18.2 for your team: rows = the capability categories you actually need;
columns = *(is there an official/trusted skill? · is there a real, vetted community skill? ·
do we build our own?)*. For one high-value row, go all the way: find or author a real skill,
run the §18.6 vetting checklist, record the verdict, and — if you build it — ship it with a
sharp description and a security note. You now have both a decision framework *and* one real,
trustworthy skill your team owns.

---

### Quiz answers
1. The **official skills** (pptx/xlsx/docx/pdf), the `SKILL.md`/progressive-disclosure pattern,
   and the **Skills API** — they're vendor-provided/documented rather than anonymous community
   artifacts.
2. Because **categories are durable** and **names change fast** — names collide, get renamed
   or abandoned, and reveal nothing about contents or safety.
3. That the name comes from a community list and **cannot be treated as documentation**; you
   must find the real repo, read its `SKILL.md`, and vet it before relying on it.
4. **Infra/DevOps**, because such skills often **bundle scripts that execute with your
   environment's privileges** — arbitrary code from a stranger.
5. The skill is **stale / version-mismatched** — framework skills rot as the framework evolves;
   confirm it targets your version.
6. *If you can't read it and can't source it, don't install it — build your own instead.*

---

**Next:** Chapter 19 — where we move from *cataloging* skills to *composing* them: how
multiple skills, tools, and roles combine inside a single agent without colliding, and how to
keep the whole assembly cheap, legible, and safe.
