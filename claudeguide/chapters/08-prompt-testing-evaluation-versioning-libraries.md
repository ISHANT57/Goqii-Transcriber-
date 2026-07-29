# Chapter 8 — Prompt Testing, Evaluation, Versioning & Libraries

> **Part II — Prompt & Context Engineering · Chapter 8 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain **why prompts need engineering rigor** — versioning, tests, and evaluation —
   and why "it looked good when I tried it" is not a quality bar.
2. Build an **evaluation set** (eval set) for a prompt: choose cases, define what
   "correct" means, and cover the failure modes that matter.
3. Choose between **automatic**, **human**, and **LLM-as-judge** evaluation, and apply
   LLM-as-judge without falling into its well-known traps.
4. **Regression-test** and **version** prompts so a "small tweak" can't silently break
   production, and organize reusable prompts into a **library**.
5. Measure the three axes that decide whether a prompt ships — **quality, cost, and
   latency** — and wire prompt evals into **CI**.

## Prerequisites
- Chapters 1–2 (models, effort, token cost) and Chapter 7 (prompts and chains as
  engineered artifacts).
- Basic Python (the eval-harness sketch in §8.6 is Python).

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P8.1** — Build a 20–30 case eval set for one production prompt, with an automatic
  grader where possible and a rubric where not; report pass rate, cost, and p95 latency.
- **P8.2** — Add an LLM-as-judge grader for a subjective quality dimension, then
  *validate the judge* against human labels before trusting it.

## Exercises
Six, from recall to designing a CI gate.

## Common mistakes this chapter inoculates against
- Shipping prompt changes on vibes — no eval set, no baseline, no regression check.
- Building an eval set of only easy, happy-path cases (that everything passes).
- Trusting an LLM judge you never validated against human judgment.
- Optimizing quality while ignoring the cost and latency the change quietly added.
- Overwriting prompts in place with no version history, so you can't roll back or
  attribute a regression.

---

## 8.1 Why prompts need engineering rigor

A prompt is **code**: it's an input that deterministically-ish drives a system whose
output your users depend on. Yet prompts are routinely treated as disposable text —
edited live, never versioned, never tested. The result is a familiar failure: someone
"improves" a prompt, a different set of inputs now breaks, and nobody notices until
users do.

Three properties of LLM systems make rigor *more* necessary than for ordinary code, not
less:

- **Non-determinism.** The same prompt can produce different outputs across runs. You
  can't verify behaviour by eyeballing one example; you need a *distribution* over many
  cases.
- **Diffuse failure surface.** A prompt change that fixes one case can regress ten
  others you didn't think to check. There's no compiler to catch it.
- **Silent cost/latency drift.** Adding "think carefully and consider all edge cases"
  might improve quality — and double your token bill and latency. Without measurement,
  you can't see the trade you just made.

> **The reframing:** *treat prompts like any other production dependency — versioned,
> tested against a fixed eval set, and gated in CI.* Vibes are how you write the first
> draft; evals are how you ship the tenth.

---

## 8.2 Building an eval set

An **eval set** is a fixed collection of test cases — inputs paired with a way to judge
the output — that you run a prompt against to measure its quality. It is the single most
valuable asset in prompt engineering, because *every* later technique (regression tests,
CI gates, comparing model tiers, tuning effort) depends on having one.

### What goes in a case

Each case is, minimally: an **input**, and a **grader** (something that decides
pass/fail or a score). Depending on the task you may also store an **expected output**
or a **rubric**.

### Choosing cases: cover the space that matters

A good eval set is not "20 random examples." Deliberately include:

- **Happy path** — the common, representative inputs.
- **Edge cases** — empty input, huge input, malformed input, boundary values.
- **Known failure modes** — every bug you've ever fixed becomes a permanent regression
  case (this is how the set earns its keep over time).
- **Adversarial / safety cases** — prompt-injection attempts, off-topic requests,
  inputs that tempt the model to hallucinate.
- **Distribution-representative volume** — enough cases that a pass-rate number is
  meaningful, weighted toward what real traffic looks like.

> **Heuristic:** *start with 20–50 hand-picked cases you understand deeply, not 5,000
> you don't.* A small, well-curated, correctly-labeled set beats a huge noisy one — the
> same "right information, not most" discipline from Chapter 7, applied to test data.

### Defining "correct"

The hard part is usually the grader, and how you grade depends on the task's *verifiability*:

