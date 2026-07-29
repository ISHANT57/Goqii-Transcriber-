# Chapter 19 — Claude Workflows by Role

> **Part VI — Practitioner Playbooks · Chapter 19 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Map your **job role** to the highest-leverage ways Claude changes your daily work —
   not "AI can code," but *which* tasks, in *what* order, with *which* model.
2. Run a concrete **daily workflow** for each of nine roles, from Startup Founder to
   Security Engineer, including the model tier and `effort` level each step wants.
3. Choose the right **model tier per task** using a role → workflow → tier table you
   can pin above your desk.
4. Recognize the **role-specific pitfalls** — the mistakes that look productive but
   quietly cost money, correctness, or trust.
5. Compose these role workflows into a shared team playbook instead of nine private,
   contradictory habits.

## Prerequisites
- Chapter 1 (model family and the three levers: model, thinking/effort, context).
- Chapter 2 (adaptive thinking and the `effort` dial).
- A working mental model of tool use / agents at a high level (Chapters 11–12); this
  chapter *applies* them rather than teaching them.

## Estimated study time
- **Reading:** 55–70 minutes. **With the projects and exercises:** ~2.5 hours.

## Practical projects
- **P19.1** — Write your own role's daily workflow as a numbered checklist, annotate
  each step with a model tier and effort level, and run it for one real workday.
- **P19.2** — Build a one-page "team model policy" that assigns default tiers to the
  five most common tasks your team does, so nobody reaches for Opus to lint YAML.

## Exercises
Six, from recall to a cross-role design decision.

## Common mistakes this chapter inoculates against
- Using one model tier for **everything** your role does, instead of matching tier to
  task difficulty and volume.
- Treating Claude as an **oracle** in roles where it should be a *drafting and
  critique* partner (security, research, data science).
- Front-loading no context and then blaming the model for a generic answer.
- Letting high-`effort` habits leak into high-volume routes and quietly 5×-ing cost.
- Copy-pasting another role's workflow without its **verification** step.

---

## 19.1 Why organize workflows by role at all

Every previous chapter taught a *capability* — thinking, context, tools, agents. This
chapter is about **fit**: the same capability pays off very differently depending on
what you are accountable for. A founder's scarcest resource is *time and breadth*; a
security engineer's is *correctness and adversarial coverage*; a data scientist's is
*trustworthy analysis over messy data*. The model is the same; the **workflow, the
tier, and the verification discipline** should not be.

Three principles run through every role below:

1. **Model choice is per-task, not per-person.** Even inside one role, routing tasks
   is the difference between a sensible bill and a shocking one (Chapter 1). A founder
   drafting a strategy memo wants Opus; the same founder classifying inbound leads
   wants Haiku.
2. **Claude drafts and critiques; you decide.** In every high-stakes role the winning
   pattern is *draft → external critique → human judgment* (Chapter 2), never
   *"the model said so."*
3. **Front-load the goal.** The single biggest quality lever across all roles is
   giving the full task specification up front — constraints, examples, definition of
   done — in one clear turn.

```mermaid
flowchart TD
    A[A task lands on your desk] --> B{High volume &<br/>low difficulty?}
    B -- yes --> H[Haiku 4.5 · low effort]
    B -- no --> C{Does correctness<br/>dominate cost?}
    C -- no --> S[Sonnet 5 · medium/high]
    C -- yes --> D{Long-horizon or<br/>hardest reasoning?}
    D -- no --> O[Opus 4.8 · high/xhigh]
    D -- yes --> F[Fable 5 · max<br/>only if value justifies it]
```

Keep that decision tree in mind; every role below is an instance of it.

---

## 19.2 The role playbooks

For each role: the **highest-leverage uses**, a **sample workflow**, **model/effort
choices**, and **pitfalls**. Read your own role closely and skim the rest — the
adjacent roles are who you'll collaborate with.

### Startup Founder / Solo Builder

**Highest-leverage uses.** Breadth compression: legal-ish first drafts, investor and
customer emails, market and competitor scans, spec-to-prototype, hiring rubrics, and
"explain this domain to me in 20 minutes." The founder's edge is doing eight jobs
passably; Claude raises the floor on all eight.

**Sample workflow — "Ship a landing-page experiment before lunch."**
1. *Frame:* one turn describing product, audience, and the hypothesis to test.
   (**Opus 4.8, high** — strategy quality compounds.)
