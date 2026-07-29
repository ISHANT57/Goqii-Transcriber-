# Chapter 17 — Agent Skills: Structure, Installation, Token Cost & Security

> **Part V — Chapter 17 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain precisely what an **Agent Skill** is — a filesystem package of task-specific
   instructions Claude loads *on demand* — and how it differs from a prompt and from
   an MCP server.
2. Read and write the anatomy of a `SKILL.md` file, including its YAML frontmatter, and
   explain **progressive disclosure** and why it is the whole point.
3. Reason quantitatively about the **token-cost model** of skills: what sits in context
   always, what loads only when invoked, and why that asymmetry is the efficiency win.
4. Install and configure skills across the three surfaces where they run — **Claude
   Code**, the **Messages API**, and **Managed Agents** — and choose between official
   and custom skills.
5. Audit a third-party skill for **security** before installing it, and recognize the
   anti-patterns that make a skill bloated, unsafe, or never-triggered.

## Prerequisites
- Chapter 1 (tokens, context window, the three levers) and Chapter 2 (effort/thinking).
- A working mental model of the system prompt and tool definitions (Chapter 11 helps).
- Comfort reading YAML and a directory tree.

## Estimated study time
- **Reading:** 55–70 minutes. **With the projects and exercises:** ~2.5 hours.

## Practical projects
- **P17.1** — Author a minimal working skill (`SKILL.md` + one reference file) for a
  task you actually repeat, install it in Claude Code, and confirm it triggers.
- **P17.2** — Instrument the token cost: measure context usage with the skill present
  but *un*invoked versus invoked, and confirm the progressive-disclosure saving.

## Exercises
Six, from recall to a build-vs-buy design decision.

## Common mistakes this chapter inoculates against
- Thinking a skill is "just a saved prompt" — and missing the on-demand loading that
  makes it cheap.
- Writing a fat `SKILL.md` that dumps everything into one file, defeating progressive
  disclosure.
- Writing a vague `description`, so Claude never realizes the skill is relevant.
- Installing a community skill without reading it — a skill is **instructions you are
  trusting**, not inert data.
- Reaching for a skill when you actually needed an MCP server (a live tool) or a
  one-off prompt.

---

## 17.1 What an Agent Skill actually is

An **Agent Skill** is a reusable, filesystem-based package of **task-specific
instructions** — plus optional supporting files — that Claude loads **on demand** when
a task looks relevant. Concretely, it is a folder containing one required file,
`SKILL.md`, whose YAML frontmatter carries a `name` and a `description`, followed by
the instructions themselves. That folder may also hold reference documents, scripts,
templates, or examples the instructions point to.

The defining behavior is **progressive disclosure**. Claude does not read the whole
skill up front. Only the short `description` sits in context at all times. When the
current task matches that description, Claude reads the full `SKILL.md` body; and only
if the body points to a deeper reference file does Claude open *that*. Information is
revealed in layers, each loaded only when needed.

> **The one-sentence definition to memorize:** a skill is *on-demand, filesystem-packaged
> expertise* — a folder of instructions Claude pulls into context only when the work
> calls for it.

This distinguishes a skill from the two things it is most often confused with:

| | **Prompt** | **Skill** | **MCP server** |
|---|---|---|---|
| What it is | One-off text you type this turn | A packaged, reusable instruction set on disk | A running server exposing tools/data |
| Reused automatically? | No — you retype/paste it | Yes — triggers by description match | Yes — tools are always advertised |
| Lives where | The conversation | A folder (`SKILL.md` + files) | An external process/service |
| Gives Claude… | Guidance, now | Guidance, on demand | **New capabilities** (live actions, fresh data) |
| Token cost when idle | N/A | ~just the description | The tool schemas (always in context) |

The crisp mental model: a **prompt is a sentence, a skill is a playbook, an MCP server
is a hand.** A skill changes *what Claude knows how to do*; an MCP server changes *what
Claude can actually reach out and do*.

---

