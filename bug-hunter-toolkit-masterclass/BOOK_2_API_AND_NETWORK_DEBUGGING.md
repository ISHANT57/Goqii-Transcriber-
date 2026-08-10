# Bug Hunter Toolkit Masterclass
## Book 2 — API & Network Debugging: Postman, cURL, Wireshark, Intercepting Proxies, ngrok

**Grounding note:** cURL is real here — this repo's own `docs/VERIFICATION_GUIDE.md` has a
working `curl` + `jq` auth flow, quoted directly below. Everything else in this book is 🌐
general pattern.

---

## Production Story
A mobile app's API call works fine from Postman but fails from the actual app. The difference
turns out to be one missing header the app's HTTP client wasn't sending — invisible until
someone actually **compared the two raw requests byte for byte**, which is exactly what an
intercepting proxy (Part III) is for, and exactly the kind of bug that "it works in Postman"
falsely reassures people is not their problem.

---

# Part I — Postman & Bruno: API Exploration and Testing

## What they're actually for, beyond "sending a request"
Both let you build, save, and organize collections of API requests with environment
variables (swap `{{base_url}}` between local/staging/production without editing every
request), and — the real testing-workflow value — chain requests (extract a token from one
response, automatically use it in the next request's headers), plus write assertions against
responses for lightweight, non-CI API testing.

## The real reason Bruno exists as an alternative to Postman
Postman stores collections in its own cloud-synced format by default; **Bruno stores
collections as plain text files on disk**, meant to be committed to git alongside the actual
API code — directly the same "config as code, versioned, reviewable" instinct as everything
Infrastructure-as-Code in `devops-engineering-masterclass` argues for, applied to API request
collections specifically instead of infrastructure.

## Common mistakes
- **"It works in Postman" as proof the API itself is correct** — Postman requests are often
  built by hand, potentially missing a header or encoding quirk the *real* client sends
  differently — Postman verifies the *endpoint can work*, not that *your actual client* is
  calling it correctly (the Production Story's exact lesson).
- **Storing API secrets directly in a shared, cloud-synced Postman collection** — a real,
  common credential-leak vector; environment variables scoped correctly (and never committed)
  exist specifically to prevent this.

## Mental model
**Postman/Bruno prove an endpoint CAN return the right thing, given the right request. They
don't prove your actual application is SENDING the right request** — that gap is exactly where
Part III's intercepting proxy earns its place in this toolkit.

## Cheat sheet
```
Environment variables → swap base URLs/tokens across local/staging/prod without editing requests
Bruno → plain-text, git-committable collections. Postman → cloud-synced by default.
"Works in Postman" ≠ "your real client sends the same request" — verify with a proxy (Part III)
```

## Exercise
Build a Postman/Bruno collection replicating this repo's real `docs/VERIFICATION_GUIDE.md`
auth flow (email/password → access token → authenticated request) using environment variables
for the base URL and extracted token.

---

# Part II — cURL: The Universal, Scriptable Fallback

## Why it's still the right tool even with Postman/Bruno available
cURL requires no GUI, runs identically in a terminal, a CI script, or a remote SSH session,
and composes trivially with other Unix tools (`| jq`, `| grep`) — the single most portable way
to make an HTTP request, and often faster for a quick check than opening a GUI tool at all.

## Real production example — this repo's own auth flow
```bash
# docs/VERIFICATION_GUIDE.md
export TOKEN=$(curl -s -X POST "$SUPABASE_URL/auth/v1/token?grant_type=password" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$DOCTOR_EMAIL\",\"password\":\"$DOCTOR_PASSWORD\"}" \
  | jq -r '.access_token')
```
**Three real techniques worth internalizing, not just copying:**
1. **`-s` (silent)** suppresses cURL's own progress output, so only the actual response body
   reaches `jq` — without it, progress noise would corrupt the piped JSON.
2. **`| jq -r '.access_token'`** extracts one field from the JSON response as a raw string (no
   quotes) — `jq` is cURL's natural pairing for anything beyond eyeballing raw JSON output.
3. **`export TOKEN=$(...)`** captures the extracted value into a shell variable for reuse in
   subsequent commands — exactly how you chain an auth step into further authenticated
   requests from the command line, the manual equivalent of Postman's request-chaining feature.

## Real production example — this repo's own health-check verification
```bash
curl -s "$API_URL/health" | jq
# expect: {"ok": true}
curl -s "$API_URL/ready" | jq
# expect: {"ready": true, "checks": {"database": true, "gemini_configured": true}}
# "ready": false here means Supabase or Gemini config is broken — check Render env vars
```
**This is the exact liveness/readiness distinction from `PRODUCTION_OPERATIONS_MASTERY.md` and
`devops-engineering-masterclass` Book 1, made into a two-line manual verification script** —
the comment even tells you what a `false` result specifically means to check next
(environment configuration), turning a raw command into a real, actionable diagnostic step.

## Common cURL flags worth knowing cold
```bash
-X POST          # HTTP method
-H "Header: val"  # add a header
-d '{"a":1}'       # request body (implies POST if -X omitted)
-i                  # include response headers in output, not just the body
-v                   # verbose — shows the full request/response including TLS handshake details
-o /dev/null -w "%{http_code}\n"   # print ONLY the status code, useful in scripts
```

## Common mistakes
- **Not using `-s` when piping to `jq`** — progress output corrupts the piped JSON,
  producing a confusing parse error that looks like the API's fault.
- **Never reaching for `-v`** when a request behaves unexpectedly — verbose mode shows the
  *exact* request cURL actually sent, catching header/encoding mismatches invisible in the
  plain output.

## Mental model
**cURL is the lowest-level, most trustworthy way to ask "what does this API actually do,
given exactly this request" — no client library, no GUI abstraction between you and the raw
HTTP exchange, which is exactly why it's the tool to reach for when you suspect a
higher-level tool is lying to you about what it's really sending.**

## Cheat sheet
```
-s (silent) + | jq → clean JSON piping, no progress-output corruption
-v → shows the exact raw request/response, catches header/encoding mismatches
-o /dev/null -w "%{http_code}\n" → status code only, useful in scripts/health checks
This repo's own /health and /ready curl checks → a real, working liveness/readiness verification script
```

## Exercise
Run this repo's own `docs/VERIFICATION_GUIDE.md` health-check commands against a real or local
deployment. If `/ready` returns `false`, use `-v` on the same request to see if anything in the
raw response gives an additional clue beyond the JSON body alone.

---

# Part III — Packet & HTTP-Level Interception 🌐

## Wireshark & tcpdump — packet-level, protocol-agnostic
Captures raw network traffic at the packet level — below HTTP entirely, seeing TCP handshakes,
TLS negotiation, DNS lookups, and any protocol, not just HTTP. **tcpdump** is the
command-line capture tool (often run on a server with no GUI); **Wireshark** is the graphical
analyzer (often used to inspect a `.pcap` file tcpdump captured elsewhere). **The real use
case beyond HTTP debugging:** diagnosing connection-level issues — a slow TCP handshake, a TLS
negotiation failure, a DNS resolution problem — exactly the layer `CS_FUNDAMENTALS_OS_
NETWORKING.md`'s TCP/TLS/DNS sections describe conceptually, made directly observable.

## Burp Suite, Charles Proxy, Fiddler — HTTP-level intercepting proxies
All three sit **between** your client and the server as a man-in-the-middle proxy (with your
explicit consent — configuring your device/browser to route through them), letting you see
and **modify** requests/responses in flight, not just observe them. **Burp Suite** is the
security-testing-oriented one (its "Repeater" and "Intruder" tools are built for
deliberately crafting malicious variations of a request — directly relevant to
`qa-engineering-masterclass` Book 3's DAST discussion, where Burp is a real, common DAST tool
in practice). **Charles Proxy and Fiddler** are more general-purpose debugging proxies, common
for mobile app development specifically, where there's no browser DevTools to fall back on.

## HTTPS interception — the mechanism, briefly
Intercepting **encrypted** HTTPS traffic requires the proxy to present its own certificate,
which the client must be configured to trust (installing the proxy's root CA) — this is *why*
setting up HTTPS interception is more involved than plain HTTP: you're deliberately creating a
trusted man-in-the-middle for debugging purposes, the same mechanism a malicious MITM attack
would use, just consensually configured for your own traffic.

## ngrok — exposing local development to the outside world
Creates a public URL tunneling to a service running on `localhost` — the real, common use
case: testing a webhook (a payment provider, a Supabase database webhook per
`supabase-engineering-masterclass` Book 2's Edge Functions discussion) that needs to reach
your machine, without deploying anything. **The debugging value beyond just "it works":**
ngrok's own web interface shows every request/response that passed through the tunnel — a
real, live log of exactly what an external service actually sent your local machine, often
the fastest way to debug "why isn't my webhook handler firing."

## Common mistakes
- **Reaching for Wireshark/tcpdump for an HTTP-level bug** an intercepting proxy would show
  far more readably — packet capture is the right tool for connection-level issues (TCP/TLS/
  DNS), overkill and harder to read for a bug that's clearly at the HTTP request/response level.
- **Not configuring certificate trust correctly** for HTTPS interception — the most common
  real setup friction with Burp/Charles/Fiddler, and worth understanding *why* it's required
  (Part III's mechanism section) rather than just following setup steps blindly.
- **Exposing a local dev server via ngrok with no authentication**, forgetting the tunnel
  makes it genuinely reachable from the public internet for as long as it's running.

## Mental model
**Wireshark/tcpdump see the plumbing — every pipe, every joint, protocol-agnostic. An
intercepting proxy sees the actual conversation happening inside the HTTP pipe specifically,
and can rewrite it live. ngrok is temporarily running a pipe from the public internet directly
into your laptop.**

## Cheat sheet
```
Wireshark/tcpdump → packet-level, protocol-agnostic, below HTTP (TCP/TLS/DNS issues)
Burp Suite/Charles/Fiddler → HTTP-level intercepting proxy, can modify requests/responses live
Burp specifically → security-testing oriented (Repeater/Intruder), a real DAST tool in practice
ngrok → public URL tunneling to localhost, essential for testing webhooks without deploying
```

## Exercise
Design a debugging session using ngrok to test a hypothetical Supabase database webhook
against this repo's local dev API — what would the tunnel URL be used for, and what would
ngrok's own request log let you verify that server-side logs alone might not show as clearly?

---

# Series Roadmap
- Book 1 — Browser & Application Debugging
- **Book 2 (this book)** — API & Network Debugging
- **Book 3** — System & Production Debugging
