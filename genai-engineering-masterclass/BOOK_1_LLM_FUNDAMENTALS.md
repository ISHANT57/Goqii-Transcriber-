# Generative AI Engineering Masterclass
## Book 1 — LLM Fundamentals: Transformers, Tokenization, Context Windows, Embeddings

**Grounding note:** this repo consumes LLM APIs (Gemini, Mistral, others per project) — it
doesn't implement a transformer. This book is 🌐 general pattern throughout, teaching what's
actually happening inside the black box every other book in this series treats as a service
you call. Embeddings connects back to real code — `AI_SYSTEMS_DEEPDIVE.md`'s BGE-M3/quantization
sections — cross-referenced, not repeated.

---

## Production Story
A prompt that worked perfectly with 2,000 tokens of context starts producing worse answers
once a team pads it with 40,000 tokens of "just in case" background information. **This isn't
a bug — it's a real, measured property of how transformers attend to context**: performance on
information buried in the middle of a very long context measurably degrades ("lost in the
middle"), not because the model literally can't see it, but because of how attention weights
naturally distribute across a longer sequence. Understanding *why* this happens is what turns
"the model got dumber" into an actionable fix (put the most important information at the start
or end, not buried in the middle).

## The Business Problem
Every dollar spent on an LLM API is priced **per token**, and every response's latency scales
with token count. Not understanding tokenization means not understanding your own costs;
not understanding context windows means not understanding why a longer prompt sometimes
produces a *worse* answer, not just a slower one. This book is the "read the datasheet before
you build on top of the chip" chapter of this whole series.

---

# Part I — Transformers: The Architecture Underneath Every Modern LLM

## The core mechanism: self-attention
Before transformers, sequence models (RNNs) processed text one token at a time, in order —
genuinely slow to train (can't parallelize across the sequence) and prone to "forgetting"
distant context. **Self-attention lets every token look at every other token in the sequence
simultaneously**, computing a weighted relevance score between each pair — this is *why*
transformers train efficiently on massive parallel hardware (GPUs), and why they don't
"forget" the start of a long document the way older architectures did (in principle — see
"lost in the middle" above for the real-world caveat).

```
Attention(Q, K, V) = softmax(QK^T / √d) · V
```
Conceptually, not mathematically necessary to memorize for most engineering roles: each token
generates a **Query** (what am I looking for), every token has a **Key** (what do I represent)
and a **Value** (what information do I actually carry). The dot product of a token's Query
against every other token's Key produces relevance scores; softmax turns those into weights;
the weighted sum of Values is what that token "attends to" — a learned, dynamic routing of
information across the whole sequence, recomputed per token, per layer.

## Why "transformer," specifically — the architecture's actual shape
A stack of layers, each combining a self-attention block with a feed-forward block, plus
residual connections (the input to a layer is added back to its output, stabilizing training
of very deep stacks) and layer normalization. Modern LLMs are **decoder-only** transformers
(GPT, Gemini, Claude, Llama) — trained to predict the next token given everything before it,
one direction only, which is exactly why they generate text left-to-right and can't natively
"see" tokens that haven't been generated yet.

## Common mistakes
- **Assuming transformers "understand" text the way a human does** rather than modeling
  statistical relationships between tokens learned from enormous training data — a useful
  simplification for using these tools well, but a real category error if taken literally in
  a technical discussion about failure modes (hallucination, brittleness to phrasing).
- **Not knowing "decoder-only" as a term** and why it implies left-to-right, autoregressive
  generation — this is the direct explanation for why a model can't "go back and fix" an
  earlier token mid-generation without regenerating from that point.

## Mental model
**Self-attention is a room full of people where everyone simultaneously decides how much
attention to pay to everyone else's last statement, updates their own understanding, and this
happens over and over, layer after layer, refining meaning each pass — not one person reading
left to right and taking notes.**

## Cheat sheet
```
Self-attention → every token weighs relevance to every other token, in parallel
Decoder-only → predicts next token from everything before it, left-to-right, autoregressive
Residual connections + layer norm → what makes very deep transformer stacks trainable at all
```

## Exercise
Explain, in your own words, why a transformer can process an entire input sequence in
parallel during the "understanding the prompt" phase, but must generate output tokens one at
a time, sequentially, during the "producing a response" phase — what's actually different
about these two phases?

---

# Part II — Tokenization: The Real Unit of Cost and Context

## Why models don't operate on words or characters
Word-level tokenization struggles with rare/unseen words (no way to represent them);
character-level is too fine-grained (a long sequence for every input, slow, and loses
higher-level structure). **Byte-Pair Encoding (BPE)** and similar subword algorithms strike
the middle ground: common whole words become single tokens (`"the"` → 1 token), rare or
compound words split into meaningful subword pieces (`"tokenization"` might become
`"token"` + `"ization"`) — learned from actual training-corpus frequency, not a fixed
dictionary.

## The practical consequences
- **Token count ≠ word count** — roughly 4 characters per token in English on average, but
  this varies enormously by language (many non-English, non-Latin-script languages tokenize
  far less efficiently — a real, measurable cost and context-budget disadvantage this repo's
  own multilingual (Hindi/Hinglish) transcription work would encounter directly).
- **Numbers and code tokenize unpredictably** — a specific number or an unusual variable name
  can consume more tokens than intuition suggests, since it may not match any common subword
  pattern learned during training.
- **This is why you're billed and rate-limited in tokens, not characters or words** — the
  model's actual unit of computation is the token, so that's what determines both cost and
  the true "how much fits" question for context windows.

## Common mistakes
- **Estimating cost/context usage in words instead of tokens** — routinely wrong by a
  meaningful margin, especially for non-English text or code-heavy content.
- **Not accounting for the fact that a request's cost includes BOTH input and output tokens**,
  usually at different rates (output tokens are typically priced 3-5x higher than input) —
  `AI_SYSTEMS_DEEPDIVE.md`'s cost discussion already notes this; the tokenizer is *why* the
  numbers being multiplied are what they are.

## Mental model
**A tokenizer is a compression dictionary learned from massive text, not a dictionary of
English words** — it's optimized for statistical efficiency across its training data, which
is why it sometimes splits words in ways that look arbitrary to a human reader but are
genuinely efficient for the model.

## Cheat sheet
```
BPE (and similar) → subword tokenization, learned from corpus frequency, not fixed word list
~4 chars/token in English, worse for many non-English languages — a real cost/context factor
Billing and rate limits are in TOKENS, not words or characters
Output tokens typically cost 3-5x input tokens — asymmetric, and matters for cost estimation
```

## Exercise
Take a paragraph of English text and a paragraph of Hindi text of similar length. Using any
public tokenizer visualizer, compare their actual token counts. Explain the practical cost
implication for a multilingual product like this repo's own transcriber.

---

# Part III — Context Windows: The Actual Constraint You're Designing Around

## What it is, precisely
The maximum number of tokens (input + output combined, for most providers) a model can
process in a single request — everything the model "remembers" for that call, and nothing
more; there's no implicit memory between separate API calls unless you explicitly resend prior
context.

## "Lost in the middle" — the Production Story, formalized
Empirically, model performance on retrieving/using information located in the **middle** of a
long context measurably underperforms information at the **start** or **end** of the same
context — a real, published finding, not folklore. **The practical design implication:**
place the most critical instructions/context either very early (a system prompt) or very late
(immediately before the actual question/task) in a long prompt — don't bury the one fact that
matters in the middle of ten pages of background material.

## Context window size as a design constraint, not just a number to maximize
A bigger context window doesn't mean "always stuff in everything you might need" — beyond
lost-in-the-middle effects, more context means higher cost (more input tokens billed) and
higher latency (more tokens to process before generation even starts). **This is the direct
motivation for RAG** (Book 3, cross-referencing `AI_SYSTEMS_DEEPDIVE.md`): retrieving only the
*relevant* slice of a much larger corpus, rather than stuffing the entire corpus into context
on every call, is a context-window-efficiency strategy as much as a knowledge-freshness one.

## Common mistakes
- **Treating "the context window is huge now" as license to skip retrieval/relevance
  filtering entirely** — cost and lost-in-the-middle effects don't disappear just because the
  window technically fits everything.
- **Not accounting for output tokens against the same budget** — a request that maximizes
  input context can leave too little room for a genuinely long required output, silently
  truncating it.

## Mental model
**A context window is working memory, not long-term storage — the model has to actively
"hold" everything in it for the whole generation, and holding more costs more (money, latency,
and measurably, attention quality on any single fact buried in the middle).**

## Cheat sheet
```
Context window = input + output tokens, combined, for ONE request. No memory beyond that.
"Lost in the middle" → real, measured degradation for info buried mid-context. Front-load or end-load what matters.
Bigger window ≠ always use it all — cost, latency, and attention quality all degrade with unnecessary stuffing
```

## Exercise
Take a real prompt you'd send to an LLM with several paragraphs of background context and one
specific question. Restructure it so the question appears both at the very start (as framing)
and again at the very end (immediately before generation) — explain why this two-touch
placement is a real, evidence-based mitigation for lost-in-the-middle effects.

---

# Part IV — Embeddings (Bridge to `AI_SYSTEMS_DEEPDIVE.md`)

Full depth — BGE-M3, ANN indexes (HNSW vs IVF), quantization tradeoffs — is in
`interview-material/AI_SYSTEMS_DEEPDIVE.md` §6.1, grounded in this repo's real CampusBrain and
GitaBot code. **What this book adds:** embeddings are themselves a **product of a transformer**
— typically an encoder-only or encoder-portion model, trained so that semantically similar
inputs produce vectors that are geometrically close (cosine similarity) — a direct, concrete
application of the same self-attention mechanism from Part I, just trained for a different
objective (representation, not generation).

## Exercise
Explain, in one paragraph, why an embedding model and a generative (decoder-only) LLM are
both "transformers" in the architectural sense, but trained toward genuinely different
objectives — and why that means you can't use a generative model's raw internals as an
embedding model without a different training/fine-tuning objective applied.

---

# Series Roadmap
- **Book 1 (this book)** — LLM Fundamentals
- **Book 2** — Building With LLMs: prompt engineering, fine-tuning, function/tool calling,
  MCP, AI SDKs, AI APIs
- **Book 3** — Production AI Systems: RAG/evaluation/cost as decision frameworks, guardrails,
  AI security
