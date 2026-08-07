# JavaScript & TypeScript Mastery

**Why this file exists:** your entire stack — transcriber, CareNexus, the LeetCode tracker,
now the mobile shell — is TypeScript. An interviewer who sees that will probe the language
itself, separate from any framework. This is language fundamentals, grounded in patterns
already in your code (verified against [apps/web](../apps/web) and [apps/api](../apps/api)).

**How to use:** read a section, then close the file and explain it out loud before checking
the follow-ups. Recognition isn't the same as recall under pressure.

---

# 1. The event loop — the question that never goes away

## The model
JS is single-threaded with a **call stack**, a **microtask queue**, and a **macrotask
(callback) queue**. One iteration of the loop: run the stack to empty → drain the **entire**
microtask queue → run **one** macrotask → repeat.

| Goes in | Queue |
|---|---|
| `Promise.then/catch/finally`, `async/await` continuation, `queueMicrotask` | Microtask |
| `setTimeout`, `setInterval`, I/O callbacks, `setImmediate` (Node) | Macrotask |

**The fact that trips people up:** microtasks are drained **completely** before the next
macrotask runs — even if new microtasks are scheduled while draining. A `setTimeout(fn, 0)`
queued alongside ten chained `.then()`s always runs *after* all ten.

```js
console.log('1');
setTimeout(() => console.log('2'), 0);
Promise.resolve().then(() => console.log('3'));
console.log('4');
// 1, 4, 3, 2
```

**Node specifics worth knowing:** Node's loop has more phases than the browser's (timers,
pending callbacks, poll, check, close) and `process.nextTick()` drains **before** promise
microtasks — a real gotcha if you mix them.

### Follow-ups
- "Why does `async function` always return a Promise, even with no explicit return?" — an
  `async function` is sugar over a function that always returns a Promise; the body runs
  synchronously until the first `await`, then suspends.
- "What if a microtask itself queues another microtask?" — it also drains in the same pass,
  before any macrotask runs. This is how you can starve rendering with a microtask loop.

---

# 2. Closures, scope and `this`

## Closures
A function retains access to the variables in its lexical scope even after that scope has
returned. Not magic — the variable simply isn't garbage collected while a reference to it
survives.

**The classic bug, and why `let` fixed it:**
```js
for (var i = 0; i < 3; i++) setTimeout(() => console.log(i), 0); // 3, 3, 3
for (let i = 0; i < 3; i++) setTimeout(() => console.log(i), 0); // 0, 1, 2
```
`var` is function-scoped — one shared binding. `let` creates a **new binding per iteration**,
so each closure captures its own `i`.

