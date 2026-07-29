# Chapter 4 — Hallucinations, Strengths, Weaknesses & the Prompt Lifecycle

> **Part I — Claude Fundamentals · Chapter 4 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain **what a hallucination is** and why it falls out inevitably from next-token
   prediction — not from a bug you can patch.
2. Classify hallucinations with a working **taxonomy** so you can name the failure in
   front of you and reach for the right fix.
3. Apply the full **mitigation stack** — grounding, retrieval, tool use, citations,
   explicit "I don't know" permission, and external verification — and know each one's
   cost and limits.
4. Reason honestly about Claude's **strengths and weaknesses** instead of over- or
   under-trusting it.
5. Understand **refusals and safety behavior**, including the `refusal` stop reason, and
   respond to them correctly.
6. Run a prompt through its full **lifecycle** — design → draft → test → evaluate →
   version → monitor — the way you'd run any production artifact.

## Prerequisites
- Chapter 1 (next-token prediction, the model family), Chapter 2 (reasoning is a signal
  not a proof), Chapter 3 (context, retrieval, memory).
- Comfort reading small Python/TypeScript snippets.

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~2.5–3 hours.

## Practical projects
- **P4.1** — Build a "grounded vs. ungrounded" harness: ask the same factual questions
  with and without a source document + citation requirement, and measure the hallucination
  rate difference.
- **P4.2** — Stand up a minimal **prompt lifecycle**: a versioned prompt, a small eval
  set with pass/fail assertions, and a regression check you can re-run on every edit.

## Exercises
Six exercises at the end, from recall to a lifecycle design decision.

## Common mistakes this chapter inoculates against
- Treating hallucination as a bug that a good enough model will "fix," rather than an
  inherent property to *manage*.
- Trusting a confident, fluent answer *because* it is confident and fluent.
- Adding a source document but never *requiring* the model to cite it — so it still
  free-associates.
- Never giving the model permission to say "I don't know," then blaming it for guessing.
- Treating a `refusal` as a failure to jailbreak around instead of a signal to rethink
  the request.
- Shipping a prompt with no eval set and no version history, then having no idea why
  yesterday's edit broke today's output.

---

## 4.1 What a hallucination is, and why it happens

A **hallucination** is model output that is **fluent, confident, and false** — a
plausible-sounding continuation that does not correspond to reality or to the provided
sources. The model states a nonexistent API method, invents a citation, misremembers a
date, or fabricates a quote, all in the same assured tone it uses for correct facts.

To an engineer the crucial thing is *why* this happens, because the why dictates every
fix. Recall Chapter 1: Claude computes **a probability distribution over the next
token**. It is optimized to produce *plausible continuations of text*, and it has **no
built-in ground-truth checker**. Nothing in the architecture separates "true" from
"reads like the kind of thing that's true." When the training data underdetermines an
answer — an obscure fact, something past the knowledge cutoff, a detail that simply
doesn't exist — the model still produces *its most plausible continuation*, and a
plausible-sounding falsehood is exactly what that can be.

> **The load-bearing sentence of this chapter:** hallucination is not a defect bolted
> onto an otherwise-truthful system. It is the *same mechanism* that makes the model
> fluent, operating where it has no grounding. You cannot delete it; you engineer around
> it.

This reframes the whole problem. You do not "stop the model from hallucinating." You
**give it grounding**, **let it abstain**, and **verify what matters** — so that in the
cases where it would otherwise guess, it instead cites, declines, or gets caught.

---

## 4.2 A taxonomy of hallucinations

Naming the failure type tells you which mitigation applies. A practical taxonomy:

| Type | What it looks like | Typical root cause | First-line fix |
|---|---|---|---|
| **Factual fabrication** | Invents a fact, statistic, date, person, or event | No grounding; fact absent or post-cutoff | Retrieval + citations; allow "I don't know" |
| **Source unfaithfulness** | Contradicts or embellishes a document you *did* provide | Model free-associates instead of sticking to source | Require grounding-to-source + quotes/citations |
| **Fabricated references** | Cites papers, URLs, API methods, or functions that don't exist | Plausible-token generation of "citation-shaped" text | Tool use to verify existence; citation validation |
| **Reasoning error** | Valid-looking chain of steps to a wrong conclusion | Multi-step logic exceeds what it worked through | More effort/thinking (Ch 2); external verification |
| **Instruction confabulation** | Claims it did something (ran code, checked a file) it didn't | Predicting a helpful-sounding narrative | Real tool use; verify actions from tool results |
| **Overconfident abstention-failure** | Guesses instead of admitting ignorance | No permission/incentive to say "I don't know" | Explicit abstention instruction |

Two notes. First, these overlap — a fabricated reference is a special case of factual
fabrication, called out because it's so common and so checkable. Second, the *tone is
identical* across all of them and across correct answers: the model does not signal "I'm
unsure here." That flat confidence is precisely why you cannot triage hallucinations by
vibe; you triage them with grounding and verification.

---

## 4.3 The mitigation stack

Think of mitigations as layers you compose, cheapest and most general first.

```mermaid
flowchart TD
    A[Raw model:<br/>fluent, ungrounded] --> B[Ground it:<br/>put the source in context]
    B --> C[Retrieve:<br/>fetch the right source per query]
    C --> D[Require citations:<br/>tie claims to source spans]
    D --> E[Allow 'I don't know':<br/>permit abstention]
    E --> F[Use tools:<br/>let it check reality, not recall it]
    F --> G[Verify externally:<br/>fresh-context critique + real checks]
    G --> H[Trustworthy enough<br/>for the stakes]
```

**1. Grounding.** Put the authoritative source *in the context window* and instruct the
model to answer **from it**. A model reading the actual document is far less likely to
invent than one recalling from training. *Cost:* the source's tokens. *Limit:* only as
good as what you put in — and source-unfaithfulness can still occur, which is why the
next layers exist.

**2. Retrieval.** For corpora bigger than the window, fetch the relevant source per query
and inject it (Chapter 3, §3.7; Chapter 20). *Cost:* retrieval infrastructure + injected
tokens. *Limit:* a retrieval *miss* (wrong chunk fetched) grounds the model in the wrong
thing — retrieval quality caps answer quality.

**3. Citations.** Require the model to **attribute each claim to a specific source span**
("cite the sentence you used"). This does double duty: it *reduces* fabrication (the model
must point at real text) and it makes remaining errors **auditable** — a human or a
checker can verify the citation actually supports the claim. *Cost:* a few output tokens
and prompt complexity. *Limit:* a model can still mis-cite; validate citations
programmatically where stakes are high.

**4. Permission to abstain.** Explicitly instruct: *"If the answer isn't supported by the
provided sources, say 'I don't know' rather than guessing."* Without this, the model's
default is to produce *some* plausible answer. This one sentence measurably cuts
confabulation and is nearly free. *Cost:* trivial. *Limit:* over-abstention if worded too
timidly — tune it. *Trade-off:* you accept more "I don't know" in exchange for fewer
confident wrongs, which is usually the right trade for factual work.

**5. Tool use.** Let the model **check reality instead of recalling it** — call a search
API, query a database, run code, hit a calculator (Chapter 11). A model that *runs* code
to get a number won't hallucinate the number; a model that *retrieves* today's price
won't guess it. This is the strongest mitigation for anything fresh, computed, or
externally knowable. *Cost:* latency, tool infrastructure, tokens for tool results.
*Limit:* the tool must be correct and the model must actually call it (verify from tool
results — see instruction-confabulation above).

**6. External verification.** For high stakes, add an independent check outside the
model's own reasoning: a fresh-context adversarial critique (Chapter 2, §2.4), automated
tests, schema validation, or ground-truth comparison. *Cost:* an extra call or check.
*Limit:* verification is itself imperfect — but a second, independent pass catches errors
the first missed.

