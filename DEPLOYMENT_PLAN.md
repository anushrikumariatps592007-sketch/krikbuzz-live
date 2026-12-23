# Deployment and operations | 21 Dec 2026 to 31 Jan 2027

Planning recommendation only. No account, service, purchase, publication or submission authorized by this plan. Recheck prices, entitlements, region and quotas before provisioning. The acceptance requirement is one public HTTPS origin with persistent WSS, active simulation even without visitors and durable data through the end of 31 January 2027 IST.

## Provider decision record

|Area|Preferred arrangement|Constraint and fallback|
|---|---|---|
|React frontend|Build Vite once and serve static output from Express on the submitted Render origin|Vercel static hosting is viable for previews. A separate frontend needs proven same-origin HTTP and Upgrade routing|
|Node, ws and simulator|One continuously running paid Render web service, no attached disk, scheduler in process with a database fence|[Render confirms inbound WebSockets with no enforced maximum duration](https://render.com/docs/websocket). Maintenance or deploys can still disconnect. [Free service](https://render.com/docs/free) sleeps after 15 min without incoming activity. Unsuitable for unattended play|
|Alternative compute|Existing always-on Linux VM with TLS reverse proxy, Upgrade forwarding and supervised Node process|Useful if already funded, requires patching, monitoring, backups and failover. [Vercel Functions](https://vercel.com/docs/functions/websockets) close sockets at function duration limit, so avoid tying scheduler lifetime to them|
|MongoDB|Atlas Flex if measured footprint fits and transaction rehearsal passes, dedicated replica set if necessary|[Free Atlas](https://www.mongodb.com/pricing) 512 MB and up to 100 operations/s is for testing here. [Flex costs and storage](https://www.mongodb.com/docs/atlas/billing/atlas-flex-costs/) show 5 GB including indexes and $8–30 per 30 days|
|G1 Redis|Private same-region [Render Key Value](https://render.com/docs/key-value) using Redis-compatible pub/sub and shared limits|Test channel support, eviction policy, connection budget and reconnection. Can run Redis on existing managed infrastructure instead. MongoDB retains durable jobs and scores|
|AI|Server-only Gemini model with structured output validated in staging|Check [limits](https://ai.google.dev/gemini-api/docs/rate-limits) and [pricing](https://ai.google.dev/gemini-api/docs/pricing). Alternative provider must pass the same factual and safety fixtures|

### Cost and retention

[Render pricing](https://render.com/pricing) lists an entry 512 MB compute option around US$7/month and 256 MB Key Value around $10/month. Confirm exact SKU and [manual scaling](https://render.com/docs/scaling) availability. Budgetary subtotal for one compute instance and Flex is $15–37 per month, or two plus Key Value about $32–54, excluding AI, workspace upgrades, bandwidth, backups, taxes and currency conversion. This window spans two billing months. Check memory under load before choosing the smallest plan. No paid activation without approval. Free hosting alone has no verified continuous solution here.

At 34,560 deliveries/day for a conservative 42 days, plan for 1,451,520 Ball rows and as many commentary rows. At an assumed combined 2 KB per pair including indexes that is about 2.90 GB decimal, before jobs, chat, user activity and headroom. At 4 KB it is 5.81 GB. Measure real BSON and indexes after a representative day, project daily, alert at 60% and 75%, plan upgrade before 80%. Avoid embedding full scorecards in every ball. Expire completed job bookkeeping only. Never truncate required replay. Full since=0 can be very large. Stream and test through ingress.

## Origin routing

1. Use one approved stable hostname. Bind the Node HTTP server to [0.0.0.0 and assigned PORT](https://render.com/docs/web-services). Terminate TLS at ingress. Browser derives https and wss from location, with relative HTTP paths.
2. Process Upgrade for /ws?matchId=demo&since=... on that listener preserving query, headers and Origin. Reject other upgrades. Test direct wss rather than relying on redirection.
3. Route /api/* to Express before static assets. Unknown API returns JSON 404. No caching on auth, private data or mutable API. Cache hashed assets immutably, revalidate HTML. Serve SPA shell only for known navigation requests. Exclude /api and /ws from service-worker fallback.
4. For G1 use two stateless instances behind one service, shared secrets, Redis and Atlas, independent socket maps and a single fenced scheduler owner. No dependence on sticky sessions. Verify two different instance IDs using redacted staging logs.

## Release procedure after approval

- Verify public GitHub repository creation after 21 Dec 2026 00:00 IST and genuine history. Local .git alone does not prove remote eligibility. Protect secrets, pin supported Node and lockfile, build/test cleanly in CI. Keep staging keys and database separate.
- Choose nearby mutually supported regions based on measured latency from India. Configure network allowlist, TLS, restricted DB user, host environment, spend alerts and backup policy. Validate actual transactions, unique indexes, restore and AI provider before cutover.
- Build client and server, provision disposable test accounts securely and let automatic demo bootstrap run. Check health, advancing head and external provider signal. On shutdown stop scheduling, finish transactions, release lease safely, drain sockets and close clients.
- Run [T13–T15](TESTING_PLAN.md) where applicable, all required routes including anonymous and privileged cases, cold incognito deep links, two browser chat, real AI, replay after controlled deployment and load on an authorized equivalent environment. Verify no-viewer operation after at least 20 minutes without incoming requests using stored timestamps. No artificial keepalive workaround.
- Tag verified revision and retain last known good build. Prefer backward-compatible schema additions. On regression freeze deploys, roll back binary against compatible database, verify head continuity and replay. Never reset production state. Restore an isolated backup only after data loss review and reconcile newer committed records before switching.

## Operations through January

Anushri owns daily review. Use external HTTPS and WSS checks plus internal ball-gap alerts. Alert on >3 s interval, unchanged head across probes, sustained errors, settlement lag beyond one over, oldest commentary >30 s, quota exhaustion and storage forecast. Track p95/max delivery time, memory and socket count. Check account billing, credentials and certificates weekly. Maintain daily encrypted backups with restore drills and verify tier support. Document restore point and possible loss if backup is stale.

If DB is down, stop generating and show stale status. Restore primary connectivity then resume durable head. If Redis fails, repair from MongoDB and recheck quotas. If AI fails, label score-feed fallback and keep chat closed until safe. Record incidents and retest. Keep URL and accounts working through 31 Jan inclusive. Reassess retention and costs with owner afterward.

## Phase 7 verification

Release gate remains closed. Confirm a free always-on host, supported CPU, storage and public TLS, then obtain explicit deployment approval. Verify reboot persistence, replay, uptime and free budgets before submitting. [Evidence and limits](docs/phase7.md)
