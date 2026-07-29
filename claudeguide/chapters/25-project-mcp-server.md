# Chapter 25 — Project: Build an MCP Server

> **Part XII — Chapter 25 of 30**

---

## Learning objectives

By the end of this chapter you will be able to:

1. Explain the three primitives an **MCP server** exposes — **tools**, **resources**,
   and **prompts** — and when to reach for each.
2. Build a working MCP server (TypeScript or Python) that exposes all three, running
   over **stdio**.
3. Connect that server to a **host** (Claude Code, or any MCP client) via config and
   confirm the primitives are discovered.
4. Test and debug the server with the **MCP Inspector** before wiring it to a model.
5. Reason about the difference between a **local stdio** server and a **remote
   Streamable HTTP** server, and what **auth** each demands.
6. Account for the **token cost** every tool and resource adds to a model's context.

## Prerequisites

- Chapters 11–12 (tool use and agents): you know the tool-use loop conceptually.
- Node.js 18+ **or** Python 3.10+, and comfort with a terminal.
- Claude Code installed (optional but recommended as the host to test against).

## Estimated build time

- **Core build (server + Inspector):** 60–90 minutes.
- **With the host wiring and remote/auth extension:** ~3 hours.

## What you'll build

A **"Knowledge Base" MCP server** with one of each primitive:
- a **tool** `search_notes` that searches a small local corpus and returns matches;
- a **resource** `notes://index` exposing the corpus catalog as readable context;
- a **prompt** `summarize_topic` — a reusable, parameterized prompt template.

You'll run it over stdio, inspect it, and connect it to Claude Code.

## Exercises

Six, from recall through a remote-deployment design.

## Common mistakes this chapter inoculates against

- Writing a tool with a vague `description` and a loose schema, then blaming the model
  when it calls the tool wrong.
- Printing logs to **stdout** on a stdio server — which corrupts the JSON-RPC stream.
- Exposing everything as a **tool** when a **resource** or **prompt** was the right
  primitive.
- Shipping a remote server with no auth and no origin checks.
- Forgetting that every registered tool/resource costs **tokens in every request**.

---

## 25.1 What MCP is, in one paragraph

The **Model Context Protocol (MCP)** is an open standard that lets a **host**
application (Claude Code, the Claude Desktop app, your own agent) connect to external
capabilities through a uniform interface. Instead of hand-writing a bespoke
integration for every data source and tool, you write an **MCP server** once, and any
MCP-compatible host can use it. The host embeds a **client** that speaks **JSON-RPC**
to your server over a **transport** — either **stdio** (the server is a subprocess) or
**Streamable HTTP** (the server is a network service).

A server exposes three kinds of primitives:

| Primitive | What it is | Who controls invocation | Analogy |
|---|---|---|---|
| **Tool** | A function the model can call (has side effects or fetches data) | The **model** decides to call it | A POST/GET endpoint |
| **Resource** | Readable data identified by a URI | The **host/user** attaches it as context | A file or GET-only document |
| **Prompt** | A reusable, parameterized message template | The **user** invokes it (e.g. a slash command) | A saved prompt snippet |

The distinction matters: **tools** are *model-controlled*, **resources** are
*application-controlled* context, and **prompts** are *user-controlled* templates.
Cramming everything into tools is the most common design error.

---

## 25.2 Architecture

```mermaid
flowchart LR
    subgraph Host["Host (Claude Code)"]
      M[Claude model] --- C[MCP client]
    end
    C <-->|JSON-RPC over stdio| S[Your MCP server]
    S --> T[Tool: search_notes]
    S --> R[Resource: notes://index]
    S --> P[Prompt: summarize_topic]
    T --> KB[(Local notes corpus)]
    R --> KB
```

The lifecycle over the wire is always the same JSON-RPC handshake and calls:

1. `initialize` — client and server negotiate protocol version and capabilities.
2. `tools/list`, `resources/list`, `prompts/list` — the host discovers what you offer.
3. `tools/call`, `resources/read`, `prompts/get` — the host invokes a primitive.

You almost never write these methods by hand — the official **MCP SDK** (Python or
TypeScript) gives you a high-level server object where you register handlers and it
wires the JSON-RPC plumbing for you.

---

## 25.3 Setup

Pick one language. Both are first-class; the TypeScript path is shown first, Python
second. Create a project folder and install the official SDK.

**TypeScript:**

```bash
mkdir kb-mcp && cd kb-mcp
npm init -y
npm install @modelcontextprotocol/sdk zod
npm install -D typescript tsx @types/node
npx tsc --init
```

**Python:**

```bash
mkdir kb-mcp && cd kb-mcp
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install "mcp[cli]"
```

Create a tiny corpus both versions will read — `notes.json`:

```json
{
  "onboarding": "New hires get a laptop on day one and access within 24 hours.",
  "pto": "Accrue 1.5 days per month; unused days roll over up to 10.",
  "expenses": "Submit receipts within 30 days; meals capped at $50/day."
}
```

---

## 25.4 Build the server (TypeScript)

Create `server.ts`. We register a tool, a resource, and a prompt on one server.

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFileSync } from "node:fs";

// IMPORTANT: never write logs to stdout on a stdio server — stdout is the
// JSON-RPC channel. Use stderr instead.
const log = (...a: unknown[]) => console.error("[kb-mcp]", ...a);

const notes: Record<string, string> = JSON.parse(
  readFileSync(new URL("./notes.json", import.meta.url), "utf8")
);

const server = new McpServer({ name: "kb-mcp", version: "1.0.0" });

// --- TOOL: model-controlled function ---
server.registerTool(
  "search_notes",
  {
    title: "Search notes",
    description:
      "Search the internal knowledge base for a keyword and return matching " +
      "note titles and text. Use when the user asks about company policy.",
    inputSchema: { query: z.string().describe("keyword or phrase to search for") },
  },
  async ({ query }) => {
    const q = query.toLowerCase();
    const hits = Object.entries(notes)
      .filter(([k, v]) => k.includes(q) || v.toLowerCase().includes(q))
      .map(([k, v]) => `# ${k}\n${v}`);
    return {
      content: [
        { type: "text", text: hits.length ? hits.join("\n\n") : "No matches." },
      ],
    };
  }
);

// --- RESOURCE: application-controlled readable context ---
server.registerResource(
  "notes-index",
  "notes://index",
  { title: "Notes index", description: "Catalog of all note titles", mimeType: "text/plain" },
  async (uri) => ({
    contents: [{ uri: uri.href, text: Object.keys(notes).join("\n") }],
  })
);

// --- PROMPT: user-controlled template ---
server.registerPrompt(
  "summarize_topic",
  {
    title: "Summarize a topic",
    description: "Produce a 2-sentence summary of one knowledge-base topic",
    argsSchema: { topic: z.string() },
  },
  ({ topic }) => ({
    messages: [
      {
        role: "user",
        content: {
          type: "text",
          text: `Summarize our policy on "${topic}" in exactly two sentences.`,
        },
      },
    ],
  })
);

const transport = new StdioServerTransport();
await server.connect(transport);
log("server ready on stdio");
```

Run it: `npx tsx server.ts`. It will sit silently waiting for JSON-RPC on stdin —
that's correct. Kill it with Ctrl-C; we'll drive it with the Inspector next.

> **Design note on the tool description.** The `description` is not documentation for
> humans — it is *prompt text the model reads* to decide when and how to call the
> tool. "Search the internal knowledge base… Use when the user asks about company
> policy" tells the model both *what* and *when*. A vague description ("searches
> stuff") is the single biggest cause of tools being called wrongly or never.

---

## 25.5 Build the server (Python)

The equivalent with the `FastMCP` high-level API. Create `server.py`:

```python
import json
from pathlib import Path
from mcp.server.fastmcp import FastMCP

notes = json.loads((Path(__file__).parent / "notes.json").read_text())
mcp = FastMCP("kb-mcp")

@mcp.tool()
def search_notes(query: str) -> str:
    """Search the internal knowledge base for a keyword and return matching
    notes. Use when the user asks about company policy."""
    q = query.lower()
    hits = [f"# {k}\n{v}" for k, v in notes.items()
            if q in k or q in v.lower()]
    return "\n\n".join(hits) if hits else "No matches."

@mcp.resource("notes://index")
def notes_index() -> str:
    """Catalog of all note titles."""
    return "\n".join(notes.keys())

@mcp.prompt()
def summarize_topic(topic: str) -> str:
    """Produce a 2-sentence summary of one knowledge-base topic."""
    return f'Summarize our policy on "{topic}" in exactly two sentences.'

if __name__ == "__main__":
    mcp.run()   # defaults to stdio transport
```

Run with `python server.py` (or `mcp run server.py`). In Python the SDK derives the
tool's schema from the **type hints** and its description from the **docstring** — so
write real docstrings, they become model-facing prompt text.

---

## 25.6 Test with the MCP Inspector

Before you connect the server to a model, drive it with the **MCP Inspector** — an
official web UI that speaks MCP to your server so you can list and call primitives by
hand. This isolates *server* bugs from *model* behavior.

```bash
# TypeScript
npx @modelcontextprotocol/inspector npx tsx server.ts
# Python
npx @modelcontextprotocol/inspector python server.py
```

It launches a local UI. Work through a checklist:

1. **Connect** — confirm the handshake succeeds (protocol version shown).
2. **Tools tab** — `search_notes` appears with your description and a `query` field.
   Call it with `"pto"`; you should get the PTO note back.
3. **Resources tab** — `notes://index` reads back the three titles.
4. **Prompts tab** — `summarize_topic` with `topic: "expenses"` renders the templated
   message.

