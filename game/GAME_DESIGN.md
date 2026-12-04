# ShopPlorm Shift: game design document

A 3D store-employee game that runs in the browser. You work one shift at a time at **PlormMart**, a small supermarket, and keep the whole store running through the same enterprise systems a real retail employee uses: the till (POS), stock and purchasing (WMS), maintenance work orders (CMMS), IT service tickets (ITSM), customer service (CRM), HR and company mail. At closing time your manager hands you a performance review printed like a till receipt.

---

## 1. Pitch and pillars

**Pitch.** "Every system in one store." Ringing up shoppers is only the visible part of retail work. Behind it, freezers fail, receipt printers run out of paper, deliveries arrive short, a cashier gets locked out, and a phishing mail lands in your inbox. ShopPlorm turns those back-office systems into the game.

**Pillars**

1. **Real systems, playable verbs.** Each system models the real-world process (ITIL priority matrix, lockout/tagout, blind goods receipt, returns policy) but boils it down to two to five decisions a player can make in seconds.
2. **One shift, many plates.** Systems interact: a broken network switch takes down card payments; a failed freezer spoils stock, which empties shelves, which loses sales and lowers satisfaction. The fun is triage.
3. **The store is the interface.** Problems appear as floating tags over the 3D store. You walk to the freezer to fix it, carry the case to the shelf, and stand at the till to serve. The PlormOS handheld is the system of record, not a replacement for the floor.
4. **Judged like an employee.** Your score comes from the same KPIs a store manager looks at: satisfaction, checkout accuracy, shelf availability, MTTR, SLA, compliance.

**Tone.** Warm, slightly comic workplace sim. Your manager Dana is fair; Mia on Lane 2 is reliable until her PIN locks; Sam from facilities emails you work orders. No villains, only entropy.

---

## 2. Core loops

| Loop | Length | What happens |
|---|---|---|
| Moment | 5 to 60 s | Walk to a tag, open a station screen, make one to five decisions (scan, key a PLU, pick a repair step, triage a ticket). |
| Shift | 8 game hours (about 9 real minutes at 1× with no screens open) | Clock in, open Lane 1, serve the rushes, absorb events from the director, take your break, clock out. |
| Review | 1 screen | Six category scores, a letter grade, objectives, pay slip, XP. |
| Career | Days 1 to ∞ | XP raises your level, which raises your wage and unlocks a perk. Difficulty ramps with each day. Known-error fixes carry over. |

**Time.** One real second is one store minute at 1×. The shift runs 08:50 (arrive) → 09:00 (doors open) → 17:00 (doors lock) → 17:45 (automatic clock-out). While a station screen or the handheld is open, time runs at **¼ speed**, so reading and deciding never feels like a timer, but the store keeps moving. The player can pause or run at 2×. During the 30-minute break the clock runs at 6×.

---

## 3. The store (3D world)

A single low-poly building, about 32 × 24 m, viewed from a third-person orbit camera that follows the player.

| Zone | Stations and props |
|---|---|
| Sales floor | Gondola aisles (pantry, snacks, drinks, home care), produce, bakery, electronics, frozen aisle (freezers F-01, F-02), dairy cooler C-01, beer and wine (20+), weekly-deals bin. |
| Checkout | Lane 1 (yours: register, conveyor CV-1, POS-1, printer PR-1, card reader CR-1). Lane 2 (Mia, the NPC cashier, with matching equipment). Customer service desk. |
| Backroom | Three pallet racks (case stock), loading dock with the delivery truck, parts cabinet, IT supplies shelf, mop and bucket, air handler HVAC-1, lighting panel LP-1. |
| Office | Time clock, back office PC (PC-1), network rack (switch SW-1), manager Dana. |
| Break room | Table, lockers, staff coffee machine CM-1. |

**People.** Shoppers are procedurally generated (name, age, date of birth, ID expiry, basket, payment method, patience, mood). They browse shelf slots, pick items (or miss them if the shelf is empty), choose the shorter lane, queue, pay and leave, or give up and walk out when patience runs out. Mia staffs Lane 2 and takes her own lunch from Day 2. Dana stands in the office.

**Floating tags** (pins) mark anything that needs the player: queue length at Lane 1, a stalled Lane 2, breakdowns and due PMs, IT incidents, the truck at the dock, a waiting customer at the desk, spills, empty shelves, and where to take the case you are carrying. Off-screen tags clamp to the screen edge. Clicking a tag walks you there.

---

## 4. Systems

### 4.1 POS: the Lane 1 register