2. *Draft:* copy variants + a static page. (**Sonnet 5, medium** — fast iteration.)
3. *Critique:* fresh-context call — "you are a skeptical growth marketer; find the
   three weakest claims." (**Opus 4.8, high**.)
4. *Bulk:* classify the resulting inbound leads by intent. (**Haiku 4.5, low**.)

**Model/effort choices.** Live at **Sonnet** for building, escalate to **Opus** for
strategy and critique, drop to **Haiku** for any repetitive/high-volume step.

**Pitfalls.** Treating a confident memo as *validated* — Claude has no ground truth on
*your* market. Over-relying on it for legal/financial specifics without a professional
in the loop. Spending Opus tokens on tasks Sonnet nails.

### Backend / Frontend / Full-Stack Engineer

**Highest-leverage uses.** Implementing well-specified changes across many files,
writing and updating tests, migrations, refactors, reading unfamiliar code, and
turning a stack trace into a fix. This is Claude's strongest domain.

**Sample workflow — "Add a feature touching API + UI."**
1. *Plan:* hand it the ticket, the acceptance criteria, and the relevant files; ask
   for a plan before code. (**Sonnet 5, high**.)
2. *Implement:* execute the plan in an agentic loop with tests running.
   (**Sonnet 5, xhigh** for the hard core; drop to Sonnet/medium for boilerplate.)
3. *Self-check then external review:* the model reviews its own diff (cheap), then a
   **fresh-context** critique pass hunts for bugs. (**Opus 4.8, high**.)
4. *Escalate on stuck:* if Sonnet loops on a genuinely hard bug, re-run the *same*
   spec on **Opus 4.8, xhigh**.

**Model/effort choices.** **Sonnet 5** is the default workhorse for most coding.
Reserve **Opus** for architecture, gnarly concurrency/perf bugs, and final review of
risky diffs. Use **Haiku** for mechanical edits and codemods at scale.

**Pitfalls.** Accepting green tests as proof when the tests are also model-written —
verify the *tests* test something. Letting an agent sprawl across the repo without a
scoped goal. Skipping the fresh-context review on security-sensitive code.

### DevOps / Platform / SRE

**Highest-leverage uses.** Authoring and explaining IaC (Terraform, Helm, CI YAML),
turning incidents into runbooks, drafting alerts and dashboards, log triage, and
generating the *first* version of a postmortem timeline from raw evidence.

**Sample workflow — "Triage a production incident."**
1. *Ingest:* paste alerts, recent deploys, and log excerpts; ask for ranked
   hypotheses. (**Sonnet 5, high** — reasoning over messy signal.)
2. *Probe:* let it propose read-only diagnostic commands; **you** run them.
   (**Sonnet 5, medium**.)
3. *Fix + guardrail:* draft the change *and* the rollback. (**Opus 4.8, high** —
   blast radius is real.)
4. *Postmortem:* summarize timeline and action items. (**Haiku 4.5, low**.)

**Model/effort choices.** **Sonnet** for triage and IaC; **Opus** for anything that
changes production state or security posture; **Haiku** for bulk log summarization.

**Pitfalls.** Executing model-suggested `apply`/`delete` commands unreviewed — treat
every state-changing command as untrusted input. Trusting config that *looks* right;
plan/dry-run everything. Pasting secrets into prompts.

### AI Engineer

**Highest-leverage uses.** Building the very systems this book describes: prompts,
tool definitions, agent loops, RAG pipelines, evals. Also using Claude to *design*
Claude systems — draft an eval set, critique a system prompt, generate adversarial
test cases.

**Sample workflow — "Ship a new agent tool."**
1. *Spec the tool:* description, schema, failure modes. (**Opus 4.8, high** — a bad
   tool description degrades every downstream call.)
2. *Implement + wire:* the loop, error handling, retries. (**Sonnet 5, xhigh**.)
3. *Eval:* generate a fresh-context adversarial test set, then run it.
   (**Opus 4.8, high** to author; **Haiku 4.5, low** to grade at volume.)
4. *Tune effort/model per route* using measured results, not vibes.

**Model/effort choices.** **Opus** for design and eval authoring; **Sonnet** for
implementation; **Haiku** as the cheap grader/subagent. This role most needs the
per-route routing discipline from Chapter 1.

