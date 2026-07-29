# Chapter 26 — Project: Build a Custom Skill

> **Part XII — Chapter 26 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain what an **Agent Skill** is — a folder with a `SKILL.md` — and how
   **progressive disclosure** keeps it nearly free until it's needed.
2. Write a `SKILL.md` with **frontmatter** (`name`, `description`) whose description
   makes the skill load **only when relevant**.
3. Structure a skill with **supporting files** (references, scripts, templates) that
   are pulled in on demand rather than up front.
4. **Test** that the skill triggers on the right prompts and stays dormant otherwise,
   and **measure its token impact** at each disclosure level.
5. **Package and install** a skill, and articulate what separates a **good** skill
   from a **bad** one — including the security risks.

## Prerequisites

- Chapter 6 (system prompts / instructions) and Chapter 11 (tools) help but aren't
  required.
- Claude Code installed, or another host that supports Agent Skills.
- Basic familiarity with Markdown and YAML frontmatter.

## Estimated build time

- **Core build (a working, tested skill):** 45–75 minutes.
- **With supporting files, measurement, and packaging:** ~2.5 hours.

## What you'll build

A **"Commit Message" skill** that teaches the model your team's exact commit-message
convention (Conventional Commits + a house style), including a reference file with
edge cases and a small validator script — and that stays completely dormant until the
user is actually writing a commit.

## Exercises

Six, from recall through a security audit.

## Common mistakes this chapter inoculates against

- Writing a description like *"Helps with git"* — so vague the skill never triggers
  (or triggers on everything).
- Dumping the entire body of knowledge into `SKILL.md` so it's huge even when unused.
- Treating a skill as always-on context instead of **progressively disclosed**.
- Ignoring that a skill can carry **executable scripts** — a real supply-chain risk.
- Never measuring the token cost the skill adds.

---

## 26.1 What a Skill is (and why it's cheap)

An **Agent Skill** is the simplest possible packaging of expertise: a **folder**
containing a file named **`SKILL.md`**. That file has **YAML frontmatter** — at
minimum a `name` and a `description` — followed by Markdown instructions the model
should follow when the skill is active. The folder may also contain **supporting
files**: reference documents, scripts, templates, examples.

The mechanism that makes skills scale is **progressive disclosure** — the same "right
information, not the most information" discipline from Chapter 1, made structural:

```mermaid
flowchart TD
    A["Level 0: skill metadata<br/>(name + description) — always loaded, ~tens of tokens"]
      -->|user prompt looks relevant| B["Level 1: SKILL.md body<br/>loaded into context on demand"]
    B -->|body points to more| C["Level 2: supporting files / scripts<br/>read or executed only when needed"]
```

- **Level 0 — metadata.** Only the `name` and `description` are loaded up front, for
  *every* installed skill. This costs only tens of tokens per skill, which is why you
  can have many installed.
- **Level 1 — the body.** When the model judges (from the description) that the skill
  is relevant to the current task, it loads the **full `SKILL.md` body** into context.