You serve shoppers who choose Lane 1. A sale has stages:

1. **Scan.** Click items on the belt (or press Space). Barcoded items ring up directly.
2. **Produce (PLU).** Produce has no barcode. Key its four-digit code from the PLU card on the register (bananas 4011, red apples 4016, tomatoes 4664, avocados 4046). A wrong but valid code rings up the wrong item and price (a PLU error).
3. **Age check.** Beer and wine need an ID check: sell only if the shopper is **20 or older and the ID has not expired**. The ID card shows the date of birth and expiry; the game date is printed beside it. Selling to a minor is a serious compliance failure; refusing a legal adult is also penalised.
4. **Coupon.** Some shoppers hand over a coupon once everything is scanned. Accept only if the item is in the sale and the coupon is still valid.
5. **Payment.** Card or phone: charge, then handle *approved*, *declined*, *timeout* (network trouble) or *offline* (switch down), or ask for cash instead. Cash: the shopper hands over a note; you count change from a drawer of $20, $10, $5 and $1 notes and 25¢, 10¢, 5¢ and 1¢ coins. Over- or short-changing records a **drawer variance**.
6. **Receipt.** If PR-1 is out of paper, sales complete without receipts and the ITSM ticket grows more urgent.

The register shows Lane 1's equipment status and any PM due, with one-click access to the matching work order or IT ticket.

**Lane 2** is simulated: Mia serves at a steady rate unless her equipment fails or she is locked out of POS-2, at which point her queue stalls and shoppers drift to Lane 1 or leave.

### 4.2 WMS: shelves and stock

- Every product (32 SKUs) has a shelf capacity, a case size, shelf stock, **recorded** backroom stock and **actual** backroom stock.
- Restocking: pick a case at a backroom rack, carry it (shown in the HUD) to the product's shelf slot, and restock. Overflow goes back to the rack.
- Empty shelves lose sales (the shopper skips the item) and lower satisfaction. **On-shelf availability** (OSA) is sampled all day.
- Records can drift from reality: posting a delivery without counting it records phantom stock (the system thinks there are cases that are not there).
- Spoilage: if a freezer or cooler fails, its products spoil after the cabinet warms.

### 4.3 Purchasing

- A daily budget of $400 + $60 × day (Day 1: $460, capped at $760 from Day 6). Two suppliers:
  - **Plorm Distribution**: scheduled trucks at 10:30 and 14:30, order cutoff 30 minutes before, 55% cost markup on the item price.
  - **QuickShip Express**: courier in about 60 minutes, 85% markup.
- HQ raises automatic replenishment POs that arrive on the trucks.
- **Goods receipt** at the dock is a blind count: count each line, then post. Deliveries are sometimes short; counting catches it, skipping the count creates phantom stock.

### 4.4 CMMS: maintenance

- **Assets**: two freezers, a dairy cooler, the air handler, the entrance door, two conveyors, the lighting panel and the staff coffee machine.
- **Corrective work orders** open when something breaks, with priority by asset type (refrigeration Emergency; HVAC, doors and lighting High; conveyors Medium; coffee Low). Breakdowns have consequences: freezers and the cooler warm up and spoil stock, a failed air handler makes the store hot and stuffy, a stuck entrance door keeps shoppers waiting outside, a stopped conveyor slows its lane, and failed lighting dims the store.
- **Preventive maintenance** (PM) work orders come due during the day. Doing a PM on time can prevent a breakdown.
- **Repair procedure**: pick the steps in order from a shuffled list that includes unsafe distractors ("hit the panel", "bypass with a jumper wire"). Lockout/tagout, barriers or unplugging must come first; the last step is always a functional test. Skipping LOTO is a **safety violation**. Steps take a few seconds each, with a progress bar.
- **Parts**: some repairs need a part from the parts cabinet (relay, gasket, fan motor, filter, blower belt, fuse, LED driver, descaler). Missing parts can be ordered.
- KPIs: breakdowns fixed, **MTTR**, PMs on time, safety violations, step mistakes.

### 4.5 ITSM: IT service management

