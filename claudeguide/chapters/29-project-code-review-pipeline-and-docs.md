# Chapter 29 — Project: Code Review Pipeline & Automated Documentation

> **Part XII — Chapter 29 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Build a **code-review pipeline** that analyzes a diff across independent dimensions
   — correctness, security, and performance — in parallel.
2. Apply the **report-everything-then-filter** pattern: generate findings liberally,
   then verify each one adversarially before it reaches a human.
3. Separately build an **automated documentation generator** that produces accurate
   docs from code and refuses to invent behavior the code doesn't have.
4. **Integrate the pipeline into CI** so it runs on every pull request, with a clean
   pass/fail signal and inline comments.
5. Reason about the **token cost** of reviewing real diffs and keep it bounded.

## Prerequisites

- Chapter 28 (orchestrator, fan-out, fresh-context adversarial verification).
- Chapter 11 (tool use) and Chapter 2 (self-reflection vs. external critique).
- Familiarity with `git diff`, unified-diff format, and a CI system (examples use
  GitHub Actions).

## Estimated build time

- **Core pipeline:** 3–4 hours. **With CI wiring and the docs generator:** ~6 hours.

## What you'll build

A CLI tool, `review.py`, that takes a git diff, fans it out to three specialist
reviewers, has a skeptical verifier confirm or reject each finding, prints a filtered
report, and exits non-zero if any confirmed finding is blocking. Plus `gendocs.py`,
which turns a source file into accurate reference documentation. Both wire into a
GitHub Actions workflow.

## Exercises

Five exercises, from a recall table to designing a false-positive budget.

## Common mistakes this chapter inoculates against

- Reviewing everything in **one prompt**, so a security issue and a style nit get the
  same shallow attention.
- Reporting **every** first-pass finding — drowning the human in false positives until
  they ignore the tool entirely.
- Letting the docs generator **hallucinate** behavior, parameters, or exceptions the
  code doesn't actually have.
- Feeding the **whole repository** into context on every PR when only the diff (plus a
  little surrounding code) matters.

---

## 29.1 The core idea: report everything, then filter

A naive reviewer prompt ("find bugs in this diff") faces a dilemma. Tell it to be
strict and it floods you with false positives; tell it to be conservative and it
misses real bugs. Both destroy trust — a noisy reviewer gets muted, a lax one gets
ignored.

The resolution is a **two-phase** design borrowed directly from Chapter 2's
self-reflection-vs-critique distinction:

1. **Report everything (high recall).** Each specialist reports *every* plausible
   concern, even uncertain ones. We optimize for missing nothing.
2. **Filter adversarially (high precision).** A separate, fresh-context verifier
   examines each finding and asks: *is this real, in this diff, and worth a human's
   attention?* Only confirmed findings survive.

This separates the two goals — recall and precision — into two stages that can each be
tuned independently. It's the same move as multi-agent verification, applied to review
findings instead of build outputs.

> **Why not just prompt for "high precision" directly?** Because a single model
> balancing recall and precision in one pass does neither well. Splitting them lets the
> reporter be paranoid and the verifier be strict — and the verifier's *fresh context*
> means it isn't anchored by the reporter's reasoning.

---

## 29.2 The pipeline

```mermaid
flowchart TD
    D[git diff] --> S[Chunk + attach context]
    S --> C[Correctness reviewer<br/>Sonnet · high]
    S --> SEC[Security reviewer<br/>Opus · high]
    S --> PERF[Performance reviewer<br/>Sonnet · medium]
    C --> AGG[(Raw findings)]
    SEC --> AGG
    PERF --> AGG
    AGG --> V[Adversarial verifier<br/>Opus · fresh context<br/>confirm / reject each]
    V --> R[Filtered report<br/>+ CI exit code]
    D --> G[Docs generator<br/>separate path]
    G --> DOC[Reference docs]
```

Two independent paths share the diff: the **review pipeline** (top) and the **docs
generator** (bottom). They don't depend on each other; a PR can trigger both.