**Pitfalls.** Using the same expensive tier for the orchestrator *and* every subagent.
Skipping evals because "it looked good in the demo." Confusing the model's confidence
with a passing eval.

### Data Scientist / Analyst

**Highest-leverage uses.** Exploratory analysis scaffolding, SQL and pandas
generation, explaining a statistical method, drafting a notebook narrative, and
turning a messy question into a set of testable hypotheses.

**Sample workflow — "Answer a stakeholder's fuzzy question with data."**
1. *Sharpen:* turn the vague ask into precise, falsifiable questions.
   (**Sonnet 5, high**.)
2. *Query:* draft SQL/pandas; **you run it** and feed results back.
   (**Sonnet 5, medium**.)
3. *Interpret + stress-test:* fresh-context critique — "what confounders or sampling
   biases could make this conclusion wrong?" (**Opus 4.8, high**.)
4. *Communicate:* draft the exec summary. (**Sonnet 5, medium**.)

**Model/effort choices.** **Sonnet** for query drafting and narrative; **Opus** for
methodology critique and anything causal. **Haiku** for bulk data cleaning/labeling.

**Pitfalls.** Accepting fabricated numbers — the model can invent plausible statistics;
**run every query yourself**. Letting it assert causation from correlation. Pasting
regulated/PII data without controls.

### Product Manager

**Highest-leverage uses.** PRD drafts, competitive teardowns, synthesizing user
interviews into themes, writing crisp acceptance criteria, prioritization frameworks,
and translating between engineering and business language.

**Sample workflow — "Turn 30 interview transcripts into a roadmap input."**
1. *Cluster:* summarize each transcript to themes. (**Haiku 4.5, low** — volume.)
2. *Synthesize:* find cross-cutting patterns and tensions. (**Opus 4.8, high**.)
3. *Draft PRD:* with explicit non-goals and acceptance criteria. (**Sonnet 5, high**.)
4. *Red-team:* "argue this feature is a mistake." (**Opus 4.8, high**.)

**Model/effort choices.** **Haiku** for per-item summarization at volume, **Opus** for
synthesis and red-teaming, **Sonnet** for the writing itself.

**Pitfalls.** Presenting model-synthesized themes as *the users' voice* without
tracing back to real quotes. Over-polished PRDs that hide unvalidated assumptions.
Skipping the red-team step because the draft reads well.

### Security Engineer

**Highest-leverage uses.** Threat modeling, reviewing diffs for vulnerabilities,
explaining CVEs, drafting detection rules, and generating adversarial test cases.
Security is the role where Claude is *most* a second reviewer and *least* an oracle.

**Sample workflow — "Review a PR for security issues."**
1. *Model the surface:* enumerate trust boundaries and inputs. (**Opus 4.8, high**.)
2. *Review the diff adversarially:* fresh context, "assume there is at least one
   exploitable bug; find it." (**Opus 4.8, xhigh** — correctness dominates cost.)
3. *Verify:* every finding gets reproduced or a test written; **no fix ships on the
   model's word alone.**
4. *Bulk secret/pattern scan* across the repo. (**Haiku 4.5, low**.)

**Model/effort choices.** **Opus at high/xhigh** for review and threat modeling —
this is exactly the "correctness matters more than cost" case. **Haiku** for
high-volume scanning. Rarely **Sonnet** here except for drafting docs.

**Pitfalls.** *False confidence*: a clean review is not a proof of safety. Trusting
model-generated regexes/detections without testing them against real payloads. Ever
pasting live secrets or customer data. Letting the model's fluent explanation of a CVE
substitute for reading the advisory.

### Researcher / Scientist

**Highest-leverage uses.** Literature triage, explaining unfamiliar methods,
generating and stress-testing hypotheses, drafting and critiquing method sections, and
turning results into prose. With retrieval (Chapter 20), grounded literature review.

**Sample workflow — "Get up to speed on a subfield."**
1. *Map:* ask for the landscape, key debates, and seminal-vs-recent split.
   (**Opus 4.8, high** — but treat as a *map to verify*, not citations.)
2. *Ground:* retrieve actual papers (RAG) and ask questions *against the text*.
   (**Sonnet 5, high**.)
3. *Critique your own idea:* "find the strongest objection to this hypothesis."
   (**Opus 4.8, xhigh**.)