- **CMDB** of configuration items: POS terminals, receipt printers and card readers for both lanes, the core switch SW-1, the sales-floor Wi-Fi AP-1 and the back office PC-1. Each CI's failure has an in-game effect (no card payments, no receipts, handheld offline, lane stalled).
- **Incidents** arrive as tickets. First **triage**: choose impact (High: whole store; Medium: one lane or team; Low: one person) and urgency (High: losing sales or unsafe; Medium: degraded with a workaround; Low: can wait). The ITIL matrix gives the priority P1 to P4, with SLAs of **40, 75, 150 and 300 game minutes**. Triage accuracy is scored.
- **Fixing**: read what you see (status lights, symptoms), check the knowledge base article, pick a fix action. The right fix may need a supply (paper roll, patch cable, spare card reader). Wrong fixes waste time; first-time fixes score better. Some faults need a vendor escalation.
- **Service requests**: password resets. Verify identity against the staff directory before resetting; resetting the wrong person (a social-engineering attempt) is a security failure.
- **Security**: phishing mails arrive from look-alike domains. Report them; clicking the link raises a security incident.
- **Problem management**: when the same CI type fails repeatedly, raise a problem, pick the root cause, and record a **known error**. Known errors persist in your career and stop that failure from recurring.

### 4.6 CRM: the service desk

Customers wait at the desk with a return or a price dispute. Read the facts (item, days since purchase, receipt, packaging, condition) and decide **refund, store credit or decline** using the seven-rule policy card (alcohol never returned; over 30 days no return; chilled food only if spoiled at purchase within 2 days with receipt; opened electronics only if defective; no receipt: unopened gets store credit, opened is declined; everything else with receipt is refunded; price disputes honour the shelf tag). The result shows which rule applied. A customer feedback feed in PlormOS shows how shoppers feel and why.

### 4.7 HR

- **Time clock**: clock in by 09:00 (lateness is recorded in minutes). Clocking out before 17:00 counts as leaving early.
- **Break**: one 30-minute break, which counts only if taken between 11:00 and 15:00. Lane 1 closes while you are away.
- **Energy** drains while you work (faster when carrying a case) and refills during the break; coffee gives +25. Below 25% energy you walk 22% slower.
- **Training**: short quiz courses (lockout/tagout, ITIL priority, age-restricted sales, returns policy) award XP and a certificate.
- **People** directory and wage by level.

### 4.8 Mail

The company inbox carries the welcome mail, the day's objectives, tutorial mails from colleagues on Day 1 (Sam for maintenance, the IT service desk, Dana), memos, and phishing attempts. Reporting phishing is scored.

### 4.9 Performance and review

Six weighted categories, each 0 to 100:

| Category | Weight | Main inputs |
|---|---|---|
| Customer satisfaction | 25% | Shopper mood: wait times, empty shelves, store comfort, service outcomes. |
| Checkout (POS) | 15% | Average wait, PLU errors, coupon errors, drawer variance, sales without receipt. |
| Shelves and stock (WMS) | 15% | On-shelf availability, spoilage, phantom stock. |
| Maintenance (CMMS) | 15% | Open breakdowns, MTTR, PMs on time, safety violations, step mistakes, prevented failures. |
| IT service (ITSM) | 15% | SLA rate, triage accuracy, first-time fix, phishing reports and clicks, wrong resets, problems solved. |
| Compliance and HR | 15% | Age checks, returns by policy, lateness, break taken, leaving early, slips on spills. |

Grades: **S** ≥ 93, **A** ≥ 85, **B** ≥ 72, **C** ≥ 58, otherwise **D**. Each day also sets three objectives (always Lane 1 sales, plus two from: satisfaction, shelf availability, SLA, PM on time, checkout wait, deliveries received, MTTR, zero safety violations). PlormOS → Performance shows the live, projected scorecard all day.

Pay = hours worked × level wage + a performance bonus. XP = 5 × the total score + 50 for each objective met.

---

## 5. The director (event scheduling)

Each day is planned up front from a seed (`planDay`): shopper arrivals as a Poisson process shaped by a rush curve, plus breakdowns, IT incidents, returns, spills, phishing and service requests at random times inside sensible windows.

**Rush curve** (arrival multiplier): 0.8 before 11:30, **1.45 from 11:30 to 13:30 (lunch)**, 0.9 until 15:30, **1.25 after-work rush** to close.

**Difficulty by day** (quick shifts use Day 3):

| Parameter | Formula | Day 1 | Day 3 | Day 6+ |
|---|---|---|---|---|
| Shoppers per hour (base) | min(7, 3.4 + 0.55·d) | 3.95 | 5.05 | 6.7 to 7 |
| Breakdowns | min(4, 1 + ⌈d/2⌉) | 2 | 3 | 4 |
| IT incidents | min(5, 1 + ⌈0.8·d⌉) | 2 | 4 | 5 |
| Returns at the desk | min(4, 1 + ⌈d/2⌉) | 2 | 3 | 4 |
| Spills | min(3, ⌈d/2⌉) | 1 | 2 | 3 |
| Phishing mails | 0 / 1 / 2 | 0 | 1 | 2 (Day 5+) |
| PMs due | 2, or 3 from Day 4 | 2 | 2 | 3 |
| Password resets | from Day 2 | 0 | 1 | 1 |
| Repeat failures (problem mgmt) | from Day 3 | no | yes | yes |
| Mia takes lunch | from Day 2 | no | yes | yes |