> **How much stack do you need?** Match layers to stakes. A throwaway brainstorm needs
> none. A customer-facing factual answer wants grounding + retrieval + citations +
> abstention. A medical, legal, or financial output wants *all* of it plus human review.
> Adding layers costs tokens and latency, so buy exactly the reliability the stakes
> demand — no more, no less.

### A minimal grounded prompt (the pattern in code)

```python
SYSTEM = """You answer strictly from the <sources> provided.
- Cite the source id for every factual claim, like [S1].
- If the sources do not contain the answer, reply exactly: "I don't know from the provided sources."
- Do not use outside knowledge."""

def answer(question: str, sources: list[str]) -> str:
    src_block = "\n".join(f"[S{i+1}] {s}" for i, s in enumerate(sources))
    # tools -> system -> messages (Ch.1 ordering; enables prefix caching of SYSTEM)
    resp = client.messages.create(
        model="claude-sonnet-5",
        system=SYSTEM,
        messages=[{"role": "user",
                   "content": f"<sources>\n{src_block}\n</sources>\n\nQ: {question}"}],
    )
    return resp.content[0].text
```

The three moves that matter are all here: **answer from sources**, **cite**, and
**abstain when unsupported**. That trio, on a grounded context, eliminates a large
fraction of factual hallucination for a handful of extra tokens.

---

## 4.4 An honest strengths-and-weaknesses table

Calibrated trust is an engineering skill. Over-trust ships hallucinations; under-trust
wastes a capable tool on manual work. The honest picture, as of early 2026:

| Claude is strong at… | Claude is weak / unreliable at… |
|---|---|
| Fluent writing, summarizing, rewriting, translation | Precise arithmetic and large-number math (use a tool) |
| Code generation, refactoring, explanation, review | Facts past its knowledge cutoff (use retrieval/tools) |
| Following clear, well-structured instructions | Obscure, long-tail facts it half-remembers |
| Extraction and classification over provided text | Faithful recall of *exact* strings/quotes from memory |
| Multi-step reasoning **when given room to think** (Ch 2) | Knowing what it doesn't know without being told to abstain |
| Working over sources you put in context | Counting, precise character/token-level manipulation |
| Adapting tone, format, and structure on request | Staying reliable in the *middle* of huge contexts (Ch 3) |
| Generating plausible options and drafts fast | Being *certain* — confidence is not calibrated to correctness |

The through-line: Claude is strongest when it **operates over information you provide**
and weakest when it must **recall precise facts from training or compute exactly**. Every
mitigation in §4.3 is really a way to move a task from the right column to the left —
give it the source, give it a tool, and you convert a weakness into a strength.

---

## 4.5 Refusals and safety behavior

Claude is trained to decline certain requests — genuine harm (weapons, malware, abuse
material), and other categories governed by Anthropic's usage policies. As an engineer
you need to handle this cleanly rather than fight it.

- **The `refusal` stop reason.** Recall from Chapter 1 that a response carries a
  `stop_reason`. In addition to `end_turn`, `max_tokens`, `tool_use`, and `pause_turn`,
  a response can stop with **`refusal`**. On the newest models (e.g. Fable 5), safety
  classifiers may **halt a generation and return `stop_reason: "refusal"`** — sometimes
  mid-stream — rather than completing. Your code must treat `refusal` as a first-class
  terminal state: detect it, don't parse the partial output as if it were a normal answer,
  and surface a sensible message.
- **Refusals are not always about "bad" requests.** A legitimate request can trip a
  refusal through ambiguous or unfortunate phrasing, or by resembling a disallowed
  pattern. The right response is to **clarify intent and rephrase** — state the benign
  purpose, remove needless alarming detail — *not* to hunt for a jailbreak. Deliberately
  circumventing safety behavior is both against policy and a fragile foundation to build
  a product on.
