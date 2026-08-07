# Frontend Engineering Masterclass
## Book 2 — React, Next.js & Vite: Architecture, State, Routing, Rendering

**Cross-reference, not duplication:** `interview-material/REACT_NEXTJS_MASTERY.md` already
covers reconciliation/fiber, hooks pitfalls (the stale-closure trap, `useEffect` deps),
memoization, Server vs Client Components, SSR/SSG/ISR mechanics, and this repo's real
"no Redux/TanStack Query" decision. This book doesn't repeat any of that — it covers **Vite**
(uncovered anywhere), **state management as a landscape** (not just this repo's specific
choice), **routing philosophy** (file-based vs config-based), and **component architecture
patterns**.

---

## Production Story
A feature ships. Three weeks later, a new engineer needs to add a small tweak to a modal and
spends a full day just finding **where the modal's open/closed state actually lives** —
it's threaded through four components via props, partially duplicated in a `useState` two
levels up, and partially mirrored in a URL query param nobody documented. **This is a state
management failure, not a React failure** — React doesn't care where state lives; humans do,
and an undisciplined state architecture is a real, compounding tax on every future change.

## The Business Problem
Frontend architecture decisions are invisible in a demo and expensive in year two. A routing
scheme that doesn't support deep-linking loses users who share a URL. A state architecture
that scatters truth across props, context, and URL params turns every bug into an
investigation. **None of this shows up in code review as "wrong" — it shows up eighteen
months later as "why does every change here take three times longer than it should."**

## Why These Three Tools, Specifically
React solved a real problem (declarative UI as a function of state) but deliberately left
**routing, data fetching conventions, and build tooling** unsolved — by design, so the
ecosystem could iterate on each independently. Next.js and Vite are two different answers to
"what fills those gaps": Next.js is an opinionated, full-stack **framework** (routing, data
fetching, rendering strategy, all decided for you); Vite is an unopinionated, fast **build
tool** — you bring your own router, your own rendering strategy, your own conventions.

## How Senior Engineers Investigate an Unfamiliar React App
1. Find the router — file-based (`app/` or `pages/` directory) or config-based
   (`<Routes><Route .../></Routes>`)? This alone tells you Next.js vs a Vite/CRA-style SPA.
2. Find where global state actually lives — a `store.ts`, a `Context.Provider` near the root,
   or nowhere (props/URL only)? This is the single fastest way to build a mental model of the
   app's data flow.
3. Check the build tool (`vite.config.ts` vs `next.config.js`) — tells you the rendering model
   available at all (Vite alone = CSR only, unless paired with something like Vike/Remix).
4. Trace one component's render path from the router down — which pieces are Server
   Components (no interactivity) vs Client Components (the actual interactive surface)?

---

# Part I — Vite: The Dev-Server Architecture Nobody Explains

## Why Vite is fast in dev in a way webpack fundamentally isn't
Traditional bundlers (webpack, older tooling) **bundle the entire app before serving anything**
in dev mode — as the app grows, dev server startup time grows with it, because the whole
dependency graph gets processed upfront. Vite's dev server does something structurally
different: it serves your source files **as native ES modules**, directly, over the browser's
own `import` mechanism — no bundling step at all in dev. The browser requests a module, Vite
transforms *just that file* on demand, and returns it. Startup time stays roughly flat
regardless of app size, because nothing is pre-processed that isn't actually requested yet.

## Two different modes, two different pipelines
| | Dev server | Production build |
|---|---|---|
| Mechanism | Native ESM, on-demand per-file transform | Full bundle via **Rollup** underneath |
| Speed characteristic | Near-instant startup regardless of app size | Optimized for smallest, most cacheable output — takes longer, correctly |
| Why the split | Dev prioritizes iteration speed | Production prioritizes final bundle size/caching, where bundling genuinely helps |

**This is a real, deliberate architectural choice** — Vite doesn't use one pipeline for both
because the two modes have opposite priorities: dev wants zero-wait iteration, production
wants a maximally optimized artifact. Using Rollup (a mature, tree-shaking-focused bundler)
only where bundling actually pays off is why Vite gets both fast dev **and** competitive
production output, rather than compromising on either.

## Hot Module Replacement (HMR) — what actually happens on save
When you save a file, Vite doesn't reload the page — it pushes **just the changed module**
over a WebSocket connection to the already-running app, and (for frameworks with HMR support,
like React via `@vitejs/plugin-react`) the framework swaps the new module in **while
preserving component state** — a form you were mid-typing into doesn't reset. This works
because ESM's live-binding nature lets a module be replaced in place without re-executing
everything that imported it.

