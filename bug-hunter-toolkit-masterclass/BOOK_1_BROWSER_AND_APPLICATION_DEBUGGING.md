# Bug Hunter Toolkit Masterclass
## Book 1 — Browser & Application Debugging: Chrome DevTools, VS Code, Heap Analysis, Profiling

**Cross-reference:** React DevTools' Profiler and Components tabs are covered in
`frontend-engineering-masterclass` Book 3 — not repeated here. This book is Chrome's own
built-in DevTools (a different, broader tool), VS Code's debugger, and the two techniques —
heap snapshots, CPU profiling — neither prior file goes deep on.

---

## Production Story
A user reports the recording page "freezes" after about ten minutes of use. It works fine in
a quick local test. **This is exactly the class of bug that "just read the code" cannot find**
— it requires actually watching memory grow over time, in a running browser tab, which is
precisely what a heap snapshot comparison (Part III) is for, and precisely why "I couldn't
reproduce it" is often a tooling gap, not evidence the bug doesn't exist.

---

# Part I — Chrome DevTools, Panel by Panel

## Elements — not just "inspect the HTML"
Live-edits the actual DOM and computed CSS — critically, **computed styles show you which
specific rule won** (per `frontend-engineering-masterclass` Book 1's cascade/specificity
discussion) — the fastest way to answer "why does this element look like this" without
manually recomputing specificity by hand.

## Console — beyond `console.log`
`console.table()` renders an array of objects as an actual table — far more readable than a
wall of logged objects for anything array-shaped. `console.group()`/`groupEnd()` nests related
log output, genuinely useful for tracing a multi-step async flow without the log lines blurring
together. Conditional breakpoints (right-click a line number in Sources, add a condition) stop
execution only when a specific condition is true — far more targeted than a
`console.log` you have to manually filter through afterward.

## Network — the actual request/response, not just "it failed"
Filter by type (XHR/Fetch, only), inspect the **exact** request headers/body sent and response
received, and — critically — the **Timing** tab breaks down where latency actually went (DNS,
TLS, waiting for server, downloading) — directly answers whether a slow request is a network
problem, a server problem, or a large-payload problem, three different fixes.

## Sources — real breakpoint debugging in the browser itself
Set a real breakpoint in already-loaded (or, via source maps, original TypeScript) source,
inspect the call stack and every variable's live value at that exact point — the browser
equivalent of Part II's VS Code debugger, useful specifically when the bug only reproduces in
a real browser context (a genuine DOM state, a real user interaction) a Node debugger can't see.

## Performance & Memory — Part III and IV's actual home
Covered in depth below — Performance is where CPU profiling (Part IV) is recorded and read;
Memory is where heap snapshots (Part III) are taken.

## Common mistakes
- **Debugging exclusively with `console.log`**, never reaching for a real breakpoint — far
  slower for anything beyond a single value check, since a breakpoint gives you the *entire*
  live call stack and every variable, not just what you thought to log in advance.
- **Reading only "it failed" in the Network tab** without checking the Timing breakdown —
  conflating a slow network with a slow server with a large payload, three genuinely different
  root causes needing different fixes.

## Mental model
**DevTools isn't a debugging tool bolted onto the browser — it's a window directly into what
the browser is actually doing, live.** Reach for the specific panel that shows the specific
layer you suspect (Elements for layout, Network for requests, Sources for logic, Memory/
Performance for resource usage) rather than guessing from the outside.

## Cheat sheet
```
Elements → Computed tab shows which CSS rule actually won
Network → Timing tab separates DNS/TLS/wait/download — tells you what KIND of slow
Sources → real breakpoints, live call stack, works on original source via source maps
console.table() / console.group() → far more readable than a wall of plain console.log calls
```

## Exercise
Open this repo's running web app. Use the Network tab's Timing breakdown on any real API call
to determine whether its latency is dominated by connection setup, server wait, or download —
report which.

---

# Part II — VS Code Debugger 🌐

## Why a real debugger beats `console.log` for anything non-trivial
A breakpoint pauses execution with the **entire live state** available at once — every
in-scope variable, the full call stack, the ability to step into/over/out of any function —
versus `console.log`, which only shows what you thought, in advance, to print. **The real
cost/benefit:** a `console.log` is faster to add for a single quick check; a debugger is far
faster for genuinely understanding an unfamiliar or complex flow, since you don't have to
guess what to print before you know what's wrong.

## `launch.json` — the configuration this repo doesn't have yet
```json
{
  "type": "node",
  "request": "launch",
  "name": "Debug API",
  "program": "${workspaceFolder}/apps/api/src/index.ts",
  "runtimeArgs": ["--loader", "tsx"],
  "envFile": "${workspaceFolder}/.env"
}
```
Attaches VS Code's debugger directly to a Node process launched this way — real breakpoints,
step-through, and variable inspection in TypeScript source directly, no manual `console.log`
insertion and removal cycle.

## Conditional and logpoint breakpoints — beyond a plain stop
A **conditional breakpoint** only pauses when an expression is true (`doctorId ===
"specific-id"`) — essential when a code path runs constantly but you only care about one
specific case. A **logpoint** prints a value without actually pausing execution — genuinely
useful for tracing a value through a hot path without the overhead of manually stopping and
resuming execution.