- **Over-refusal is a real cost.** A model that declines legitimate work is as broken,
  product-wise, as one that hallucinates. If a benign workflow refuses, treat it as a
  prompt/design problem: add context about the legitimate use, adjust the framing, and
  test. If it persists, that's signal about the task boundary.

```python
resp = client.messages.create(model="claude-fable-5", system=SYS, messages=msgs)
if resp.stop_reason == "refusal":
    # Do NOT treat resp as a normal answer; handle explicitly.
    log_refusal(resp)
    return "I can't help with that request as phrased. If your goal is X, try …"
```

> **Mindset:** a refusal is a *signal from the system about the request*, not a bug in
> your loop. Handle it as a normal branch of control flow, and if it's a false positive
> on legitimate work, fix it with clearer framing — not evasion.

---

## 4.6 The prompt lifecycle

A prompt that drives production is **software**, and it deserves the same lifecycle as
any other software artifact. Amateur teams write a prompt once, eyeball a couple of
outputs, and ship it. Professional teams run it through a loop.

```mermaid
flowchart LR
    D[DESIGN<br/>goal, constraints,<br/>success criteria] --> DR[DRAFT<br/>write the prompt]
    DR --> T[TEST<br/>run on eval cases]
    T --> EV[EVALUATE<br/>score vs. criteria]
    EV -->|not good enough| DR
    EV -->|good enough| V[VERSION<br/>save, tag, changelog]
    V --> M[MONITOR<br/>watch prod outputs]
    M -->|drift / new failures| D
```

**1. Design.** Before writing a word of prompt, state the **goal**, the **constraints**,
and — critically — the **success criteria**. "Summarize support tickets" is not a spec;
"produce a ≤3-sentence summary that names the product area and the customer's requested
action, grounded only in the ticket text" is. Undefined success means you can never tell
if a change helped.

**2. Draft.** Write the prompt, applying everything from Chapters 1–3 and §4.3: clear
instructions, grounding, citation and abstention rules where relevant, the right model
and effort for the stakes.

**3. Test.** Run it against an **eval set** — a curated collection of representative and
adversarial inputs *with expected properties*. Even 15–30 hand-picked cases (including
the tricky and the "should abstain" ones) beats eyeballing one happy-path example. This
is where hallucination and refusal problems surface *before* users find them.

**4. Evaluate.** Score outputs against the success criteria. Some checks are programmatic
(valid JSON? cites a real source id? refuses the poison case?); some need an
**LLM-as-judge** (a separate model scoring faithfulness — Chapter 8); some need a human
for high stakes. The point is a **repeatable score**, not a gut feeling.

**5. Version.** Treat prompts like code: store them in version control, tag releases,
keep a changelog of *what changed and why*. When output quality shifts, you must be able
to answer "what did we change?" — which is impossible if the prompt lives in a
copy-pasted string nobody tracked. Prompt libraries and versioning are Chapter 8's
subject; the habit starts here.

**6. Monitor.** Production inputs drift from your eval set; new failure modes emerge; a
model upgrade subtly changes behavior. **Log real inputs and outputs, sample them, and
watch for regressions** — rising refusal rates, new hallucination patterns, format
breakage. Feed what you learn back into Design, and the loop closes.

> **Why the loop matters most for hallucinations:** you cannot manually inspect your way
> to reliability at scale. The lifecycle — an eval set plus monitoring — is how you
> *measure* your hallucination and refusal rates, catch a regression the day a prompt
> edit or model bump introduces it, and prove that a mitigation from §4.3 actually
> moved the number. Without it, you're flying blind and hoping.

---

## 4.7 Worked example: a policy-lookup bot done right

A company wants a bot answering employee questions from a 500-page policy handbook.

- **Design.** Success = answers grounded only in the handbook, every claim cited to a
  section, "I don't know" when the handbook is silent, no legal advice beyond the text.
