# Security plan | Trust boundaries and checks

Treat browser state, public chat, AI responses, socket events and forwarded headers as untrusted. Express is the authority for identity and write permissions. MongoDB enforces durable uniqueness. Give the application a database-scoped identity, restrict network access to known egress and use encrypted connections. Keep separate staging and production secrets.

## Identity and access

- Signup accepts only email, name and password and assigns fan internally. Normalize email consistently and map duplicate keys to 409. Seed admin once through an operator-only provisioning task with a secret supplied outside source control. Never expose a public promotion switch. Audit creation and role changes. Separate evaluator accounts from operators.
- Use async bcrypt as specified, random per-password salt, benchmark cost starting at 12 and keep at least 10. Enforce 72-byte maximum before hashing to avoid truncation. Rate-limit before expensive work, bound hash concurrency and use a dummy comparison for unknown email. See [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- Issue short-lived signed Bearer JWTs (proposed 30 minutes) with sub, role, iss, aud, iat, exp and tokenVersion. Use a maintained library, pinned algorithm and high-entropy secret from host secret storage. Verify signature, issuer, audience, expiration, active account and current role/version. Reject invalid tokens with 401 and insufficient privileges with 403. Rotate keys with bounded overlap. See [JWT best practices](https://www.rfc-editor.org/rfc/rfc8725).
- Keep token in memory, clear on logout, require fresh login on refresh or expiry. No tokens in URLs, analytics, local storage or service worker cache. Server-side tokenVersion change revokes all active sessions. Browser route guards are for usability.
- Public GETs and read-only socket. Fan and admin can ask, chat and predict. Only admin can ensure scheduler operation. Require explicit permission and device ownership for push subscriptions. Public README can list disposable fan access and secure evaluator credential retrieval steps. Provide privileged test access privately if needed.

## Boundary controls

Use strict per-route Zod parsing, 8 KiB body cap, normalized strings, fixed query projections, allowlisted sorts and explicit operator construction. Never pass arbitrary input objects to Mongoose. Render text as escaped React children. No raw HTML from models or chat. Apply Helmet with same-origin defaults, restricted script and connect sources including required WSS, no framing, no MIME sniffing and HSTS after TLS verification. Allow only the chosen origin in production, explicit local dev ports in development. Reject untrusted browser Origin on upgrade. Allow non-browser read-only evaluators without Origin subject to caps. Never use CORS as authorization. See [OWASP REST guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html).

Proposed starting limits: login 5 failed attempts per account and 20 per IP per 10 min, signup 5/IP/hour, ask 6/user/min, general API 120/IP/min with measured allowance for shared test networks. Permit at least 50 simultaneous sockets from the evaluation machine, start with 100 upgrades per IP per minute plus controlled retry budget. Tune from T5. Restrict expensive history scans separately. Trust only the configured proxy chain. Chat uses exact rolling 5 per 10 seconds per user across nodes. On shared limiter failure use database authority or reject protected writes temporarily.

## Threat model

|Threat|Impact|Prevention|Verification test|
|---|---|---|---|
|Role injection or stale token|Unauthorized simulator control|Strict signup and current DB role|T1 forbidden role field, revoke token|
|Repeated login attempts|Account risk and CPU saturation|Dual limits, generic failures, bounded bcrypt|T1 controlled failed-login fixture|
|Untrusted query object|Unexpected database access|Typed scalar validation, fixed fields|T13 reject object instead of email|
|Stored markup in chat or names|Script execution|Text rendering and CSP|T12 harmless markup remains text|
|Cross-origin socket misuse|Resource exhaustion|Origin check, heartbeat and frame limits|T6 reject disallowed test origin|
|Duplicate simulation or picks|Corrupt scores|Fenced scheduler, unique keys, transaction|T4 and T7 concurrent workers|
|Double settlement|Inflated points|Atomic pending guard and rank update|T8 replay completed job|
|Prompt injection|False statistics or moderation bypass|Isolated input, no tools, validated outputs|T9/T11 untrusted instruction fixtures|
|Classifier outage|Unsafe public content|Fail closed, bounded timeout|T9 no storage or send|
|Leaked credentials|Data exposure and billing|Secret manager, log redaction and scans|T13 inspect build and logs|
|Malicious push destination|Server requests to internal hosts|Allowlist push providers, HTTPS, no redirects, restricted egress|T17 reject unknown endpoint|
|Large replay or stalled socket|Memory exhaustion|Streaming, backpressure, concurrency caps|T5 slow reader isolation|

## Secrets and operations

Server settings planned: NODE_ENV, PORT, PUBLIC_ORIGIN, MONGODB_URI, JWT_SECRET, JWT_ISSUER, JWT_AUDIENCE, LLM_PROVIDER, LLM_MODEL, LLM_API_KEY, AI_TIMEOUT_MS, REDIS_URL, INSTANCE_ID, SIMULATOR_ENABLED. Optional VAPID_PRIVATE_KEY, VAPID_PUBLIC_KEY and subscription encryption key. Bootstrap secrets supplied only at provisioning. Validate required settings at startup. Only intentionally public settings may enter client builds. Ignore local env files and commit a blank .env.example.

Log UTC time, request ID, route template, response status, elapsed time, pseudonymous principal where necessary, seq, job outcome and reason code. Never log passwords, raw requests, tokens, DB URLs, chat text, questions, push keys or provider responses. Restrict access and use short retention, proposed 14 days. Return safe messages with request IDs. Alert on repeated 5xx, moderation failures and privilege denials. For exposure, revoke and rotate immediately, invalidate affected sessions, audit usage, fix the source and verify clean deployment. Preserve genuine history.

## Phase 4 review corrections

Browser persistence uses an HttpOnly SameSite Strict cookie scoped to /api/auth with Secure on an HTTPS PUBLIC_ORIGIN. Use HTTPS in production. POST restore verifies signature, expiry, active user, role and tokenVersion before returning the original Bearer to application memory. Logout removes the browser cookie. A previously copied JWT remains usable until expiry or server-side version change. Other open tabs can retain in-memory access until expiry. No password or token in localStorage or IndexedDB.

## Phase 5 fan chat

A single MongoDB update uses database time to record each valid authenticated attempt across rooms and processes. Five attempts per rolling ten seconds, including rejected moderation and failed calls. Further attempts return 429 and extend the cooldown. Invalid bodies and already persisted keys exit before quota. The UI creates a UUID per draft. Without a supplied key two identical posts are independent. Public messages expose only name, timestamp, number and text. React escapes text. Display names and message contents can contain voluntarily disclosed information. Never enter personal details.

## Phase 6 local review

Treat questions as data. Only computed public facts are selectable. Require the chosen key and matching sentence with permitted prefix. No database tools or credentials enter model context. Selection can still be irrelevant. Provider calls have a 12s timeout, interactive 5xx retry, separate commentary 429 backoff and concurrency headroom for chat. Clearing the UI cancels the client request. Server work can continue. JWT lifetime remains 30 minutes.