Day 1 replaces the random schedule with the scripted onboarding events below.

---

## 6. Onboarding: Day 1

A guided shift that introduces one system at a time. The guide card in the HUD shows the current step with a **Show me** button that walks you there (or opens the right PlormOS app).

| # | From | Step | System |
|---|---|---|---|
| 1 | 08:50 | Clock in at the time clock. | HR |
| 2 | 08:50 | Open PlormOS and read Dana's welcome mail. | Mail |
| 3 | 08:50 | Open Lane 1. | POS |
| 4 | 09:00 | Serve 2 customers (shoppers lean towards Lane 1 during this step). | POS |
| 5 | 10:00 | Whole Milk is nearly out: pick a case and fill the dairy cooler. | WMS |
| 6 | 10:31 | Truck at the dock: count each line, post the goods receipt (one line is short). | Purchasing |
| 7 | 11:15 | Freezer F-01 alarm: take a relay, repair with LOTO first. | CMMS |
| 8 | 12:31 | Lane 1 receipt printer ticket: paper roll, triage, fix. | ITSM |
| 9 | 13:30 | Cola is out in the backroom: raise a PO. | Purchasing |
| 10 | 14:16 | A customer waits at the service desk. | CRM |
| 11 | 15:01 | Mia is locked out of POS-2: verify identity, reset. | ITSM |
| 12 | 17:00 | Clock out for your review. | HR |

On Day 1 preventive maintenance is not scored, since it has not been taught yet.

---

## 7. Progression

| Level | XP | Wage | Perk |
|---|---|---|---|
| Trainee | 0 | $14.00/h | Learn the ropes. |
| Store Associate | 500 | $15.50/h | Comfy shoes: walk 12% faster. |
| Senior Associate | 1,200 | $17.00/h | Remote fixes: restart a POS or roll back the PC from PlormOS. |
| Shift Supervisor | 2,200 | $19.00/h | Auto-reorder: low stock raises standard POs by itself. |
| Assistant Manager | 3,500 | $22.00/h | Pro toolkit: repair steps 30% faster. |
| Store Manager | 5,000 | $26.00/h | Leo restocks the emptiest shelf every hour. |

The career (day, XP, history, certificates, known errors, total pay, settings) is saved in the browser's local storage. **Quick shift** drops you into a Day 3 difficulty shift that does not touch the career.

---

## 8. Interface

**HUD.** Top left: the shift clock as a yellow price tag (time, day and level, clock-in status, pause / play / 2× buttons, a "¼ speed" or "Paused" badge). Below it, the guide card. Top right: Sales, CSAT and Energy chips; the PlormOS button with an unread badge; sound and menu buttons. Bottom centre: the context prompt ("E Serve the customer"), which is also clickable. Bottom left: what you carry and your tool belt. Toasts stack on the right and can be clicked to go to their source.

**PlormOS** is a rugged handheld docked to the right edge (a bottom sheet on phones) with nine apps: Home (shift overview, objectives, needs-attention list, alerts), Mail, Inventory, Purchasing, Maintenance (work orders, PM schedule, assets), IT service (queue, knowledge base, CMDB, problems), Customers (cases, policy, feedback), People (career ladder, training, directory) and Performance (live scorecard). The handheld depends on the store Wi-Fi; at the office PC it uses the wired network.

**Station screens** (modal dialogs) for the register, racks, dock, parts cabinet, IT supplies, work orders, IT tickets, the service desk, Lane 2 equipment, break and clock-out confirmations, training quizzes, problem RCA, pause menu and help. Live screens patch their content in place several times a second so buttons stay put under the pointer and keyboard focus survives.

**Review.** A thermal till receipt with zigzag edges that prints in, with a rubber grade stamp, category bars, the manager's remark, the weakest area to work on, objectives, a shift log, the pay slip, XP and a barcode.

**Controls**