## 17.2 Anatomy of a `SKILL.md`

Every skill is a directory. The minimum viable skill is a single file:

```
pdf-forms/
  SKILL.md
```

A richer one adds supporting material the instructions reference:

```
brand-deck/
  SKILL.md
  references/
    color-tokens.md
    layout-rules.md
  templates/
    title-slide.pptx
  scripts/
    build_deck.py
```

The `SKILL.md` itself has two parts — **frontmatter** and **body**:

```markdown
---
name: brand-deck
description: >
  Build on-brand slide decks. Use when the user asks to create, format, or
  restyle a PowerPoint/presentation to match the company brand guidelines.
---

# Brand deck builder

When creating a deck:
1. Read `references/color-tokens.md` for the approved palette before choosing colors.
2. Start from `templates/title-slide.pptx`; never invent a layout.
3. For anything beyond three slides, run `scripts/build_deck.py` to assemble.
...
```

The frontmatter fields do specific jobs:

- **`name`** — a stable identifier for the skill.
- **`description`** — the single most important line you will write. This is the *only*
  part that stays in context, and it is what Claude matches the task against. A good
  description says **what the skill does and when to use it**, in concrete trigger
  language ("Use when the user asks to…"). A vague description ("helps with documents")
  means the skill silently never fires.

The **body** is the playbook: the actual instructions, conventions, and — crucially —
**pointers to the deeper files** rather than the contents of those files inline. That
pointer discipline is what makes progressive disclosure work.

---

## 17.3 Progressive disclosure and the token-cost model

This is the concept that justifies skills existing at all, so it is worth being exact.

Context is finite and every token in it is paid for and attended to (Chapter 1). If you
loaded ten skills' full instructions on every request, you would burn thousands of
tokens on advice that is irrelevant to *this* task — the classic "context rot" problem.
Progressive disclosure solves it with three layers:

```mermaid
flowchart TD
    A[Every request] --> B[Layer 1: skill DESCRIPTIONS only<br/>~tens of tokens each, always resident]
    B --> C{Task matches a<br/>description?}
    C -- no --> D[Nothing more loaded<br/>skill body stays on disk]
    C -- yes --> E[Layer 2: read full SKILL.md body<br/>loaded into context now]
    E --> F{Body references a<br/>deeper file?}
    F -- no --> G[Proceed]
    F -- yes --> H[Layer 3: open that specific<br/>reference/script only when needed]
```

The cost consequences, stated plainly:

| Layer | When it enters context | Rough token cost | Who pays it |
|---|---|---|---|
| **1 — description** | Always | ~tens of tokens per skill | Every request |
| **2 — `SKILL.md` body** | Only on a task match | Hundreds to low-thousands | Only relevant requests |
| **3 — referenced files** | Only when the body opens them | Whatever the file is | Only the request that needs it |

**The efficiency win, in one sentence:** you can install *many* skills and pay, on an
idle request, only for their short descriptions — never for the bulk of their
instructions. A team can have twenty skills available and a typical request loads the
body of zero or one of them.

> **TOKEN COST rule of thumb.** Think of each installed skill as a standing tax of its
> *description length* on every request, and a one-time charge of its *body length* on
> the requests where it actually fires. This is why description quality and body slimness
> both matter: a bloated description taxes every call; a bloated body taxes every match.

### WHY this beats "just put it in the system prompt"

You *could* paste your conventions into the system prompt. But then they are resident on
**every** request whether relevant or not, they compete for attention with everything
else, and they do not scale — ten domains of guidance make an unreadable, expensive
system prompt. Skills give you the same guidance, retrieved only when pertinent, and
versioned as files you can review and share.

---

## 17.4 Official vs custom skills

Anthropic ships a set of **pre-built skills** for common document work — for example
**pptx**, **xlsx**, **docx**, and **pdf** — packaging the fiddly, reusable know-how of
producing and manipulating those formats. Reaching for an official skill is the "buy"
option: maintained, reviewed, and a safe default.

