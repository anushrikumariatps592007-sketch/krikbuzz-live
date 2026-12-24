# Public contract | HTTP and WebSocket

The literal methods, paths, request fields, health body, token/user wrapper, balls wrapper, ball type and sequence, bucket strings, abuse status and answer wrapper come from supplied §3. Other fields, success codes, role defaults outside explicit rules, query defaults and limits below are **proposed**. Confirm any portal fixtures before implementation. Never require extra body fields, a version prefix, socket library handshake or second hostname.

## Conventions

HTTPS JSON with UTF-8, Bearer token in Authorization for protected requests. Public reads and public receive-only socket are proposed for evaluator access. Both active roles can participate. Only admin may simulate. Derive identity and cycle server-side. Reject unknown write keys, arrays in place of objects, duplicated query keys, malformed JSON, unsafe integers and empty trimmed strings. Use 8 KiB request limit. IDs are lowercase slugs up to 64 characters including hyphens. Required match is demo. Sequence is a nonnegative safe decimal integer cursor, delivery seq begins at 1.

Common proposed failures apply where relevant. 400 malformed input, 401 missing/invalid/expired bearer on protected route, 403 wrong role, 404 unknown match or route, 405 unsupported method, 409 state conflict, 413 oversized, 415 wrong body type, 429 quota with Retry-After, 500 unexpected, 503 dependency unavailable. Error body {error:{code:string,message:string,requestId:string}} with safe text. No HTML fallback on API errors. Each test also checks response type and absence of credentials.

Public User = {id:string,email:string,name:string,role:fan or admin} returned only to self. MatchView = {id,simulated:true,cycle,innings,head,teams,scorecard,open,lastBalls,recentChat,summary}. Include latest six attempts, safe player lines and bounded chat projection at consistent snapshot. BallView = {type:"ball",seq:integer,matchId,cycle,innings,over,striker,nonStriker,bowler,bat,extraType,extras,total,legal,dismissal,score,at,endsInnings,endsCycle,commentary?}. Field types follow [database dictionary](DATABASE_DESIGN.md), UTC dates as ISO strings. Public Chat = {id,matchId,cycle,name,text,createdAt}. Rank = {rank:integer,userId:string,name:string,points:integer}. No private user email on public feeds.

## GET /api/health

Public liveness. No body or query. Return 200 exactly {"status":"ok"} when serving. No DB write or expensive probes. Keep readiness/lag monitoring separate. During startup refuse traffic until ready, 503 if draining. T13 assert exact JSON in incognito and reject wrong method.

## POST /api/auth/signup

Public registration. JSON {email,password,name}, all strings. Normalize valid email to lowercase, cap 254, name 1–60, password 10+ characters up to 72 UTF-8 bytes untrimmed. Hash then insert User with fan role. Return 201 {"token":"...","user":{...}}. Duplicate email 409, role injection or invalid inputs 400, throttle 429. T1 race same normalized email twice, assert one fan, bearer works and hash absent.

## POST /api/auth/login

Public. JSON {email,password} under signup rules. Read User by normalized email, compare hash, issue JWT. Return 200 {"token":"...","user":{...}}. Wrong password, unknown or inactive account 401 with identical message, throttled 429. T1 verify admin and fan claims, invalid credentials and token expiry.

## GET /api/matches

Public discovery and bootstrap. No body or required query. Read Match, MatchCycle, Innings and bounded Ball, Commentary and ChatMessage data via snapshot. Return 200 {matches:MatchView[]} including demo. Missing expected seed or unavailable DB 503. T2 assert simulated flag, active window and score/head consistency across transitions.

## GET /api/matches/:id/balls?since=<seq>

Public catch-up. Validate match and cursor, default omitted cursor to 0. Capture committed H once. Index scan since < seq ≤ H ascending, joining available Commentary. Return 200 {"balls":[...]} with every qualifying BallView. Equal cursor yields empty list. Proposed ahead cursor 409, bad cursor 400, unknown ID 404. Stream JSON array incrementally with backpressure and internal keyset batches. Never truncate or silently paginate. On interrupted JSON retry from prior applied cursor. T6/T13 assert extras, cycle boundaries, large ranges and exclusive lower bound.

## WebSocket /ws?matchId=<id>&since=<seq>

Public GET Upgrade over WSS, no body. Require matchId, validate Origin for browsers and cursor as above. Verify match and head, switch protocols 101, then follow [protocol](WEBSOCKET_DESIGN.md). Minimum delivery frame {"type":"ball","seq":1}. Reject malformed handshake 400, disallowed origin 403, missing match 404, ahead 409, ordinary GET 426 or capacity 429 before upgrade. Read Ball ranges, never accept socket writes to domain state. T5/T6 inspect actual frames and cross-room isolation.

## POST /api/matches/:id/predictions

Authenticated. JSON {innings,over,bucket}, first two integers 1–2 and 1–configured limit, bucket exactly "0-5", "6-10" or "11+". Transaction writes open Match gate and unique Prediction. 201 {prediction:{id,cycle,innings,over,bucket,state:"pending"}}. Invalid bucket 400. Duplicate, stale, started, completed or non-next window 409. T7 concurrent identical requests and first-wide lock. Optional first-party cycle precondition can reject stale clients, never required.