## Common mistakes
- **Assuming Vite's dev-mode speed transfers directly to production build time** — production
  still bundles via Rollup, and a genuinely huge app's *build* can still be slow even though
  *dev startup* is fast — two different measurements.
- **Not understanding why some packages need `optimizeDeps` configuration** — a CommonJS
  dependency doesn't fit Vite's native-ESM dev model directly; Vite pre-bundles such
  dependencies with esbuild specifically to convert them, a real, sometimes-confusing extra
  step visible in error messages that mention "pre-bundling."
- **Comparing Vite and Next.js as if they solve the same problem.** Vite is a build tool;
  Next.js is a framework that happens to use its own bundler internally (historically webpack,
  increasingly Turbopack). Choosing "Vite vs Next.js" is really choosing "assemble your own
  stack vs take an opinionated one" — a decision one level up from tooling.

## Mental model
**Webpack-style dev mode is baking the whole cake before anyone asks for a slice. Vite's dev
mode is a kitchen that cooks exactly the slice requested, the moment it's requested** — nothing
prepared that wasn't actually asked for, which is why it stays fast as the menu (your codebase)
grows.

## Cheat sheet
```
Vite dev  → native ESM, per-file on-demand transform, near-instant startup
Vite build → Rollup-based bundling, optimized for production output
HMR       → swaps just the changed module over WebSocket, preserves component state
optimizeDeps → Vite pre-bundles CommonJS deps with esbuild so they fit the native-ESM model
```

## Exercises
1. In any Vite project, open Chrome DevTools' Network tab in dev mode and reload. Note that
   you're seeing many small individual module requests, not one large bundle — that's the
   native-ESM serving model, directly observable.
2. Edit a component's JSX (not its state logic) in a running Vite + React dev server. Confirm
   the change appears without a full page reload and without losing any local component state
   you'd set beforehand (e.g., typed text in an input).

---

# Part II — State Management: The Landscape, Not Just One Repo's Choice

> `REACT_NEXTJS_MASTERY.md` already explains *why this specific repo* has no Redux/TanStack
> Query. This section is the broader landscape that decision sits inside.

## The real axis: where does state live, and who else needs it?
| Scope | Right tool | Why |
|---|---|---|
| One component, nobody else needs it | `useState`/`useReducer` | Simplest correct answer — don't reach further than the problem requires |
| A few nearby components | Lift state to their common parent, pass via props | Still simple; "prop drilling" only becomes a real problem past 2-3 levels |
| Many distant components, read-only-ish | React Context | Free, built-in — but **every consumer re-renders on any context value change**, a real cost at scale |
| Complex, frequently-updated, widely-shared state | A dedicated store (Redux, Zustand, Jotai) | Selective subscriptions — a component only re-renders when the *specific slice* it reads changes |
| Data that actually lives on a server | A server-state library (TanStack Query, SWR) — or, as this repo does, Server Components fetching directly | Server state isn't really "state" in the client sense — it's a cache of something else, with its own concerns (staleness, refetching, dedup) |

## Context's real cost — the thing people learn the hard way
```jsx
<MyContext.Provider value={{ user, theme, notifications }}>
```
**Every consumer of `MyContext` re-renders whenever *any* field in that value object
changes** — even a component that only reads `theme` re-renders when `notifications` updates,
because the whole object is a new reference every time any part of it changes. This is why
large apps split contexts by concern (`UserContext`, `ThemeContext` separately) rather than
one mega-context, and why a dedicated store's selective-subscription model
(`useStore(state => state.theme)` — only re-renders on `theme` changing specifically) becomes
worth its setup cost past a certain scale.

## Redux vs Zustand vs Jotai — genuinely different philosophies, not just syntax
- **Redux** — a single global store, updates only via dispatched actions through pure reducer
  functions, enforced unidirectional data flow. Verbose by design — the verbosity is the
  point: every state change is traceable, loggable, time-travel-debuggable.
- **Zustand** — a global store with none of Redux's ceremony — direct `set()` calls, no
  action/reducer boilerplate required. Trades some of Redux's strict traceability for
  dramatically less code.
- **Jotai** — atomic, bottom-up state — instead of one big store, many small independent
  "atoms," composed together. Closer to `useState`'s mental model but shareable across
  components, avoiding both prop drilling and the "one giant store" model entirely.

