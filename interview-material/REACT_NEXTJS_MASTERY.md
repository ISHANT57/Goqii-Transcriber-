# React & Next.js Mastery

**Grounded in your actual code.** [apps/web/package.json](../apps/web/package.json) confirms
the real stack: **Next.js 15, React 19**, Radix UI primitives (not a component library like
MUI), `class-variance-authority` + `tailwind-merge` (the shadcn/ui pattern), `idb-keyval` for
IndexedDB, `@supabase/ssr`, and **Serwist** for the PWA service worker. Notably: **no Redux,
no Zustand, no TanStack Query** — state management is deliberately minimal. That absence is
itself something to be able to defend.

---

# 1. React internals — what "re-render" actually means

## Reconciliation and the fiber tree
React doesn't touch the DOM on every render. Calling a component function produces a tree of
React elements (plain JS objects) — a description of what the UI *should* look like. React
diffs this against the previous tree (the **fiber tree**, its internal work-in-progress
structure) and computes the minimal set of real DOM mutations.

**The diffing heuristics that make this fast, not naive tree-diff (O(n³)):**
- Different element **type** at the same position → tear down the whole subtree, remount
- Same type → keep the DOM node, update only changed props
- Lists need a stable **`key`** so React can match items across renders instead of
  reconciling by position — this is why `key={index}` breaks on reorder/insert/delete

## What actually triggers a re-render
Only three things: **state change** (`useState`/`useReducer` setter), a **parent re-render**
(children re-render by default, regardless of whether their own props changed), or a
**context value change** (every consumer re-renders).

**The parent-re-renders-children-by-default fact is the one people miss**, and it's why
`React.memo` exists — it's an opt-out (skip re-render if props are shallow-equal), not a
performance requirement for every component.

---

# 2. Hooks — the rules exist for one mechanical reason

## Why hooks must be called unconditionally, same order, every render
React doesn't track hooks by name — it tracks them by **call order**, in a linked list
attached to the fiber. `useState` call #3 always maps to slot #3. Put a hook inside an `if`
and the slot indices shift between renders, silently corrupting every hook after it.

```jsx
if (condition) {
  const [x, setX] = useState(0); // BREAKS every hook below it, conditionally
}
const [y, setY] = useState(0);
```

## The closure trap — the most common real bug
Every render creates a **new closure** over that render's props/state. A callback captured in
one render keeps referencing that render's values, forever, unless something updates it.

```jsx
function Counter() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const id = setInterval(() => console.log(count), 1000); // always logs 0
    return () => clearInterval(id);
  }, []); // empty deps — this closure is frozen at count=0 forever
}
```
Fix: include `count` in the dependency array (recreates the interval each render — often
wrong for a genuinely long-lived interval), or use the **functional updater**
`setCount(c => c + 1)`, which doesn't need to read `count` from the closure at all, or store
the latest value in a `ref` the interval reads from.

## `useEffect` — what the dependency array actually means
Not "run when these change" as an event — it's "**this effect is only valid while these
values are what they were on this render**." Every value from render scope that the effect
body reads belongs in the array; the ESLint `exhaustive-deps` rule exists because omitting one
is the #1 source of stale-closure bugs, not because more deps are stylistically better.

**Cleanup function:** runs before the *next* effect execution and on unmount — this is how you
avoid duplicate subscriptions/listeners/intervals across re-renders.

## `useMemo` / `useCallback` / `React.memo` — when they matter, when they don't
All three exist to skip work by comparing values across renders. **They cost something too**
(the comparison itself, plus retained memory) — reaching for them on every calculation is a
net loss. Reach for them when: the computation is genuinely expensive, or the value/function
is passed to a memoized child / a `useEffect` dependency array where referential identity
matters.

```jsx
// Without useCallback, this new function reference every render
// defeats React.memo on <Child> entirely — it always sees "new" props.
const onSave = useCallback(() => save(id), [id]);
```

### Follow-up
"Why doesn't `useMemo` guarantee the value is never recomputed?" — it's a performance hint,
not a semantic guarantee. React may discard the memoized value (e.g., under memory pressure)
and recompute. Never rely on it for correctness, only for speed.

---

# 3. State management — and why this app has none of the usual suspects

**Real interview question, given your actual dependency list:** *"No Redux, no Zustand, no
TanStack Query — why?"*

The honest, strong answer: server state (sessions, patients, notes) is fetched via Supabase's
client directly in Server Components and Route Handlers — Next.js's App Router gives you
server-side data fetching for free, which is exactly the problem TanStack Query solves in a
client-rendered SPA. There's very little **client-only** UI state that needs to be shared
across distant components — what exists is local `useState` or lifted one level via props/
context. Reaching for Redux here would be state-management for a problem the framework
already solved.