4. *Draft:* method and related-work sections. (**Sonnet 5, medium**.)

**Model/effort choices.** **Opus** for synthesis and adversarial critique, **Sonnet**
for grounded reading and drafting. Never trust unretrieved citations at any tier.

**Pitfalls.** **Fabricated citations** — the classic. Anything the model "remembers"
about the literature must be verified against the source. Accepting a fluent
explanation of a method you can't yet reproduce.

---

## 19.3 The master table: role → top workflows → recommended tier

| Role | Top workflows | Default tier | Escalate to Opus/Fable for | Push to Haiku for |
|---|---|---|---|---|
| Startup Founder | Strategy memos, prototypes, outreach, market scans | Sonnet 5 | Strategy & critique | Lead classification, bulk email |
| Backend/Frontend/Full-Stack | Feature impl, tests, refactors, debugging | Sonnet 5 (xhigh core) | Architecture, hard bugs, risky-diff review | Codemods, mechanical edits |
| DevOps / SRE | IaC, incident triage, runbooks, log triage | Sonnet 5 | State-changing/prod-security changes | Bulk log summarization |
| AI Engineer | Prompts, tools, agent loops, RAG, evals | Sonnet 5 (impl) | Tool/system design, eval authoring | Cheap graders & subagents |
| Data Scientist | Query drafting, EDA, narratives | Sonnet 5 | Methodology & causal critique | Data cleaning, labeling |
| Product Manager | PRDs, interview synthesis, teardowns | Sonnet 5 | Synthesis, red-teaming | Per-item transcript summaries |
| Security Engineer | Threat modeling, diff review, detections | **Opus 4.8** | (already there — use xhigh) | Secret/pattern scanning |
| Researcher | Lit triage, hypothesis critique, drafting | Sonnet 5 | Synthesis & adversarial critique | High-volume abstract triage |

Two structural reads of this table:

- **Sonnet is the center of gravity** for almost every role — the flagship isn't the
  default anywhere except security, where correctness genuinely dominates cost.
- **Every role has a Haiku column.** If your role's high-volume step is running on
  Opus, you are overpaying, probably by 5–10× (Chapter 1).

---

## 19.4 Worked example: one task, four roles, four correct answers

Consider a single artifact — *"a new authentication service"* — arriving on four desks.

- **Founder:** "Should we build this or buy it?" → **Opus, high**, a build-vs-buy memo
  plus a fresh-context critique. Output is a *decision*, verified by judgment.
- **Backend engineer:** "Implement it against this spec." → **Sonnet, xhigh** to build
  with tests, **Opus, high** to review the diff. Output is *code*, verified by tests +
  external review.
- **Security engineer:** "Is it safe?" → **Opus, xhigh**, adversarial review against
  the threat model. Output is *findings*, verified by reproducing each one.
- **PM:** "How do we explain the rollout?" → **Sonnet, medium** for the comms draft,
  **Haiku** to summarize the resulting support tickets. Output is *communication*,
  verified against real user questions.

Same subject, four tiers, four verification disciplines. That is the whole chapter in
one example: **the role sets the workflow, and the workflow sets the model.**

---

## Summary

- Organize Claude use by **role** because the same capability pays off differently
  depending on what you're accountable for — the *workflow*, *tier*, and *verification*
  differ even when the model doesn't.
- Three universal principles: **route model choice per task**, **draft → external
  critique → human judgment**, and **front-load the goal**.
- **Sonnet 5 is the default across most roles**; Opus is reserved for hard reasoning,
  synthesis, risky-diff/security review, and eval authoring; Haiku owns every
  high-volume step.
- **Security** is the one role that defaults to Opus, because correctness dominates
  cost — and it treats Claude as a second reviewer, never an oracle.
- Every role's biggest pitfall is the same shape: **mistaking fluent output for
  verified truth.** Fabricated citations, invented statistics, unreviewed `apply`
  commands, and untested detections are all the same error.

## Key takeaways
1. Match the **tier to the task**, not to the person or the app.
2. Every role needs a **verification step** — and it's the step people skip.
3. If a high-volume step runs on Opus, you're overpaying; find the Haiku route.
4. Claude raises the floor on breadth (founders) and adds an independent reviewer on
   depth (security) — design the workflow around which you need.

## Cheat sheet