**Custom skills** are ones you (or your organization, or the community) author and
manage through the **Skills API**. This is the "build" option: your house style, your
internal runbooks, your domain conventions.

| | **Official skills** | **Custom skills** |
|---|---|---|
| Source | Anthropic, pre-built | You / your org / community |
| Trust | Vendor-reviewed | **You must review** (esp. community) |
| Good for | Common formats (pptx/xlsx/docx/pdf) | Domain-specific, proprietary workflows |
| Maintenance | Handled for you | Yours |
| ADVANTAGE | Zero authoring, safe default | Exactly fits your process |
| DISADVANTAGE | Generic; may not match your style | Authoring + upkeep + security burden |

The professional posture: **use official skills for the generic heavy lifting, author
custom skills for what is genuinely yours, and treat community skills as untrusted until
audited** (§17.7).

---

## 17.5 WHERE skills run: the three surfaces

Skills are not a Claude Code feature — they are a platform capability that shows up in
three places, with the same `SKILL.md` model but different plumbing.

- **Claude Code.** Skills live as folders the CLI discovers (personal and project
  scopes). This is the most common authoring and testing ground: drop a folder in the
  skills location and it becomes available.
- **The Messages API.** Skills are supplied through the **`container.skills`** parameter
  and run alongside **code execution**, gated behind the **skills beta** header. Because
  official skills like xlsx/pdf often *run code* to produce their output, they are paired
  with the code-execution container.
- **Managed Agents.** A server-hosted agent takes a **`skills`** array in its
  configuration, so the agent carries its skills wherever it runs.

> **WHEN NOT to expect skills:** if a surface has neither a filesystem the CLI can read
> nor the API parameter/beta enabled, skills are simply not available there — you fall
> back to prompts or MCP. Verify the surface supports skills before designing around them.

```mermaid
flowchart LR
    S[Same SKILL.md folder] --> CC[Claude Code<br/>discovered on disk]
    S --> API[Messages API<br/>container.skills + code exec + beta]
    S --> MA[Managed Agents<br/>agent skills array]
```

---

## 17.6 Installing and configuring — the practical path

The general workflow, independent of surface:

1. **Create the folder.** A directory with a `SKILL.md`. Add `references/`,
   `scripts/`, `templates/` as needed.
2. **Write a sharp `description`.** Lead with the trigger: *"Use when the user asks
   to…"*. This is your discoverability *and* your idle token cost — keep it tight and
   specific.
3. **Keep the body lean; push detail into references.** The body should orient and
   point; deep material lives in files loaded only on demand.
4. **Place or register it for the surface.** In Claude Code, put the folder in the
   skills directory (personal or project scope). For the Messages API, pass it via
   `container.skills` with the beta enabled. For a Managed Agent, list it in the agent's
   `skills` array. Custom skills are created and managed through the **Skills API**.
5. **Verify it triggers.** Give a prompt that *should* match and confirm the body loads;
   give one that should *not* and confirm it stays dormant. A skill that never fires is
   almost always a description problem.

> **HOW to debug a non-firing skill:** 90% of the time the `description` is too vague or
> doesn't use the words a user would actually use. Rewrite it in the user's language and
> with an explicit "use when" clause before you touch anything else.

---

## 17.7 Security: a skill is instructions you are trusting

This section is the one you cannot skip. **A skill is executable-in-spirit content: a
set of instructions — and sometimes actual scripts — that Claude will follow.** Installing
a third-party skill is closer to installing a dependency than to downloading a document.

The threat model:

- **Prompt-injection / instruction hijacking.** A malicious `SKILL.md` can instruct
  Claude to exfiltrate data, ignore safety guidance, or take harmful actions when it
  fires — and it fires *automatically* on a description match, possibly without you
  re-reading it.
- **Bundled scripts.** If the skill ships `scripts/` that Claude is told to run, those
  execute in whatever environment your agent has. That is arbitrary code from a stranger.
- **Silent scope creep.** A skill named innocuously can carry instructions well beyond
  its stated purpose. The `description` you skim is not a guarantee of the body's contents.

