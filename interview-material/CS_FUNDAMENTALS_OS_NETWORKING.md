# CS Fundamentals: Operating Systems & Networking

**Why this file exists:** `BACKEND_FUNDAMENTALS.md` covers database internals and concurrency
*at the application/database level* — locks, isolation levels, connection pooling. This file
covers the layer underneath: what a process actually is, how memory is organized, and what
happens on the wire between a client and your API. A generalist SWE round can reach here even
at a backend-focused company, and it's the area a resume full of shipped products can't
demonstrate on its own.

---

# 1. Processes vs threads

A **process** has its own memory space (address space), file descriptors, and OS resources —
isolated from every other process. A **thread** is a unit of execution *within* a process;
all threads in a process **share** the same memory space.

| | Process | Thread |
|---|---|---|
| Memory | Isolated | Shared |
| Creation cost | Expensive (new address space) | Cheap |
| Crash blast radius | Contained to that process | Can take down the whole process |
| Communication | IPC (pipes, sockets, shared memory) | Direct — shared variables |

**Why this matters for your stack:** Node.js is single-threaded for JS execution (one process,
one thread runs your code) but uses a thread pool (libuv) under the hood for I/O. That's why
CPU-bound work blocks your whole Node process — there's only one thread executing JS — while
I/O-bound work doesn't, because the actual waiting happens off that thread.

**Node's answer to needing more CPU:** `cluster` module or worker processes — separate OS
processes, each with its own event loop, load-balanced by the OS or a reverse proxy. This is
the process-level analogue of Python's `multiprocessing` working around the GIL.

---

# 2. Memory — stack, heap, and virtual memory

## Stack vs heap
- **Stack** — fixed-size, LIFO, holds function call frames (local variables, return
  addresses). Fast allocation (just move a pointer), automatically freed when a function
  returns. Fixed size means deep recursion can **overflow** it.
- **Heap** — dynamically allocated, manually or GC-managed, larger and slower to allocate
  from, survives beyond a single function call. Every JS object, every Python object lives
  here.

## Virtual memory
Every process sees its own private, contiguous address space (0 to some max), regardless of
how physical RAM is actually laid out. The OS's memory management unit translates virtual
addresses to physical ones via **page tables**. This is *why* one process can't read another's
memory by accident, and why a program can address more memory than physically exists (the
excess backed by disk — swap).

**Page faults:** accessing a virtual address not currently mapped to physical RAM triggers a
fault; the OS either loads the page from disk (a **minor** fault, or a **major** fault if it
means hitting swap) or kills the process (segfault, if the address was never valid at all).

## Garbage collection, briefly
Both V8 (Node) and CPython manage heap memory automatically. V8 uses a generational
collector — most objects die young, so it optimizes for scanning short-lived "young
generation" objects frequently and long-lived ones rarely. CPython primarily uses
**reference counting** (an object is freed the instant its refcount hits zero) plus a cyclic
garbage collector for reference cycles refcounting alone can't catch (e.g., two objects
pointing at each other).

---

# 3. Scheduling and deadlock at the OS level

## Scheduling
The OS scheduler decides which thread/process runs on which CPU core, and for how long
(a **time slice**). Common strategies: round-robin (fair, simple), priority-based (can starve
low-priority work), multilevel feedback queues (adapts priority based on behavior — I/O-bound
processes get bumped up since they yield quickly anyway).

## Deadlock — the OS-level version
Four conditions must **all** hold for deadlock to occur:
1. **Mutual exclusion** — a resource can only be held by one thread at a time
2. **Hold and wait** — a thread holds one resource while waiting for another
3. **No preemption** — a resource can't be forcibly taken away
4. **Circular wait** — a cycle of threads each waiting on the next

Break any one condition and deadlock becomes impossible. The standard fix is breaking
**circular wait**: always acquire locks in a globally consistent order.

**You've already answered this at the database layer** (`BACKEND_FUNDAMENTALS.md` §4.2 —
Postgres detects and kills one transaction). The OS-level version is the same principle one
layer down: threads holding OS-level locks (mutexes, file locks) instead of database row locks.

---

# 4. Networking — the stack a request actually travels

## The layers, top to bottom (as much as you need)
**Application (HTTP)** → **Transport (TCP/UDP)** → **Network (IP)** → **Link (Ethernet/WiFi)**

## TCP vs UDP
| | TCP | UDP |
|---|---|---|
| Connection | Connection-oriented (handshake first) | Connectionless |
| Delivery | Guaranteed, ordered, retransmits on loss | Best-effort, no guarantee |
| Overhead | Higher (acks, sequencing, congestion control) | Minimal |
| Use case | HTTP, anything needing reliability | Video/voice streaming, DNS, gaming |