**When would you add one?** If client-side state genuinely needed to be shared across many
unrelated components with complex update logic (not just "prop drilling three levels"), or if
you needed offline-first optimistic updates with a normalized cache — that's TanStack Query's
actual sweet spot, and it's a fair thing to say you'd reach for at that point.

---

# 4. Next.js App Router — the distinction that gets tested every time

## Server Components vs Client Components
**Server Components are the default** in the App Router. They render on the server, ship
**zero JavaScript** to the client for their own code, and can directly `await` a database call
— no API route needed in between.

**`"use client"` opts a component (and everything it imports) into the old model** — rendered
client-side, hydrated, can use hooks, browser APIs, event handlers.

| | Server Component | Client Component |
|---|---|---|
| Can use `useState`/`useEffect` | ❌ | ✅ |
| Can `await` a DB call directly | ✅ | ❌ |
| Ships JS to the browser | ❌ (none) | ✅ |
| Can access `window`, `localStorage` | ❌ | ✅ |

**The practical rule:** push `"use client"` as far down the tree as possible. A page can be a
Server Component that fetches data and renders mostly-static markup, with one small
interactive island (a button, a form) marked client. Marking the whole page client-side
because *one* button needs `onClick` ships far more JS than necessary.

**Your recording UI has to be a Client Component** — it uses `MediaRecorder`, IndexedDB
(`idb-keyval`), and browser-only state. That's a genuine, correct use of the escape hatch, not
a default.

## Rendering strategies
- **Static (SSG)** — rendered at build time. Fastest, but stale until rebuilt
- **Dynamic (SSR)** — rendered per request. Always fresh, costs a server round trip
- **ISR** — static, but revalidates after a time window or on-demand. Best of both for content
  that changes occasionally
- A page is dynamic if it reads request-time data (`cookies()`, `headers()`) or has no
  `generateStaticParams` — Next.js infers this automatically per route

### Follow-up
"Why can a Server Component `await` a database call but a Client Component can't?" — Client
Components run in the browser, which has no direct database access and shouldn't (it would
expose credentials). Server Components run server-side during the render, so `await db.query()`
is just normal server code — no API layer required for that data to reach the page.

## Route Handlers vs Server Actions
Route Handlers (`app/api/.../route.ts`) are REST-style endpoints — this is what your Express
API effectively parallels for the parts of the surface that live in Next.js itself. Server
Actions are functions marked `"use server"` that a Client Component can call directly, as if
it were local — Next.js handles the serialization and network call. Server Actions fit form
submissions and mutations well; Route Handlers fit anything needing a stable, external-facing
URL (webhooks, third-party callbacks).

---

# 5. PWA and offline — Serwist, and why your app needs it

`@serwist/next` + `serwist` wrap the Workbox service-worker model for Next.js. A service
worker is a script the browser runs in a separate thread, able to intercept network requests
and serve cached responses — the mechanism behind "works offline" and "installable app."

**Why a clinical recorder specifically needs this:** a doctor's connection can drop mid
consultation. The service worker plus `idb-keyval` (IndexedDB) is what lets the shell and
static assets load even with no network, while the actual recording durability comes from the
chunked-upload-with-retry design (covered in `RESUME_DEFENSE_PACK.md` claim 5) — the service
worker keeps the **app** available; IndexedDB plus your retry logic keeps the **data** safe.
Know the difference: these are two separate resilience layers solving two separate problems.

---

# 6. Performance patterns actually worth naming

- **Code splitting** — Next.js splits by route automatically; `next/dynamic` for
  component-level splitting (e.g., a heavy chart library only needed on one page)
- **`next/image`** — automatic resizing, lazy loading, and modern format negotiation (AVIF/
  WebP) without hand-rolling `srcset`
- **Streaming with Suspense** — a slow data-fetching Server Component can be wrapped in
  `<Suspense fallback={...}>` so the rest of the page ships immediately and that piece streams
  in when ready, instead of blocking the whole response
- **Waterfalls** — the classic React data-fetching bug: component A fetches, then renders B,
  which fetches, then renders C, which fetches — three sequential round trips instead of one
  parallel batch. Server Components fetching in parallel (`Promise.all`) or co-locating fetches
  at the top of the tree avoids this

---

# Exit check

- [ ] Explain why `key={index}` breaks on list reorder, with a concrete before/after
- [ ] Walk through the stale-closure `setInterval` bug and both fixes
- [ ] Defend the "no Redux/TanStack Query" decision in this codebase, and say when you'd add one
- [ ] Explain Server vs Client Components with a rule for where the boundary should sit
- [ ] Explain what a service worker actually caches, and what it does NOT protect (recording
  durability — that's IndexedDB + retry logic, a separate mechanism)