| Output type | How to grade | Example |
|---|---|---|
| **Exact / structured** | Programmatic equality, schema/JSON validation | Classification label; extracted fields |
| **Constrained** | Rules/assertions (contains X, matches regex, valid SQL that runs) | "Must cite a source"; "must be valid JSON" |
| **Open-ended / subjective** | Rubric scored by human or LLM judge | Summary quality; tone; helpfulness |

Push as much grading as you can toward the **top** of that table — programmatic checks
are cheap, fast, deterministic, and trustworthy. Reserve human/LLM judgment for the
genuinely subjective dimensions that resist a rule.

---

## 8.3 Automatic vs. human evaluation

**Automatic evaluation** runs a deterministic grader in code: string match, schema
validation, "does the generated SQL execute and return the right rows," an assertion
that a required field is present. **Human evaluation** puts a person in the loop to
score against a rubric.

```mermaid
flowchart TD
    O[Model output] --> Q{Verifiable<br/>programmatically?}
    Q -- yes --> A[Automatic grader<br/>fast · cheap · deterministic]
    Q -- no --> S{Subjective but<br/>need scale?}
    S -- no --> H[Human eval<br/>gold standard · slow · costly]
    S -- yes --> J[LLM-as-judge<br/>scalable · needs validation]
    J -. validate against .-> H
```

| | Automatic | Human | LLM-as-judge |
|---|---|---|---|
| **Speed** | Instant | Slow | Fast |
| **Cost** | ~Free | Expensive | Cheap-ish (API tokens) |
| **Scale** | Unlimited | Limited | High |
| **Trust** | High (for verifiable tasks) | Highest (the gold standard) | Medium — must be validated |
| **Best for** | Structured/constrained outputs | Ground-truth labels; subjective calls | Subjective quality at scale |

The professional pattern is a **pyramid**: automatic graders catch the bulk cheaply;
LLM-as-judge scales the subjective middle; a small amount of human evaluation anchors
the whole thing to ground truth and validates the judge.

---

## 8.4 LLM-as-judge and its pitfalls

**LLM-as-judge** uses a model to grade another model's output against a rubric — "score
this summary 1–5 for faithfulness to the source; explain, then give the number." It's
the only practical way to score subjective quality at scale. It's also easy to get
wrong, and a bad judge gives you *confident, precise, wrong* numbers.

### Known biases and pitfalls

- **Position bias.** In pairwise "which is better, A or B?" comparisons, judges tend to
  favor whichever option is presented first (or, on some models, last). **Mitigation:**
  run both orders and average, or randomize order.
- **Verbosity / length bias.** Judges often rate longer, more elaborate answers higher
  even when a concise answer is better. **Mitigation:** rubric that explicitly rewards
  concision; control for length.
- **Self-preference bias.** A judge may favor outputs from the same model family or in
  its own style. **Mitigation:** be aware of it; validate against humans; consider a
  different judge model than the one under test.
- **Miscalibration / vagueness.** "Rate 1–10" without anchors yields noisy,
  incomparable scores. **Mitigation:** a concrete rubric with described anchors for each
  level; prefer few discrete levels over a fine numeric scale; ask for a **reason before
  the score** (Chapter 6 — the reasoning improves the judgment and is auditable).
- **Sycophancy / leniency.** Judges can be too generous. **Mitigation:** adversarial
  framing ("find the strongest reason this fails"); calibrate the threshold against
  human labels.

> **The cardinal rule of LLM-as-judge:** *validate the judge before you trust it.* Grade
> a sample of cases with humans, then check that the judge agrees with the humans at an
> acceptable rate. An unvalidated judge is a random-number generator with good
> grammar. And prefer a judge on a **fresh context**, independent of the generating call
> (the external-critique principle from Chapter 2).

---

## 8.5 Regression testing and versioning prompts

### Regression testing

Every eval set is a **regression suite** the moment you run it against a baseline. The
workflow:

1. Establish a **baseline** score (pass rate, mean rubric score, cost, latency) for the
   current prompt on the eval set.
2. Make a change (new wording, higher effort, different model, an added few-shot
   example).
3. Re-run the **entire** set. Compare against baseline on *all* axes.
4. Ship only if quality improved (or held) **and** cost/latency stayed within budget —
   and no previously-passing case regressed.

The critical discipline: a change that fixes your target case but silently breaks three
others is a **net regression**. You only see it because the eval set holds the other
cases fixed. This is precisely why every past bug becomes a permanent case (§8.2).