| You are… | Default reach | Escalate for | Never skip |
|---|---|---|---|
| Founder | Sonnet | Strategy & critique (Opus) | Reality-checking the memo |
| Engineer | Sonnet (xhigh core) | Hard bugs & review (Opus) | Fresh-context diff review |
| DevOps/SRE | Sonnet | Prod-changing ops (Opus) | Dry-run before apply |
| AI Engineer | Sonnet | Design & evals (Opus) | Running the eval |
| Data Scientist | Sonnet | Causal critique (Opus) | Running the query yourself |
| PM | Sonnet | Synthesis & red-team (Opus) | Tracing themes to quotes |
| Security | **Opus (xhigh)** | (already) | Reproducing each finding |
| Researcher | Sonnet | Adversarial critique (Opus) | Verifying every citation |

## Quiz (answers below)
1. Why is model choice a per-task rather than a per-role decision?
2. Which single role defaults to Opus, and why is that the correct exception?
3. Name the universal three-step pattern for high-stakes output.
4. A data scientist gets a clean-looking table of summary statistics from Claude. What
   must they do before trusting it?
5. Where should a founder use Haiku, and where should they refuse to?
6. What is the common shape of the top pitfall across every role?

## Interview questions (what a strong answer covers)
1. **"How would you roll out Claude across an engineering org?"** — Per-route model
   policy; Sonnet default; Opus for review/architecture; Haiku for volume; a mandatory
   verification step; front-loading specs; cost guardrails.
2. **"Why not give everyone Opus?"** — Cost scales steeply (~5–10×); most tasks are
   Sonnet-sufficient; high-volume steps belong on Haiku; overthinking on easy tasks.
3. **"How does a security engineer's workflow differ from a backend engineer's?"** —
   Opus/xhigh default, adversarial fresh-context review, reproduce every finding,
   correctness dominates cost — vs. Sonnet default with tests as primary verification.
4. **"Where does Claude help a founder most, and where is it dangerous?"** — Breadth
   compression and drafting; dangerous when confident output on *their* market or on
   legal/financial specifics is treated as validated.
5. **"What's the shared failure mode across roles?"** — Mistaking fluent output for
   verified truth (fabricated citations/stats, unreviewed commands, untested rules).

## Practice exercises
1. **(Recall)** List the default model tier for each of the nine roles.
2. **(Reasoning)** Explain why the security role is the correctness-dominates-cost
   exception, using the effort/cost trade-off from Chapter 2.
3. **(Routing)** Take your own last workday. Bucket every Claude-suitable task into
   Haiku / Sonnet / Opus and justify each.
4. **(Design)** Write the verification step for three roles other than your own.
5. **(Trade-off)** Your PM runs interview synthesis on Opus for all 200 transcripts.
   Redesign for 5× lower cost without losing synthesis quality.
6. **(Judgment)** A teammate ships a security fix on Claude's word alone because the
   explanation was convincing. Diagnose the mistake and prescribe the fix.

## Mini-project — "Your role's runbook"
Write a one-page runbook for *your* role: the five tasks you do most, each annotated
with a model tier, an effort level, and a one-line verification step. Run it for a
week, log where the tier felt wrong (too weak or wastefully strong), and revise. Then
share it as your team's first draft model policy — the seed of the org-wide routing
you'll formalize in Part XII.

---

### Quiz answers
1. Because task difficulty and volume vary *within* a role; routing per task is the
   difference between a sensible bill and paying 5–10× for no usable quality gain.
2. **Security engineering** — correctness dominates cost, so Opus at high/xhigh is
   justified, and Claude is used as an adversarial second reviewer, not an oracle.
3. **Draft → external (fresh-context) critique → human judgment.**
4. **Run the queries themselves** — the model can fabricate plausible statistics; only
   executed queries against real data are trustworthy.
5. Haiku for lead classification and bulk outreach triage; **refuse** it for strategy
   and for critiquing the weakest claims, which need Opus.
6. **Mistaking fluent, confident output for verified truth** — the same error whether
   it's a fake citation, an invented statistic, or an unreviewed production command.

---

**Next:** Chapter 20 — *AI Engineering: Agentic AI, Multi-Agent Systems, RAG, Vector
DBs & Knowledge Graphs*, where the AI-Engineer workflow from §19.2 becomes the whole
subject: when to build an agent versus a workflow, how orchestrators delegate to
specialists, and how retrieval grounds the model in truth.