---

## 29.3 Setup

```bash
mkdir review-pipeline && cd review-pipeline
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install anthropic
export ANTHROPIC_API_KEY=sk-ant-...
```

Get the diff the pipeline reviews. Against a PR base branch:

```bash
git diff origin/main...HEAD > changes.diff
```

---

## 29.4 Preparing the diff (context matters)

A reviewer needs enough surrounding code to judge a change, but not the whole repo.
Unified diffs already include a few lines of context; `-U15` widens that window so the
model can see the function a change lives in.

```python
import subprocess, os, json, anthropic
from concurrent.futures import ThreadPoolExecutor

client = anthropic.Anthropic()

def get_diff(base="origin/main") -> str:
    # -U15 gives 15 lines of surrounding context per hunk.
    return subprocess.run(
        ["git", "diff", f"{base}...HEAD", "-U15"],
        capture_output=True, text=True, check=True).stdout
```

For very large diffs, chunk by file and review each file's hunks separately so no
single request approaches the context limit — and so a huge, unrelated file doesn't
dilute attention on the risky one. The principle from Chapter 1 holds: a full context
window is not an effective one.

---

## 29.5 The specialist reviewers

Each reviewer sees the **same diff** but through a different lens, at a tier matched to
the stakes. Security gets `Opus` because a missed vulnerability is the most expensive
error; style-level performance nits get `Sonnet` at `medium`.

```python
REVIEWERS = {
    "correctness": ("claude-sonnet-5", "high",
        "You review ONLY correctness: logic errors, off-by-one, null/None handling, "
        "race conditions, incorrect error handling, broken invariants."),
    "security": ("claude-opus-4-8", "high",
        "You review ONLY security: injection, authz/authn gaps, secrets in code, "
        "unsafe deserialization, path traversal, SSRF, missing input validation."),
    "performance": ("claude-sonnet-5", "medium",
        "You review ONLY performance: N+1 queries, needless allocation in hot paths, "
        "quadratic loops, blocking I/O on async paths, missing indexes."),
}

REPORT_INSTR = """Report EVERY plausible {dim} concern in the diff, even low-confidence
ones — recall matters here, another stage filters. For each, return JSON:
{{"dim":"{dim}","file":"...","line":"...","severity":"blocking|warning|nit",
"claim":"...","evidence":"quote the exact changed line(s)"}}.
Return ONLY a JSON list. Empty list if nothing."""

def review_one(dim, diff) -> list[dict]:
    model, effort, role = REVIEWERS[dim]
    resp = client.messages.create(
        model=model, max_tokens=3000,
        system=role + "\n\n" + REPORT_INSTR.format(dim=dim),
        messages=[{"role": "user", "content": f"Diff:\n```diff\n{diff}\n```"}],
        extra_body={"thinking": {"type": "adaptive"},
                    "output_config": {"effort": effort}},
    )
    text = "".join(b.text for b in resp.content if b.type == "text")
    return json.loads(text)

def review_all(diff) -> list[dict]:
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = pool.map(lambda d: review_one(d, diff), REVIEWERS)
    return [f for sub in results for f in sub]
```

Notice each reviewer is told to review **only** its dimension. Narrow scope produces
sharper findings than a single "review this code" prompt, and it forces every finding
to **quote the exact changed line** as evidence — which the verifier needs next.

---

## 29.6 Adversarial verification (the filter)

Now the precision stage. The verifier gets a **fresh context**, sees each finding *and*
the diff, and must justify keeping or dropping it. Crucially, it's told the reporters
were deliberately over-eager, so its job is to **reject** noise.