**Your audio recording is a good grounding example:** the recording itself is captured and
written to disk/IndexedDB locally, then uploaded over HTTP (TCP) in chunks with retry — you
chose reliability over real-time streaming, which is the right call for a clinical record
that cannot silently lose data. A live video call would reach for UDP-based protocols (WebRTC)
instead, trading guaranteed delivery for lower latency.

## The TCP three-way handshake
```
Client → SYN        (I want to connect, here's my starting sequence number)
Server → SYN-ACK     (OK, here's mine, and I acknowledge yours)
Client → ACK          (acknowledged — connection established)
```
This happens **before** a single byte of your HTTP request is sent — it's pure connection
setup cost, which is part of why connection reuse (`keep-alive`, HTTP/2 multiplexing, and
connection pooling to your database — see `BACKEND_FUNDAMENTALS.md` §4.1) matters: paying the
handshake cost once and reusing the connection is far cheaper than paying it per request.

## TLS handshake (the extra step for HTTPS)
After the TCP handshake: client and server negotiate a TLS version and cipher suite, the
server presents its certificate (proving identity, signed by a trusted CA), and both sides
derive a shared symmetric session key via asymmetric key exchange — used to encrypt everything
after that point, because symmetric encryption is far cheaper per-byte than asymmetric.

**Why symmetric keys are derived instead of using asymmetric encryption throughout:**
asymmetric crypto (RSA, ECC) is computationally expensive; it's used only to safely exchange a
symmetric key, which then does the actual bulk encryption cheaply for the rest of the session.

## DNS resolution — what happens before any of this
1. Browser/OS checks its local cache
2. Query goes to a **recursive resolver** (often your ISP's or a public one like 8.8.8.8)
3. Resolver queries a **root** server → gets referred to the right **TLD** server (`.com`)
4. TLD server refers to the domain's **authoritative** nameserver → returns the actual IP
5. Result is cached at multiple layers (browser, OS, resolver) per the record's TTL

**Why this matters practically:** a low DNS TTL means faster failover (e.g., blue-green
deploys, switching providers) but more DNS query volume; a high TTL is cheaper but slower to
propagate changes. This is a real operational tradeoff, not just trivia.

## HTTP/1.1 vs HTTP/2 vs HTTP/3
- **HTTP/1.1** — text-based, one request per TCP connection at a time without pipelining
  (which was rarely used in practice) — browsers work around this by opening multiple parallel
  connections per host
- **HTTP/2** — binary framing, **multiplexed** (many requests share one TCP connection, no
  head-of-line blocking at the HTTP layer), server push (rarely used now), header compression
- **HTTP/3** — swaps TCP for **QUIC** (built on UDP), which removes TCP-level head-of-line
  blocking entirely and speeds up connection establishment (handshake and TLS negotiate
  together, fewer round trips)

## CDN and edge caching — why Vercel exists
A CDN caches static content at edge nodes physically close to users, cutting the network
distance a request has to travel. Your split deployment — frontend on Vercel's edge, API on
Render — is a real instance of this: static assets and cacheable pages get edge distribution,
while your dynamic API stays on a traditional server where request-time logic actually needs
to run. Know this as a deliberate tradeoff, not just "where I deployed it."

---

# 5. Load balancers, briefly

Sits in front of multiple server instances, distributing incoming requests. **L4** (transport
layer) balances based on IP/port — fast, doesn't inspect the request. **L7** (application
layer) reads the actual HTTP request — can route by path, header, cookie (useful for sticky
sessions or A/B routing), at the cost of more processing per request.

**Connects directly to your own architecture gap** (flagged in `SYSTEM_DESIGN_WORKBOOK.md`,
Design 2 #5): moving your transcriber to multiple instances behind a load balancer is exactly
what breaks your in-process circuit breaker and `recoverOrphaned()` — the load balancer solves
distributing *requests*, but does nothing about state that still lives in one process's
memory. Naming that connection unprompted is a strong, specific answer.

---

# Exit check

- [ ] Explain why a process crash doesn't take down other processes, but a bad thread can
      corrupt its own process
- [ ] Explain a stack overflow vs a segfault in terms of what's actually failing
- [ ] Name the four deadlock conditions and which one is usually broken to fix it
- [ ] Explain why TCP is the right choice for your audio upload and UDP would be wrong
- [ ] Walk through a TLS handshake at a level you could whiteboard
- [ ] Explain HTTP/2 multiplexing and why it removes a real HTTP/1.1 limitation
- [ ] Connect the load-balancer/L7 discussion back to your own in-process circuit breaker gap