**The actual skill being tested when this comes up in an interview:** not "which is best" —
there isn't a universal answer — but whether you can articulate *why* a specific one fits a
specific problem's shape (traceability needs → Redux; minimal ceremony → Zustand; naturally
independent pieces of state → Jotai).

## Common mistakes
- **Reaching for a global store before local state has actually become a problem** — the most
  common real over-engineering in frontend code, and directly the instinct this whole series'
  own house style (see `ponytail`-adjacent reasoning in the codebase reverse-engineering
  series) argues against: climb the complexity ladder only as far as the actual problem
  requires.
- **One giant Context object instead of several focused ones** — the re-render cost above.
- **Storing server data (API responses) in client state management** without a staleness/
  refetch strategy — this is exactly the gap a server-state library (or, per this repo, Server
  Components) exists to close; hand-rolling it in a Redux slice usually reinvents a worse
  version of what TanStack Query already solved.

## Mental model
**State management tools sit on a ladder of "how much ceremony do you need for how much
sharing."** `useState` is one rung; a global store with selective subscriptions is several
rungs up. The skill isn't knowing every tool — it's correctly judging which rung a given
problem actually sits on, and not climbing further than that.

## Cheat sheet
```
Local only          → useState/useReducer
A few nearby         → lift state, pass via props
Many, read-mostly     → Context (but split by concern, not one mega-context)
Complex, frequent      → a dedicated store with selective subscriptions
Server-originated data  → a server-state library, or fetch directly in Server Components
```

## Exercises
1. Find a component in this repo (or any React app) using `useState` for something that's
   actually derived from props or other state (computable, not independently stored). Refactor
   it to compute the value directly instead of storing it — a real, common simplification.
2. Take a hypothetical Context holding `{ user, theme, notifications }`. Split it into three
   separate contexts. Explain, concretely, which re-renders you just eliminated.

---

# Part III — Routing: File-Based vs Config-Based

## The two philosophies
- **File-based** (Next.js App Router, and this repo's own `apps/web/src/app/(app)/sessions/`,
  `.../patients/[id]/`) — the folder structure **is** the route table. A file's path in the
  tree directly determines its URL. `[id]` is a dynamic segment; `(app)` (parentheses) is a
  **route group** — organizes files without adding a URL segment, purely for structure.
- **Config-based** (React Router, in a Vite SPA) — routes are declared explicitly in code:
  ```jsx
  <Routes>
    <Route path="/patients/:id" element={<PatientDetail />} />
  </Routes>
  ```
  More verbose, but the entire route table is visible in one place rather than inferred from a
  folder tree — a real, legitimate tradeoff for apps where an explicit table is preferred.

## Nested layouts — the pattern both philosophies converge on
Both models support a parent route rendering shared UI (a header, a sidebar) with a child
route's content slotted inside it — Next.js via nested `layout.tsx` files matching the folder
tree; React Router via nested `<Route>` elements with an `<Outlet />` marking where the child
renders. **The underlying idea is identical**; only the syntax for expressing "this UI wraps
that UI" differs.

## Protected routes — a pattern, not a framework feature
Neither router has "auth-protected route" built in as a primitive — it's composed from what
each provides: in Next.js, a layout or middleware checking auth and `redirect()`-ing; in React
Router, a wrapper component that renders `<Navigate to="/login" />` instead of `children` when
unauthenticated. **Recognize this as the same pattern wearing two syntaxes**, not two
unrelated features.

## Common mistakes
- **Deep-linking failures** — building a flow (a multi-step form, a filtered list) that only
  works if the user navigated through it in the app's own UI, with no URL state reflecting
  where they are — refreshing the page, or sharing the URL, loses everything. A well-routed
  app keeps meaningful state in the URL specifically so it survives a refresh and is shareable.
- **Conflating "protected route" with "secure."** Client-side route protection is a UX
  courtesy (don't show a screen a user shouldn't see) — it is **not** a security boundary; the
  actual security check must happen server-side, on every request, regardless of what the
  client-side router decided to render.

## Mental model
**A router is a translation layer between "what's in the address bar" and "what's on screen" —
file-based makes that translation implicit (structure = truth), config-based makes it
explicit (code = truth). Neither is more correct; they're different answers to how much you
want the folder tree itself to be documentation.**

