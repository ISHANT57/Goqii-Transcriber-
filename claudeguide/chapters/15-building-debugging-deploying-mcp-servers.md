# Chapter 15 — Building, Debugging & Deploying MCP Servers

> **Part IV — Chapter 15 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Build a working MCP server that exposes **a tool, a resource, and a prompt**, using
   the official **Python** or **TypeScript** SDK.
2. **Install and configure** that server in a host (Claude Code / a Claude app) over
   **stdio**, and reason about the config that makes it discoverable.
3. **Debug** an MCP server methodically — with the **Inspector**, structured logging,
   and a checklist for the failures that actually happen.
4. Choose between **local (stdio)** and **remote (Streamable HTTP)** deployment, and add
   **OAuth 2.0 / bearer-token auth** for remote.
5. **Test** a server at the right layers and apply **best practices** while avoiding the
   common **anti-patterns**.

## Prerequisites
- Chapter 14 (MCP architecture, primitives, transports, JSON-RPC flow, security).
- You can run a Python or Node project locally and read either language.

## Estimated study time
- **Reading:** 60–75 minutes. **With projects/exercises:** ~3 hours.

## Practical projects
- **P15.1** — Build the "support desk" server sketched in §15.2 (one tool, one
  resource, one prompt) and load it into a host.
- **P15.2** — Break it deliberately (bad schema, thrown error, wrong path) and use the
  Inspector + logs to diagnose each; write the fix and a test that catches it.

## Exercises
Six, from recall to a deployment/security decision.

## Common mistakes this chapter inoculates against
- Logging to **stdout** on a stdio server (it corrupts the JSON-RPC stream).
- Vague tool descriptions and loose schemas — the model then calls tools wrong.
- Treating tool inputs as trusted (injection, path traversal, SQL).
- Shipping a remote server with no auth, no rate limit, and no timeouts.
- Testing only "does it start" and never the actual tool/resource/prompt behavior.

---

## 15.1 What a server is, concretely

An MCP server is just a program that, on startup, **registers** some tools, resources,
and prompts, then **listens** on a transport for JSON-RPC messages and answers them.
The SDK handles the protocol (the `initialize` handshake, `*/list`, `*/call`, capability
advertisement); **you** supply the handlers and the schemas.

You will typically:

1. Create a server object with a name/version.
2. **Register a tool** — a name, a description, an input **JSON Schema**, and a handler.
3. **Register a resource** — a URI (or URI template), a name, and a read handler.
4. **Register a prompt** — a name, arguments, and a function returning the templated
   messages.
5. **Connect a transport** — stdio for local, Streamable HTTP for remote.

> **The description and schema are not decoration.** They are the *only* thing the
> model sees when deciding whether and how to call your tool. A precise description and
> a tight schema are the difference between correct calls and garbage. Treat them as
> prompt engineering, because they are.

---

## 15.2 Building a server (realistic sketch)

Let's build a small **support-desk** server that exposes:
- a **tool** `search_tickets(query, status)` — an action the model can take;
- a **resource** `ticket://{id}` — read-only ticket detail as context;
- a **prompt** `triage` — a user-invoked template for triaging a ticket.

### Python (official SDK)

The Python SDK's `FastMCP` uses decorators; the docstring becomes the tool description
and type hints generate the input schema.

```python
from mcp.server.fastmcp import FastMCP

mcp = FastMCP("support-desk")

# --- TOOL: model-controlled action ---
@mcp.tool()
def search_tickets(query: str, status: str = "open") -> str:
    """Search support tickets by free-text query and status.
    status is one of: open, pending, closed. Returns a short summary list."""
    rows = db.search(query=query, status=status)   # your real backend
    if not rows:
        return "No matching tickets."
    return "\n".join(f"#{r.id} [{r.status}] {r.title}" for r in rows)

# --- RESOURCE: application-controlled read-only context ---
@mcp.resource("ticket://{ticket_id}")
def ticket_detail(ticket_id: str) -> str:
    """Full detail for one ticket, addressed by URI ticket://<id>."""
    t = db.get(ticket_id)
    return f"#{t.id} [{t.status}]\n{t.title}\n\n{t.body}"

# --- PROMPT: user-controlled template ---
@mcp.prompt()
def triage(ticket_id: str) -> str:
    """Return a triage instruction for the given ticket."""
    return (f"Read resource ticket://{ticket_id}. Classify severity "
            f"(S1–S4), propose an owner team, and draft a one-line next action.")

if __name__ == "__main__":
    mcp.run()   # defaults to stdio transport
```

