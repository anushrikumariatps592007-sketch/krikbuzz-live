# Krikbuzz Live · Phase 3 interview practice

Anushri ke liye rehearsal notes. Demo ke liye do browser tabs mein /matches/demo kholo. Scoreboard aur delivery number compare karo. Phir ek tab offline karke 3–4 balls ka wait karo. Online aane par sequence catch-up dikhao. Exact numbers hamesha [actual run](docs/phase3.md) se lena.

## 1. WebSocket kyun?

“Pehle browser har second score maangta tha. Ab first visit par ek REST request se scorecard milta hai. Phir browser WebSocket connection open karta hai. Jaise hi database mein ball save hoti hai, server uska update bhejta hai. Score change na ho, jaise dot ball par, tab bhi sequence aage badhta hai.”

- HTTP Upgrade se persistent connection banta hai. React mein browser ka built-in WebSocket hai. Express ke HTTP listener par ws package laga hai. Localhost pe ws, HTTPS deployment pe wss.
- [main.js](server/src/main.js) ek hi port par REST aur upgrade jodta hai. [Vite](client/vite.config.js) /api aur /ws dono ko local backend par forward karta hai.
- Match demo dekhne ke liye login nahi chahiye. Fan socket se score edit nahi kar sakta. Admin action Bearer token aur current database role check ke baad hi HTTP se hota hai.

## 2. Ball sahi time par kaise bhejte ho?

[runner.js](server/src/simulator/runner.js) mein advance ka transaction sequence, scorecard aur ball ko saath save karta hai. Transaction fail ho toh incomplete score show nahi hota. Commit confirm hone ke baad publish call hota hai. [hub.js](server/src/websocket/hub.js) matchId ke room mein connected fans ko ek baar serialize kiya hua JSON bhejta hai. Har ball frame mein type ball aur integer seq hai. Direct live update mein current innings ka card bhi hota hai.

“If a transaction retries, sender ko uske andar call karne se duplicate ya rolled-back ball dikh sakti hai. Isliye publication transaction ke baad hoti hai.”

## 3. Network toot gaya toh?

“Maan lo last successfully applied sequence 40 thi. Browser /ws?matchId=demo&since=40 se reconnect karta hai. Server pehle room mein listener register karta hai, phir committed head padhta hai. Maan lo head 44 hai. MongoDB se 41, 42, 43, 44 ascending order mein milti hain.”

Agar replay ke beech 46 pehle aur 45 baad mein milti hai, toh dono queue mein rahengi. Writer ko next 45 chahiye. 45 ke baad hi 46 send hogi. 44 repeat hui toh ignore hogi. Replay khatam hone par sync marker bhejte hain. Marker khud delivery nahi hai. Browser uske number par blindly jump nahi karta.

- **Cursor** last applied number hai. **Head** database mein latest committed number hai. **Fence** replay ke start par read ki gayi upper boundary hai.
- Server ne socket mein frame queue kiya, iska matlab ye nahi ki browser ne apply kar liya. Browser apna cursor use karta hai. Network retry mein data repeat ho sakta hai. UI par same number dobara score nahi badhata.
- Agar last notification miss ho aur next ball abhi na aaye, server 400 ms mein room ka head check karta hai. Har fan ke liye separate database poll nahi hota.
- Over aur sequence alag hain. Wide pe legal ball count nahi badhta, par sequence badhta hai. New match cycle mein runs reset hote hain aur sequence continue karta hai.

## 4. Frontend state kaise safe rakhte ho?

[useMatch](client/src/hooks/useMatch.js) connection, browser events, timers aur cleanup manage karta hai. [live.js](client/src/services/live.js) message validate karta hai. Direct live card aur delivery score match hone chahiye. Gap, missing card ya innings transition par consistent REST snapshot lete hain. Agar recent six enough nahi hain toh /balls?since se baaki records lete hain. Is dauraan later socket frames serial order mein process hote hain.

[matchCache.js](client/src/services/matchCache.js) IndexedDB mein public score aur sequence ek record mein save karta hai. Storage disable ho toh current tab memory use karti hai. Ye full offline PWA nahi hai. Offline state mein purana score timestamp ke saath dikhta hai.

## 5. Heartbeat, backoff aur backpressure

- **Ping/pong** se server check karta hai ki client respond kar raha hai. Browser pong automatically bhejta hai. Silent client ko hata dete hain.
- **Backoff** har failed retry ke baad wait badhata hai. **Jitter** us wait ko thoda random banata hai, taaki saare fans ek saath reconnect na karein. Maximum retry delay 30 seconds hai.
- **Backpressure** ka matlab hai ki ek client data receive karne mein slow hai. Sirf uske replay ko pause karte hain. Buffer bahut bada ho toh 1013 se socket close hota hai. Client apne saved cursor se recover kar sakta hai.
- **Cleanup** mein page leave karte hi listeners aur timers remove hote hain. Server shutdown pe 1001 close message bhejta hai. Abrupt crash pe bhi history MongoDB mein rehti hai.

## 6. Performance ka proof kya hai?

“50 actual sockets ek saath connect hue. Server ne MongoDB commit acknowledgement ke turant baad time record kiya. Client ne JSON parse karne se pehle receipt time liya. Dono same machine ka monotonic clock use karte hain. Latency receipt minus commit hai. p95 ka matlab 95% measured deliveries itne time ya isse kam mein pahunchi. Har ball ki condition check karne ke liye maximum bhi zaroori hai.”

Local WS latency mein internet, TLS, browser painting aur future AI/chat workloads included nahi hain. Network outage ke baad replay timing alag measure hui. First run mein commit gap ki wajah se sample kam tha. Raw records preserve karke complete run repeat kiya. [Evidence](docs/phase3.md) mein failed sample aur final numbers dono dekho.

