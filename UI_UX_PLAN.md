# UI/UX plan | Krikbuzz Live

## Product direction

Make the score readable in one glance. Use an original “over strip” of six legal slots with extras attached as small labelled chips between them. Keep a separate latest-six-attempts row so a wide remains visible even when the over rolls. No proprietary team logos or copied layouts. The persistent header says LIVE · SIMULATED, cycle number and connection state. Reserve gold for the active prediction and rank. Use red with a W glyph for a wicket.

## Tokens

|Token|Value and use|
|---|---|
|Background, raised surface|#081510 and #13291F, thin low-contrast separators between grouped rows|
|Action, highlight|#22C55E and #FACC15 with dark text|
|Text, secondary|#F8FAFC and #94A3B8|
|Error and wicket|#EF4444 icon or bar plus light explanatory label|
|Typography|Inter body and forms, Space Grotesk headings and tabular scores, system sans fallback|
|Scale|12/16 metadata, 14/20 labels, 16/24 body, 20/28 sections, 28/34 title, 40/44 mobile and 64/68 desktop score in px|
|Space|4 px base, 8 inline, 12 row, 16 card, 24 section, 32 page, 48 hero|
|Shape and motion|12 px panel radius, pill status, 2 px focus outline with offset, 160 ms score highlight, disable transforms on reduced motion|

Mobile first from 320 px. Below 640 use one column and 16 px gutters. From 640 use two columns for compact cards. From 768 use an eight-column tablet grid, score across full width. At 1024 switch to 12 columns with 8/4 split and top navigation. Cap width at 1440, widen gutters at 1280. Sticky controls must leave room for virtual keyboard and safe-area insets.

## Desktop wireframe

~~~text
Krikbuzz Live     Match   Scorecard   Predict   Ranks    Fan profile
LIVE · SIMULATED      North XI v South XI · cycle 8      Connected
+------------------------------------------+----------------------+
| North XI   84/2     10.3 ov    CRR 8.00  | NEXT OVER 12         |
| Striker · partner        Bowler          | 0-5   6-10   11+     |
| Last six  1  0  W  4  Wd  2             | Confirm prediction   |
+------------------------------------------+----------------------+
| Runs per over     | Cumulative runs      | Live ranks · My rank |
+------------------------------------------+----------------------+
| Timeline   All / Wickets / Boundaries    | Fan chat / Ask       |
| 10.3   2    AI commentary                | Messages and time    |
| 10.2   Wd   Score feed                   | Input           Send |
+------------------------------------------+----------------------+
~~~

## Mobile wireframe

~~~text
Krikbuzz Live      Connected    Me
LIVE · SIMULATED         Cycle 8
North XI v South XI
84/2     10.3 ov     CRR 8.00
1    0    W    4    Wd    2
Striker / partner     Bowler
Next over 12   [Pick bucket]
Timeline  Scorecard  Ranks
10.3  2   AI commentary
10.2  Wd  Score feed
---------------------------------
Live   Predict   Chat   Ask   Me
~~~

Numbers above are layout examples only. Render actual match data in the product.

## Navigation and screens

|Route or region|Primary interaction and states|
|---|---|
|/ landing|Live match preview, concise simulator disclosure, Watch live and Join buttons. Route directly to demo without sign-in|
|/login and /signup|Separate titled forms with email, password and signup name. Show password toggle, autocomplete, inline validation and return to intended action after login|
|/matches/demo|Score, target, remaining balls, rate, current batters, bowler, recent attempts, previous cycle result and reconnect status above fold|
|Scorecard tab|Innings switch, batting R/B/4/6/SR, bowling O/R/W/Econ, extras breakdown, sticky player names and labelled horizontal scrolling|
|Timeline tab|Group attempts by innings and over, distinguish illegal attempts, update AI text in place, preserve scroll and offer Jump to live|
|Predict|One labelled radio group, potential points explanation, explicit confirm, submitted/locked/settled/void receipt. Disable stale actions during reconnect|
|Ranks|Current cycle, sorted table, highlighted own row, tie ordering note and first-pick empty action|
|Chat|Timestamped names, approved history and new-message count, composer counter, rate cooldown, 422 guidance and retry on service outage|
|Ask|Question suggestions, editable input, verified scope, answer or refusal, retry. Optional voice preview, speak and stop|
|/profile|Own name, role, sign-out and local accessibility preferences. Show notification controls only when supported and implemented|
|/admin|Role-gated health, last delivery, current cycle and ensure-running feedback. No destructive reset|
|Errors|403 return to match, 404 home link, retryable network boundary preserving last score, expired-session login|