### Versioning strategies

Prompts must be **versioned like code**, so you can diff, roll back, and attribute a
regression to a specific change.

| Strategy | What it looks like | Best for |
|---|---|---|
| **In-repo, in-code** | Prompt strings/templates in version control next to the code | Small teams; prompts tightly coupled to code |
| **In-repo, as files** | `prompts/summarize.v3.md` etc.; loaded at runtime | Cleaner diffs; non-engineers can edit |
| **Prompt registry / management tool** | A service storing versioned prompts, fetched by ID+version | Large teams; editing without redeploying; A/B rollout |

Two rules regardless of mechanism:

- **Never mutate a shipped version in place.** Create `v4`; keep `v3` retrievable. A
  live incident is the wrong time to discover you can't roll back.
- **Pin the model and key params with the prompt.** A prompt's behaviour is a function
  of *prompt + model + effort + temperature*. "Prompt v3" is meaningless if the model
  silently changed underneath it — record the whole tuple.

---

## 8.6 A minimal Python eval harness

The concepts above collapse into a small, boring, essential loop: run each case, grade
it, aggregate quality **and** cost **and** latency. Here's a sketch you can grow into a
real harness (illustrative — adapt the client call to the current SDK, Chapter 10):

```python
import time, json
from dataclasses import dataclass, field
from statistics import mean, quantiles

# --- an eval case: input + a grader function -------------------------------
@dataclass
class Case:
    name: str
    inputs: dict
    grade: callable          # (output_text) -> bool | float
    tags: list = field(default_factory=list)

# --- automatic graders (cheap, deterministic) ------------------------------
def is_valid_json(text):
    try: json.loads(text); return True
    except Exception: return False

def label_equals(expected):
    return lambda out: out.strip().lower() == expected.lower()

# --- LLM-as-judge grader (validate before trusting!) -----------------------
def llm_judge(rubric):
    def _grade(out):
        # Independent, fresh-context call. Ask for reason THEN score.
        # Run pairwise comparisons in both orders to cancel position bias.
        verdict = call_model(                      # your SDK wrapper
            system="You are a strict grader. Reason first, then output "
                   "a single integer 1-5 on the last line.",
            user=f"RUBRIC:\n{rubric}\n\nOUTPUT TO GRADE:\n{out}",
            model="claude-sonnet-5", effort="medium",
        )
        return int(verdict.text.splitlines()[-1])   # 1..5
    return _grade

# --- the harness: run every case, capture quality/cost/latency -------------
def run_eval(prompt_version, cases, model, effort):
    rows = []
    for c in cases:
        t0 = time.perf_counter()
        resp = call_model(system=prompt_version, user=json.dumps(c.inputs),
                          model=model, effort=effort)
        latency = time.perf_counter() - t0
        score = c.grade(resp.text)
        rows.append({
            "case": c.name,
            "score": float(score),
            "latency_s": latency,
            "in_tokens": resp.usage.input_tokens,
            "out_tokens": resp.usage.output_tokens,     # output+thinking = the pricey ones
            "cost_usd": estimate_cost(resp.usage, model),
        })
    # aggregate the THREE axes that decide whether it ships
    return {
        "prompt_version": prompt_version_id, "model": model, "effort": effort,
        "pass_rate": mean(r["score"] for r in rows),
        "cost_usd_total": sum(r["cost_usd"] for r in rows),
        "p95_latency_s": quantiles([r["latency_s"] for r in rows], n=20)[18],
        "failures": [r["case"] for r in rows if r["score"] < 1.0],
    }

# --- regression gate: new run must beat baseline on quality, hold on cost --
def regression_gate(baseline, candidate, max_cost_ratio=1.15):
    ok_quality = candidate["pass_rate"] >= baseline["pass_rate"]
    ok_cost    = candidate["cost_usd_total"] <= baseline["cost_usd_total"] * max_cost_ratio
    no_new_fail = set(candidate["failures"]) <= set(baseline["failures"])
    return ok_quality and ok_cost and no_new_fail
```

The shape is what matters, not the exact lines: **every case graded; quality, cost, and
latency captured together; a gate that compares a candidate to a baseline on all three
and blocks new failures.** Notice the harness records `prompt_version + model + effort` —
the full behaviour tuple from §8.5.

---

## 8.7 Measuring quality, cost & latency — and CI for prompts

### The three axes

A prompt change is never judged on quality alone. Three numbers decide whether it ships:

- **Quality** — pass rate / mean rubric score on the eval set.
- **Cost** — tokens (remember output+thinking tokens are the expensive ones, ~5× input,
  Chapters 1–2) and dollars per case, at expected volume.
- **Latency** — not the mean but the **tail** (p95/p99), because that's what users feel.

An "improvement" that lifts quality 3% while doubling cost and adding two seconds of p95
latency may be a *bad* trade at scale. You cannot make that call without all three
numbers side by side — which is exactly what the harness in §8.6 emits.

### CI for prompts

Wire the eval set into continuous integration so prompt changes are gated like code
changes:

```mermaid
flowchart LR
    A[PR edits a prompt] --> B[CI runs eval set<br/>quality · cost · latency]
    B --> C{Beats baseline on quality<br/>within cost/latency budget<br/>no new failures?}
    C -- yes --> D[Merge allowed]
    C -- no --> E[Block + report<br/>which cases regressed]
```

Practical notes for prompt CI:

- **Manage non-determinism.** Run each case a few times (or fix sampling where
  supported) and gate on an aggregate, not a single flaky run. Set thresholds with a
  margin so normal variance doesn't red-flag a good change.
- **Keep it affordable.** A full eval on every commit can be costly; run a fast subset
  on each push and the full set nightly or pre-release. Cache stable prompt prefixes
  (Chapter 7) to cut eval cost.
- **Report, don't just pass/fail.** Emit which specific cases regressed and the
  cost/latency delta, so a red build is actionable, not mysterious.

### Prompt libraries and templates

As prompts multiply, promote the good ones into a **library**: reusable, parameterized
**templates** (a well-tested extraction prompt, a validated judge prompt, a standard
system-prompt header) that carry their eval sets and version history with them. A prompt
in the library is one that has *earned trust* — it has a test suite, a baseline, and a
version. This is the organizational payoff of everything above: your team stops
re-deriving prompts from scratch and starts composing from vetted, measured building
blocks.

---

## Summary

- Prompts are **production dependencies**: non-deterministic, with a diffuse failure
  surface and silent cost/latency drift. "It looked good once" is not a quality bar —
  measure a distribution.
- An **eval set** (20–50 well-curated, deliberately-labeled cases spanning happy path,
  edges, known failures, and adversarial inputs) is the foundational asset everything
  else depends on.
- Grade with the cheapest trustworthy method: **automatic** for verifiable outputs,
  **human** as the gold-standard anchor, **LLM-as-judge** to scale the subjective middle
  — but **validate the judge** and mitigate its biases (position, verbosity,
  self-preference, miscalibration, leniency).
- **Regression-test** every change against a baseline on all axes; a fix that breaks
  other cases is a net regression. **Version** prompts like code, never mutate in place,
  and pin `prompt + model + effort`.
- Judge every change on **quality, cost, and tail latency together**, and gate prompt
  changes in **CI**. Promote vetted prompts into a **library** of tested, versioned
  templates.

## Key takeaways
1. No eval set, no shipping. It's the asset every other technique needs.
2. Push grading toward programmatic checks; reserve human/LLM judgment for the truly
   subjective — and validate the judge against humans.
3. Every past bug becomes a permanent regression case.
4. Quality, cost, and p95 latency are one decision, not three — measure them together.

## Cheat sheet

| Situation | Move |
|---|---|
| Starting evals for a prompt | 20–50 curated cases: happy path + edges + past bugs + adversarial |
| Output is structured/verifiable | Automatic grader (equality, schema, "does it run") |
| Output is subjective, need scale | LLM-as-judge — with a rubric, reason-before-score, order-swapped |
| About to trust an LLM judge | Validate it against human labels first |
| Changing a prompt | Re-run full eval; compare quality **and** cost **and** p95; block new failures |
| Storing prompts | Version like code; never mutate in place; pin model+effort |
| Prompt reused across the org | Promote to a library template with its eval set attached |
| Wiring into CI | Fast subset per push, full set nightly; gate on aggregates with margin |

## Quiz (answers below)
1. Give two properties of LLM systems that make prompt testing *more* necessary than
   for ordinary code.
2. What four categories of case should a good eval set deliberately include?
3. When should you grade automatically vs. with an LLM judge vs. with a human?
4. Name three LLM-as-judge biases and a mitigation for each.
5. Why must a regression run compare *all* cases, not just the one you were trying to
   fix?