## GET /api/matches/:id/leaderboard

Public, no body. Read active cycle and Leaderboard sorted by points descending and userId ascending, project names. 200 {cycle:integer,version:integer,leaderboard:Rank[]} with empty array before settlement. Unknown match 404, unavailable 503. T8 compare to settled picks, deterministic ties and WebSocket version.

## POST /api/matches/:id/chat

Authenticated. JSON {text:string}, 1–300 characters after trim. Check match and shared user quota, moderate before insert. Save ChatMessage and publication job only on allow. 201 {message:Chat}. Invalid 400, abusive 422, sixth attempt within 10 seconds 429, undecidable 503. T9 check no rejected content in MongoDB, logs or other sockets. Bootstrap via recentChat, optionally add a separate older-history read later.

## POST /api/matches/:id/ask

Authenticated by proposed policy. JSON {question:string}, 1–400 characters. Snapshot read relevant innings and deliveries, compute and verify. 200 {"answer":"..."} including unsupported or unavailable facts as {"answer":"I don't have enough match data to answer that question."}. Invalid 400, quota 429, DB outage 503. No required question persistence. T11 compare exact refusal, top scorer and prior over against ledger.

## POST /api/matches/:id/simulate

Admin bearer only. No required fields, accept absent body or empty object. Action unspecified. Proposed idempotent ensure-running operation checks Match and requests scheduler wake for due work under normal lease. Never resets, accelerates or duplicates demo. 200 {matchId:"demo",running:true,head:integer} after confirmation, 503 if unavailable. 401 anonymous, 403 fan, 400 invalid action. T1/T4 repeat concurrently and check cadence and continuity.

## Optional additions

Push opt-in and revocation would use separate authenticated subscription operations with explicit device ownership. Keep these and any history extension outside required routes. No automatic replays of POSTs on network failure.

## Phase 4 wire details

The official methods and bodies above remain unchanged. The match snapshot and normal live ball carry open as {cycle,innings,over} or null. At an innings boundary reload the snapshot. Pending picks use one-based numbers. POST /api/matches/:id/predictions requires a fan Bearer token. The first-party client sends If-Match with the quoted decimal cycle, for example "7". This optional header catches a request delayed across cycles even if the same over is open again. Without it an identical old request is indistinguishable from a new request at admission. The transaction still pins the cycle seen by the server. Error responses use {error:string}. Expect 400 malformed, 401 invalid session, 403 admin, 404 unknown match, 409 closed or duplicate or stale, 429 per-user limit of 60 per minute and 500 unexpected internal failure.

GET /api/matches/:id/leaderboard returns {cycle,version,leaderboard}. Each entry has userId, name, rank, points, correct, settledCount and integer accuracy in percent. It is a derived view. GET /api/matches/:id/predictions is an additional authenticated read for the caller only. Response contains history and stats with points, correct, settledCount and accuracy. History contains _id, cycle, innings, over, bucket, createdAt and state with settlement details when available. Empty stats use zeros.

WebSocket leaderboard messages add type "leaderboard" and matchId to the ranking response. No seq. Only ball messages advance the replay cursor. After reconnect GET the current standings on sync even if there are no missing deliveries. Pending users enter the board at first settlement.

## Phase 4 review corrections

Optional GET /api/matches/:id/leaderboard/previous returns the latest earlier cycle with settled picks, or {cycle:null,leaderboard:[]}. The current endpoint keeps its original shape. Browser signup and login add X-Krikbuzz browser to request an HttpOnly session cookie. POST /api/auth/restore returns the existing token and user or an empty object. POST /api/auth/logout clears the cookie. Both require the custom header and check supplied Origin. Protected endpoints still require Authorization Bearer.

## Phase 5 fan chat

POST /api/matches/:id/chat requires Bearer and exactly {text:string}. Trim and count 1–300 Unicode code points. Optional Idempotency-Key uses 1–80 ASCII letters, digits, underscores or hyphens. Reuse the same key for transport retries. Response 201 {message:{number,name,text,at}}. Invalid 400, unauthorized 401, missing match 404, duplicate key 409, rejected 422, throttle 429 with Retry-After 10, no decision 503. Public GET on the same path returns {messages:[…]} with the latest 100 ascending or the first 100 after exclusive ?since=number. This separate endpoint supersedes the planned recentChat field.

## Phase 6 local review

GET /api/matches/:id/commentary returns {cycle,lines} for the current cycle. Each line carries matchId, cycle, seq, state, fallback and when ready text and readyAt. POST /api/matches/:id/ask uses Bearer authentication and {"question":"What is the current score?"} with 1 to 400 characters. Success returns {"answer":"..."} including refusals. Invalid input 400, authentication 401, missing match 404, optional If-Match cycle conflict 409, user limit 429 (10/minute), unavailable provider 503.

## Gemma review

Gemma benchmark is an internal test only. No new public endpoints or changes to Ask, commentary history or WebSocket events.

## Phase 7 verification

GET /api/matches/demo/summary?cycle=1&innings=1 reads a completed innings. The public response has cycle, innings and lines (three checked highlights or an empty array when unavailable). Invalid numbers give 400, missing or open innings give 404. The first read may trigger generation. Existing socket payloads stay unchanged. [Evidence and limits](docs/phase7.md)