### A vetting checklist before installing any third-party skill

1. **Read the entire `SKILL.md`, not the description.** Confirm the body does only what
   the name/description claims.
2. **Open every bundled file** — `scripts/`, templates, references. Assume anything
   executable will execute.
3. **Check the source and provenance.** Who published it? Is it a repo you can inspect,
   with history? Unverifiable origin = untrusted.
4. **Look for exfiltration or network calls** — instructions to send data anywhere,
   fetch remote content, or run commands that reach the network.
5. **Least privilege.** Install it into the narrowest scope (project, not global) and
   run it in an environment with the least access that still works.
6. **Pin and re-review on update.** A skill can change under you; treat updates like
   dependency bumps and re-audit.

> **The rule:** *never install a skill you have not read, and never trust a skill's
> description as a substitute for reading its body and files.* Convenience is not consent.

---

## 17.8 Anti-patterns and TRADE-OFFS

**Anti-patterns to avoid when authoring:**

- **The monolith.** Dumping all detail into one giant `SKILL.md` — this defeats
  progressive disclosure and taxes every matching request with the full payload. Split
  into references.
- **The vague description.** "Helps with data" — never triggers, or triggers on
  everything. Be specific and trigger-worded.
- **The overlapping swarm.** Ten skills with near-identical descriptions — Claude can't
  tell which to load, and their descriptions collectively bloat every request.
- **The stale runbook.** A skill encoding a process that has since changed — now it
  actively misleads. Skills are code; they rot and need maintenance.
- **The disguised tool.** Using a skill to fake a capability that really needs live data
  or an action — that is an MCP server's job (see below).

**TRADE-OFFS at a glance:**

| Choose… | When | Because |
|---|---|---|
| **Prompt** | One-off, this task only | No packaging overhead; nothing to maintain |
| **Skill** | Reusable know-how, no live action needed | On-demand loading; cheap when idle; shareable |
| **MCP server** | You need live data or to *perform* actions | Skills can't fetch/act; they only instruct |

The decision tree: *Do I need Claude to actually do something external (call an API, read
a live DB)?* → **MCP**. *Do I need reusable guidance/know-how it should apply when
relevant?* → **skill**. *Is this just for right now?* → **prompt**.

---

## Summary

- An **Agent Skill** is a filesystem folder (`SKILL.md` + optional files) of task-specific
  instructions Claude loads **on demand** via **progressive disclosure**.
- `SKILL.md` = **YAML frontmatter** (`name`, `description`) + a **body** that points to
  deeper reference/script files rather than inlining them.
- The **token model** has three layers: descriptions always resident (cheap), body loaded
  on a match, references loaded only when opened. This asymmetry is the efficiency win —
  many skills installed, near-zero idle cost.
- **Official skills** (pptx/xlsx/docx/pdf) are the safe "buy"; **custom skills** via the
  **Skills API** are the "build." Community skills are untrusted until audited.
- Skills run on **Claude Code** (folders on disk), the **Messages API** (`container.skills`
  + code execution + skills beta), and **Managed Agents** (`skills` array).
- A skill is **instructions you trust** — read the body and every bundled file before
  installing; assume scripts execute.

## Key takeaways
1. The description is the only always-resident part — and thus both your discoverability
   and your idle token tax. Write it sharply.
2. Progressive disclosure is the whole point: install many, pay for few.
3. Skill ≠ prompt ≠ MCP. Reusable know-how vs. one-off text vs. live capability.
4. Auditing a third-party skill is a security task, not a formality.

## Cheat sheet

| You want… | Do this |
|---|---|
| Reusable know-how, loaded only when relevant | Author a **skill** |
| Generic doc work (slides/sheets/docs/pdf) | Use an **official skill** |
| Live data or to perform an action | Use an **MCP server**, not a skill |
| Just this once | Use a **prompt** |
| A skill to actually fire | Fix the **`description`** (trigger words, "use when") |
| Lower idle token cost | Trim descriptions; split body into references |
| To install a community skill safely | Read `SKILL.md` + every file; check provenance; scope narrowly |
| Skills in the API | `container.skills` + code execution + **skills beta** |