| Action | Keyboard and mouse | Touch |
|---|---|---|
| Walk | WASD or arrow keys, or click the floor | Joystick bottom left, or tap the floor |
| Use | E or Space, or click the object or the prompt | Use button |
| PlormOS | Tab | PlormOS button |
| Camera | Q and R to turn, right-drag to orbit, wheel to zoom | Drag to turn, pinch to zoom |
| Time | P pause, F toggles 2× | Clock tag buttons |
| Close or pause | Esc | ✕ buttons |

**Accessibility.** All text is at least 13 px; main buttons are 44 px tall and compact controls at least 30 px; visible focus rings; keyboard focus moves into the handheld when it opens; screens keep focus while they refresh; motion and the title camera orbit stop under `prefers-reduced-motion`; time slows while reading.

---

## 9. Art and audio direction

- **Look:** clean low-poly geometry with soft shadows, a bright tiled floor, and colour coding by department. Characters are blocky capsules in uniforms (tomato vests for staff).
- **Palette:** tomato `#ff4b2b` (brand, primary actions), price-tag yellow `#ffd60a` (time, keys, highlights), ink `#17171c`, shop-floor metal `#e9e6e0`, green `#3ddc84` for good, red `#ff2d2d` for critical, amber `#ffb020` for warnings.
- **Type:** Archivo (headlines in a condensed width, UI text), IBM Plex Mono for numbers, codes, IDs and the receipt.
- **Metaphors:** price tag (clock), rugged handheld (PlormOS), thermal receipt and rubber stamp (review), PLU card and ID card (register).
- **Audio:** procedural WebAudio effects, no files: scanner beep, click, error buzz, cash drawer, mail chime, alarm, success, thud, footsteps, door, coins and the review stamp. Sound starts on the first click and can be muted.

---

## 10. Technical design

- **Runtime:** static HTML, CSS and ES modules, no build step. three.js r186 is vendored in `vendor/`; a copy hosted without `vendor/` publishes `js/three.cdn.js` as `js/three.js`, which loads the same release from jsDelivr.
- **State:** a single shift state `G` (time, inventory, lanes, tickets, work orders, KPIs…), runtime-only references `R` (customers, modal and handheld flags), and the persistent `CAREER` saved to `localStorage` under `shopplorm-shift-v1`.
- **Simulation:** `main.js` advances game time each frame and runs every system's per-minute tick in order (director, inventory, procurement, CMMS, ITSM, HR); continuous things (walking, queues, patience, timed actions) update per frame with world time.
- **Event bus** (`core/bus.js`): `toast`, `sfx`, `changed`, `goto`, `locate`, `spawn:*`, `shift:end` and others decouple systems from the UI.
- **UI:** tagged-template HTML with automatic escaping, event delegation (`data-act`), and an in-place DOM morph for live screens.

```
game/
  index.html            shell, loading screen, fonts
  css/game.css          all UI styles
  js/main.js            boot, shift lifecycle, frame loop
  js/three.js           single import point for three.js (three.cdn.js: the same from jsDelivr)
  js/core/              state, event bus, audio, seeded RNG, helpers
  js/data/              catalog (products, assets, CIs, staff, policy, levels, courses), store layout
  js/systems/           pos, inventory, procurement, cmms, itsm, crm, hr, mail, shopper, director, guide, review
  js/world/             scene, store builder, models, nav grid + A*, player, customers, staff, floating tags
  js/ui/                HUD, PlormOS, station screens, interaction registry, input, title, review receipt
  vendor/               three.js (MIT)
```

**Tuning knobs** live in `core/state.js` (`CFG`: day times, walking speeds, reach), `data/catalog.js` (prices, SLAs, priority matrix, policy, levels, courses), `systems/director.js` (difficulty table and rush curve) and `systems/review.js` (category formulas, objectives, grade thresholds).

**Debug hook:** add `?debug` to the URL to expose `window.ShopPlorm` (state, `startShift`, `endShift`, and `useAt(key)` to use any station without walking).

---

## 11. Roadmap

1. **More stores and formats:** a convenience store night shift, a warehouse club with forklifts and pallet putaway.
2. **Self-checkout** with its own incident types (weight mismatch, age-restricted item alerts, an attendant role).
3. **Scheduling and labour:** build tomorrow's rota within an hours budget; call-outs and overtime.
4. **Cycle counts** and stock-adjustment approvals to clean up phantom inventory.
5. **Change management** in ITSM: plan a POS software update with a rollback plan, outside trading hours.
6. **Vendor management:** supplier scorecards, late trucks, substitutions.
7. **Co-op shifts:** two players split the floor and the back office.
8. **Localisation** of the policy, ID rules and currency per country.
