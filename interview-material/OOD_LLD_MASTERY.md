# Object-Oriented Design & Low-Level Design (LLD)

**A different skill from both DSA and system design.** DSA is algorithms on data structures.
System design is distributed systems at scale — where does data live, how do services talk.
**LLD is neither** — it's "design the classes for a single system," on a whiteboard, in
20-45 minutes: what are the objects, what do they own, what do they expose, how do they
collaborate. Google, and most product companies at your level, ask this as its own round.

**Your unfair advantage here is real, not motivational filler:** your ASR provider
abstraction is a textbook Strategy pattern, already shipped, already tested. This file grounds
the patterns in that code first, then gives you the classic problem set.

---

# 1. The framework — use it every time

| Step | What you do |
|---|---|
| 1. Clarify requirements | What operations must this system support? What's explicitly out of scope? |
| 2. Identify core objects (nouns) | The entities — a `ParkingSpot`, a `Vehicle`, an `Elevator` |
| 3. Identify behaviors (verbs) | What each object *does* — becomes methods |
| 4. Identify relationships | Has-a (composition) vs is-a (inheritance) vs uses-a (dependency) |
| 5. Define interfaces first | What does each class expose, before deciding how it's implemented |
| 6. Apply patterns where they fit naturally | Never force one — see §3 |
| 7. Discuss extensibility | "If we added X requirement, what changes?" — always gets asked |

**The trap almost everyone falls into:** jumping straight to class definitions before step 1.
Ask what operations are actually required — a parking lot that only needs "park" and "leave"
is a very different design from one that also needs "find nearest spot to elevator" or
"reserve in advance."

---

# 2. Core OOP principles — with your own code as the example

## Encapsulation
Hide internal state; expose behavior through methods. Your
[`ASRProvider`](../packages/shared/src/asr/ASRProvider.ts) abstract class is exactly this: a
caller invokes `.transcribe(...)`, never touches the provider's internal retry counters or
HTTP client directly.

## SOLID — five principles, each with a concrete failure mode if violated

**S — Single Responsibility.** A class should have one reason to change. Your `ASRProvider`
subclasses each handle exactly one thing: talking to one vendor's API. If `ASRProvider` also
handled retry logic, circuit breaking, AND vendor-specific auth, a change to any one of those
concerns would risk breaking the others.

**O — Open/Closed.** Open for extension, closed for modification. Adding a **seventh** ASR
vendor to your system means writing a new class that extends `ASRProvider` — **zero existing
code changes**. That's the whole point of the abstraction, and it's the single strongest
concrete example you have for this principle.

**L — Liskov Substitution.** Any subclass must be usable wherever the base class is expected,
without breaking correctness. If `SarvamProvider.transcribe()` returned a different shape of
result than `DeepgramProvider.transcribe()`, callers written against the `ASRProvider`
interface would break depending on which provider was configured — a genuine LSP violation.
Your shared `types.ts` return shape is what prevents this.

**I — Interface Segregation.** Don't force a class to implement methods it doesn't need. A
fat interface with 15 methods, where every implementer stubs out 10 of them, is a smell —
split it into smaller, focused interfaces.

**D — Dependency Inversion.** High-level code should depend on abstractions, not concrete
implementations. Your job processor depends on `ASRProvider` (the abstraction), never on
`SarvamProvider` directly — which vendor actually runs is decided by
[`factory.ts`](../packages/shared/src/asr/factory.ts) reading one environment variable. This
is *why* switching providers is a config change, not a code change.

### Follow-up
"Give an example of violating Liskov Substitution." — a `Rectangle`/`Square` hierarchy is the
canonical one: if `Square extends Rectangle` and overrides `setWidth` to also change height
(to stay square), code that does `rect.setWidth(5); rect.setHeight(10); assert(rect.area() ==
50)` breaks when `rect` is actually a `Square`. The subclass changed behavior the base class's
contract implied wouldn't change.

---

# 3. Design patterns — the ones that actually come up, with your code as evidence

## Strategy — you've shipped this
Define a family of interchangeable algorithms behind one interface, selected at runtime.
**Your entire ASR provider system is Strategy.** `ASRProvider` is the interface; each vendor
class is a concrete strategy; the caller is agnostic to which one is active.

## Factory — also shipped
Centralize object creation so callers don't need to know concrete classes.
[`factory.ts`](../packages/shared/src/asr/factory.ts) reads `ASR_PROVIDER` and returns the
right concrete instance — callers ask the factory for "an ASR provider," never
`new SarvamProvider()` directly.

## State — your circuit breaker
An object's behavior changes based on its internal state, without external `if/else` sprawl
checking "what state am I in" everywhere. Your circuit breaker's three states (closed / open /
half_open) each imply different behavior for `execute()` — that's the State pattern, even
though you likely didn't name it that while building it. Being able to name the pattern you
already built, unprompted, is a strong signal.

## Decorator
Wrap an object to add behavior without modifying its class or its callers. Retry logic and
circuit breaking, if implemented as a wrapper *around* any `ASRProvider` rather than baked
into each provider subclass, would be a Decorator — worth mentioning as an alternative
architecture to what you actually built (which folds retry/circuit-breaking into the shared
abstract base instead — also valid, a different tradeoff).

## Observer
Subscribers register to be notified of an event, without the publisher knowing who they are.
Not present in your current code, but standard — pub/sub, event emitters, React's own
`useEffect` re-run-on-dependency-change model are all variations of this.