### TypeScript (official SDK)

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "support-desk", version: "1.0.0" });

// TOOL
server.tool(
  "search_tickets",
  "Search support tickets by query and status (open|pending|closed).",
  { query: z.string(), status: z.enum(["open", "pending", "closed"]).default("open") },
  async ({ query, status }) => {
    const rows = await db.search(query, status);
    const text = rows.length
      ? rows.map(r => `#${r.id} [${r.status}] ${r.title}`).join("\n")
      : "No matching tickets.";
    return { content: [{ type: "text", text }] };
  }
);

// RESOURCE
server.resource("ticket", "ticket://{ticket_id}", async (uri, { ticket_id }) => {
  const t = await db.get(ticket_id);
  return { contents: [{ uri: uri.href,
    text: `#${t.id} [${t.status}]\n${t.title}\n\n${t.body}` }] };
});

// PROMPT
server.prompt("triage", { ticket_id: z.string() }, ({ ticket_id }) => ({
  messages: [{ role: "user", content: { type: "text",
    text: `Read resource ticket://${ticket_id}. Classify severity (S1–S4), ` +
          `propose an owner team, and draft a one-line next action.` } }]
}));

await server.connect(new StdioServerTransport());
```

Both sketches show the same three primitives from Chapter 14, and both default to
**stdio**. Note how the tool returns a **content array** (the wire format from §14.5),
the resource returns **contents keyed by URI**, and the prompt returns **messages**.

> **Design note — keep tool surfaces small and orthogonal.** One `search_tickets` beats
> five near-duplicate search tools. Every extra tool is more schema for the model to
> reason over and more surface to secure. We return to tool-surface design in
> Chapter 16.

---

## 15.3 Installing and configuring the server in a host

A stdio server is registered by telling the host **how to launch it**. Hosts read a
JSON config listing each server's command, arguments, and environment.

```jsonc
{
  "mcpServers": {
    "support-desk": {
      "command": "python",
      "args": ["-m", "support_desk.server"],
      "env": { "SUPPORT_DB_URL": "postgres://localhost/support" }
    }
  }
}
```

In **Claude Code** you can also add servers from the CLI (e.g. `claude mcp add …`);
under the hood it writes the same kind of config. On the host's next start, it spawns
the process, runs `initialize`, calls `tools/list` / `resources/list` / `prompts/list`,
and surfaces what it found.

```mermaid
flowchart LR
    U[Add config: command+args+env] --> H[Host spawns server process]
    H --> I[initialize + capability negotiation]
    I --> L["tools/list, resources/list, prompts/list"]
    L --> R[Server capabilities available to model/user]
