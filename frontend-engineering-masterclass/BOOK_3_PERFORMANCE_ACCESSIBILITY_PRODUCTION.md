# Frontend Engineering Masterclass
## Book 3 — Performance, Accessibility, Animations, Folder Structures, Debugging, Deployment & Reverse-Engineering React Codebases

**Cross-references:** `REACT_NEXTJS_MASTERY.md` already covers code splitting, `next/image`,
Suspense streaming, and waterfalls — not repeated here beyond a pointer.
`PRODUCTION_OPERATIONS_MASTERY.md` covers incident response and observability generally —
here it's applied specifically to the frontend. `codebase-reverse-engineering-series/` covers
reading any repository — this book's final part applies that method specifically to React.

---

## Production Story
A support ticket: *"The patient list is really slow on my laptop."* You open it locally — it's
instant. **The gap between "works on my machine" and "slow for a real user" is almost always
one of the topics in this book** — an unoptimized re-render tree, a missing `will-change` hint
turning a smooth animation janky on older hardware, or 400KB of JavaScript the user's
connection has to download before anything is interactive at all.

## The Business Problem
Performance and accessibility are both invisible until they aren't — a slow app loses users
silently (no error, just abandonment); an inaccessible one excludes users entirely, sometimes
illegally. Neither shows up in a demo on your own fast machine with your own working eyes and
hands. **Both require deliberately testing for the user you are not.**

---

# Part I — Performance

## Why the Core Web Vitals exist
Google formalized three metrics because "feels slow" was too vague to act on:
- **LCP (Largest Contentful Paint)** — time until the biggest visible element renders. A proxy
  for "does this feel loaded."
- **INP (Interaction to Next Paint)** — replaced FID; measures responsiveness to real
  interactions across the page's lifetime, not just the first one.
- **CLS (Cumulative Layout Shift)** — how much visible content jumps around unexpectedly (an
  image loading in without a reserved size is the classic cause).

**Why these specific three:** each maps to a distinct, common failure mode — slow to appear,
slow to respond, visually unstable — and each is independently measurable and independently
fixable, which is what makes them useful engineering targets rather than a vague "make it fast."

## Bundle size — the thing that gates everything else
Nothing renders until the JavaScript needed to render it has downloaded, parsed, and executed.
**Real production example — this repo's real config decision:**
```js
// apps/web/next.config.js
transpilePackages: ["@gooqi/shared"],
```
This tells Next.js to transpile a workspace-internal package as part of the app's own build
(rather than expecting it pre-compiled) — a real monorepo-specific bundling decision that
directly affects what actually ships to the browser.

**How to actually measure it**, not guess: `next build` prints a per-route bundle size table;
`ANALYZE=true next build` (with `@next/bundle-analyzer`) renders a visual treemap of exactly
what's contributing bytes — the only reliable way to find an accidentally-imported heavy
library (a common real cause: importing an entire icon library instead of one icon,
`import { Icon } from "big-lib"` instead of `import Icon from "big-lib/Icon"`).

## Re-render cost — where React-specific performance work actually lives
Covered mechanically in `REACT_NEXTJS_MASTERY.md` (`useMemo`/`useCallback`/`React.memo`). The
missing piece here: **how to actually find** an unnecessary re-render, rather than guessing —
React DevTools' **Profiler** tab records a render pass and shows exactly which components
re-rendered and why (props changed, state changed, parent re-rendered, context changed) —
"why did this render" is a directly answerable question with the right tool, not something to
reason about from memory.

## Common mistakes
- **Optimizing before measuring.** Wrapping every component in `React.memo` "for performance"
  without a Profiler trace showing an actual problem — pure cost (the comparison itself, extra
  memory) with no proven benefit.
- **Importing a whole library for one function** — inflates bundle size invisibly until a
  bundle analyzer actually shows it.
- **Ignoring CLS from async-loaded content** — an image or ad slot with no reserved
  `width`/`height` shifts everything below it the moment it loads.