6. Why is p95 latency, not mean latency, the number to gate on?

## Interview questions (what a strong answer covers)
1. **"How do you know a prompt change is actually an improvement?"** — Fixed eval set;
   baseline; re-run all cases; compare quality + cost + p95 latency; block new
   failures; manage non-determinism with repeats/aggregates.
2. **"Walk me through building an eval set for a summarization prompt."** — Curated
   cases across happy/edge/failure/adversarial; rubric for subjective quality; some
   programmatic checks (length, required facts); human-labeled anchor sample; LLM judge
   validated against it.
3. **"What are the failure modes of LLM-as-judge and how do you counter them?"** —
   Position, verbosity, self-preference, miscalibration, leniency; swap order, control
   length, concrete rubric with anchors, reason-before-score, validate against humans,
   fresh-context independent judge.
4. **"How do you version prompts and prevent regressions in production?"** — Version
   like code, never mutate in place, pin prompt+model+effort; eval set as regression
   suite; CI gate; past bugs become permanent cases; rollback capability.
5. **"A prompt tweak lifts quality 3% but doubles cost and adds latency. Ship it?"** —
   It's one trade-off across three axes; depends on volume, margin, and where the p95
   lands; measure all three; maybe apply only on a route that needs it.

## Practice exercises
1. **(Recall)** List the three axes every prompt change is judged on and why each
   matters.
2. **(Design)** Build a 25-case eval set for a "classify support ticket into 8
   categories" prompt. Which cases are automatically gradable, and what edge/adversarial
   cases do you add?
3. **(Judge)** Write an LLM-as-judge rubric for "faithfulness of a summary to its
   source" that mitigates verbosity and position bias, and describe how you'd validate
   it.
4. **(Regression)** A prompt change fixes case #12 but now fails #4 and #19 that
   previously passed. Is this shippable? Explain the decision rule.
5. **(Trade-off)** Your eval shows Opus at `high` scores 6% above Sonnet at `medium` but
   costs 5× and adds 1.5s p95. Under what conditions do you ship each?
6. **(CI)** Design a CI gate for prompt PRs: what runs on each push vs. nightly, how you
   handle non-determinism, and what a failing build must report to be actionable.

## Mini-project — "Prompt eval harness + CI gate"
Extend the §8.6 sketch into a working tool for one real prompt:
1. Assemble a 20–30 case eval set (mix of automatic and rubric-graded cases; include at
   least three past-bug cases and two adversarial ones).
2. Add an LLM-as-judge grader for one subjective dimension, and **validate it** against
   your own human labels on a 10-case sample; report agreement.
3. Emit a report with pass rate, total cost, and p95 latency; store it as the
   **baseline**.
4. Change the prompt (or bump effort/model) and re-run; implement the `regression_gate`
   so the change is accepted only if it beats baseline on quality within a cost/latency
   budget and adds no new failures.
5. Stretch: wire it as a CI check that runs a fast subset on each push and the full set
   nightly. You now have the backbone every serious prompt team runs on.

---

### Quiz answers
1. Any two of: non-determinism (same prompt → varying output, so one example proves
   nothing); diffuse failure surface (a fix can silently regress other cases, no
   compiler to catch it); silent cost/latency drift (a quality tweak can double the
   bill/latency invisibly).
2. Happy path, edge cases, known failure modes (past bugs), and adversarial/safety cases
   — weighted to represent real traffic.
3. Automatic when the output is programmatically verifiable (structured/constrained);
   human as the gold-standard anchor and for subjective ground truth; LLM-as-judge to
   scale subjective grading — but only after validating it against human labels.
4. Any three: position bias → swap/randomize order and average; verbosity bias → rubric
   rewarding concision, control length; self-preference → use a different judge model,
   validate; miscalibration → concrete anchored rubric, few discrete levels,
   reason-before-score; leniency → adversarial framing, calibrate threshold to humans.
5. Because a change that fixes the target case can regress others you didn't
   individually check; only holding the whole set fixed reveals the net effect, and a
   net regression shouldn't ship.
6. Because users experience the tail, not the average; a good mean can hide a painful
   p95/p99, and that's what determines perceived responsiveness and timeouts.

---

**Next:** Chapter 9 — *Claude Code: The Agentic Coding Environment*, where the prompting,
context-engineering, and evaluation disciplines from Part II come alive inside a real
tool — an agent that reads your codebase, plans, edits, runs tests, and verifies its own
work.