If a primitive is missing or errors, fix it here — the Inspector's error messages are
far clearer than a model silently declining to call a broken tool.

> **Debugging tip:** the number-one stdio bug is a stray `print()` / `console.log()`
> to **stdout**. It injects non-JSON into the protocol stream and the client drops the
> connection. All diagnostics go to **stderr** (`console.error` / Python `logging`,
> which defaults to stderr).

---

## 25.7 Connect it to a host (Claude Code)

Now wire the working server into a host. Claude Code reads MCP server definitions from
a JSON config. The simplest route is the CLI:

```bash
# TypeScript server
claude mcp add kb-mcp -- npx tsx /abs/path/to/kb-mcp/server.ts
# Python server
claude mcp add kb-mcp -- python /abs/path/to/kb-mcp/server.py
```

This appends an entry equivalent to the following to your config (`.mcp.json` for
project scope, or user settings):

```json
{
  "mcpServers": {
    "kb-mcp": {
      "command": "npx",
      "args": ["tsx", "/abs/path/to/kb-mcp/server.ts"]
    }
  }
}
```

Use **absolute paths** — the host launches the command from its own working
directory, not yours. Restart/refresh the host, then verify with `claude mcp list` (or
`/mcp` inside a session). Ask Claude "what's our PTO policy?" and watch it discover and
call `search_notes`. The resource can be attached as context; the prompt shows up as
an invocable template. Exact config keys evolve — **confirm the current config schema
in the Claude Code docs** — but the shape (a `command` + `args` that launch your stdio
server) is stable.

---

## 25.8 Token cost: every primitive is context

An MCP server is not free even when idle. At the start of every request, the host
sends the model the **name, description, and input schema of every tool**, plus
metadata for resources and prompts. That is real input-token spend on *every* turn the
server is connected.

Consequences:

- A server with 40 verbose tools can add **thousands of tokens** to every request,
  raising cost and diluting the model's attention (Chapter 1's "don't fill the
  window").
- Keep tool descriptions **tight but sufficient** — enough for correct selection, not
  a manual.
- Prefer **fewer, well-scoped tools** over many overlapping ones. If two tools are
  near-duplicates, the model wastes tokens (and sometimes picks wrong).
- Only connect the servers a given session actually needs.

> **Rule of thumb:** treat your exposed tool surface like an API you pay for on every
> call — because, in tokens, you do.

---

## 25.9 From local stdio to remote HTTP (and auth)

The stdio server you built runs as a **local subprocess** — perfect for personal
tooling and development, and inherently trusted because it runs as you, on your
machine. To share a server with a team or a hosted product, you deploy it as a
**remote** service using the **Streamable HTTP** transport.

The SDK supports this with a different transport; conceptually:

```ts
// Sketch — confirm exact transport/handler names in the MCP SDK docs.
import express from "express";
import { StreamableHTTPServerTransport } from
  "@modelcontextprotocol/sdk/server/streamableHttp.js";
// Mount the transport on an HTTP route and connect your same `server` to it.
```

Going remote changes the threat model, and three concerns become mandatory:

1. **Authentication & authorization.** A local stdio server trusts its parent process;
   a network server trusts no one by default. MCP's authorization guidance builds on
   **OAuth 2.1** for user-facing servers — the host obtains a token and presents it as
   a bearer credential; your server validates it and scopes what each caller can do.
   Never ship a public MCP endpoint that executes tools without auth.
2. **Transport security.** Serve over **HTTPS/TLS**, validate the `Origin` header to
   prevent DNS-rebinding attacks, and where possible bind to localhost for local
   deployments.
3. **Input validation & least privilege.** Your tool handlers now execute on
   attacker-reachable input. Validate every argument (the schema helps, but enforce
   business rules too), and give the server only the data-access scope it truly needs.

The general trade-off: **stdio** is simplest and safest for local/personal use but
can't be shared; **remote HTTP** unlocks multi-user access at the cost of real
operational security work. Start local, move remote only when sharing demands it.

---

## 25.10 Extensions

- **Add a second tool** `add_note(title, body)` that writes to the corpus — now you
  have a side-effecting tool and can reason about gating it (Chapter 27's
  permissioning applies).
- **Make the resource dynamic** — a resource template `notes://{title}` that returns
  one note's full text by URI.
- **Return structured content** from `search_notes` and have the model cite which note
  it used.
- **Deploy remotely** on a small host, add OAuth, and connect from a teammate's Claude
  Code.

---

