# DSA Pattern Audit — Roadmap Phase 3 (Track B)

**You have 180+ solved. This file is not about solving more — it's about closing pattern
gaps, cutting time-to-recognition, and learning to solve out loud.**

Most candidates with 180+ still fail coding rounds. Not because they can't solve, but
because they solve *silently* and *slowly*, and freeze on the two or three patterns they
never drilled. This file finds those.

---

## Part 1 — The audit (do this in one sitting, ~90 min)

Score each pattern **0–3**. Be harsh; an inflated score costs you an interview, not a
practice session.

| Score | Meaning |
|---|---|
| **0** | I don't know this pattern |
| **1** | I recognise the name but couldn't implement it cleanly |
| **2** | I can implement it, but I need a hint to *recognise* it in a new problem |
| **3** | I recognise it within 3 minutes of reading an unseen problem, and implement it bug-free |

**The bar that matters is recognition, not recall.** In an interview nobody says "use a
monotonic stack." You get a problem about daily temperatures and have 3 minutes to see it.

### The 22 patterns

| # | Pattern | Recognition cue — "reach for this when…" | Diagnostic problem | Score |
|---|---|---|---|---|
| 1 | Two pointers | Sorted array, pair/triplet with a target, in-place dedupe | 3Sum | ☐ |
| 2 | Sliding window | Contiguous subarray/substring, "longest/shortest ... such that" | Longest Substring Without Repeating Characters | ☐ |
| 3 | Fast & slow pointers | Cycle detection, middle of list, "happy number"-style loops | Linked List Cycle II | ☐ |
| 4 | Merge intervals | Overlapping ranges, booking/scheduling conflicts | Merge Intervals | ☐ |
| 5 | Cyclic sort | Array of n items in range [1..n], missing/duplicate numbers | Find All Numbers Disappeared in an Array | ☐ |
| 6 | Reverse linked list in-place | Reverse whole/part of a list, reorder, k-group | Reverse Nodes in k-Group | ☐ |
| 7 | BFS (tree/graph) | Shortest path in unweighted graph, level-by-level | Binary Tree Level Order Traversal | ☐ |
| 8 | DFS / recursion | Path exploration, tree validation, connected components | Path Sum II | ☐ |
| 9 | Backtracking | Generate all valid configurations, prune invalid branches | Word Search | ☐ |
| 10 | Heap / top-K | "K largest/smallest/most frequent", streaming median | Top K Frequent Elements | ☐ |
| 11 | Binary search (sorted) | Sorted input, O(log n) demanded, find boundary | Find First and Last Position | ☐ |
| 12 | Binary search on answer | "Minimise the maximum", monotonic feasibility predicate | Koko Eating Bananas | ☐ |
| 13 | Subsets / combinations | Power set, permutations, combination sum | Subsets II | ☐ |
| 14 | Topological sort | Dependencies, ordering, "can you finish all courses" | Course Schedule II | ☐ |
| 15 | Trie | Prefix search, autocomplete, word dictionary | Implement Trie / Word Search II | ☐ |
| 16 | Union-Find | Connectivity, "number of groups", Kruskal's MST | Number of Provinces | ☐ |
| 17 | Monotonic stack | "Next greater/smaller element", histogram areas | Daily Temperatures | ☐ |
| 18 | Prefix sums | Range sum queries, subarray sums equal to K | Subarray Sum Equals K | ☐ |
| 19 | DP — 1D | Linear state, "ways to reach n", house robber shapes | House Robber II | ☐ |
| 20 | DP — 2D | Two sequences, grids, knapsack | Longest Common Subsequence | ☐ |
| 21 | Greedy | Local optimum provably global, interval scheduling, jump games | Jump Game II | ☐ |
| 22 | Bit manipulation | XOR tricks, single number, bitmask state | Single Number III | ☐ |

### Read your results

- **Any 0 or 1** → your next 10 problems. Non-negotiable.
- **Common blind spots at your level:** #14 topological sort, #15 trie, #16 union-find,
  #17 monotonic stack, #12 binary search on answer. These are the ones people skip because
  they appear less often — and then one shows up in a screen.