```

**WHEN a server "doesn't show up,"** it's almost always one of: wrong command/path, the
process crashed on startup (check stderr), a missing env var, or the server printed
non-JSON to stdout. The next section makes those diagnosable rather than mysterious.

---

## 15.4 Debugging: Inspector, logging, and the real failure modes

### The MCP Inspector

The **MCP Inspector** is the first tool to reach for. It's an interactive UI that
connects to your server (over stdio or HTTP), runs the handshake, and lets you **list
and invoke** tools/resources/prompts by hand while watching the raw JSON-RPC. It
isolates *"is my server correct?"* from *"is the host wiring correct?"* — invaluable,
because you can exercise the server with **no model and no host** in the loop.

### Logging — and the stdio trap

> ⚠️ **On a stdio server, never write logs to stdout.** stdout **is** the JSON-RPC
> channel; a stray `print()` corrupts the message stream and the host silently loses the
> server. **Log to stderr** (or a file). In the Python SDK use the `logging` module (it
> goes to stderr by default); in Node use `console.error`, never `console.log`.

Structure your logs: log every tool call's name and (redacted) arguments, the outcome,
and the duration. That single habit turns "it doesn't work" into a timeline you can
read.

### The failures that actually happen

| Symptom | Likely cause | Fix |
|---|---|---|
| Server never appears in host | Bad command/path, crash on start, missing env | Run it standalone; read stderr; verify config |
| Appears but tools are empty | `tools/list` errors, or none registered | Test `tools/list` in the Inspector |
| Model calls tool with wrong args | Vague description / loose schema | Tighten schema; sharpen description |
| Garbled/hung session (stdio) | Logging to **stdout** | Move all logging to **stderr** |
| Tool "succeeds" but result is wrong | Unhandled edge case in handler | Return structured errors; add tests |
| Remote server 401/403 | Missing/expired token, wrong scope | Fix OAuth/bearer flow (§15.6) |
| Intermittent remote failures | No timeout/retry, upstream flakiness | Add timeouts, bound retries, surface errors |

### Return errors, don't crash

When a tool can't do its job, return a **tool error result** (e.g. set the error flag
and put a clear message in the content) rather than throwing and killing the handler.
The model can often recover from a described error ("ticket not found — check the id");
it cannot recover from a dropped connection.

---

## 15.5 Local vs remote deployment

You have two deployment shapes, matching the two transports from Chapter 14.

**Local (stdio).** The server ships with the host or is installed on the user's machine
and launched as a subprocess. Best for personal/dev tools, filesystem access, anything
that must run where the user's data lives. No network, no auth service — the OS process
boundary is the security boundary.

**Remote (Streamable HTTP).** The server is deployed as a web service (a container
behind TLS, typically). One deployment serves **many** users and hosts. This is how you
ship a team- or company-wide integration. You now own an internet-facing service, so
auth, rate limiting, timeouts, and observability are **mandatory**, not optional.

```mermaid
flowchart TD
    A[Who uses it?] -->|Just me / this machine| L[Local: stdio subprocess]
    A -->|A team / many hosts| R[Remote: Streamable HTTP service]
    R --> Auth[Add OAuth 2.0 / bearer auth]
    R --> Ops[Add TLS, rate limits, timeouts, logs/metrics]