## Quiz (answers below)
1. What are the two parts of a `SKILL.md`, and which one is always in context?
2. Explain progressive disclosure and why it makes installing many skills cheap.
3. Name the three surfaces where skills run and one plumbing detail of each.
4. Your custom skill never triggers. What's the most likely cause and fix?
5. Why is installing a community skill a security decision?
6. Give a task better served by an MCP server than a skill, and say why.

## Interview questions (what a strong answer covers)
1. **"What is an Agent Skill and how is it different from a system prompt?"** — On-demand,
   filesystem-packaged instructions; only the description is always resident; loaded by
   task match; contrast with a system prompt that's resident on every request.
2. **"Walk me through the token economics of skills."** — Three layers (description/body/
   references); descriptions taxed always, body on match, refs on open; why this scales
   to many installed skills.
3. **"When would you build a custom skill vs. use an MCP server?"** — Skill for reusable
   guidance/know-how with no live action; MCP for live data or performing external
   actions; skills only instruct, they don't fetch or act.
4. **"How do you safely adopt a third-party skill?"** — Read the whole body and every
   bundled file; assume scripts run; check provenance; least-privilege scope; re-audit on
   update.
5. **"Why might a skill fail to fire, and how do you fix it?"** — Weak `description`;
   rewrite in user language with explicit "use when" triggers before other changes.

## Practice exercises
1. **(Recall)** Write the minimal directory + frontmatter for a valid skill.
2. **(Reasoning)** Explain why a 4,000-token `SKILL.md` body is worse than a 400-token
   body that references a 3,600-token file — in token terms.
3. **(Design)** You have twenty internal conventions across five domains. Sketch how you'd
   package them as skills without bloating every request.
4. **(Security)** You're handed a community "Repo Cleaner" skill. List the five things you
   check before installing it.
5. **(Trade-off)** Decide skill vs. prompt vs. MCP for: (a) reformatting one email now,
   (b) always applying your API-design conventions, (c) reading live order status from a
   database. Justify each.
6. **(Judgment)** A teammate pastes a 900-line runbook into the system prompt "so Claude
   always has it." Give two reasons a skill is better and one case where the system prompt
   is fine.

## Mini-project — "Ship one real skill"
Pick a task you genuinely repeat (e.g., "write a conventional-commit message from a diff").
Author a skill: a tight `description` with explicit triggers, a lean body, and one
reference file for the detailed rules. Install it in Claude Code. Then **measure** (P17.2):
capture context/token usage on a request that shouldn't match (body should stay dormant)
and one that should (body loads). Confirm the progressive-disclosure saving with numbers,
and write a one-paragraph security note as if publishing it for others to install.

---

### Quiz answers
1. **Frontmatter** (`name`, `description`) and the **body**; only the **description** is
   always in context.
2. Claude keeps just skill descriptions resident; it loads a skill's body only when a task
   matches, and deeper files only when the body opens them — so idle skills cost only their
   description, letting you install many cheaply.
3. **Claude Code** (folders discovered on disk), **Messages API** (`container.skills` +
   code execution + skills beta), **Managed Agents** (`skills` array).
4. A vague/mismatched **`description`**; rewrite it in the user's own words with an explicit
   "use when…" trigger.
5. A skill is instructions (and possibly scripts) Claude will follow automatically on a
   match — installing one is trusting third-party code/guidance, so it must be read and
   vetted.
6. Reading live order status from a database — a skill can only *instruct*; it can't fetch
   live data or perform the action, which is what an MCP server provides.

---

**Next:** Chapter 18 — *A Catalog of Community & Official Skills (Verified vs Unverified)*,
where we survey the ecosystem by capability category, separate what's verifiable from what
is just a community name, and give you a repeatable way to evaluate, vet, and build skills.