- **All 2s and no 3s** → your problem is *recognition speed*, not knowledge. Fix with timed
  mixed sets, not more study of individual patterns.

---

## Part 2 — How to practise (this is the actual change)

Three modes. Roughly equal split. **You are almost certainly doing only the first.**

| Mode | Rules | Fixes |
|---|---|---|
| **Learn** | Untimed. AI/editorial allowed — but only after a genuine 30-minute attempt | New patterns, gaps from the audit |
| **Timed** | 25 min medium / 45 min hard. No help. Turn off IDE autocomplete | Speed, recognition under pressure |
| **Spoken** | Narrate continuously to a recorder. Then watch it back | The actual interview |

### Spoken mode — the protocol

This is the mode that decides outcomes, and the one you'll want to skip.

Talk through all six, every time:

1. **Restate** the problem in your own words, and confirm you understood it
2. **Clarify** — input size, edge cases, duplicates, empty input, expected output type
3. **Brute force first** — say it out loud with its complexity, even if it's obviously bad
4. **Optimise** — name the pattern and *why the problem's structure invites it*
5. **Code while narrating** — say what each block does as you write it
6. **Test out loud** — walk a small input by hand, then an edge case

**Then watch the recording.** Two questions: how many seconds of silence were there, and did
you ever say *why* you chose the approach? Silence and unexplained leaps are what get scored
down. An interviewer cannot grade reasoning they cannot hear.

**Do this once a week minimum.** Recording yourself is uncomfortable and it is the whole point.

### The 30-minute rule
In Learn mode, no help before 30 minutes of genuine effort. The struggle is where the
recognition gets built. Looking early feels productive and teaches almost nothing — you learn
the solution to *that* problem instead of the pattern behind it.

---

## Part 3 — Targets

| Metric | Target |
|---|---|
| Total solved | 300+ (you're at 180+) |
| Every pattern | ≥ 2 |
| Weak patterns (was ≤1) | ≥ 2 after 10 problems each |
| Timed mediums | 25 min, unassisted |
| Timed hards | 45 min, unassisted |
| Spoken sessions | ≥ 1/week |

**Weekly minimum: 10 problems, of which ≥3 timed and ≥1 spoken.**

Company-tagged sets are worth more than random problems once your audit is clean — work the
top-50 tagged list for your target companies.

---

## Part 4 — The revisit queue (do not skip this)

**A problem you solved with a hint is not solved.**

Keep a list. Every problem where you: needed a hint, took >2× the target time, or had a bug
you didn't catch yourself — goes on the list with the date.

**Revisit after 14 days, from scratch, no notes.** If you can't reproduce it cleanly, it goes
back on the list.

This is the single highest-leverage habit in this file. Most people's "180 solved" contains
40+ problems they could not re-solve today, which is why volume alone doesn't correlate with
passing.

Log revisits in `REP_LOG.md`.

---

## Part 5 — Complexity, said correctly

You will be asked for complexity on every single problem. Sloppy answers here are cheap to
fix and expensive to get wrong.

- State **both** time and space, always, unprompted
- Say what `n` **is** — "n is the number of nodes", not a bare "O(n)"
- Two different inputs get two variables: **O(n·m)**, never a hand-waved O(n²)
- Recursion: space includes the **call stack** — a recursive tree traversal is O(h), and O(n)
  in the worst case for a skewed tree
- Amortised is not worst-case. A dynamic array push is amortised O(1), worst case O(n). Say
  which you mean
- Don't say "O(n log n) because sorting" without naming *what* you sorted

**Drill:** for your last 10 solved problems, state time and space out loud from memory. Any
hesitation is a gap.

---

## Part 6 — The four-week checkpoint

- [ ] Unseen medium, 25 min, narrated aloud, unassisted, no bugs
- [ ] Unseen hard, 45 min, unassisted
- [ ] Re-score all 22 patterns — **did anything decay?**
- [ ] Revisit queue worked through
- [ ] At least one recorded spoken session reviewed

Decay is real and it is silent. Patterns you scored 3 on and haven't touched in six weeks
are often 2s again. The re-score catches it.
