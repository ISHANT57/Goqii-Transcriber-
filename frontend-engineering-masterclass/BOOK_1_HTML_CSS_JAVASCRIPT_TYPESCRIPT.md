# Frontend Engineering Masterclass
## Book 1 — HTML, CSS, JavaScript & TypeScript Foundations

**Relationship to other material in this repo:** `interview-material/JAVASCRIPT_TYPESCRIPT_
MASTERY.md` already covers the JS *language engine* in depth — the event loop, closures,
`this`, prototypes, generics, discriminated unions. This book does not repeat that. It covers
what that file doesn't: **HTML semantics, CSS, the browser-specific JS APIs** (DOM, events,
`fetch`, `MediaRecorder`), and **TypeScript specifically in a frontend/component context.**
Cross-references point back where content already exists rather than duplicating it.

**Grounding:** real examples are quoted from `apps/web` — [button.tsx](../apps/web/src/components/ui/button.tsx),
[tailwind.config.ts](../apps/web/tailwind.config.ts), and the login page's real forms —
not invented for teaching purposes.

---

## Production Story

A doctor on a slow hospital Wi-Fi connection taps "Start recording." The button doesn't
visibly respond for 400ms. They tap it again. Now two recordings are starting. **This is a
frontend bug, and it's not a JavaScript logic bug** — the button had no `disabled` state, no
loading indicator, and nothing in the HTML/CSS told the user "this is already working." The
fix lives across all three layers this book covers: HTML (a `disabled` attribute), CSS (a
visible loading state), and JavaScript (state that actually gates the double-tap). **Frontend
bugs are rarely one layer's fault — they're gaps between the three.**

## The Business Problem

Every layer in this book has a business cost when done wrong, not just an aesthetic one:
broken semantic HTML fails screen readers (a legal accessibility liability in many
jurisdictions, and a real exclusion of blind/low-vision users); a CSS layout bug on mobile
loses a doctor mid-consultation; a JavaScript race condition creates duplicate clinical
records. None of this is cosmetic — it's product correctness, expressed in a different
language than backend correctness.

---

# Part I — HTML: The Layer Everyone Underrates

## Why semantic HTML exists
Before CSS and JavaScript ever load, the raw HTML is what a screen reader, a search engine
crawler, and a browser's own accessibility tree all parse **first**. `<div onclick="...">`
and `<button>` can look pixel-identical, but only one is a real button to everything that
isn't a sighted mouse user — keyboard `Tab`/`Enter`, screen readers, and browser
autofill/form-submission semantics all key off the actual element, not its visual styling.

## The elements that carry real meaning, not just default styling
| Element | Why it's not just a styled `<div>` |
|---|---|
| `<button>` | Focusable by default, activates on `Enter`/`Space`, announced as "button" to assistive tech |
| `<a href>` | Middle-click/Ctrl-click opens a new tab natively; a `<div onClick>` link never does |
| `<label htmlFor>` | Clicking the label text focuses/activates the associated input — free, if wired correctly |
| `<form onSubmit>` | Enables native `Enter`-to-submit and browser form validation, without JS reimplementing it |
| `<nav>`, `<main>`, `<header>` | Screen reader users can jump directly between landmarks — a `<div>` gives them nothing to jump to |

## Real production example — this repo's login form
```tsx
// apps/web/src/app/login/page.tsx
<form onSubmit={sendOtp} className="space-y-4">
  <Label htmlFor="email">Email</Label>
  <Input id="email" ... />
  <Button type="submit" className="w-full" loading={loading}>
```
**Three correct decisions here, easy to get wrong:** the `<form onSubmit>` (not a `<div>` with
a click handler on the button) means pressing Enter in the email field submits — free,
native behavior. `htmlFor="email"` matched to the input's `id` means clicking "Email" focuses
the field. `type="submit"` on the button (not the default, unspecified type inside a form,
which is *also* `"submit"` — but stated explicitly here, which matters the moment a second
button appears in the same form and needs `type="button"` to NOT submit).

**A second real example — a decorative icon correctly hidden from assistive tech:**
```tsx
<svg viewBox="0 0 24 24" className="size-5" aria-hidden>
```
`aria-hidden` tells screen readers to skip this element entirely — correct here because the
icon is decorative and adjacent text (or an `aria-label` elsewhere) already conveys the
meaning. **Getting this backwards — hiding meaningful content, or exposing pure decoration —
is one of the most common real accessibility bugs**, and it's invisible unless you're actually
using a screen reader or running an automated audit.

