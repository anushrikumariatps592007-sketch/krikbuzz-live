# Phase 4 corrective review

## Findings and checks

- Footer was mounted only on Home. A single shared shell now includes it on every route. Compact pages use shorter spacing. Chrome checked a single footer, content clearance and horizontal width at 320, 390, 768, 1024, 1440 and 1920 px. Scorecard and commentary are tabs of the one live match. How It Works is a home section.
- Local predictions aggregation returned zero documents. The development API at inspection returned cycle 25, version 0 and an empty ranking. The earlier QA fans existed in a disposable database. New empty state explains settlement, shows the signed-in fan's pending activity when available and links to the arena. Last ranked match reads the latest earlier cycle with results. No real database entries were added for appearance.
- Saved picks can outlast a short window. The panel explains the first attempt rule and remaining legal balls. History keeps the actual result. Three isolated fans submitted different ranges. Chrome observed the pushed board before going offline and verified REST recovery on reconnect.
- Reload lost the React-only token. The browser can now restore the verified session with an HttpOnly cookie. Tested signup, login, refresh, logout, fan denial and authorized admin. Admin sees a simulator snapshot. Insights has real batting and bowling figures.
- The first browser run exposed a socket warning during navigation and an ambiguous disclosure selector. Close on handshake completion and explicit FAQ targeting fixed those checks. Vite occasionally reported ECONNRESET during navigation. All 15 Chrome tests passed on rerun. All 40 backend tests passed. Vite build succeeded, JS 98.16 kB and CSS 9.54 kB gzip. Automated Chrome viewport coverage does not certify assistive technologies or physical devices.

## Reliability

The old load gate omitted cadence. It now checks the maximum interval between measured commits. A ten-over fixture accelerates cycle transitions without changing the 2.2 s scheduler. The harness independently recomputes extras-inclusive runs, points, pending or void status and every cycle's rank order. Each worker measures receipt on the same monotonic clock. The captured JSON pass flag now includes cadence.

The first fresh 600-second run failed with a 94.081 s gap before sequence 56. The delay preceded delivery to all clients. No missing frames or scoring errors. Added independent main-thread and worker timers and timestamped evidence. The second 600-second run passed. No change to production scheduling between these runs. The timer spans setup and teardown too, so its 5.068 s maximum cannot be attributed to the measured game interval. The original stall remains unexplained. Repeat on the target host before inferring sustained uptime.

|Run|Picks and reads each|Settled checked|Frames|Gap ms|p95 / max ms|Trace|
|---|---:|---:|---:|---:|---|---|
|[Pass](evidence/review-20261221143302504-summary.json)|2050|1900|13550|2441.8301|8.7407 / 63.4952|[CSV](evidence/review-20261221143302504-arrivals.csv)|
|[Fail](evidence/review-summary.json)|1750|1600|11500|94080.5649|5.8336 / 12.6275|[CSV](evidence/review-arrivals.csv)|

## AI usage

Codex assisted with inspection, code changes, Chrome checks and timing analysis. No AI product features were enabled.

## Browser gallery

- [arena-account](screenshots/review/arena-account.jpg)
- [arena-drawer](screenshots/review/arena-drawer.jpg)
- [arena-home-1440](screenshots/review/arena-home-1440.jpg)
- [arena-home-390](screenshots/review/arena-home-390.jpg)
- [arena-leaderboard](screenshots/review/arena-leaderboard.jpg)
- [arena-prediction](screenshots/review/arena-prediction.jpg)
- [arena-profile](screenshots/review/arena-profile.jpg)
- [arena-rank-mobile](screenshots/review/arena-rank-mobile.jpg)
- [arena-saved](screenshots/review/arena-saved.jpg)
- [review-admin-1440](screenshots/review/review-admin-1440.jpg)
- [review-admin-390](screenshots/review/review-admin-390.jpg)
- [review-empty-1440](screenshots/review/review-empty-1440.jpg)
- [review-empty-390](screenshots/review/review-empty-390.jpg)
- [review-error-1440](screenshots/review/review-error-1440.jpg)
- [review-error-390](screenshots/review/review-error-390.jpg)
- [review-footer-1440](screenshots/review/review-footer-1440.jpg)
- [review-footer-390](screenshots/review/review-footer-390.jpg)
- [review-home-1440](screenshots/review/review-home-1440.jpg)
- [review-home-390](screenshots/review/review-home-390.jpg)
- [review-how](screenshots/review/review-how.jpg)
- [review-insights-1440](screenshots/review/review-insights-1440.jpg)
- [review-insights-390](screenshots/review/review-insights-390.jpg)
- [review-login-1440](screenshots/review/review-login-1440.jpg)
- [review-login-390](screenshots/review/review-login-390.jpg)
- [review-match-1440](screenshots/review/review-match-1440.jpg)
- [review-match-390](screenshots/review/review-match-390.jpg)
- [review-prediction-1440](screenshots/review/review-prediction-1440.jpg)
- [review-prediction-390](screenshots/review/review-prediction-390.jpg)
- [review-profile-1440](screenshots/review/review-profile-1440.jpg)
- [review-profile-390](screenshots/review/review-profile-390.jpg)
- [review-signup-1440](screenshots/review/review-signup-1440.jpg)
- [review-signup-390](screenshots/review/review-signup-390.jpg)
- [review-timeline-1440](screenshots/review/review-timeline-1440.jpg)
- [review-timeline-390](screenshots/review/review-timeline-390.jpg)