```python
VERIFIER = """You are a strict, adversarial verifier with FRESH context. The reviewers
were told to over-report, so MANY findings are false positives. For EACH finding
decide: is the issue REAL, present IN THIS DIFF (not pre-existing), and worth a human's
time? Reject vague, speculative, or out-of-scope findings. Return ONLY JSON:
{"kept":[{...finding..., "why_real":"..."}], "rejected_count": N}"""

def verify(findings, diff) -> dict:
    if not findings:
        return {"kept": [], "rejected_count": 0}
    resp = client.messages.create(
        model="claude-opus-4-8", max_tokens=3000,
        system=VERIFIER,
        messages=[{"role": "user",
                   "content": f"FINDINGS:\n{json.dumps(findings)}\n\nDIFF:\n{diff}"}],
        extra_body={"thinking": {"type": "adaptive"},
                    "output_config": {"effort": "high"}},
    )
    return json.loads("".join(b.text for b in resp.content if b.type == "text"))
```

The verifier does the opposite job from the reporters: they maximize recall, it
maximizes precision. Because it doesn't share their reasoning, it catches the two
commonest false positives — **pre-existing issues** the diff didn't introduce, and
**speculative** concerns with no evidence in the changed lines.

---

## 29.7 The report and CI exit code

CI needs a machine signal, not prose. Exit non-zero only on **confirmed blocking**
findings — warnings and nits inform but don't fail the build (tune this to your team's
tolerance).

```python
def main():
    diff = get_diff(os.environ.get("BASE_REF", "origin/main"))
    if not diff.strip():
        print("No changes to review."); return 0
    result = verify(review_all(diff), diff)
    kept = result["kept"]
    blocking = [f for f in kept if f["severity"] == "blocking"]

    print(f"\n{'='*60}\nCode Review: {len(kept)} confirmed "
          f"({result['rejected_count']} filtered out)\n{'='*60}")
    for f in sorted(kept, key=lambda x: x["severity"]):
        print(f"[{f['severity'].upper()}] ({f['dim']}) {f['file']}:{f['line']}")
        print(f"    {f['claim']}\n    why: {f['why_real']}\n")
    return 1 if blocking else 0

if __name__ == "__main__":
    raise SystemExit(main())
```

The report leads with **how many findings were filtered out**. That number is a trust
signal: it shows the human the tool is discriminating, not just dumping raw model
output. A pipeline that reports "12 confirmed, 47 filtered" earns more trust than one
that reports 59 undifferentiated concerns.

---

## 29.8 CI integration

A GitHub Actions workflow that runs on every PR:

```yaml
# .github/workflows/ai-review.yml
name: AI Code Review
on: pull_request
jobs:
  review:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }          # need history for the diff
      - uses: actions/setup-python@v5
        with: { python-version: "3.12" }
      - run: pip install anthropic
      - env:
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}
          BASE_REF: origin/${{ github.base_ref }}
        run: python review.py
```

`fetch-depth: 0` is required — a shallow clone can't compute the diff against the base
branch. To post findings as **inline PR comments** rather than log output, have
`review.py` call the GitHub API (`POST /repos/{o}/{r}/pulls/{n}/reviews`) with each
kept finding mapped to its file and line. Keep the failing exit code as the gate.

> **CI cost guardrail:** review the **diff only**, never the whole repo, and skip
> auto-generated or vendored paths (`package-lock.json`, `dist/`) in the workflow.
> Reviewing a lockfile is pure token waste.

---

## 29.9 Token cost of a real review

A concrete estimate for a **medium PR** (~300 changed lines, ~4K tokens of diff with
`-U15` context):

| Stage | Calls | Input tokens (approx) | Notes |
|---|---|---|---|
| 3 reviewers | 3 | ~4K each = 12K | Same diff to each; parallel |
| Verifier | 1 | ~6K (findings + diff) | Fresh context |
| **Total input** | 4 | **~18K** | Plus reasoning + output tokens |

Output and thinking tokens dominate the bill (recall from Chapter 1 they're ~5×
input). Practical levers, highest impact first:

- **Prompt caching** (Chapter 22): the diff is sent to three reviewers — cache the
  shared prefix so you pay full price once, cached-rate twice.