## Common mistakes
- **`<div onClick>` instead of `<button>`.** Loses keyboard focus, keyboard activation, and
  screen-reader button semantics — all for free, all lost by one wrong element choice.
- **Missing `alt` text on meaningful images**, or (the opposite, less-known mistake) adding
  redundant `alt` text to purely decorative images that should instead be `aria-hidden` or use
  an empty `alt=""`.
- **Nesting interactive elements** — a `<button>` inside an `<a>`, or vice versa. Browsers
  handle this inconsistently, and it's invalid HTML regardless.
- **Divitis** — using `<div>` for everything (`<div class="header">`) when `<header>`,
  `<nav>`, `<main>`, `<section>`, `<article>` exist and carry real landmark meaning for free.

## Mental model
**HTML is the accessibility tree before it's anything else.** CSS and JS are layered on top
of a structure that assistive technology reads directly — get the structure right first, and
much of "accessibility" becomes free, rather than a separate feature to bolt on later
(covered in full in Book 3).

## Cheat sheet
```
<button>          not <div onClick>          — for anything clickable and actionable
<a href>           not <div onClick> navigate — for anything that goes somewhere
<label htmlFor>    always paired with the input's id
<form onSubmit>     wraps any set of inputs that submit together
aria-hidden         on purely decorative elements (icons, spacers)
aria-label           on icon-only interactive elements (see Part IV, real example below)
```

## Exercises
1. Open this repo's `apps/web/src/app/login/page.tsx`. Tab through the whole form using only
   the keyboard (no mouse). Note anything that doesn't focus in a sensible order.
2. Take any component you've built with a `<div onClick>`. Convert it to a real `<button>`
   with correct type. Tab to it and press `Enter` — confirm it now activates natively.

---

# Part II — CSS: The Layer Most Engineers Never Study Deliberately

## Why the cascade exists
CSS is short for Cascading Style Sheets — "cascading" is the actual mechanism, not decoration
in the name. Multiple rules can target the same element; the cascade decides which one wins,
via (in order of precedence): **origin & importance** (author styles usually beat browser
defaults; `!important` overrides normal precedence), **specificity** (a more specific selector
wins), then **source order** (later rules win ties). Not knowing this order is *why* "I added
a CSS rule and nothing changed" is one of the most common frontend debugging sessions.

## Specificity, concretely
```
inline style           > 1000 points, effectively always wins
#id                      100 points
.class, [attr], :hover    10 points
element, ::before          1 point
```
`.button.primary` (20 points) beats `.button` (10 points) beats `button` (1 point) — this is
why a utility-class framework like Tailwind (below) sidesteps specificity wars almost entirely:
every utility class carries the *same* specificity, so the **last one applied, in source
order, wins** — a fundamentally simpler mental model than hand-written cascading CSS.

