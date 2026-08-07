# Python & FastAPI Mastery

> ⚠ **Not code-verified.** CampusAgent and CampusBrain (your Python/FastAPI projects) aren't
> in this repo, so unlike the JS/TS and React/Next.js files, this one is written from your
> resume claims and standard FastAPI/Python practice — not from reading your actual code.
> Same caveat as `RESUME_DEFENSE_PACK_2.md`: verify against the real repos before trusting a
> claim as "this is what I did." Where you know your code differs, the code wins.

**Why this matters for you specifically:** your JS/TS is deep because it's your daily
language. Python is your second stack — CampusAgent, CampusBrain, GitaBot — and interviewers
calibrate harder on a second language, expecting you to know *why* it behaves differently, not
just that it does.

---

# 1. The GIL — the question every Python interview asks

## What it actually is
The **Global Interpreter Lock** ensures only one thread executes Python bytecode at a time,
even on a multi-core machine. It exists because CPython's memory management (reference
counting) isn't thread-safe without it.

**The consequence people get wrong:** the GIL doesn't mean Python can't be concurrent — it
means **CPU-bound multithreading doesn't parallelize**. Two threads doing pure computation
run no faster than one, because they take turns holding the GIL.

**Where threads still help:** I/O-bound work. A thread waiting on a network call or disk read
releases the GIL while it waits, so other threads run. This is exactly why `async`/`await` and
threading both work fine for a FastAPI service that spends its time waiting on a database or
an LLM API — the bottleneck is the network, not the CPU.

**For genuine CPU parallelism:** `multiprocessing` — separate processes, separate GILs,
separate memory (communication via pickling/IPC, which has its own cost).

### Follow-up
"Your agent runtime calls LLM APIs and a retrieval service — is the GIL a concern?" No — both
are I/O-bound (waiting on network), so `async`/`await` (or even threads) gets real concurrency
without ever fighting the GIL. The GIL would matter if you were doing heavy in-process
computation, like running inference locally.

---

# 2. `async`/`await` in Python — same idea as JS, different runtime

Python's asyncio is single-threaded, cooperative concurrency — conceptually the same
event-loop model as JavaScript's. The differences that trip people coming from JS:

- **Nothing runs concurrently unless it's explicitly `await`ed inside a gather, or scheduled
  as a task.** A bare sequence of `await`s runs sequentially, exactly like synchronous code.
```python
result_a = await fetch_a()   # waits
result_b = await fetch_b()   # THEN waits — sequential, not parallel
```
  Parallel version:
```python
result_a, result_b = await asyncio.gather(fetch_a(), fetch_b())
```
- **`async def` and `def` can't be mixed carelessly.** Calling a blocking synchronous function
  (e.g., a synchronous DB driver, or `time.sleep`) inside an `async def` blocks the **entire
  event loop** — every other coroutine stalls. This is the single most common async Python bug.
  Fix: use an async-native library, or run blocking calls in a thread pool via
  `asyncio.to_thread(...)`.

### Follow-up
"What's the failure mode of calling a synchronous `requests.get()` inside an async FastAPI
route?" — it blocks the event loop for the duration of that call, so every other concurrent
request being served by that worker stalls too, even though nothing about the code looks
wrong. The fix is `httpx.AsyncClient` (async-native) instead of `requests`.

---

# 3. Decorators — what they actually are

A decorator is a function that takes a function and returns a (usually wrapped) function.
`@app.get("/x")` above a FastAPI route is exactly this — sugar for
`x = app.get("/x")(x)`.

```python
def log_calls(fn):
    def wrapper(*args, **kwargs):
        print(f"calling {fn.__name__}")
        return fn(*args, **kwargs)
    return wrapper

@log_calls
def greet(): ...
```

**Why this matters for FastAPI specifically:** understanding decorators as "just functions
returning functions" demystifies the whole framework — `@app.get`, `@router.post`,
dependency injection, middleware registration are all this same pattern, not magic.