## Singleton — know it, and know why to be suspicious of it
Ensures exactly one instance exists globally. **The pattern people over-reach for.** It
introduces hidden global state, makes testing harder (can't easily swap in a test double), and
is often a sign the *real* need is dependency injection, not a singleton. If you reach for it
in an interview, justify why global uniqueness is a genuine requirement, not a convenience.

### Follow-up
"Your circuit breaker holds state in a plain object per your own code comment — why not a
Singleton?" — because per-instance state is exactly right here: if you ran multiple provider
instances (e.g., one breaker per ASR vendor), each needs its *own* independent state. A
Singleton would collapse that into one shared breaker across unrelated failure domains — a
real bug, not just a style preference.

---

# 4. Classic problems — work each with the framework from §1

For each: state the core classes, their key methods, and the one design decision most likely
to be challenged.

## Parking Lot
**Core objects:** `ParkingLot`, `Level`, `Spot` (with a `SpotType` — compact/large/handicap),
`Vehicle` (with a `VehicleType`), `Ticket`.
**The decision that gets challenged:** how do you find an available spot fast?
A naive linear scan is O(n) per park/leave. Better: maintain a count of free spots per type
per level, and a queue/set of free spot IDs per type — O(1) availability check, O(1) allocate.
**Extensibility question to expect:** "Add support for reserved/VIP spots." — cleanly handled
if `SpotType` was designed as extensible from the start, painful if spot logic was hardcoded.

## Elevator System
**Core objects:** `Elevator` (current floor, direction, state), `ElevatorController` (assigns
requests to elevators), `Request` (floor + direction).
**The decision that gets challenged:** the scheduling algorithm. Naive: FCFS. Better: SCAN/
LOOK (elevator continues in current direction, serving all requests along the way, before
reversing) — this is literally the classic OS disk-scheduling algorithm, reused. Mentioning
that connection is a strong cross-topic signal.
**Multi-elevator dispatch:** which elevator should answer a new hallway call? Nearest-elevator
heuristic is the standard starting answer; note it can be starved by always favoring the
closest car — worth naming as a known limitation, not silently glossing over it.

## Rate Limiter — you've already built this at the function level (Build Ladder Rung 5)
**As a class**, not a function: `RateLimiter` with `allow(clientId): boolean`, internally
holding a `Map<clientId, TokenBucket>` — one bucket per client, not one global bucket.
**The decision that gets challenged:** token bucket vs sliding window log vs sliding window
counter — same tradeoffs as `SYSTEM_DESIGN_WORKBOOK.md`'s rate limiter design, but now the
question is class boundaries: does `TokenBucket` know about clients? (No — it shouldn't. One
bucket, one client, composition handles the multi-client case.)

## LRU Cache
**Core objects:** a hash map for O(1) lookup + a doubly linked list for O(1) move-to-front and
evict-from-back. This is the one LLD problem that's *also* a DSA problem — know both the class
design **and** be able to implement `get`/`put` correctly, since it's frequently asked as
live-coded LLD, not just discussed.
```
get(key):    hash map lookup → move node to front of list → return value
put(key, v): if exists, update + move to front
             else insert at front; if over capacity, evict from list tail + remove from map
```

## Vending Machine
**Core objects:** `VendingMachine` (holds current `State`), `Inventory`, `Product`, `Coin`/
`Payment`. **This is the cleanest State-pattern teaching example** — states like
`Idle`, `HasMoney`, `Dispensing`, `OutOfStock`, each implying different valid transitions
(you can't "select product" from `OutOfStock`). Draw the state diagram before writing a class.

## Design a Logger
**Core objects:** `Logger` (facade), `LogLevel`, `Appender`/`Handler` (console, file, remote —
Strategy again), `Formatter`.
**The decision that gets challenged:** where does log-level filtering happen — at the logger,
or at each appender? Filtering per-appender lets you send DEBUG to a local file while only
ERROR goes to a remote alerting service — a genuinely useful design point to raise unprompted.

## Design a Deck of Cards / Card Game Framework
**Core objects:** `Card`, `Deck`, `Player`, `Hand`, `Game` (abstract — different card games
subclass it). Tests whether you can find the right abstraction level: `Deck.shuffle()` and
`Deck.deal(n)` belong on `Deck`; game-specific rules (what beats what) belong in the `Game`
subclass, never leaking into `Card` itself.

---

# 5. What interviewers are actually grading

| Dimension | Weak signal | Strong signal |
|---|---|---|
| Requirements | Assumes silently | Asks 2-3 clarifying questions before designing |
| Object identification | Everything is one god class | Clean separation, single responsibility per class |
| Interface design | Methods bolted on ad hoc | Interface defined before implementation details |
| Extensibility | Design breaks on the first follow-up | Anticipates the follow-up, or adapts gracefully |
| Pattern use | Forces a pattern that doesn't fit | Names a pattern only where it earns its complexity |
| Communication | Silent, or narrates syntax | Narrates *decisions* — "I'm using composition here because..." |

**The single biggest tell:** can you explain **why** you chose composition over inheritance
for a specific relationship, on the spot, without it being memorized. That's the actual skill
being tested — everything else is vocabulary.

---

# Exit check

- [ ] Explain SOLID using your own `ASRProvider` code as every example, unprompted
- [ ] Name the pattern behind your circuit breaker, and justify why it's a good fit — not just recite "State pattern"
- [ ] Design the Parking Lot classes from scratch, out loud, in 20 minutes, including the O(1)
      availability-check decision
- [ ] Implement LRU Cache's `get`/`put` correctly, live, including the doubly-linked-list
      bookkeeping
- [ ] Explain when you'd reach for a Singleton and why you should usually be suspicious of the urge