## The box model — the thing that causes 80% of "why is this 4px off" bugs
Every element is, from inside out: **content → padding → border → margin**. The default
`box-sizing: content-box` means `width` sets *only* the content box — padding and border add
**on top**, so a `200px` wide, `20px` padded, `2px` bordered box actually occupies `244px`.
`box-sizing: border-box` (what nearly every modern CSS reset sets globally, including
Tailwind's preflight) makes `width` include padding and border — so `width: 200px` really
means 200px, full stop. **Knowing which box-sizing mode a codebase uses is a prerequisite for
any layout debugging**, not a nice-to-have.

## Flexbox vs Grid — know when each is the right tool
| | Flexbox | Grid |
|---|---|---|
| Dimension | One-dimensional (a row OR a column) | Two-dimensional (rows AND columns together) |
| Best for | Distributing items along one axis — a toolbar, a nav | Real layout — a dashboard, a page skeleton |
| Sizing model | Items can grow/shrink to fill available space (`flex-grow`) | Explicit tracks (`grid-template-columns`) define the structure up front |

**The practical rule:** if you're fighting Flexbox to make a genuinely two-dimensional layout
(rows *and* columns that need to align with each other), that's the signal to switch to Grid —
not a sign you're using Flexbox wrong.

## Real production example — utility-first CSS and the CVA pattern
This repo doesn't hand-write cascading CSS rules for components — it uses **Tailwind**
(utility classes) plus **class-variance-authority (CVA)** to manage variants cleanly:
```tsx
// apps/web/src/components/ui/button.tsx
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 ... disabled:opacity-50",
  {
    variants: {
      variant: { primary: "bg-primary text-primary-foreground ...", ghost: "...", danger: "..." },
      size: { sm: "h-8 px-3 text-sm", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-base" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);
```
**Why this is a real architectural decision, not just a styling preference:** every visual
variant (`primary`/`ghost`/`danger` × `sm`/`md`/`lg`) is declared **once**, centrally, and
every usage of `<Button>` picks a variant by name — impossible for two buttons across the app
to drift into slightly different shades of "primary" over time, which is exactly what happens
in hand-written CSS as a codebase grows and nobody remembers every existing class name.

**The merge conflict this solves** — [cn.ts](../apps/web/src/lib/cn.ts):
```ts
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
```
Passing both a variant's default classes (`p-2`) and a caller's override (`p-4`) naively
would leave **both** classes in the DOM — and because they have identical specificity, CSS
falls back to *source order*, meaning the result depends on unpredictable class-string
concatenation order. `twMerge` specifically understands Tailwind's utility semantics and
resolves the conflict deterministically — the last conflicting utility wins, always,
regardless of concatenation order. **This is solving a real specificity-adjacent problem, not
just tidying strings.**

## Common mistakes
- **Fighting specificity with more specificity** (`.button.primary.active { ... !important }`)
  instead of restructuring the CSS — each escalation makes the next override harder, a
  genuine technical-debt spiral specific to CSS.
- **Not knowing which `box-sizing` is active** and being confused why `width: 100%` plus
  `padding` overflows a container.
- **Overusing Flexbox for two-dimensional layouts** — endless nested flex containers to fake
  what Grid does natively in one rule.
- **Fighting Tailwind's utility conflicts by hand** — concatenating class strings without a
  merge helper like `cn()`/`twMerge`, and getting non-deterministic results depending on
  string order.

## Mental model
**CSS is a set of rules a browser resolves via a deterministic tie-breaking algorithm, not a
mysterious force.** Every "CSS bug" has an actual, computable reason — origin, specificity, or
source order — and debugging it means computing that, not guessing and adding `!important`.

## Cheat sheet
```
Specificity: inline > #id > .class/[attr]/:hover > element
box-sizing: border-box   → width INCLUDES padding+border (nearly always what you want)
Flexbox → one axis. Grid → two axes, real layout.
Use browser DevTools' "Computed" tab to see EXACTLY which rule won, not guesswork.
```

## Exercises
1. In DevTools, inspect any element in this repo's running web app. Open the "Computed" tab
   and find one property where multiple rules competed — identify which one won and why.
2. Take `buttonVariants` above. Add a new `size: "xl"` variant by hand, matching the existing
   pattern. Confirm no existing button's styling shifts.

---

# Part III — JavaScript in the Browser (not the language — the platform)

> For closures, the event loop, `this`, and async patterns, see
> `interview-material/JAVASCRIPT_TYPESCRIPT_MASTERY.md` — not repeated here. This section is
> specifically the **browser APIs** JS gives you access to, which is a different skill from
> the language itself.

## The DOM — what you're actually manipulating
The DOM (Document Object Model) is the browser's live, in-memory **tree representation** of
the HTML — not the HTML text itself. `document.querySelector`, `.appendChild`,
`.addEventListener` all operate on this tree, and changes to it are what the browser actually
re-renders — **React never touches the DOM directly for most updates**; it computes a diff
against a virtual representation and applies the minimal real DOM mutation itself (full
mechanics in Book 2).

## Events — bubbling, capturing, and delegation
An event (a click, a keypress) starts at the deepest element, then **bubbles** up through
every ancestor by default (`capture: true` reverses this, running ancestors first — rarely
needed). **Event delegation** exploits bubbling deliberately: attach one listener to a parent,
inspect `event.target` to know which child was actually interacted with, instead of attaching
a listener to every individual child — genuinely more efficient for long, dynamic lists.

```js
list.addEventListener("click", (e) => {
  if (e.target.matches(".item")) handleItemClick(e.target);
});
```

## `fetch` and real network error handling — the trap almost everyone falls into
```js
const res = await fetch("/api/sessions");
const data = await res.json(); // WRONG if res.ok is false — HTTP 404/500 still resolve
```
**`fetch` only rejects on a genuine network failure (DNS, no connection) — a 404 or 500
response is still a resolved Promise**, not a rejection. Skipping the `res.ok` check is a
real, extremely common bug: an error response gets `.json()`-parsed as if it were success data.
```js
const res = await fetch("/api/sessions");
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const data = await res.json();
```

## Browser storage — three options, genuinely different guarantees
| | Persists | Size | Sync/Async | Real use in this repo |
|---|---|---|---|---|
| `localStorage` | Until cleared | ~5-10MB | Synchronous (blocks the main thread) | Supabase session tokens (read by the mobile shell's injected bridge) |
| `sessionStorage` | Until tab closes | ~5-10MB | Synchronous | Rarely — most session state here is server/DB-backed |
| **IndexedDB** | Until cleared | Much larger, browser-dependent | **Asynchronous** | `idb-keyval` in this repo's crash-safe recording — audio chunks persisted locally before upload |

**Why the transcriber specifically needs IndexedDB, not `localStorage`:** `localStorage` is
synchronous and blocks the main thread on every read/write — genuinely bad for anything beyond
small values, and audio chunk data is not small. IndexedDB's async API is why it's the correct
tool for durable client-side storage of anything nontrivially sized.

## `MediaRecorder` and `getUserMedia` — this repo's actual hard browser API
```js
const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
const recorder = new MediaRecorder(stream);
recorder.ondataavailable = (e) => { /* e.data is a chunk, ~every N ms via .start(N) */ };
recorder.start(30000); // emits a chunk every 30 seconds — durability, not just streaming
```
**Why `.start(30000)` and not `.start()`:** without a timeslice argument, `MediaRecorder`
buffers everything and only emits data on `.stop()` — meaning a crash or tab close loses the
**entire** recording. Passing `30000` forces a chunk every 30 seconds, each independently
persistable to IndexedDB — this is the actual browser-API mechanism underneath this repo's
crash-safe recording story (`RESUME_DEFENSE_PACK.md` claim 5).

## Common mistakes
- **Assuming `fetch` rejects on HTTP errors.** It doesn't — always check `res.ok`.
- **Using `localStorage` for anything beyond small strings/tokens** — synchronous, blocking,
  and a real performance problem at scale.
- **Calling `MediaRecorder.start()` with no timeslice** for anything that needs durability —
  you get one giant blob only at the very end, with nothing recoverable before that.
- **Forgetting to release a `MediaStream`'s tracks** (`stream.getTracks().forEach(t =>
  t.stop())`) — the browser's recording indicator (and the actual microphone) stays active
  until every track is explicitly stopped, not just when the component unmounts.

## Mental model
**The DOM is the browser's live document; the JS engine is the language running against it.**
Treating "JavaScript" and "browser APIs" as the same skill is exactly why people who know the
language deeply can still be surprised by `fetch`'s error behavior or `MediaRecorder`'s
buffering — these are platform contracts, not language semantics, and they have to be learned
separately.

## Cheat sheet
```
fetch(...).then(res => { if (!res.ok) throw ... })   — ALWAYS check res.ok first
addEventListener with delegation                       — one listener, check e.target
localStorage/sessionStorage — sync, small values only
IndexedDB (via idb-keyval or similar) — async, large/durable values
MediaRecorder.start(N)                                    — chunked, durable recording
stream.getTracks().forEach(t => t.stop())                  — always release media devices
```

## Exercises
1. Write a `fetch` wrapper that throws a real `Error` (with the status code in the message) on
   any non-2xx response, so callers never have to remember the `res.ok` check individually.
2. In this repo's `RecordingPanel` component (`apps/web/src/components/recording/`), find
   where `MediaRecorder.start(...)` is called and confirm the timeslice value. Explain what
   would break if it were removed.

---

# Part IV — TypeScript in a Frontend Context

> For generics, utility types, and discriminated unions as language features, see
> `interview-material/JAVASCRIPT_TYPESCRIPT_MASTERY.md` §5 — not repeated here. This section
> is TypeScript **specifically applied to components, props, and hooks.**

## Typing component props — the actual daily skill
```tsx
// apps/web/src/components/ui/button.tsx
export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  loading?: boolean;
}
```
**Three things worth understanding, not just copying:**
- **`extends React.ButtonHTMLAttributes<HTMLButtonElement>`** — inherits every native
  `<button>` prop (`onClick`, `disabled`, `type`, `aria-*`, all of them) for free, so
  `<Button>` accepts everything a real `<button>` would, without manually re-declaring dozens
  of props.
- **`VariantProps<typeof buttonVariants>`** — CVA's own utility type **derives** the
  `variant`/`size` prop types directly from the `buttonVariants` config defined right above
  it. Add a new variant to the CVA config, and its type is available on `ButtonProps`
  automatically — **the types can't drift from the actual runtime variants**, the same
  "derive the type from the runtime source of truth" principle behind Zod's `z.infer`.
- **`asChild?: boolean`** — a real, deliberate escape hatch (seen in the implementation using
  Radix's `Slot`) letting `<Button asChild><Link href="/x">Go</Link></Button>` render as an
  `<a>` tag with button styling, rather than an actual nested `<button><a>...</a></button>`
  (invalid HTML, per Part I).

## Typing hooks
```tsx
function useSession(): { user: User | null; loading: boolean } {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // ...
  return { user, loading };
}
```
**The habit worth building:** explicitly type a `useState`'s generic
(`useState<User | null>(null)`) whenever the initial value's inferred type would be too narrow
— `useState(null)` alone infers the type as literally `null` forever, which TypeScript will
then refuse to let you ever set to a real `User`.

## `React.forwardRef` and its type signature
```tsx
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>((props, ref) => ...);
```
The two generic parameters are, in order, **the ref's type** and **the props' type** — easy to
get backwards. This exists because a parent needs a *typed* way to get a real DOM node
reference through a component that wraps a native element — without it, `ref` on a custom
component has no type-safe connection to the underlying `<button>` it actually renders.

## Strict mode, and why it matters more in a frontend context specifically
`strict: true` in `tsconfig.json` (this repo's [apps/web/tsconfig.json](../apps/web/tsconfig.json)
has it) catches `null`/`undefined` access before runtime — genuinely high-value in frontend
code specifically, where data frequently arrives from an API as "loading" (undefined), "empty"
(null), or "loaded" (a real value), and conflating these three states is one of the most
common real UI bugs (a blank screen where a loading spinner should be, or a crash on `.map()`
over `undefined`).

## Common mistakes
- **Typing props as `any`** to make a compiler error go away, instead of fixing the actual
  shape mismatch — silently reintroduces every runtime bug strict typing exists to prevent.
- **Forgetting the generic on `useState`** when the initial value's inferred type is too
  narrow (`useState(null)`, `useState([])`).
- **Swapping `forwardRef`'s two generic parameters** (ref type and props type) — a real,
  easy-to-make mistake given how similar they read at a glance.
- **Not deriving prop types from a runtime source of truth** (CVA config, a Zod schema) when
  one already exists — hand-duplicating a union of variant names is exactly the kind of thing
  that silently drifts out of sync as the CVA config changes.

## Mental model
**Types in a frontend context are mostly there to make impossible UI states unrepresentable.**
A `loading`/`error`/`data` union that TypeScript forces you to handle exhaustively is worth
more than almost any other single practice for eliminating a whole category of "blank screen"
and "crash on undefined" bugs before they ship.

## Cheat sheet
```tsx
interface Props extends React.ButtonHTMLAttributes<HTMLButtonElement> { ... }  // inherit native props
VariantProps<typeof someVariants>                                              // derive from CVA
useState<SomeType | null>(null)                                                // explicit generic when inference is too narrow
React.forwardRef<RefType, PropsType>((props, ref) => ...)                       // ref type FIRST
```

## Exercises
1. Take `ButtonProps` from this repo. Add a new optional prop `iconLeft?: React.ReactNode`
   that renders before `children`. Update the implementation and confirm the type flows
   correctly to every existing call site without breaking one.
2. Find one `useState` call anywhere in `apps/web` where the initial value's inferred type
   might be too narrow for later use. Add an explicit generic and confirm TypeScript now
   accepts the full range of real values you'd actually set it to.

---

# Series Roadmap

- **Book 1 (this book)** — HTML, CSS, JavaScript & TypeScript foundations
- **Book 2** — React, Next.js, Vite: state management, routing, component architecture,
  rendering strategies (CSR/SSR/SSG/ISR)
- **Book 3** — Performance, accessibility, animations, enterprise folder structures,
  production debugging, deployment, reverse-engineering unfamiliar React codebases