- **Right-size tiers:** only security needs `Opus`; correctness and performance run on
  `Sonnet`. Don't put `Opus` on all three reflexively.
- **Chunk large diffs** so you never pay for context the model can't use effectively.
- **Skip trivial PRs:** a diff under N lines or touching only docs/tests can bypass the
  full pipeline.

A tuned pipeline reviews a typical PR for a few cents — cheap next to an engineer's
time, *if* you don't let it review lockfiles at `Opus`/`max`.

---

## 29.10 The documentation generator

The second, independent path. Its one hard rule: **document only what the code does;
never invent behavior.** Hallucinated docs are worse than no docs because they're
confidently wrong.

```python
DOC_SYSTEM = """You generate reference documentation from source code. STRICT RULES:
- Document ONLY behavior visible in the code. Never invent parameters, return values,
  exceptions, or side effects that the code does not show.
- If the code's intent is genuinely unclear, write "Behavior unclear from source"
  rather than guessing.
- For each public function/class: signature, one-line purpose, parameters (from the
  actual signature), return value, raised exceptions (only those actually raised),
  and a minimal usage example consistent with the signature."""

def gen_docs(source_path: str) -> str:
    code = open(source_path, encoding="utf-8").read()
    resp = client.messages.create(
        model="claude-sonnet-5", max_tokens=4000,
        system=DOC_SYSTEM,
        messages=[{"role": "user",
                   "content": f"File `{source_path}`:\n```python\n{code}\n```\n"
                              f"Generate Markdown reference docs."}],
        extra_body={"thinking": {"type": "adaptive"},
                    "output_config": {"effort": "medium"}},
    )
    return "".join(b.text for b in resp.content if b.type == "text")
```

The anti-hallucination discipline lives entirely in the **constraints**: document only
what's visible, say "unclear" instead of guessing, derive parameters from the real
signature. For higher assurance, add an adversarial verification pass here too — a
fresh-context checker that reads the code and the generated docs and flags any claim
the code doesn't support. It's the same pattern as the review filter, pointed at docs.

> **Trade-off — generate vs. maintain.** Auto-docs shine for *reference* material that
> tracks code mechanically (signatures, parameters). They're weaker for *conceptual*
> docs (why a design exists, how pieces fit) — the code doesn't contain that intent.
> Use generation for the tedious 80%; keep humans on the architectural narrative.

---

## 29.11 Testing and pitfalls

**Test the filter, not just the finder.** Feed the pipeline a diff with a **known**
SQL-injection and confirm it survives verification as `blocking`. Then feed a clean
refactor and confirm the verifier rejects any findings down to an empty report. A
pipeline that can't produce a clean pass on clean code will be ignored.

| Pitfall | Symptom | Mitigation |
|---|---|---|
| Whole-repo context | Slow, expensive, unfocused | Diff-only, `-U15`, chunk by file |
| No filter stage | Alert fatigue, tool muted | Adversarial verifier before reporting |
| Uniform tiers | Overpaying on nits | Opus for security only; Sonnet elsewhere |
| Doc hallucination | Confident wrong docs | Strict "only what's visible" + verify pass |
| Failing on warnings | Noisy red builds | Exit non-zero on **confirmed blocking** only |
| Reviewing generated files | Wasted tokens | Skip lockfiles/`dist/` in CI |

---

## Summary

- The pipeline's core is **report-everything-then-filter**: reporters maximize recall,
  a fresh-context verifier maximizes precision. Splitting the goals beats asking one
  pass to balance them.
- Fan out across **independent dimensions** (correctness/security/performance) at
  **tiers matched to stakes** — Opus for security, Sonnet elsewhere.
- **CI integration** needs the full history (`fetch-depth: 0`), a diff-only scope, and
  a clean pass/fail exit code driven by confirmed blocking findings.
- **Token cost** is dominated by output/thinking tokens; control it with caching,
  right-sized tiers, chunking, and skipping trivial or generated files.