## Cheat sheet
```
File-based (Next.js): folder path = URL. [id] = dynamic segment. (group) = no URL segment.
Config-based (React Router): explicit <Route> table, <Outlet /> for nested layout slots
Protected routes = a composed pattern (check auth, redirect), not a router primitive
Client-side route protection = UX only. Real auth enforcement is ALWAYS server-side too.
```

## Exercises
1. Map this repo's actual route structure from `apps/web/src/app/(app)/` — list every dynamic
   segment (`[id]`-style) and what route group(s) exist, and what each group is organizing.
2. Sketch (in comments, no need to run it) a protected-route wrapper for a hypothetical React
   Router app, and compare it structurally to what a Next.js middleware-based equivalent would
   check.

---

# Part IV — Component Architecture Patterns

## Composition over configuration — this repo's real example
```tsx
<Button asChild><Link href="/patients">Go</Link></Button>
```
Rather than a `href` **prop** on `<Button>` (configuration — the component decides what it can
become), Radix's `Slot` pattern (behind `asChild`) lets the **caller** decide what element
actually renders, while `<Button>` only contributes styling and behavior. This is composition:
`<Button>` doesn't need to know about every possible use (a link, a form submit, a modal
trigger) — it just needs to correctly delegate to whatever its child actually is.

## Compound components
A pattern where several components are designed to work together, sharing implicit state,
without the parent needing to wire props between them manually:
```tsx
<Dialog>
  <Dialog.Trigger>Open</Dialog.Trigger>
  <Dialog.Content>...</Dialog.Content>
</Dialog>
```
`Dialog` provides context (open/closed state) that `Dialog.Trigger` and `Dialog.Content`
consume internally — the caller never manually passes `isOpen`/`setIsOpen` between siblings.
**Radix's own components (used throughout this repo's `ui/` folder) are built exactly this
way** — recognizing the pattern when you see `Component.SubComponent` JSX is recognizing this
architecture, not a naming coincidence.

## Container/Presentational — an older pattern, still worth knowing why it faded
Historically: a "container" component handled data fetching/state, a "presentational"
component only rendered UI from props, cleanly separating concerns. **Hooks largely dissolved
the need for this explicit split** — a hook (`useSessionData()`) can now encapsulate the
"container" logic without requiring a wrapper *component* at all, so the presentational
component can stay pure while the data logic lives in a hook instead of a parent component.
Worth knowing as a name and why modern React reduced the need for it, not as a pattern to
default to today.

## Common mistakes
- **Prop drilling past 2-3 levels instead of recognizing it as a signal** — either lift to
  Context (Part II) or restructure the component tree so the data-needing component is closer
  to where the data actually originates.
- **Over-abstracting a compound component for a single use case** — the pattern earns its
  complexity when multiple call sites genuinely need the same implicit coordination; forcing
  it onto a one-off component is unrequested abstraction, the same instinct flagged in
  `OOD_LLD_MASTERY.md`'s "Interface Segregation" discussion, here applied to components instead
  of classes.

## Mental model
**Composition asks a component to be a good collaborator, not a component that tries to
anticipate every future need itself.** `<Button asChild>` doesn't grow a new prop for every
possible wrapped element — it delegates. That's the same instinct behind Open/Closed from
SOLID (`OOD_LLD_MASTERY.md`), expressed in JSX instead of class inheritance.

## Cheat sheet
```
asChild / Slot pattern → caller decides the rendered element, component contributes behavior
Compound components (<X><X.Sub /></X>) → implicit shared state, no manual prop wiring
Container/Presentational → mostly superseded by hooks extracting the "container" logic
Prop drilling past 2-3 levels → signal to lift state or restructure, not push through further
```

## Exercises
1. Find every `Component.SubComponent`-style usage in this repo's `apps/web/src/components/
   ui/` folder (Radix-based). Pick one and explain, without reading Radix's source, what
   implicit shared state it's likely coordinating.
2. Take any component in this repo receiving a prop that's just passed through, unused,
   to a grandchild (prop drilling). Refactor it using either composition (pass the grandchild
   as `children`) or Context, and justify which you picked.

---

# Series Roadmap
- Book 1 — HTML, CSS, JavaScript & TypeScript foundations
- **Book 2 (this book)** — React, Next.js, Vite: architecture, state, routing, components
- **Book 3** — Performance, accessibility, animations, enterprise folder structures,
  production debugging, deployment, reverse-engineering unfamiliar React codebases