## 7. Redis aur scaling

Abhi single-node local broadcast hai. Future Redis subscriber isi publish function ko verified committed delivery de sakta hai. Redis message miss hone par durable MongoDB range kaam aayegi. Shared limiter, multiple gateways, TLS aur production load tests us stage mein verify karne honge. 50 clients ka local test 100,000 users ka proof nahi hai.

## Phase 4 interview rehearsal

**Ek prediction ka flow samjhao.** Fan next over ka bucket choose karta hai. Browser innings, over aur bucket bhejta hai. User ka ID token se verify hota hai. Server active cycle aur latest attempt check karke hi pick save karta hai.

**Agar first ball wide hai?** Legal ball count zero rahega, par over start ho chuka hai. Isliye last attempt ka over dekhte hain. Agar click aur delivery ek saath aaye toh dono transactions same Match document par write karte hain. Conflict par transaction fresh data ke saath retry hoti hai. Unique index double click ko bhi rokta hai.

**Points kaise milte hain?** Over ke har attempt ka total add karo, extras bhi. Actual 8 ho toh 6-10 ko 10 aur dono neighbours ko 3. Actual 4 ho aur pick 11+ ho toh zero. Sirf pending records settle hote hain. Adhura over actual runs par settle hota hai. Jo shuru hi nahi hua woh void hai.

**Do baar points kyun nahi milte?** Ball, score aur settlement ek transaction mein commit hote hain. Har pick ke points ek hi row par hain. Leaderboard un rows ka sum hai. Tie mein chhota user ID pehle. Naya match cycle rank reset karta hai, profile ki history bachi rehti hai.

**Socket disconnect ho toh?** Ball ka seq replay ke liye hai. Standings ka alag version hai. Sync milte hi latest standings dobara fetch karte hain. Purana response nayi ranking overwrite nahi karta.

**Demo kaise dikhaun?** Ek tab mein predict karo, doosre mein board kholo. Result aane par points aur profile compare karo. Offline karke reconnect dikhao. Latency commit se receipt tak hai. Simulator ki do commits ke beech ka gap alag measurement hai. Dono results aur local test ki limits honestly batao.

## Phase 4 review corrections

Empty board ka matlab samjho. Local database mein review ke waqt zero picks the. Test fans ka data alag database mein tha. Fan ka pick settle hone ke baad hi rank dikhegi. Naye cycle par Last ranked match se purana result dekh sakte hain. Refresh par browser HttpOnly cookie bhejta hai aur server expiry aur account verify karta hai. Token ki lifetime extend nahi hoti.

## Phase 5 fan chat

Fan ka token verify hone ke baad server pichhle 10 seconds ke attempts count karta hai. Chhatha attempt 429 hai. Message ko JSON data ke roop mein model ko dete hain, instructions alag rakhte hain. Unsafe decision par 422 milta hai. Timeout ya unclear answer par 503 milta hai. Sirf safe message MongoDB mein save hota hai. Commit ke baad room ke fans ko chat event milta hai. Ball seq aur chat number alag hain. Reconnect par last chat number ke baad ki history fetch hoti hai. Mock tests se model ki real accuracy prove nahi hoti.

## December 22 correction

[Live chat verification and simulator timing evidence](docs/corrections.md). Windows dev demo ke liye PowerShell mein ./keep-awake.ps1 dev chala sakte hain. Idle standby mein CPU pause hua tha. Local server/.env ki Gemini settings ko development mein priority milti hai. Production mein host settings priority leti hain.

## Phase 6 local review

**AI slow ho toh score rukega?** Nahi. Ball pehle MongoDB mein commit hoti hai. Worker baad mein batch uthata hai. Commentary event ka apna payload hai, ball cursor change nahi hota.

**Hallucination kaise roki?** Backend legal balls se run rate (runs x 6 / legal balls) aur chase mein remaining runs x 6 / remaining legal balls calculate karta hai. Zero denominator par rate unavailable hai. Gemini verified fact choose karta hai. Agar sentence match nahi karta toh publish nahi karte. Galat relevant fact select hone ka risk abhi hai.

**JWT expire ho toh?** Purana token 401 deta hai. User dobara login karta hai. Over lock aur unique prediction index retry par bhi apply hote hain.

**Free quota khatam ho toh?** Commentary delay hoti hai, factual line ko AI count nahi karte. Ask error dikhata hai aur unmoderated chat publish nahi hoti.

**100,000 fans par kya tootega?** Ek process ka socket fan-out aur reconnect reads bottleneck ban sakte hain. Multiple gateways, Redis fan-out, shared limits, cached snapshots aur dedicated leased workers chahiye. Ek delivery ke liye AI generation sab fans share karte hain. Capacity load test se prove hogi.

## Gemma review

Gemma kyun enable nahi kiya? Model list mein API support tha, lekin aath requests mein usable output nahi mila. Quota capacity ka estimate hai. Actual coverage ke liye committed balls aur verified AI lines compare karni hongi.

## Phase 7 verification

Redis kyun? Do servers ke fans ko same update milta hai. Agar Redis event miss ho jaye, ball sequence MongoDB se recover hota hai. Recap safe kaise hai? Server verified stats se options banata hai. Gemini har group se ek line choose karta hai. Naya number aaya toh reject. Offline score live hai? Nahi, last saved time dikhta hai. Har ball par AI kyun nahi? Daily request budget limited hai, isliye fallback clearly labelled hai. [Evidence and limits](docs/phase7.md)