- The **docs generator** is a separate path whose discipline is entirely in its
  constraints: document only visible behavior, never invent, verify adversarially.

## Key takeaways

1. Recall and precision are two stages, not one prompt.
2. The "filtered out" count is a trust signal — surface it.
3. Match reviewer tier to the cost of the error, not uniformly.
4. Auto-docs excel at reference, not architectural intent — and must never hallucinate.

## Cheat sheet

| You want… | Do this |
|---|---|
| Fewer false positives without missing bugs | Report-everything → adversarial filter |
| Sharp findings | One dimension per reviewer; require quoted evidence |
| A CI gate | Non-zero exit on confirmed blocking; `fetch-depth: 0` |
| Lower cost | Diff-only, prompt caching, tier per dimension, skip generated files |
| Trustworthy docs | "Document only what's visible"; add a verify pass |
| Inline PR comments | Map kept findings to file/line via the PR reviews API |

## Quiz (answers below)

1. Why split reporting and filtering into two stages instead of one strict prompt?
2. Why does the verifier need fresh context rather than seeing the reporters' reasoning?
3. Which reviewer dimension justifies the Opus tier here, and why?
4. What CI setting is required to diff against the base branch, and why?
5. What single rule keeps the docs generator from hallucinating?
6. Which token type dominates the pipeline's cost, and name two ways to reduce it.

## Interview questions (what a strong answer covers)

1. **"How do you stop an AI reviewer from being ignored?"** — Two-phase recall/precision
   split; adversarial filter; surface the filtered-out count; fail only on confirmed
   blocking findings.
2. **"Why review each dimension separately?"** — Narrow scope produces sharper findings;
   lets you tier by stakes; parallelizable; avoids one shallow pass over everything.
3. **"How do you keep generated docs accurate?"** — Constrain to visible behavior,
   "unclear" over guessing, derive params from real signatures, add a fresh-context
   verification pass.
4. **"What drives the cost and how do you bound it?"** — Output/thinking tokens; caching
   the shared diff prefix, right-sized tiers, chunking, skipping trivial/generated files.
5. **"Where does auto-documentation fall short?"** — Conceptual/architectural intent not
   present in code; use generation for reference, humans for the narrative.

## Extension exercises

1. **(Recall)** List the three reviewer dimensions and the tier each should run at.
2. **(Build)** Add inline PR comments via the GitHub reviews API; map each kept finding
   to its file and line.
3. **(Precision)** Assemble 10 diffs with known bugs and 10 clean ones; measure your
   pipeline's precision and recall; tune the verifier prompt to hit a target.
4. **(Docs)** Add an adversarial doc-verifier that flags any documented behavior the
   code doesn't support; test it against deliberately wrong docs.
5. **(Design)** Define a "false-positive budget" (max unconfirmed findings per PR) and
   describe how you'd enforce it before the tool loses the team's trust.

---

### Quiz answers

1. A single pass balancing recall and precision does neither well; splitting lets the
   reporter be paranoid (high recall) and the verifier be strict (high precision),
   each tunable independently.
2. So it isn't anchored by the reporters' reasoning; fresh context lets it catch
   pre-existing and speculative findings the reporters rationalized.
3. **Security** — a missed vulnerability is the most expensive error, so it warrants the
   strongest tier; nits don't.
4. `fetch-depth: 0` (full history) — a shallow clone can't compute the diff against the
   base branch.
5. Document only behavior visible in the code; say "unclear" rather than guessing —
   never invent parameters, returns, or exceptions.
6. **Output/thinking tokens** (~5× input price); reduce via prompt caching, right-sized
   tiers, chunking, and skipping trivial/generated files.

---

**Next:** Chapter 30 — *Mastery: Cheat Sheets, Decision Trees, Capstone & Interview
Bank*, which synthesizes the entire book into decision trees, reference tables, an
expert interview bank, and a final capstone that combines everything you've built.