Use nested match routes for deep linking, e.g. /matches/demo/scorecard. Desktop rail opens chat or Ask without leaving the score. Mobile panels have a labelled back action and restore focus. Mirror links in visible navigation. Never present an unfinished action.

## Component ownership

AppShell → AuthProvider → MatchLayout → MatchProvider (one connection) → ScoreHero, OverStrip, PlayerPair, Analytics, Timeline, PredictionForm, RankTable, ChatPanel, AskPanel. Shared Button, StatusPill, Field, Skeleton and ErrorNotice accept accessible names. Subscribe by slice so a chat message does not redraw charts. Memoize innings aggregates. Lazy load Recharts for per-over bars including extras, cumulative runs by legal count with illegal attempts grouped, and wicket markers. Offer keyboard tooltips and equivalent data table. Label both axes, exclude future overs and show partial bars distinctly.

## State and accessibility gates

- Skeleton preserves score height until snapshot, never render an invented zero. Empty history says “Waiting for first ball”. Failed fetch shows retry. Stale snapshot shows timestamp and offline banner. Hide loading animation on reduced motion.
- Use landmarks, skip link, logical heading levels, visible focus, keyboard tabs and Escape for sheets. Announce score changes politely once, batch replay into one announcement and avoid automatic chat readout. Provide pause for scrolling updates.
- Target WCAG 2.2 AA. Measure contrast at least 4.5:1 for regular text, 3:1 for large text and meaningful controls, adjust token pairing if needed. Target 44 px touch controls. Check 200% zoom, narrow reflow, screen reader forms and forced colors.
- Reserve space for charts, subset fonts, defer decorative motion and keep history bounded in DOM with accessible older rows. Test loading and interaction under throttling. [Browser gates](TESTING_PLAN.md) determine release readiness.

## Phase 4 delivered interface

The sticky navigation switches to a native modal drawer at 1190 px. Escape closes it. The desktop account control supports keyboard focus and logout. The hero uses a local WebP, Barlow Condensed display type and large direct actions. The live ticker, broadcast panel and charts share one committed score. The ball close-up, alternating sections, numbered journey and stadium finish separate the editorial home from the denser scorecard. Below-fold images load lazily. Reduced motion disables animation. Charts include an expandable numerical table and text wicket history.

Prediction options use pressed buttons and an explicit confirmation action. Offline or submitted windows disable submission. The user sees a new selection whenever the target changes. Blank rankings offer a real next step. The podium renders only settled fans. Lifetime stats and the current match rank have different scopes. AI and chat remain explicitly upcoming. See [browser captures](docs/phase4.md).

## Phase 4 review corrections

The compact footer appears on every non-home page. The current match and last ranked match are separate views. An empty board explains settlement and links to predictions. A saved call remains in history when the next window opens. The insights view now includes batting and bowling figures. Live Matches opens the single demo match, scorecard and commentary are tabs, and How It Works is a home anchor.

## Phase 5 fan chat

Fan Chat at /chat uses the shared header, mobile menu, footer, match centre link and home showcase. Enter submits, counter and moderation feedback remain next to the draft. Scroll follows messages at the bottom. Readers above it see a new-message control. The sidebar uses the live score. Commentary generation and Ask the Match remain upcoming.

## Phase 6 local review

Match Centre shows delivery facts immediately. Pending, delayed, unavailable and factual non-AI lines remain distinct from validated Gemini text. Insights and Match Centre share suggested questions, keyboard submission, retry, freshness and clear controls. Reset context on cycle changes. See [desktop and mobile captures](docs/phase6.md).