```

| | Local (stdio) | Remote (Streamable HTTP) |
|---|---|---|
| Audience | One user/machine | Many users/hosts |
| Auth | OS process boundary | **OAuth 2.0 / bearer required** |
| Ops burden | Minimal | TLS, rate limits, monitoring, scaling |
| Data locality | Runs where data is | Server reaches data centrally |
| Update path | Reinstall per user | Deploy once, all benefit |

---

## 15.6 Auth for remote servers

A remote MCP server must authenticate its callers. In practice this is **OAuth 2.0**
(the modern MCP pattern for user-authorized access) or **bearer tokens** for
service-to-service use.

Key principles:

- **Authenticate every request.** The client presents a token (typically an
  `Authorization: Bearer …` header); the server validates it before doing anything.
- **Scope narrowly (least privilege).** A token minted for "read tickets" must not be
  able to delete them. Map OAuth scopes to specific tools/resources.
- **Never trust the token to also authorize the *action's* target.** Re-check that the
  authenticated principal may act on *this* ticket/record — this prevents the
  confused-deputy problem from Chapter 14.
- **Handle expiry and refresh** cleanly; return `401` (not a generic 500) so the host
  can prompt re-auth.
- **Keep secrets out of code and logs.** Read credentials from the environment or a
  secrets manager; redact tokens and PII in logs. (Deep-dive in Chapter 16.)

> **WHEN NOT to build your own auth:** if the host provides an OAuth flow for MCP
> servers, integrate with it rather than inventing a bespoke scheme. Custom auth is a
> classic place to introduce vulnerabilities.

---

## 15.7 Testing an MCP server

Test at three layers — cheapest and most numerous at the bottom:

1. **Handler unit tests.** Call the tool/resource/prompt functions **directly** with
   inputs and assert outputs and error handling. No transport, no model — fast and
   deterministic. Cover the edge cases (empty results, bad ids, injection-shaped
   inputs).
2. **Protocol/integration tests.** Spin the server on a transport and drive it with an
   MCP client (or the Inspector, scripted): assert `tools/list` shape, a real
   `tools/call` round-trip, and that errors come back as **error results**, not crashes.
3. **Host/end-to-end smoke.** Load it into the actual host and confirm the model
   discovers and calls it. Do this sparingly — it's slow and less deterministic.

> **What to assert about tools specifically:** the **schema** rejects bad input, the
> **description** is precise enough that the right tool is chosen, and every failure
> path returns a **clean error result**. A tool that throws on the unhappy path will
> break agents in production.

---

## 15.8 Best practices and anti-patterns

**Best practices**
- **Small, orthogonal tool surface** with sharp descriptions and tight JSON Schemas.
- **Return errors as results**, with actionable messages the model can act on.
- **Log to stderr/files, structured, redacted**; never to stdout on stdio.
- **Least privilege** credentials per server; secrets from the environment/secret store.
- **Bound everything**: timeouts on upstream calls, limits on result sizes and rows
  (don't dump 10k rows into context), pagination for large lists.
- **Validate and sanitize inputs**: guard against path traversal, SQL/command injection,
  and oversized payloads — tool arguments come from a model influenced by untrusted text.
- **Version your server** and keep capability advertisement honest.

**Anti-patterns**
- One giant "do everything" tool, or dozens of near-duplicate tools.
- Vague descriptions ("does stuff with tickets") that make the model guess.
- Logging to stdout; throwing instead of returning errors.
- Returning unbounded data that blows the context window and the bill.
- Trusting tool inputs; hard-coding secrets; remote servers with no auth/rate limit.
- Testing only startup, never behavior.

> **The recurring theme:** an MCP server is a **security- and prompt-engineering
> surface**, not just an API wrapper. The schema is a prompt; the credential is a
> liability; the result is untrusted context downstream. Build accordingly.

---

## Summary

- A server **registers** tools/resources/prompts and answers JSON-RPC over a transport;
  the SDK handles the protocol, you provide handlers and **schemas**.
- The realistic sketch exposes one **tool**, one **resource**, one **prompt** — in
  Python (`FastMCP` decorators) or TypeScript (`McpServer`) — defaulting to **stdio**.
- Install by giving the host the server's **command/args/env**; it spawns, handshakes,
  and lists capabilities.
- **Debug** with the **Inspector** (server in isolation) and **stderr logging** — never
  log to **stdout** on stdio; return **error results**, don't crash.
- **Deploy** local (stdio) for one machine, remote (**Streamable HTTP**) for many —
  remote demands **OAuth/bearer auth**, rate limits, timeouts, and observability.
- **Test** at three layers: handler units, protocol round-trips, host smoke.
- The through-line: tight tool surfaces, honest errors, least privilege, bounded output,
  validated inputs.

## Key takeaways
1. The **description + schema are prompt engineering** — they decide if the model calls
   your tool correctly.
2. On stdio, **stdout is sacred**: log to stderr or you break the protocol.
3. **Remote = you own auth and ops.** OAuth, scopes, rate limits, timeouts.
4. Return **error results**, bound output, and validate inputs — servers face untrusted,
   model-shaped input.

## Cheat sheet

| You want… | Do this |
|---|---|
| Expose an action | Register a **tool** (name, sharp desc, tight schema, handler) |
| Expose read-only context | Register a **resource** with a URI/template |
| Expose a user macro | Register a **prompt** with typed arguments |
| Install in a host | Add `command`/`args`/`env` (or `claude mcp add`) |
| Debug in isolation | **MCP Inspector** — list & call by hand |
| Log safely (stdio) | **stderr**/file only, structured, redacted |
| Handle a failure | Return an **error result**, not an exception |
| Go remote | Streamable HTTP + **OAuth/bearer** + rate limits + timeouts |
| Test | Handler units → protocol round-trip → host smoke |

## Quiz (answers below)
1. What two things do you supply per tool that most determine correct model use?
2. Why must a stdio server never log to stdout?
3. What is the MCP Inspector for, and what does it let you exclude from the loop?
4. Give three failure modes and their fixes.
5. What does a remote server require that a stdio server doesn't?
6. Name the three testing layers.

## Interview questions (what a strong answer covers)
1. **"Sketch an MCP server with a tool, a resource, and a prompt."** — Registration of
   each; content/contents/messages return shapes; stdio default; schema/description as
   prompt.
2. **"How do you debug a server that won't load?"** — Run standalone, read stderr, check
   config path/env, Inspector to isolate server vs host, watch for stdout logging.
3. **"Local vs remote deployment?"** — stdio for one machine; Streamable HTTP for many;
   remote adds OAuth, rate limits, timeouts, observability.
4. **"How do you secure a remote MCP server?"** — OAuth/bearer, least-privilege scopes,
   re-check target authorization, expiry/refresh, secrets from env/store, redacted logs.
5. **"How do you test it?"** — Handler units (edge cases, injection-shaped inputs),
   protocol round-trips (list/call, error results), sparing host smoke.

## Practice exercises
1. **(Recall)** List the five steps to build a server.
2. **(Debugging)** A stdio server loads but every session hangs after the first tool
   call. What's the first thing you check?
3. **(Schema)** Rewrite a loose tool `do_ticket(text)` into a well-scoped tool with a
   tight schema and a sharp description.
4. **(Design)** Decide local vs remote for: a personal filesystem tool; a company-wide
   Jira integration; a laptop-only DB browser. Justify each.
5. **(Security)** Your remote server's "read" token can also delete tickets. Name the
   flaw and two fixes.
6. **(Testing)** Write the three test cases you'd add for `search_tickets` before
   shipping.

## Mini-project — "Support-desk server, end to end"
Implement the §15.2 server for real (mock the DB). Then: (a) load it into a host via
config and confirm discovery; (b) exercise all three primitives in the Inspector; (c)
add stderr logging and deliberately introduce, diagnose, and fix a stdout-logging bug
and a bad-schema bug; (d) write handler unit tests including a "ticket not found" error
result and an injection-shaped `query`. Stretch: deploy it over Streamable HTTP behind a
bearer token and re-verify. You'll carry this into the enterprise design of Chapter 16.

---

### Quiz answers
1. A precise **description** and a tight **input JSON Schema** — they're the only signal
   the model has for whether/how to call the tool.
2. stdout **is** the JSON-RPC transport on stdio; any non-protocol bytes corrupt the
   stream and the host loses the server. Log to stderr.
3. Exercising a server's tools/resources/prompts interactively with raw JSON-RPC
   visible; it lets you exclude the **model and the host**, isolating server bugs.
4. E.g. empty tool list → test `tools/list`; wrong-arg calls → tighten schema/desc;
   hung stdio session → stop logging to stdout. (Any three from the table.)
5. **Authentication** (OAuth 2.0 / bearer) plus rate limiting, timeouts, and
   observability — because it's a shared, internet-facing service.
6. Handler **unit** tests, **protocol/integration** round-trips, and **host** end-to-end
   smoke.

---

**Next:** Chapter 16 — *Enterprise MCP Design & Real Projects*, where we scale one
server into a governed platform: gateways, multi-tenant auth and least privilege,
secrets management, auditing, rate limiting, and observability — walked through on a
realistic internal knowledge + ticketing deployment.