## Common mistakes
- **Never setting up `launch.json`** and relying purely on `console.log` for backend
  debugging, even for genuinely complex multi-step logic where a real debugger would be
  meaningfully faster.
- **Using a plain breakpoint where a conditional one was needed** — pausing on every single
  call of a hot-path function, then manually stepping through dozens of irrelevant hits to
  reach the one case that actually matters.

## Mental model
**`console.log` is asking a question in advance and hoping it's the right one. A debugger lets
you ask questions live, as you actually discover what you need to know** — a fundamentally
more efficient way to explore an unfamiliar failure.

## Cheat sheet
```
launch.json → attaches VS Code's debugger to a real running process, TypeScript-aware via source maps
Conditional breakpoint → pauses only when an expression is true — essential in a hot path
Logpoint → prints without pausing — traces a value through code with less overhead than stop/resume
```

## Exercise
Write a `launch.json` configuration for debugging this repo's `apps/api` entry point directly,
accounting for its TypeScript source and its `.env`-based configuration loading.

---

# Part III — Heap Analysis: Finding a Memory Leak

## The actual technique — comparative snapshots, not one snapshot alone
A single heap snapshot just shows what's currently allocated — not useful on its own for
finding a *leak* specifically. **The real technique:** take a snapshot, perform the suspected-
leaking action several times (e.g., start/stop a recording repeatedly, per this book's
Production Story), take a second snapshot, and use Chrome DevTools' **comparison view**
(available in the Memory panel) — objects that grew in count between the two snapshots, and
specifically were **never freed**, are the actual leak candidates.

## What actually causes a JS memory leak
- **Detached DOM nodes** — a DOM element removed from the page but still referenced by a
  lingering JS variable/closure — the garbage collector can't reclaim it because something
  still technically points to it, even though it's no longer visible or usable
- **Forgotten event listeners** — `addEventListener` with no matching `removeEventListener` on
  cleanup (directly connects to `frontend-engineering-masterclass` Book 2's `useEffect`
  cleanup-function discussion — a missing cleanup function is a real, common leak source)
- **Growing closures over accumulating data** — a closure capturing a reference to an
  ever-growing array/object (a chat history, an accumulating log) that's never trimmed or reset

## Common mistakes
- **Taking one heap snapshot and trying to interpret it in isolation** — without a comparison
  baseline, you can't distinguish "this is a lot of memory but expected" from "this specific
  thing is growing unboundedly."
- **Not correlating a suspected leak to a specific user action** — a vague "memory grows over
  time" is much harder to snapshot-compare than "memory grows specifically every time this
  button is clicked," which gives you a precise before/after action to snapshot around.

## Mental model
**A single heap snapshot is a photograph. A memory leak is only visible by comparing two
photographs taken before and after the same repeated action** — the difference between them,
not either one alone, is where the leak actually reveals itself.

## Cheat sheet
```
Take snapshot → perform suspected-leaking action several times → take second snapshot → COMPARE
Detached DOM nodes → element removed from page, still referenced by a lingering variable
Missing event listener cleanup → the useEffect-cleanup-function gap, made visible in the heap
```

## Exercise
For this repo's recording UI, design the exact repro steps you'd use for a heap-snapshot
comparison to check for a leak in the start/stop recording cycle — what specific user action
would you repeat between the two snapshots?

---

# Part IV — CPU Profiling: Where Time Actually Goes

## Recording and reading a profile
Chrome's Performance panel (or Node's own `--prof` flag) records exactly which functions
consumed CPU time over a recorded window, rendered as a **flame graph** — each bar is a
function call, its width proportional to time spent, stacked to show the call hierarchy.
**The actual reading skill:** look for the **widest bars**, not the deepest call stack — width
is time spent, depth is just how many function calls deep that time occurred at, and a
surprisingly wide bar deep in the stack is a stronger signal than a tall, narrow stack near
the top.

## Common mistakes
- **Optimizing based on assumption instead of a recorded profile** — exactly the same
  "measure before optimizing" principle from `frontend-engineering-masterclass` Book 3's
  performance chapter, restated for CPU time specifically rather than bundle size.
- **Reading a flame graph for depth instead of width** — a deep call stack isn't inherently
  slow; a *wide* bar anywhere in that stack is the actual signal something there is expensive.

## Mental model
**A flame graph is a bar chart of where time actually went, shaped like a stack trace.** Width
is the only axis that measures cost — depth just tells you the call path that led there.

## Cheat sheet
```
Flame graph → width = time spent, depth = call stack depth. Look for WIDE bars, not deep ones.
Record a real profile before optimizing — same "measure first" discipline as bundle-size work
```

## Exercise
Record a CPU profile of this repo's web app performing any moderately complex interaction.
Identify the single widest bar in the resulting flame graph and explain what function it
represents and why it's the highest-leverage optimization target, if any.

---

# Series Roadmap
- **Book 1 (this book)** — Browser & Application Debugging
- **Book 2** — API & Network Debugging
- **Book 3** — System & Production Debugging