## Summary

- MCP lets you write an integration **once** and use it from **any** MCP host, over
  **stdio** (local subprocess) or **Streamable HTTP** (remote service).
- A server exposes three primitives: **tools** (model-controlled functions),
  **resources** (app-controlled readable context), and **prompts** (user-controlled
  templates). Choosing the right one is a design decision.
- The official **Python/TypeScript SDKs** register handlers and speak the JSON-RPC
  methods (`initialize`, `*/list`, `*/call`, `resources/read`, `prompts/get`) for you.
- **Test with the Inspector** before wiring to a model; log to **stderr**, never
  stdout.
- **Connect to a host** with a `command`+`args` config using **absolute paths**.
- Every connected primitive costs **input tokens on every request** — keep the surface
  tight.
- **Going remote** demands OAuth-based auth, TLS, origin checks, and input validation.

## Key takeaways
1. Tool vs. resource vs. prompt = model-controlled vs. app-controlled vs.
   user-controlled. Don't make everything a tool.
2. The tool `description` is prompt text — write it for the model, not for humans.
3. stdout is sacred on a stdio server; all logs go to stderr.
4. Your tool surface is billed as context on every call — curate it.
5. Remote = new threat model: auth, TLS, validation are non-negotiable.

## Cheat sheet

| You want… | Do this |
|---|---|
| A model-callable function | Register a **tool** with a crisp description + schema |
| Readable context by URI | Register a **resource** |
| A reusable slash-command template | Register a **prompt** |
| Local/dev deployment | **stdio** transport (`server.connect(StdioServerTransport)`) |
| Test without a model | **MCP Inspector** |
| Add to Claude Code | `claude mcp add <name> -- <command> <args>` (absolute paths) |
| Share with a team | **Streamable HTTP** + **OAuth 2.1** + TLS |
| Diagnostics on stdio | Write to **stderr** only |

## Quiz (answers below)
1. Name the three MCP primitives and who controls invocation of each.
2. Why must a stdio server never `print()` to stdout?
3. Which JSON-RPC method does the host use to discover your tools?
4. Why does an idle MCP server still cost tokens?
5. Name two security requirements that appear only when you go remote.
6. You want a saved, parameterized prompt users trigger by name — tool, resource, or
   prompt?

## Interview questions (what a strong answer covers)
1. **"What problem does MCP solve?"** — Write-once, use-from-any-host integration;
   uniform JSON-RPC interface; decouples capability providers from hosts.
2. **"Tool vs. resource vs. prompt?"** — Model- vs. app- vs. user-controlled;
   side-effecting function vs. readable context vs. template.
3. **"How would you debug a server the model won't call?"** — Inspector first (isolate
   server from model); check description quality and schema; check stdout pollution.
4. **"What changes when you deploy an MCP server remotely?"** — Transport (Streamable
   HTTP), auth (OAuth 2.1 bearer tokens), TLS, origin validation, input hardening.
5. **"How do MCP servers affect token cost?"** — Every tool/resource description is
   sent as context each request; curate the surface.

## Practice exercises
1. **(Recall)** Map each primitive to model/app/user control.
2. **(Build)** Add an `add_note` tool and verify it in the Inspector.
3. **(Debug)** Introduce a `console.log` to stdout and observe the connection break;
   fix it.
4. **(Measure)** Estimate the token cost your three primitives add per request; halve
   it by tightening descriptions.
5. **(Design)** Sketch the auth flow for exposing `search_notes` to a 200-person team
   remotely.
6. **(Judgment)** A teammate exposes `run_shell(cmd)` as a public unauthenticated MCP
   tool. List three things wrong and the fix for each.

## Mini-project — "Docs server"
Point the server at a folder of real Markdown docs: a `search_docs` tool (full-text),
a `docs://{path}` resource template, and a `explain_doc` prompt. Test in the Inspector,
connect to Claude Code, and measure the added per-request token cost. Then write down
which primitive each piece of functionality *should* be and why.

---

### Quiz answers
1. **Tool** (model-controlled), **resource** (app/host-controlled context), **prompt**
   (user-controlled template).
2. stdout is the JSON-RPC transport channel; non-JSON on it corrupts the stream and
   drops the connection. Log to stderr.
3. `tools/list` (after `initialize`).
4. The host sends every tool/resource/prompt description and schema as input context on
   every request, whether or not any is called.
5. Any two of: OAuth 2.1 authentication/authorization, TLS/HTTPS, `Origin` validation,
   strict input validation / least privilege.
6. A **prompt** — it's a user-invoked, parameterized template.

---

**Next:** Chapter 26 — *Project: Build a Custom Skill*, where we package domain
expertise into a Skill that loads only when relevant, measure its token impact, and
compare good vs. bad skill design.