---

# 4. Context managers — the `with` statement

A context manager guarantees setup/teardown even if an exception occurs — the same problem
`try/finally` solves, with less boilerplate. Anything implementing `__enter__`/`__exit__`
(or written with `@contextmanager`) qualifies.

```python
@contextmanager
def db_transaction(conn):
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
```
**Where this matters in your systems:** database sessions/transactions and file handles are
the classic cases — the pattern guarantees a rollback or a close happens even if the code in
the `with` block raises. This is the Python analogue of your job queue's `settle()` step —
"whatever happens, resolve state cleanly" — expressed as a language primitive instead of
hand-written cleanup logic.

---

# 5. Type hints, dataclasses, and Pydantic — three layers, different jobs

| | Enforced at | Purpose |
|---|---|---|
| Type hints (`x: int`) | Nowhere by default — a linter/mypy checks statically | Documentation + static analysis |
| `dataclass` | Nothing at runtime unless you add validation | Boilerplate-free structured data |
| Pydantic model (FastAPI's default) | **Runtime**, on construction | Validates and coerces untrusted input |

**The same principle as your Zod-before-database instinct, in Python's ecosystem:** type
hints alone don't protect you at runtime — they're erased/ignored by the interpreter, same as
TypeScript. Pydantic is Python's equivalent runtime boundary, which is exactly why FastAPI
uses it for request/response validation by default rather than trusting the type hint alone.

```python
class NoteRequest(BaseModel):
    session_id: UUID
    duration_ms: int = Field(gt=0)
```
A malformed request body fails validation **before** your route body ever runs — FastAPI
returns a 422 automatically.

---

# 6. FastAPI internals

## Dependency injection
`Depends(...)` is FastAPI's core mechanism — a callable whose return value gets injected into
your route function. It composes: a dependency can itself depend on other dependencies.

```python
def get_current_user(token: str = Depends(oauth2_scheme)) -> User: ...

@app.get("/me")
def read_me(user: User = Depends(get_current_user)):
    return user
```
This is how auth, DB sessions, and rate limiting typically get threaded through routes without
repeating boilerplate in every handler — the FastAPI analogue of Express middleware, but
resolved per-parameter rather than as a pipeline.

## `async def` vs `def` routes
FastAPI runs `def` (synchronous) route functions in a thread pool automatically, so a
blocking call inside one doesn't stall the event loop the way it would inside an `async def`.
**This is a real, non-obvious design decision:** if a route does blocking I/O and you can't
make it async-native, a plain `def` route can be *safer* than a naively-written `async def`
one.

## Pydantic validation flow
Request → FastAPI resolves the declared Pydantic model from the body/query/path → Pydantic
validates and coerces types → your function receives a fully-typed, validated object, or the
client gets a 422 with a field-level error before your code runs at all.

---

# 7. Common Python gotchas worth having ready

**Mutable default arguments** — the most notorious Python footgun:
```python
def add_item(item, items=[]):  # DANGER — same list object reused across ALL calls
    items.append(item)
    return items
```
The default is evaluated **once**, at function definition time, not per call. Fix: default to
`None`, create the list inside the function.

**Late binding in closures** (loops + lambdas — Python's version of the JS `var` bug):
```python
funcs = [lambda: i for i in range(3)]
[f() for f in funcs]  # [2, 2, 2] — all three closures share the same `i`
```
Fix: default-argument capture, `lambda i=i: i`, or a comprehension that captures by value.

---

# Exit check

- [ ] Explain why the GIL doesn't prevent I/O concurrency, with the release-while-waiting mechanism
- [ ] Explain what happens if a synchronous blocking call sneaks into an `async def` route
- [ ] Explain what a decorator actually is, in terms of plain functions
- [ ] Explain why Pydantic validation matters even with type hints already on the model
- [ ] Explain FastAPI's dependency injection with a concrete auth example
- [ ] Reproduce the mutable-default-argument bug and its fix from memory