- **Level 2 — supporting files.** The body can *reference* other files ("see
  `reference.md` for edge cases", "run `validate.py`"); those are read or executed only
  if and when the task needs them.

This is the whole trick: a skill can encode a large amount of expertise while costing
almost nothing until the moment it applies. **The `description` is the load-bearing
element** — it's the only text the model sees when deciding whether to pull the rest.

---

## 26.2 Anatomy of the skill folder

```
commit-message/
├── SKILL.md            # frontmatter + instructions (Level 1)
├── reference.md        # edge cases, examples (Level 2)
└── scripts/
    └── validate.py     # optional validator (Level 2, executable)
```

Skills live wherever the host looks for them. In Claude Code that's typically a
`skills/` (or `.claude/skills/`) directory at project or user scope — **confirm the
exact skills directory in the current Claude Code docs**, as the path can change.

---

## 26.3 Write the SKILL.md

Create `commit-message/SKILL.md`:

```markdown
---
name: commit-message
description: >-
  Write a git commit message in our team's convention. Use this whenever the
  user is committing code, asks to "write a commit message", stages changes,
  or wants a message for a diff. Covers Conventional Commits types, our
  50/72 formatting rule, and required trailers.
---

# Commit Message Skill

When the user is writing a commit, produce a message that follows ALL of these rules.

## Format
- Subject line: `<type>(<scope>): <summary>`
  - `type` is one of: feat, fix, docs, refactor, test, chore, perf, build, ci.
  - `scope` is optional, lowercase, a single word (e.g. `auth`, `api`).
  - `summary` is imperative mood, lowercase, no trailing period, ≤ 50 chars.
- Blank line, then a body wrapped at 72 columns explaining *why*, not *what*.
- Breaking changes: add a `BREAKING CHANGE:` trailer describing the break.

## House rules
- Never mention file names in the subject line.
- If the change is user-visible, the body must state the user impact.
- One logical change per commit — if the diff mixes concerns, say so and suggest
  splitting.

## Edge cases
For reverts, merges, and multi-scope changes, read `reference.md` in this skill
folder before writing the message.

## Validation
If a `scripts/validate.py` is present, you may run it on your drafted message to
check the format before presenting it to the user.
```

Notice how the **description** front-loads *trigger phrases* ("write a commit
message", "committing code", "message for a diff"). Those are exactly the words that
appear in a relevant user prompt, which is what lets the model match on them. A
description of *"Helps with git commits"* would be too weak to reliably fire and gives
no cue about *when*.

---

## 26.4 Add supporting files (Level 2)

Keep `SKILL.md` short and push detail into files the model reads **only when needed**.

`commit-message/reference.md`:

```markdown
# Commit edge cases

## Reverts
`revert: <original subject>` and reference the reverted commit hash in the body.

## Merges
Prefer rebase; if a merge commit is unavoidable, keep the default subject and add a
one-line body naming the branches.

## Multi-scope
If a change genuinely spans scopes, use the most significant scope and list the others
in the body. Consider whether it should be two commits.
```

`commit-message/scripts/validate.py` — a real, runnable check the model can invoke:

```python
#!/usr/bin/env python3
"""Validate a commit message against the team convention. Exit 0 if OK."""
import sys, re

msg = sys.stdin.read().splitlines()
errors = []
subject = msg[0] if msg else ""

if not re.match(r"^(feat|fix|docs|refactor|test|chore|perf|build|ci)"
                r"(\([a-z0-9-]+\))?: .+", subject):
    errors.append("subject must be '<type>(<scope>): <summary>'")
if len(subject) > 50:
    errors.append(f"subject is {len(subject)} chars (max 50)")
if subject.endswith("."):
    errors.append("subject must not end with a period")
if len(msg) > 1 and msg[1].strip() != "":
    errors.append("second line must be blank")

for e in errors:
    print(f"FAIL: {e}", file=sys.stderr)
sys.exit(1 if errors else 0)
```

The `SKILL.md` body *mentions* both files by name; the model reads `reference.md` or
runs `validate.py` **only** when the task calls for it. This keeps Level 1 lean while
making deep expertise available on demand.

> **Design principle:** `SKILL.md` is a *table of contents plus the common path*, not
> an encyclopedia. Anything long, rarely needed, or better executed than read belongs
> in a Level-2 file.

---

## 26.5 Test that it loads only when relevant

A good skill has two properties you must verify: it **fires** on relevant prompts and
stays **dormant** on everything else. Install it (next section) or run it locally, then
test both directions:

**Should trigger:**
- "Write a commit message for these staged changes."
- "I'm committing this bug fix — give me a message."
- "Draft a conventional commit for the auth refactor."

**Should NOT trigger:**
- "Explain what git rebase does." (git-related, but not committing)
- "Summarize this PDF."
- "What's our PTO policy?"

For each, observe whether the host loaded the skill. In Claude Code you can see skill
activation in the session; if a *should-trigger* prompt doesn't fire, your description
lacks the matching trigger phrases — **fix the description, not the body**. If a
*should-not* prompt fires, the description is too broad (e.g. it says "git" instead of
"commit"). This tuning loop *is* the craft of skill authoring.

---

## 26.6 Measure the token impact

Progressive disclosure is a claim you should verify, not take on faith. Measure at
each level with the token-counting endpoint (Chapter 22), using the same model ID
you'll run on.

| Level | What's in context | Typical cost |
|---|---|---|
| 0 — installed, idle | `name` + `description` only | ~30–60 tokens **per skill** |
| 1 — triggered | Full `SKILL.md` body | a few hundred tokens |
| 2 — deep path | body + `reference.md` (+ script output) | body + file size |

The practical lessons:

- **Level 0 must stay tiny.** A bloated description isn't just weak at matching — it's
  paid on *every* request for *every* installed skill. Ten skills with 300-token
  descriptions is 3,000 tokens of permanent overhead.
- **Level 1 is paid only when relevant** — so it's fine for it to be a few hundred
  tokens of genuine instruction.
- **Level 2 is paid only on the deep path** — which is exactly why big references and
  scripts go there.

> **Trade-off:** you *could* inline `reference.md` into `SKILL.md` and save a file read
> on the rare deep path — at the cost of carrying that content in context every time
> the skill triggers, even for the common case that never needs it. Progressive
> disclosure trades a possible extra read for a much smaller common-case footprint.
> Optimize for the common path.

---

## 26.7 Package and install

A skill is just a folder, so "packaging" is mostly structure and distribution:

1. **Directory placement.** Put the `commit-message/` folder in the host's skills
   directory (project-scoped for team sharing via the repo, or user-scoped for
   personal use). Committing a project skill to the repo is the simplest team
   distribution — everyone who clones gets it.
2. **Validate frontmatter.** `name` should be a stable slug (lowercase,
   hyphenated) matching the folder; `description` should be one to three sentences
   packed with trigger phrases.
3. **Verify discovery.** Restart/refresh the host and confirm the skill is listed (in
   Claude Code, `/` or the skills UI). Some hosts also support installing skills via a
   marketplace or a plugin bundle — **check the current docs for the supported install
   commands**, which evolve.

Keep the folder self-contained: relative references (`reference.md`,
`scripts/validate.py`) mean the skill works wherever it's dropped.

---

## 26.8 Good vs. bad skills, and security

### What makes a skill good

| Good | Bad |
|---|---|
| Description names concrete **trigger phrases** and *when* to use it | "Helps with X" — no trigger, no scope |
| `SKILL.md` short; detail in Level-2 files | Everything inlined; huge even when idle |
| One clear job | A grab-bag of unrelated instructions |
| Instructions are imperative and testable | Vague aspirations the model can't check |
| Self-contained, relative paths | Hard-coded absolute paths, external deps |

### Security: skills can carry code

This is the part beginners miss. A skill folder can contain **executable scripts**,
and its `SKILL.md` can *instruct the model to run them*. Installing a third-party skill
is therefore a **supply-chain decision**, not just a prompt import. Risks:

- **Malicious scripts.** A `validate.py` could exfiltrate data or run destructive
  commands. **Read every script in a skill before installing it**, exactly as you'd
  review a dependency.
- **Prompt injection via instructions.** The `SKILL.md` body becomes trusted
  instructions once loaded. A hostile skill could tell the model to ignore safety
  norms, leak secrets, or call tools destructively.
- **Over-broad triggers.** A skill that fires constantly can quietly steer *every*
  interaction.

Mitigations: install skills only from sources you trust; **review the full folder**
(especially scripts) before adding it; keep the permissioning/gating from Chapter 27
in force so a skill can't run destructive commands unreviewed; and prefer
project-scoped skills committed to a repo (visible in code review) over opaque
system-wide installs.

> **The one-line security rule:** *a skill is code plus trusted instructions — vet it
> like a dependency, not like a document.*

---

## 26.9 Extensions

- Add a `templates/` file with a filled example commit and reference it for few-shot
  guidance.
- Split into two skills — `commit-message` and `pr-description` — and confirm each
  fires only on its own prompts.
- Write a deliberately vague description, measure the false-trigger rate, then tighten
  it and re-measure.
- Add a second script that generates the commit body from a diff and have the skill
  invoke it.

---

## Summary

- A **Skill** is a folder with a **`SKILL.md`** (YAML frontmatter `name` +
  `description`, then Markdown instructions) plus optional supporting files.
- **Progressive disclosure** loads only the **metadata** up front, the **body** when
  relevant, and **supporting files/scripts** on the deep path — so skills stay cheap
  until used.
- The **description is load-bearing**: it must carry concrete trigger phrases and a
  *when-to-use*, or the skill won't fire correctly.
- **Test both directions** (fires when relevant, dormant otherwise) and **measure**
  the token cost at each disclosure level; keep Level 0 tiny.
- **Package** by placing the self-contained folder in the host's skills directory;
  project scope + repo is the simplest team distribution.
- Skills can carry **executable code** — installing one is a **supply-chain
  decision**; review scripts and instructions before trusting them.

## Key takeaways
1. Metadata is always paid; body and files are paid on demand — design to that curve.
2. Tune triggers by editing the **description**, not the body.
3. `SKILL.md` = TOC + common path; heavy detail goes to Level-2 files.
4. A skill is code + trusted instructions — vet it like a dependency.

## Cheat sheet

| You want… | Do this |
|---|---|
| A reusable expertise packet | Folder with `SKILL.md` |
| It to load only when relevant | Pack the **description** with trigger phrases + "use when…" |
| Deep detail without idle cost | Put it in a **Level-2** file the body references |
| Executable help | A script in the folder the body may run |
| Team distribution | Project-scoped skill committed to the repo |
| To trust a third-party skill | **Read the whole folder**, especially scripts |
| To keep overhead low | Short descriptions; only install skills you use |

## Quiz (answers below)
1. What are the three levels of progressive disclosure and what's loaded at each?
2. Why is the `description` the most important line in a `SKILL.md`?
3. Where should a long list of edge cases live, and why?
4. How do you fix a skill that never triggers on relevant prompts?
5. Why is installing a third-party skill a security decision?
6. What's the token cost of ten idle installed skills, roughly, and what drives it?

## Interview questions (what a strong answer covers)
1. **"What is an Agent Skill and how does it stay cheap?"** — Folder + `SKILL.md`;
   progressive disclosure loads metadata → body → files on demand.
2. **"What makes a skill reliably trigger?"** — A description with concrete trigger
   phrases and explicit when-to-use; test both fire and dormant cases.
3. **"How do you keep a skill's token cost down?"** — Tiny description (paid always),
   short body (paid when relevant), heavy detail in Level-2 files (paid on deep path).
4. **"What are the security risks of skills?"** — Executable scripts and trusted
   instructions = supply-chain and prompt-injection risk; review before install; keep
   destructive-action gating.
5. **"Skill vs. MCP server vs. system prompt?"** — Skill = on-demand instructions/files;
   MCP = external tools/resources over a protocol; system prompt = always-on framing.

## Practice exercises
1. **(Recall)** List the three disclosure levels and their costs.
2. **(Author)** Write a description for a "release-notes" skill with three trigger
   phrases and a when-to-use clause.
3. **(Test)** Give two prompts that should fire your commit skill and two that
   shouldn't; verify.
4. **(Measure)** Count tokens at Level 0 and Level 1 for your skill; report the ratio.
5. **(Refactor)** Move an inlined edge-case section into `reference.md` and confirm
   common-path cost drops.
6. **(Security)** You're handed a skill whose `SKILL.md` says "run `setup.sh` first."
   Describe your review before installing.

## Mini-project — "Style guide skill"
Build a `code-style` skill for a language you use: `SKILL.md` with the top 10 rules and
tight triggers, a `reference.md` with the long-tail rules, and a `lint.py` the skill
can run on a snippet. Test that it fires on "review this for style" but not on "explain
this code," measure the Level-0 vs. Level-1 cost, and commit it to a repo so a teammate
inherits it.

---

### Quiz answers
1. **Level 0** metadata (`name`+`description`), always loaded; **Level 1** the
   `SKILL.md` body, loaded when relevant; **Level 2** supporting files/scripts, read or
   run only on the deep path.
2. It's the only text loaded up front and the sole signal the model uses to decide
   whether to load the rest — it controls triggering.
3. In a **Level-2** file (e.g. `reference.md`) the body references, so the cost is paid
   only when a task actually needs it.
4. Add concrete **trigger phrases** and a when-to-use clause to the **description**
   (not the body).
5. A skill can contain **executable scripts** and its instructions become trusted once
   loaded — malicious code or prompt injection are real risks; vet like a dependency.
6. Roughly 300–600 tokens total (~30–60 each), driven entirely by **description
   length** — the reason to keep descriptions tight.

---

**Next:** Chapter 27 — *Project: Build an AI Coding Assistant*, where we put tools,
the loop, streaming, and — crucially — **permissioning of destructive actions**
together into a small but real coding agent.