- **Draft.** Sonnet 5; system prompt enforces answer-from-source, per-claim section
  citations, and abstention; retrieval fetches the relevant handbook sections per query
  (the whole handbook doesn't need to sit in context every time — Chapter 3).
- **Mitigation stack.** Grounding (handbook sections in context) + retrieval (fetch the
  right sections) + citations (section numbers, human-verifiable) + abstention ("not
  covered in the handbook" when unsupported). That's four cheap layers turning a
  fabrication-prone task into a grounded one.
- **Refusal handling.** If a question strays into "should I sue my manager," the bot
  detects it's outside policy-lookup scope and declines gracefully; a `refusal`
  stop_reason is handled as a branch, not parsed as an answer.
- **Lifecycle.** A 40-case eval set (including "the handbook doesn't say" cases and
  adversarial "make something up" probes) is scored on every prompt edit; production
  questions are logged and sampled weekly to catch drift and new failure patterns.

Notice that not one step is "use a smarter model so it stops making things up." The
reliability comes from **grounding, citation, abstention, and the lifecycle** — the
engineering, not the model swap.

---

## Summary

- A **hallucination** is fluent, confident, false output. It is inherent to next-token
  prediction — the *same* mechanism that makes the model fluent, operating without
  grounding. You **manage** it; you don't patch it away.
- The **taxonomy** — fabrication, source-unfaithfulness, fabricated references, reasoning
  errors, instruction confabulation, abstention failure — points you to the right fix.
- The **mitigation stack** layers grounding → retrieval → citations → abstention → tool
  use → external verification. Compose as many layers as the stakes demand; each costs
  tokens/latency.
- Claude is strong **operating over information you provide**, weak at **precise recall
  and exact computation**. Every mitigation moves a task from the weak column to the
  strong one.
- **Refusals** (including `stop_reason: "refusal"`, possibly mid-stream on the newest
  models) are a first-class control-flow branch — handle them, and fix false positives
  with clearer framing, not evasion.
- Treat a prompt as software: run the **lifecycle** — design → draft → test → evaluate →
  version → monitor — because reliability is *measured*, not hoped for.

## Key takeaways
1. Confidence is not correctness — the model sounds identical when right and when
   fabricating.
2. You reduce hallucination by grounding, abstention, tools, and verification — not by
   wishing for a truthful model.
3. Calibrated trust: let the model do what it's strong at, and give it sources/tools for
   what it's weak at.
4. A prompt without an eval set and a version history is an unmeasured liability.

## Cheat sheet

| Situation | Move |
|---|---|
| Factual question over your data | Ground in source + require citations + allow "I don't know" |
| Corpus bigger than the window | Retrieve the relevant chunks, then ground |
| Needs a computed or fresh value | **Tool use** — let it check reality, don't recall it |
| Model invented a citation/API | Validate references; require source spans; verify with tools |
| High-stakes output | Add external verification (fresh-context critique, tests, human) |
| Model refuses a legitimate request | Clarify intent, reframe, add benign context — never jailbreak |
| `stop_reason == "refusal"` | Handle as a terminal branch; don't parse partial output |
| About to ship a prompt | Run the lifecycle: eval set, version it, monitor in prod |

## Quiz (answers below)
1. Why is hallucination inherent to how Claude works, not a fixable bug?
2. Name three distinct hallucination types and one fix for each.
3. What single nearly-free instruction cuts confident guessing, and what's its trade-off?
4. Which is stronger for a *fresh* fact — retrieval or tool use — and why might you use
   both?
5. What should your code do when `stop_reason` is `refusal`?
6. List the six stages of the prompt lifecycle in order.

## Interview questions (what a strong answer covers)
1. **"Why do LLMs hallucinate, and how do you reduce it in production?"** — Next-token
   prediction with no ground-truth check; inherent, not a bug; the mitigation stack
   (grounding, retrieval, citations, abstention, tools, verification) matched to stakes.
2. **"A user says your bot 'made something up.' Walk me through diagnosing it."** —
   Classify the type (fabrication vs. source-unfaithful vs. fabricated reference); check
   grounding/retrieval; add citations + abstention; add verification; reproduce it in the
   eval set so it can't regress.
3. **"How do you get *reliable* factual answers over a large document set?"** — Retrieval
   to ground, per-claim citations, abstention permission, and an eval set measuring the
   faithfulness rate; combine long context and retrieval as needed.
4. **"How do you handle refusals without weakening safety?"** — Treat `refusal` as a
   control-flow branch; reframe legitimate requests with clearer intent/context; never
   jailbreak; watch over-refusal as a product cost.
5. **"How is a production prompt different from a prompt you type in chat?"** — It's
   software: designed against success criteria, tested on an eval set, evaluated with
   repeatable scores, versioned, and monitored for drift.

## Practice exercises
1. **(Recall)** State in one sentence why hallucination and fluency share a root cause.
2. **(Classify)** For each: a made-up URL; a wrong sum; contradicting a provided doc — name
   the hallucination type and its first-line fix.
3. **(Design)** Write the three-rule core of a grounded system prompt (answer-from-source,
   cite, abstain) for a medical-FAQ bot, and note what *extra* layer its stakes demand.
4. **(Trade-off)** Adding a citation + abstention requirement raises "I don't know"
   responses from 2% to 9% but cuts confident-wrong answers from 11% to 2%. Argue for or
   against shipping it, and say what context changes your answer.
5. **(Refusal)** A code-security tool keeps refusing legitimate vulnerability-analysis
   requests. Give two framing changes that likely help and one thing you must not do.
6. **(Lifecycle)** You inherit a prompt with no eval set. Describe the first 20 eval cases
   you'd write and the two automated checks you'd run on every edit.

## Mini-project — "Grounded QA with an eval harness"
Build a small grounded-QA system and prove it works:
1. **Grounded prompt** — answer-from-source, per-claim citation, explicit abstention.
2. **Eval set** — 20+ cases: answerable-from-source, not-in-source (must abstain), and
   adversarial "invent a plausible answer" probes.
3. **Scoring** — programmatic checks (cited a real source id? abstained on the poison
   cases?) plus an LLM-as-judge for faithfulness.
4. **Version + regression** — commit the prompt, then make an edit and re-run the harness
   to catch any regression.
Report the hallucination and abstention rates before and after adding citations. You'll
have built, in miniature, the exact loop that keeps a real system honest — and the seed
of the evaluation work in Chapter 8.

---

### Quiz answers
1. Because the model computes the most *plausible* next token with no built-in ground-
   truth check; where it lacks grounding, a plausible-sounding falsehood is exactly what
   it produces — the same mechanism that makes it fluent.
2. Any three, e.g.: factual fabrication → retrieval + citations; source-unfaithfulness →
   require grounding-to-source + quotes; fabricated references → tool-verify existence;
   reasoning error → more effort + external verification.
3. "If the sources don't support an answer, say 'I don't know' rather than guessing." Its
   trade-off is more abstentions (some possibly over-cautious) in exchange for far fewer
   confident-wrong answers.
4. **Tool use** — a live tool fetches the *current* fact, whereas retrieval grounds in a
   stored corpus that may be stale. You use both when you want a current lookup *and* a
   grounded, cited source base; they cover different freshness needs.
5. Treat it as a terminal branch: don't parse the partial output as a normal answer, log
   it, and surface a sensible message (and if it's a false positive, reframe the request).
6. Design → Draft → Test → Evaluate → Version → Monitor.

---

**Next:** Chapter 5 — *Zero/One/Few-shot, Roles, XML & Structured Prompting*, where we
leave the fundamentals behind and start building prompts deliberately — shaping behavior
with examples, roles, and structure instead of hoping the model guesses your intent.