## Mental model
**Performance work without measurement is superstition dressed as engineering.** Every fix in
this section should be traceable to a specific number (a bundle-analyzer treemap slice, a
Profiler flame graph, a Lighthouse score) that improved — not a vibe that the code "feels"
more optimized.

## Cheat sheet
```
LCP → biggest visible element paint time     — feels-loaded proxy
INP → responsiveness across the whole session — feels-responsive proxy
CLS → unexpected layout shift                  — feels-stable proxy
next build --analyze / @next/bundle-analyzer   → actual bundle composition, not guesses
React DevTools Profiler                          → actual re-render cause, not guesses
```

## Exercises
1. Run a Lighthouse audit (Chrome DevTools) against this repo's running web app. Note the
   three Core Web Vitals scores and the single largest contributor to each.
2. Record a React DevTools Profiler trace while interacting with any list/table in this repo.
   Find one component that re-rendered without its own props changing — explain why.

---

# Part II — Accessibility (Beyond Book 1's Basics)

## WCAG, briefly, as an actual framework
Organized around four principles (POUR): **P**erceivable, **O**perable, **U**nderstandable,
**R**obust. Conformance levels A/AA/AAA — **AA is the practical, commonly-required bar** most
organizations target; AAA is often genuinely impractical for a full application.

## Focus management — the thing that separates a real accessible modal from a fake one
**Real production example — this repo's Dialog:**
```tsx
// apps/web/src/components/ui/dialog.tsx
import * as DialogPrimitive from "@radix-ui/react-dialog";
export const Dialog = DialogPrimitive.Root;
```
Radix's primitives handle three non-obvious accessibility requirements for a modal
**automatically**, which is exactly why this repo builds on Radix rather than hand-rolling
`<div>`-based modals:
1. **Focus trap** — `Tab` inside an open dialog cycles only through the dialog's own focusable
   elements, never escaping to the page behind it (which a sighted user can't see is even
   there, and shouldn't be reachable).
2. **Focus restoration** — closing the dialog returns focus to whatever element opened it, not
   to the top of the page.
3. **`aria-modal` + focus-visible landmark** — screen readers correctly announce "dialog" and
   understand the rest of the page is inert while it's open.

**Hand-rolling all three correctly is genuinely hard** — this is a legitimate, strong reason
to build on Radix rather than a plain styled `<div>`, and worth stating as a deliberate
architectural choice, not just "we used a library."

## Keyboard navigation checklist
Everything a mouse can do must be reachable and operable by keyboard alone: `Tab`/`Shift+Tab`
to move focus, `Enter`/`Space` to activate, `Escape` to close an overlay, arrow keys within a
composite widget (a menu, a tab list). **Test this literally** — unplug your mouse, or just
don't touch it, and try to complete a real task.

## Screen reader testing — the gap between "has ARIA attributes" and "actually usable"
Automated tools (axe, Lighthouse's accessibility audit) catch missing `alt` text, insufficient
color contrast, and missing form labels — genuinely useful, genuinely incomplete. **They
cannot tell you if the experience actually makes sense read aloud, in order.** Turning on
VoiceOver (Mac) or NVDA (Windows, free) and navigating your own app for five minutes surfaces
problems no automated tool catches — reading order that doesn't match visual order, a
button whose only label is an icon with no `aria-label` (this repo's own
`aria-label="Notifications"` on an icon-only button, from Book 1, is the fix for exactly this).

## Common mistakes
- **Trusting an automated audit as sufficient** — it catches maybe half of real issues; the
  rest need actual keyboard/screen-reader testing.
- **Hand-rolling a modal/dropdown without a focus trap** — this is the single most common real
  accessibility bug in custom-built interactive components, and it's invisible unless you
  specifically test with a keyboard.
- **Color contrast failures** — decorative choices (light gray text on white) that look fine
  to someone with typical vision and fail WCAG AA contrast ratios for many others.

## Mental model
**Accessibility bugs are invisible to the person who built the feature, by construction** — a
sighted, mouse-using, non-screen-reader-using developer's own testing literally cannot surface
most of them. This is why the "test with the tool a real excluded user would use" instinct
matters more than any checklist.

## Cheat sheet
```
Focus trap + restoration + aria-modal → Radix (or equivalent) gives this for free
Tab through every interactive flow with the mouse unplugged
aria-label on any icon-only interactive element
Automated audit (axe/Lighthouse) catches ~half — real screen-reader testing catches the rest
```

## Exercises
1. Unplug your mouse (or just don't use it). Complete one real task in this repo's web app
   end to end — logging in, opening a session, closing a dialog. Note every point of friction.
2. Turn on your OS's screen reader for five minutes. Navigate to this repo's login page. Note
   anything that reads confusingly out of order or is announced with no useful label.

---

# Part III — Animations

## CSS transitions/keyframes vs a JS animation library
- **CSS transitions/`@keyframes`** — declarative, GPU-accelerated when animating `transform`/
  `opacity` specifically, zero JS runtime cost. Right for simple state-driven animation (hover,
  open/close, this repo's own Dialog fade using Tailwind's `animate-in`/`fade-in-0` utility
  classes from `tailwindcss-animate`).
- **A JS library (Framer Motion, React Spring)** — needed for anything CSS genuinely can't
  express: animating between two arbitrary layout states (the FLIP technique, below),
  gesture-driven animation (drag), or physics-based spring motion.

## The FLIP technique — why layout animations are hard, and how it's solved
Animating a genuine layout change (an element moving from one position to another as the DOM
reflows) can't be done with a simple CSS transition on `top`/`left` without causing constant
reflow/repaint — expensive and often janky. **FLIP** (First, Last, Invert, Play): measure the
element's position **before** the change (First), let the DOM update instantly to its **new**
position (Last), then use a CSS `transform` to visually snap it back to look like it's still
in the old position (Invert), and finally transition that transform to zero (Play) — animating
only `transform` (cheap, GPU-accelerated) while the actual DOM change already happened
instantly, invisibly. This is the technique underneath most "smooth layout animation" libraries.

## Accessibility and animation — `prefers-reduced-motion`
```css
@media (prefers-reduced-motion: reduce) {
  * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; }
}
```
Some users genuinely experience vestibular discomfort from motion — this is a real OS-level
accessibility setting, not a preference to ignore. **Respecting it is an accessibility
requirement, not decoration** — it belongs in Part II's checklist as much as here.

## Common mistakes
- **Animating layout properties directly** (`width`, `top`, `left`) instead of `transform`/
  `opacity` — forces expensive reflow on every frame instead of a cheap, GPU-composited change.
- **Ignoring `prefers-reduced-motion`** entirely.
- **Reaching for a full animation library for a simple hover fade** — a one-line CSS
  transition is often the actually-correct, minimal tool; reserve JS libraries for what CSS
  genuinely cannot express.

## Mental model
**Cheap animations move `transform`/`opacity` only; expensive ones move layout.** Every
animation decision should start by asking which category it falls into, before reaching for
any tool.

## Cheat sheet
```
CSS transition/keyframes → simple, declarative, GPU-cheap (transform/opacity only)
JS library (Framer Motion) → arbitrary layout animation, gestures, physics
FLIP → measure old position, let DOM update instantly, fake the old position via transform, animate to zero
prefers-reduced-motion → respect it. Not optional.
```

## Exercises
1. Find this repo's Dialog fade animation (`tailwindcss-animate`'s classes in `dialog.tsx`).
   Identify which CSS properties are actually being animated, and confirm they're
   GPU-cheap ones.
2. Add a `@media (prefers-reduced-motion: reduce)` rule to any project lacking one, and verify
   with your OS's reduced-motion setting turned on that animations actually shorten.

---

# Part IV — Enterprise Folder Structures

> `codebase-reverse-engineering-series/BOOK_1` topic 8 covers reading an existing structure.
> Here: choosing one, and how it should evolve as a team grows.

## Feature-based vs layer-based, restated for scale
This repo's own `apps/web/src/app/(app)/sessions/`, `.../patients/` split is feature-first —
each feature's page and (often) its components live together. **The failure mode feature-first
avoids:** a layer-first structure (`components/`, `hooks/`, `utils/` at the top level) forces
you to open three unrelated folders to fully understand one feature — fine at 5 features,
genuinely painful at 50.

## The scaling pattern most real frontend monorepos converge on
```
apps/
  web/                  ← the deployable
    src/
      app/               ← routes (feature-first, file-based)
      components/ui/      ← genuinely shared, generic primitives (Button, Dialog) — NOT feature-specific
      lib/                 ← cross-cutting utilities (api client, cn helper)
packages/
  shared/                 ← code shared across MULTIPLE apps, not just within one
```
**The rule that keeps this from rotting:** a component only belongs in the shared `ui/` folder
if it's genuinely generic (a `Button` has no idea what a "patient" is). The moment a component
knows about a specific domain concept, it belongs inside that feature's own folder, not in the
shared layer — a very common real anti-pattern is a "shared" folder slowly filling with
components that are actually only ever used by one feature, because nobody re-evaluates as
the codebase grows.

## Common mistakes
- **A "shared" or "common" folder that becomes a dumping ground** for anything nobody wanted
  to categorize properly — the folder-structure equivalent of technical debt, and just as
  real.
- **Choosing layer-first at a scale where feature-first would serve the team better** (or vice
  versa) — neither is universally correct; the right choice tracks team size and feature
  count, and revisiting the choice as the codebase grows is a legitimate, healthy refactor,
  not churn.

## Mental model
**A good folder structure answers "where would a new engineer instinctively look for this"
correctly, more often than not, without them having asked anyone.** That's the actual test —
not adherence to a named pattern for its own sake.

## Cheat sheet
```
Feature-first → each feature owns its page + its own components. Scales to many features.
Layer-first    → components/hooks/utils globally split. Scales to FEW features, many shared pieces.
A component only belongs in shared/ui/ if it has zero knowledge of your specific domain.
```

## Exercises
1. Audit this repo's `apps/web/src/components/ui/` folder. Confirm every component there is
   genuinely domain-agnostic (would make sense in a completely unrelated app).
2. Pick a component you've built that "knows about" a specific domain concept but currently
   lives in a generic/shared folder. Move it into its owning feature's folder and explain why
   that's the correct home.

---

# Part V — Production Debugging (Frontend-Specific)

## Source maps — how you debug minified production code at all
A production build minifies/mangles variable names and concatenates files for size — genuinely
unreadable stack traces without a **source map**, a file mapping minified positions back to
original source lines. Browsers and error-tracking tools (Sentry) consume these automatically
if uploaded/available, turning `at t.n (main.a3f9.js:1:48221)` back into
`at handleSubmit (LoginForm.tsx:42:8)`.

**Real security consideration:** shipping source maps publicly exposes your original source
structure and comments to anyone who looks — many production setups deliberately upload maps
**only** to the error-tracking service, not serve them publicly alongside the JS bundle.

## Error boundaries — containing a crash instead of a blank white screen
```tsx
class ErrorBoundary extends React.Component {
  static getDerivedStateFromError(error) { return { hasError: true }; }
  componentDidCatch(error, info) { Sentry.captureException(error); }
  render() { return this.state.hasError ? <Fallback /> : this.props.children; }
}
```
**Why it must be a class component** (as of React's current error boundary API) — this is one
of the few remaining places React requires class syntax; there's no hook equivalent yet. An
uncaught render error anywhere below an error boundary unmounts only that boundary's subtree,
showing a fallback UI, instead of the entire app going blank — the difference between "one
widget on the dashboard is broken" and "the whole app is down" for the same underlying bug.

## Common mistakes
- **No error boundaries at all** — one component's render error takes down the entire page.
- **One single error boundary at the app root only** — better than none, but means *any*
  error blanks the *entire* app; strategic placement around independent sections (per major
  route, or per widget on a dashboard) contains blast radius much better.
- **Publicly serving source maps** without considering the exposure tradeoff.

## Mental model
**A frontend error boundary is the browser-tab equivalent of a backend circuit breaker** — it
contains a failure to the smallest reasonable blast radius instead of letting it cascade
through the whole system (or page).

## Cheat sheet
```
Source maps → readable stack traces from minified code. Upload to error tracker, don't serve publicly.
Error boundaries → class components (still), placed per independent section, not just at the root
Sentry/equivalent → captures the error boundary's caught errors with full context
```

## Exercises
1. Add an error boundary around one independent section of a real app (not the whole app
   root). Deliberately throw inside it and confirm only that section shows a fallback while
   the rest of the page keeps working.
2. Build a production bundle of any project and inspect the minified output. Confirm whether
   a source map is present, and whether it's referenced from a public URL or not.

---

# Part VI — Deployment

## Environment variables in a frontend build — the danger this repo already handles correctly
```ts
// apps/web/src/lib/supabase/client.ts
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
```
**The `NEXT_PUBLIC_` prefix is not decoration — it's a real security boundary.** Next.js (and
Vite's equivalent `VITE_` prefix) only inlines env vars into the **client-side bundle** if
they carry this prefix — anything without it stays server-only. This repo correctly exposes
only the Supabase **anon** key this way, which is *designed* to be public (protected by
Row-Level Security at the database layer, per `RESUME_DEFENSE_PACK.md` claim 4) — never the
service-role key, which would bypass RLS entirely and must never reach the browser.
**The real mistake this convention exists to prevent:** accidentally prefixing a genuine
secret with `NEXT_PUBLIC_`/`VITE_` ships it, in plain text, to every visitor's browser bundle.

## A real deployment war story from this repo's own config
```js
// apps/web/next.config.js, comment quoted directly
// Without this, Next walks up from cwd looking for a lockfile to infer the
// monorepo root and can lock onto an unrelated one further up the disk
// (e.g. a stray D:\Goqii-Scan\package-lock.json outside this repo)...
outputFileTracingRoot: path.join(process.cwd(), "../.."),
```
**A genuinely non-obvious deployment bug:** Next.js's file-tracing (deciding which files to
include in the deployed output) tries to auto-detect the monorepo root by walking up the
filesystem looking for a lockfile — and can walk **past** the actual repo root if an unrelated
lockfile exists further up the disk, silently tracing (and potentially deploying) a much
larger tree than intended. The fix is pinning the root explicitly rather than trusting
inference — a real lesson in not trusting a framework's "smart" auto-detection blindly in a
monorepo, and checking the *actual* traced output before assuming a deploy config is correct.

## CDN and edge caching for a frontend deploy
Covered generally in `CS_FUNDAMENTALS_OS_NETWORKING.md`'s CDN section — the frontend-specific
application: static assets (JS/CSS bundles, images) are fingerprinted by content hash in their
filename (`main.a3f9.js`) specifically so they can be cached **forever** at the edge — a new
deploy produces a new filename, so there's never a stale-cache problem, while HTML itself
(which references the current hashed filenames) is cached for a much shorter time or not at
all, so users always get the latest reference to the latest assets.

## Common mistakes
- **Accidentally prefixing a real secret with `NEXT_PUBLIC_`/`VITE_`** — ships it to every
  browser, permanently, the moment it's deployed; rotating the secret afterward is mandatory,
  not optional, once this happens.
- **Trusting a framework's monorepo-root auto-detection without verifying the actual traced
  output** — exactly the bug this repo's own config comment documents fixing.
- **Caching HTML as aggressively as hashed static assets** — HTML must stay short-cached (or
  uncached) specifically because it's the pointer to whatever the *current* hashed asset names
  are.

## Mental model
**A `NEXT_PUBLIC_`/`VITE_` prefix is a one-way door — once a value ships with it, in a
deployed build, treat it as public forever, because it already left the building the moment a
single user loaded that bundle.**

## Cheat sheet
```
NEXT_PUBLIC_ / VITE_ prefix → inlined into the CLIENT bundle. Anything else stays server-only.
NEVER prefix a genuine secret. If it happens, ROTATE the secret — don't just remove the prefix.
Hashed static assets → cache forever (content-addressed, immutable)
HTML → short/no cache (it's the pointer to the current hashed assets)
Don't trust monorepo-root auto-detection blindly — verify the actual traced/deployed file set
```

## Exercises
1. In this repo, list every `NEXT_PUBLIC_`-prefixed variable used in `apps/web/src`. Confirm
   none of them are values that would be dangerous if fully public.
2. Build this repo's web app for production and inspect the output's static asset filenames —
   confirm they're content-hashed, and check the HTTP cache headers (if deployed) on both a
   hashed asset and the HTML document — they should differ meaningfully.

---

# Part VII — Reverse-Engineering an Unfamiliar React Codebase

**This is the codebase-reverse-engineering-series' method, applied specifically to React —
read Book 1 of that series first if you haven't; this section assumes its workflow.**

## The React-specific investigation order
1. **Find the router** (Part III) — file-based or config-based — gives you the route → screen
   map immediately, before reading a single component's internals.
2. **Find where global state lives** — a store file, a top-level `Context.Provider`, or
   nowhere (props/server-fetched only). This is the single highest-leverage question for
   understanding data flow in an unfamiliar React app.
3. **Open React DevTools' Components tab** on the running app — the **actual rendered
   component tree**, with live prop and state values, is more reliable and far faster than
   reconstructing it by reading JSX across multiple files.
4. **Pick one real user action** (a button click, a form submit) and trace it: which component
   owns the handler, what state/store call does it make, what re-renders as a result — visible
   directly in DevTools' Profiler by recording the interaction.
5. **Check for Server vs Client Components** (if Next.js App Router) — a file with no `"use
   client"` directive at the top is a Server Component; this instantly tells you whether it
   can hold interactive state at all, before you waste time looking for a `useState` that
   structurally cannot exist there.

## Common mistakes
- **Reading component files top-to-bottom in folder order**, exactly the anti-pattern Book 1
  of the reverse-engineering series warns against generally — follow execution/interaction
  flow instead.
- **Not using React DevTools at all**, reconstructing the component tree and state flow purely
  by reading source — far slower and more error-prone than inspecting the live, running tree.
- **Missing the Server/Client Component boundary** in a Next.js App Router codebase and
  wondering why a component "can't" use a hook that a sibling file uses fine — the real answer
  is almost always one has `"use client"` and the other doesn't.

## Mental model
**A React app's live component tree, inspected via DevTools, is more truthful than its source
code** — source code shows you what was *written*; the live tree shows you what's *actually
rendering, right now, with real data* — always prefer the second when you're trying to
understand an unfamiliar app fast.

## Cheat sheet
```
1. Router type (file-based / config-based) → the route → screen map
2. Where's global state? (store / Context / nowhere) → the data-flow map
3. React DevTools Components tab → the REAL tree, not your reconstruction of it
4. Trace ONE real interaction via the Profiler → see actual re-render cascade
5. "use client" present or absent → can this file even hold interactive state
```

## Exercises
1. Open this repo's running web app with React DevTools installed. Navigate to the sessions
   list. Use the Components tab to find exactly which component owns the list's data —
   confirm whether it's fetched in a Server Component or a client-side hook.
2. Pick any unfamiliar public React app (documentation site, open-source dashboard). Using
   only this section's five-step order, build a one-paragraph mental model of its architecture
   in under 15 minutes, without reading its full source.

---

# Series Complete
- Book 1 — HTML, CSS, JavaScript & TypeScript foundations
- Book 2 — React, Next.js, Vite: architecture, state, routing, components
- **Book 3 (this book)** — Performance, accessibility, animations, folder structures,
  debugging, deployment, reverse-engineering React codebases