## `this` binding — four rules, in priority order
1. `new Foo()` — `this` is the new object
2. `.call/.apply/.bind` — `this` is whatever you pass
3. `obj.method()` — `this` is `obj` (**call-site**, not where it's defined)
4. Plain call, or default — `this` is `undefined` in strict mode/modules

**Arrow functions don't have their own `this`** — they lexically inherit it from the
enclosing scope. That's why React handlers and callbacks are almost always arrows: no
`.bind(this)` needed.

### Follow-up
"Why does a method passed as a callback lose its `this`?"
```js
const obj = { name: 'x', greet() { console.log(this.name); } };
setTimeout(obj.greet, 100); // undefined — this is now determined by the CALL, not obj
```
The function reference is detached from `obj` at the moment it's passed. Fix: arrow wrapper,
`.bind(obj)`, or an arrow class field.

## Hoisting and the temporal dead zone
`var` and `function` declarations hoist and initialize (to `undefined`). `let`/`const` hoist
but stay **uninitialized** until their declaration line — accessing them earlier throws a
`ReferenceError`, not `undefined`. That gap is the temporal dead zone (TDZ), and it's a
deliberate safety net against use-before-declare bugs `var` allowed.

---

# 3. Prototypes and classes

JS objects link to other objects via an internal `[[Prototype]]` — property lookup walks this
chain until it finds the key or hits `null`. `class` is syntax over this same mechanism;
`extends` sets up the prototype chain for you.

```js
class Base { greet() { return 'hi'; } }
class Child extends Base {}
new Child().greet(); // walks Child.prototype -> Base.prototype -> finds greet
```

**Why this matters practically:** `Object.create(null)` gives you an object with *no*
prototype — no inherited `toString`, `hasOwnProperty`, etc. Useful for a pure lookup map, and
a real answer to "when would you not use `{}`."

---

# 4. Async patterns

## Promise combinators — know all four
| | Resolves when | Rejects when |
|---|---|---|
| `Promise.all` | every promise resolves | **any** rejects (short-circuits) |
| `Promise.allSettled` | every promise settles | never — always resolves with a status array |
| `Promise.race` | first to settle (win or lose) | — |
| `Promise.any` | first to **fulfill** | only if **all** reject (`AggregateError`) |

**Your ASR provider fallback is conceptually `Promise.any`-shaped** — you want the first
provider that succeeds, ignoring individual failures, only surfacing an error if all fail.
Worth drawing that connection explicitly in an interview.

## Error handling in async code
An `await`ed rejection throws at that line — a plain `try/catch` around it works exactly like
synchronous code. The trap: an **unawaited** async call's rejection becomes an unhandled
promise rejection, silently, unless something is listening.

```js
async function process() {
  doSomethingAsync(); // NOT awaited — if this rejects, it's unhandled
}
```
This is precisely the class of bug your job queue's `settle()` step exists to prevent at the
architecture level — every async unit of work is explicitly awaited and its outcome recorded.

### Follow-up
"What happens to an error thrown inside `.then()`?" — it's caught by the next `.catch()` in
the chain, not by a surrounding `try/catch` unless that catch is `await`ing the whole chain.

---

# 5. TypeScript — structural typing is the whole model

## Structural, not nominal
Two types are compatible if their **shapes** match — names are irrelevant.
```ts
type A = { x: number }; type B = { x: number };
function take(a: A) {}
take({ x: 1 } as B); // fine — same shape
```
This is fundamentally different from Java/C#'s nominal typing, and it's *why* TypeScript can
type plain JS objects without a class hierarchy.

## Interfaces vs type aliases
Functionally close. Real differences: interfaces can be **declaration-merged** (re-opened and
extended); type aliases can express unions, intersections, and mapped/conditional types that
interfaces cannot. Rule of thumb: `interface` for object shapes meant to be extended,
`type` for everything else — unions, function types, mapped types.

## Generics
A generic is a type-level function — parameterized over the type it operates on, so the
compiler tracks the relationship instead of you casting.
```ts
function first<T>(arr: T[]): T | undefined { return arr[0]; }
```
Without `<T>`, you'd type this `any[] => any` and lose every guarantee at the call site.

## Utility types you should be able to write from memory
- `Partial<T>` — every property optional
- `Required<T>` — every property mandatory
- `Pick<T, K>` / `Omit<T, K>` — subset / exclude keys
- `Record<K, V>` — a map type
- `ReturnType<F>` — extracts a function's return type

## Discriminated unions — the pattern behind your job/ASR error taxonomy
```ts
type Result =
  | { ok: true; data: string }
  | { ok: false; error: string };

function handle(r: Result) {
  if (r.ok) { r.data; }   // TS narrows to the first branch here
  else { r.error; }        // and the second branch here
}
```
This is the same shape as your **transient vs permanent ASR error taxonomy** — a tagged union
lets the compiler force you to handle every case, and narrows automatically on the tag check.
Naming that connection is a strong, specific answer to "why TypeScript over JS."

## Type narrowing
`typeof`, `instanceof`, `in`, and **user-defined type guards**:
```ts
function isError(x: unknown): x is Error { return x instanceof Error; }
```
The `x is Error` return annotation is what lets TypeScript narrow the type at call sites, not
just return a boolean.

## `unknown` vs `any`
`any` opts out of type checking entirely — it infects everything it touches. `unknown` is
type-safe: you can hold anything in it, but you must narrow before you can use it. **Prefer
`unknown` at every trust boundary** — parsing JSON, reading `req.body`, catching errors
(`catch (err: unknown)` is the TS-safe default since 4.4).

### Follow-up — ties directly into your Zod claim
"If TypeScript already gives you types, why also validate with Zod at runtime?"
**Types are erased at compile time — they enforce nothing when the code actually runs.**
`req.body` is `any` until something actually inspects the bytes. Zod is the runtime boundary;
TypeScript is the compile-time one. You need both, and `z.infer<typeof schema>` derives the
TS type FROM the runtime schema — so they can never drift apart. This is exactly why your
Gemini function-calling output gets Zod-validated before touching the database: the LLM's
JSON is `unknown` until proven otherwise, no matter what type you declared it as.

---

# 6. Modules, `const`, and mutation

`const` freezes the **binding**, not the value — `const arr = []; arr.push(1)` is legal.
Real immutability needs `Object.freeze` (shallow) or a library. Know this distinction; it's a
common "gotcha" question.

**ESM vs CommonJS**, since your repo is a pnpm/Turborepo monorepo mixing both at times:
ESM (`import`/`export`) is statically analyzable — bundlers can tree-shake it. CommonJS
(`require`) is dynamic — `require()` can be called conditionally, which static analysis can't
fully resolve. This is part of why tree-shaking needs ESM to work well.

---

# Exit check

Explain, unprompted, without notes:
- [ ] Trace the console.log ordering example in §1 — with reasoning, not memorization
- [ ] Why an arrow function passed as a callback keeps the right `this` and a method doesn't
- [ ] The difference between `Promise.all` and `Promise.allSettled`, with a real scenario
- [ ] Write a discriminated union for a network request's three states (loading/error/success)
- [ ] Why `unknown` is safer than `any`, and where you'd use each
- [ ] Why Zod validation still matters in a fully-typed TypeScript codebase
