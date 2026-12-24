# Krikbuzz recovery • 22–27 December 2026

GitHub main was verified at 6b9db3d. Keep the two Windows evidence commits local. The pending connection edits are separate from that revision. Do not transfer server/.env, the Windows database, backups or local diagnostics to another machine.

## Development after approval

Use an authorized native Ubuntu 24.04 x86-64 environment with AVX and official MongoDB Community packages. GitHub Codespaces is an option for isolated development if the account has unused included hours and storage, paid overages are blocked and the selected environment supports the official Linux image. Check CPU features and persistent space first. Do not forward database ports. No WSL installation is proposed.

Use a fresh empty persistent directory owned by the MongoDB service account. This development-only configuration assumes a private single-user machine. Protect shared and production hosts with MongoDB authentication, internal replica-set authentication and restricted application credentials before exposing the app.

```yaml
storage:
  dbPath: /var/lib/krikbuzz-dev
net:
  bindIp: 127.0.0.1
  port: 27027
replication:
  replSetName: krikbuzz
```

Only after system and replica-set setup approval, start the dedicated instance on a free port and inspect its current status. Only if uninitialized, use mongosh locally to initiate the single member with the following configuration. Never reconfigure an existing set.

```javascript
rs.initiate({_id:"krikbuzz",members:[{_id:0,host:"localhost:27027"}]})
```

Wait for hello.setName to equal krikbuzz, isWritablePrimary true and logicalSessionTimeoutMinutes present. Use mongodb://127.0.0.1:27027/krikbuzz_dev?replicaSet=krikbuzz in the new environment only. Run two snapshot reads in one session and abort. Verify write rollback and commit separately in a disposable test database only after write approval. The existing application initializes data automatically at startup. Keep it stopped until approved.

## Verification sequence

1. Run unit tests and production build. For integration tests point MONGOMS_SYSTEM_BINARY to the verified Linux executable and match the test binary version. Isolate test directories from the persistent set.
2. After clean-database approval, check head and latest ball, generate without viewers, restart and verify first new sequence equals previous head plus one. A new database has a separate history.
3. Verify auth expiry, over locking, scoring, leaderboard, reconnect replay, chat moderation and rejection. Check desktop and mobile with isolated users.
4. Measure five minutes of genuine Gemini commentary. Record committed count, ready lines at cutoff and after a separate drain, rejected/late jobs, tokens, request count, latency, queue depth and simulator gaps. Exclude fallback and mock outputs. Preserve the 200-batch cap. Do not repeat the Gemma probe.

## Delivery schedule

- Dec 22–23: confirm free host availability and approval, verify replica set and transactions. If unavailable, arrange an authorized always-on university Linux VM with public HTTPS and persistent disk immediately.
- Dec 24: complete focused regressions and live AI evidence. Prepare Redis design and optional features only if mandatory tests pass.
- Dec 25: after deployment approval, serve Vite assets, Express /api and native /ws upgrades on a single HTTPS origin. Keep MongoDB loopback-only. Run backend under systemd with restart and boot enabled. Check exact health response, WebSocket replay and 50-client latency from outside.
- Dec 26–27: verify backup restoration in isolation, freeze changes, record walkthrough and submit early. Keep a maintainer available through January 31.

## Hosting gate

Candidate Oracle Cloud Always Free A1, Ubuntu ARM64 with compatible MongoDB build and Node dependencies. Verify instance availability, package compatibility, public HTTPS hostname, zero-cost estimate and free storage before provisioning. Use 2 OCPUs and 8 GB RAM or less if included. In a 31-day month that is 1,488 OCPU-hours and 5,952 GB-hours. Count all tenancy usage. Keep at least 20 GB free for data, indexes, journal and growth. Verify disk daily and back up off-host within the free allowance. Monitor fresh delivery sequence as well as health. Idle reclamation and single-host outages remain risks. Keep an approved alternative host and tested restore plan. Codespaces is unsuitable for continuous operation.

## Parallel planning only

Prepare test vectors for Redis duplicate delivery and simulator ownership, accessible offline states, voice question UX, push permission flow, evaluation evidence and walkthrough. No Phase 7 implementation until approved.
