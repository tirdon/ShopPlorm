# ShopPlorm Shift: game design document (v2)

A 3D store-employee game that runs in the browser. You work one shift at a time at **PlormMart**, a small supermarket, and keep the whole business running through the same systems a real retail employee touches: the till (POS), stock (WMS), purchasing, maintenance (CMMS), IT service (ITSM), customer service (CRM), HR and mail on the shop floor. **Version 2** opens the back office: a double-entry **ledger** that every system posts to, **finance** (payments, bank, cash, budgets, price protection), a full **procure-to-pay** purchasing cycle, live **commodity markets** that set what suppliers charge, and **PlormEx**, a stock exchange where PlormMart itself is listed and your own wages can be invested.

Version 2 also moves the code to **Bun and TypeScript**, renders the store with **WebGPU** (WebGL 2 as fallback) and runs the market, risk and demand simulations as **WebGPU compute shaders** (CPU as fallback).

| | |
|---|---|
| Genre | Workplace simulation, management, light action |
| Platform | Desktop and mobile browsers |
| Session | One shift: about 8 to 15 real minutes |
| Player | One store employee who is cross-trained from the tills to the back office |
| Engine | three.js r187 (WebGPURenderer), WGSL compute, Bun |

---

## 0. Build status

This document is the design. The table says what the build contains today.

| Area | Status |
|---|---|
| v1 store game: POS, WMS, Purchasing, CMMS, ITSM, CRM, HR, Mail, review, Day 1 onboarding | Built and tested |
| Bun + TypeScript toolchain (dev server, bundler, `bun test`, type-check) | Built |
| Whole codebase in strict TypeScript (the v1 modules converted from JavaScript, behaviour unchanged) | Built: `bun run typecheck` passes, and the unit tests and full-shift play-throughs pass |
| WebGPU rendering through three.js WebGPURenderer, with an automatic WebGL 2 fallback | Built. WebGPU drawing is untested (the test machine has no GPU that can present a canvas); the WebGL 2 path is tested |
| GPU compute engine (three WGSL kernels) with CPU fallback | Built and tested: unit tests check the CPU engine; in the browser the kernels ran on a software WebGPU adapter and matched the CPU (`gpu-check.html`), and the game recognises that adapter as a software GPU whether compute has its own device or shares the renderer's |
| Accounting: ledger, AP and three-way match, blind cash-up, bank reconciliation, day close | Built and tested |
| Finance: payment run, cash forecast, budget vs actual, price caps | Built and tested |
| Purchase v2: supplier quotes from market prices, approval limits, invoices | Built and tested |
| Markets: commodity indices, PlormEx stock exchange, personal wallet, ESPP, value at risk, insider-trading rule | Built and tested |
| Day 2 back-office onboarding, v2 review categories, ticker board and cash-office safe in 3D | Built and tested |
| Sound for the ticker board, the safe and the close stamp | Built, not checked by ear |
| Interface upgrade: one design system on every screen (HUD, world tags, PlormOS, station screens, cash-up, review) for desktop, phone landscape and phone portrait | Built and checked in a headless browser at 1440×900, 844×390 and 390×844 |
| People upgrade: shoppers dressed by age, staff in work clothes (Leo in the backroom, Omar on Day 2), poses, baskets that fill, icon badges over heads, name labels | Built and checked in a headless browser, close up, at play zoom and through a whole quick shift to the review. A person costs 12 to 17 draw calls with shadows (22 to 26 before), with more detail |

"Tested" means unit tests (`bun test`: 54 tests covering the ledger, matching, the cash-up, bank items, the close, the wallet and its pricing, the compute engines, and the look generator) and scripted play-throughs of full shifts in a headless browser.

---

## 1. Pitch and pillars

**Pitch.** "Every system in one store." Ringing up shoppers is only the visible part of retail. Behind it, freezers fail, printers run out of paper, deliveries arrive short, suppliers invoice the wrong price, coffee futures spike, and someone in "accounts" asks you to update a supplier's bank details. ShopPlorm turns those systems into the game.

**Pillars**

1. **Real systems, playable verbs.** Each system models the real process (ITIL priority matrix, lockout/tagout, blind goods receipt, three-way match, bank reconciliation, delegation of authority, insider-trading rules) but boils it down to two to five decisions a player can make in seconds.
2. **One shift, many plates.** Systems interact. A blind goods receipt creates phantom stock *and* an invoice mismatch. A coffee price spike raises supplier quotes, squeezes margin and moves two listed stocks. A blue-screened office PC blocks the back office until IT fixes it.
3. **The store is the interface.** Problems appear as floating tags over the 3D store. You walk to the freezer to fix it, carry the case to the shelf, take the cash bag to the safe, and sit at the office PC to run the payment run. PlormOS is the system of record, not a replacement for the floor.
4. **Judged like an employee.** Your score comes from the KPIs a store manager and a finance controller look at: satisfaction, checkout accuracy, shelf availability, MTTR, SLA, compliance, matching accuracy, a clean close, discounts captured, cash kept above the buffer.
5. **Money is always real.** Every sale, delivery, repair, refund, wage and fee becomes a balanced journal entry. The P&L at closing is the sum of what you actually did.

**Tone.** Warm, slightly comic workplace sim. Dana (store manager) is fair; Mia on Lane 2 is reliable until her PIN locks; Sam from facilities emails you work orders; **Omar Haddad from Finance** teaches the back office and hates suspense accounts. No villains, only entropy and the occasional fraudster.

---

## 2. Core loops

| Loop | Length | What happens |
|---|---|---|
| Moment | 5 to 60 s | Walk to a tag, open a screen, make one to five decisions (scan, key a PLU, pick a repair step, triage a ticket, match an invoice, approve a quote). |
| Shift | 08:50 to 17:00 game time | Clock in, open Lane 1, serve the rushes, absorb events, buy stock when the market is kind, take your break, cash up, close the books, clock out. |
| Review | 1 screen | Eight category scores, a letter grade, objectives, the day's P&L, pay slip, XP. |
| Career | Days 1 to ∞ | XP raises your level: wage, perk and **approval limit**. Net pay lands in your wallet; ESPP buys PlormMart shares; markets carry over from day to day. |

**Time.** One real second is one store minute at 1×. While a station screen or the handheld is open, time runs at **¼ speed**. The player can pause or run at 2×. During the 30-minute break the clock runs at 6×. Markets trade from 09:00 to 17:00 game time and tick once per game minute.

**Closing.** The last shoppers come in at 16:40 and the doors lock at 17:00. At 17:20 Dana walks out anyone still inside (a register that went down can strand a queue): their baskets go back to the backroom and count as lost sales, so the cash-up and the close can always happen. If you have not clocked out by 17:45, Dana clocks you out.

---

## 3. The store (3D world)

A single low-poly building, about 32 × 24 m, viewed from a third-person orbit camera that follows the player.

| Zone | Stations and props |
|---|---|
| Sales floor | Gondola aisles (pantry, snacks, drinks, home care), produce, bakery, electronics, frozen aisle (freezers F-01, F-02), dairy cooler C-01, beer and wine (20+), weekly-deals bin. |
| Checkout | Lane 1 (yours: register, conveyor CV-1, POS-1, printer PR-1, card reader CR-1), Lane 2 (Mia), customer service desk. |
| Backroom | Three pallet racks, loading dock with the delivery truck, parts cabinet, IT supplies, mop and bucket, air handler HVAC-1, lighting panel LP-1. |
| Office | Time clock, **back-office PC** (PC-1, the finance workstation), network rack (SW-1), **cash-office safe** (new: its light blinks amber while a deposit bag is waiting), Dana. |
| Break room | Table, lockers, staff coffee machine CM-1, **PlormEx ticker board** (new): an LED wall above the lockers with the PLX-8 index, the eight listed stocks and the five commodity indices, redrawn every game minute. Using it opens Markets. |

**People.** Shoppers are procedurally generated (name, age, date of birth, ID expiry, basket, payment method, patience, mood). How they look follows their age: teens in tees and hoodies, often with a backpack; adults in shirts, jackets, dresses and skirts, some with a tote, a cap or a beard; seniors going grey, more often in glasses or a sun hat, some walking with a slight stoop. Looks come from a small generator of their own, seeded by the shopper, so dressing people never changes the day's dice.

Inside the store a shopper carries a red PlormMart basket that fills with what they pick, in the products' colours. Shoppers reach for the shelf as they take an item, put the basket down and fold their arms when their patience runs low, and leave with a paper PlormMart bag once they have paid. A shopper whose sale stalls at the till (a frozen terminal, a locked-out cashier, Mia gone to lunch) is waiting again: their patience drains as fast as in a stalled queue.

Staff wear their jobs. Mia (Lane 2) wears the uniform you wear: white shirt, tomato vest, name badge. She scans at her till while she serves. Dana (office) wears a navy jacket and a lanyard and reads her tablet until you come over. **Leo Park** (backroom, hi-vis vest) carries cases from the dock to the racks and now and then takes flattened boxes to the baler. **Omar Haddad** (Finance, shirt and tie) waits by the office PC on career Day 2. Walk up to a coworker and a label shows their name and job, and they look up at you. While PlormOS is open on the handheld, you hold the handheld up and read it, even as you walk. You carry a case in both arms and the mop in one hand with its head on the floor; it sweeps while you mop up. Coworkers keep to store time: they stand still while the game is paused and hurry while you are on your break.

**Floating tags** mark anything that needs the player, including (new) supplier invoices waiting in the AP inbox, the cash-up after closing, and the day close.

---

## 4. Store systems (v1, unchanged unless noted)

### 4.1 POS: the Lane 1 register

1. **Scan.** Click items on the belt (or press Space). Barcoded items ring up directly.
2. **Produce (PLU).** Key the four-digit code from the PLU card (bananas 4011, red apples 4016, tomatoes 4664, avocados 4046). A wrong but valid code rings up the wrong item and price.
3. **Age check.** Beer and wine: sell only if the shopper is **20 or older and the ID has not expired**.
4. **Coupon.** Accept only if the item is in the sale and the coupon is valid.
5. **Payment.** Card or phone: *approved*, *declined*, *timeout*, *offline*, or ask for cash. Cash: count change from the drawer. Over- or short-changing records a **drawer variance**.
6. **Receipt.** If PR-1 is out of paper, sales complete without receipts.

**v2:** every completed sale posts a journal entry: tender (till cash or card clearing), sales, coupon discount, sales tax, and cost of goods sold at the item's moving-average cost (section 5.2). Lane 2 posts the same way.

### 4.2 WMS: shelves and stock

Every product (32 SKUs) has a shelf capacity, case size, shelf stock, **recorded** and **actual** backroom stock. Empty shelves lose sales. Posting a delivery without counting records phantom stock. Failed freezers spoil stock.

**v2:** each SKU also carries a **moving-average unit cost** that changes with every receipt. Spoilage and phantom-stock corrections post to *Shrink and spoilage*. The Inventory app shows stock value and a **demand forecast to closing** (P50 and P90 from the GPU Monte Carlo, section 7.3) with an estimated sell-out time.

### 4.3 CMMS, 4.4 ITSM, 4.5 CRM, 4.6 HR, 4.7 Mail

As in v1: corrective and preventive work orders with lockout/tagout procedures and parts; ITIL incidents with impact × urgency triage and SLAs of 40, 75, 150 and 300 game minutes, known-error problem management, password resets with identity checks and phishing; the seven-rule returns policy at the service desk; time clock, break window 11:00 to 15:00, energy, training quizzes; company mail.

**v2 additions**

- Parts, IT supplies and vendor call-outs post to *Repairs and maintenance* or *IT and communications* against accounts payable.
- Refunds at the service desk post to *Returns and allowances*; store credit creates a *Store credit liability*.
- Payroll posts at clock-out: every staff member's hours × rate to *Wages* against *Accrued wages*.
- Posting in Ledger and Finance needs the back-office PC **and** the office network. A blue-screened PC or a network outage blocks posting until IT fixes it; the screen says which. The handheld shows both apps read-only.
- New training courses: *Three-way match*, *Spotting payment fraud*, *Insider trading and you*.
- New mail kinds: supplier invoices, remittance advice, bank notices, market news, and **business email compromise**: a look-alike supplier domain asking to change bank details.

---

## 5. Accounting (the ledger)

### 5.1 Chart of accounts

All amounts are kept in integer cents so the books always balance to the cent.

| No. | Account | Type |
|---|---|---|
| 1000 | Till cash | Asset |
| 1010 | Bank, operating | Asset |
| 1020 | Card receipts clearing | Asset |
| 1030 | Cash in safe, deposits in transit | Asset |
| 1200 | Inventory | Asset |
| 1300 | Price protection (prepaid caps) | Asset |
| 2000 | Accounts payable | Liability |
| 2010 | Goods received, not invoiced (GR/IR) | Liability |
| 2100 | Sales tax payable | Liability |
| 2200 | Accrued wages | Liability |
| 2300 | Store credit liability | Liability |
| 2900 | Suspense | Liability |
| 3000 | Head-office equity | Equity |
| 3100 | Retained earnings | Equity |
| 4000 | Sales | Revenue |
| 4100 | Returns and allowances | Contra-revenue |
| 4200 | Coupon discounts | Contra-revenue |
| 5000 | Cost of goods sold | Expense |
| 5100 | Shrink and spoilage | Expense |
| 5200 | Purchase price variance | Expense |
| 5300 | Freight in | Expense |
| 6000 | Wages | Expense |
| 6100 | Repairs and maintenance | Expense |
| 6200 | IT and communications | Expense |
| 6300 | Card fees | Expense |
| 6400 | Cash over and short | Expense |
| 6500 | Bank charges | Expense |
| 6600 | Utilities | Expense |
| 6900 | Fraud losses | Expense |
| 7000 | Supplier discounts taken | Other income |
| 7100 | Price protection gains and costs | Other income |
| 7200 | Late payment fees | Expense |

### 5.2 Automatic postings

Every business event posts a balanced entry. The player never types debits and credits; they make the decisions that create them, and they fix the exceptions.

| Event | Debit | Credit |
|---|---|---|
| Opening balances (start of shift) | Till cash (float $150), bank, deposits in transit, inventory at cost | Accounts payable (invoices carried in), sales tax payable, head-office equity |
| Sale, cash | Till cash (total) | Sales (net), sales tax payable |
| Sale, card or phone | Card receipts clearing (total) | Sales, sales tax payable |
| Coupon | Coupon discounts | (reduces the tender) |
| Cost of the sale | Cost of goods sold | Inventory (units × moving-average cost) |
| Goods receipt at the dock | Inventory (recorded units × PO cost) | GR/IR |
| Supplier invoice, matched | GR/IR (received × PO cost), purchase price variance (±) | Accounts payable (invoice total) |
| Courier and spot-van freight | Freight in | Accounts payable |
| Payment run | Accounts payable | Bank, supplier discounts taken |
| Late payment | Late payment fees | Accounts payable |
| Card settlement (12:00 and 16:00) | Bank (net), card fees (1.8%) | Card receipts clearing |
| Cash-up | Cash in safe (the count less the $150 float), cash over and short (±) | Till cash (expected cash less the float) |
| Yesterday's deposit clears (about 10:00) | Bank | Deposits in transit |
| Refund at the desk | Returns and allowances | Till cash, or store credit liability |
| Resaleable return | Inventory | Cost of goods sold |
| Spoilage, phantom-stock correction | Shrink and spoilage | Inventory |
| Parts, supplies, vendor call-outs | Repairs and maintenance, IT and communications | Accounts payable |
| Payroll at clock-out | Wages | Accrued wages |
| Utilities accrual at close | Utilities (kWh × power price) | Accounts payable |
| Price cap bought, settled | Price protection; at expiry its cost and payout to price protection gains and costs | Bank |
| Unknown bank debit, flagged | Suspense | Bank |
| Fraudulent payment that went out | Fraud losses | Bank |

**Inventory valuation** is perpetual at moving-average cost. At close, the ledger is reconciled to the WMS book stock; the difference (abandoned baskets, wrong PLUs, phantom stock) posts to *Shrink and spoilage*.

### 5.3 Accounts payable and the three-way match

Suppliers invoice 20 to 60 game minutes after a receipt; a few invoices from earlier days are already open at the start of the shift. Each invoice is compared against its **purchase order** (price, quantity) and **goods receipt** (quantity recorded at the dock). The AP inbox shows the three documents side by side with the differences highlighted, and the player chooses one action:

| Situation | Correct action | What it posts |
|---|---|---|
| All three agree, or price within ±2% | **Approve** | Invoice against GR/IR, variance to PPV |
| Invoice quantity below the receipt (the dock posted blind and the delivery was short) | **Correct the receipt** | Reverses the phantom cases: GR/IR against inventory; the WMS backroom record drops too |
| Invoice quantity above the receipt (supplier bills for cases that never came) | **Short-pay** | Approves only the received quantity and raises a debit note |
| Contract supplier (Plorm Distribution) price more than 2% over the PO | **Dispute** | Holds the invoice; a credit note may arrive later |
| Spot supplier (Harbor Wholesale) price over 2% but no more than the commodity move since the PO | **Approve** | Posts the variance to PPV |
| Same supplier, same amount, same or suffixed invoice number | **Reject duplicate** | Nothing |
| Bank details changed by mail from a look-alike domain | **Report fraud** | Nothing; the real supplier confirms by phone. Approving it sends the next payment to the fraudster (fraud loss) |

The inbox lists each invoice with its worst flag in words (*Bank details changed*, *Same as an earlier invoice*, *Quantity differs*, *Price differs from the PO*, *Lines agree*). Deciding is two steps: pick an action, read the line under the choices that says exactly what it will post (for example *Short-pay approves $51.72 for what arrived and asks Plorm Distribution for a $11.76 credit note*), then press **Post decision**. Nothing posts on the pick alone.

Every invoice has one correct action; matching accuracy feeds the Accounting score. Approved invoices join the payment run.

### 5.4 Cash-up

After 17:00, once the last shopper has left (a sale after the count would put it out), use the Lane 1 register to open the **cash-up counter**. It is a **blind count**:

1. The drawer is laid out as one pile per denomination, $20 notes down to 1¢ coins, in bundles of ten plus loose pieces. The expected total is hidden.
2. The player types the number of pieces in each pile, or uses the − / + steppers. The counter adds up the count as they go and shows *N of M piles counted*. **Post the count** unlocks when every pile has a number and the total covers the float; until then it stays visibly off and the reason sits beside it (*Count every pile to post: 2 left*, *Less than the $150 float: count again*).
3. Posting reveals the expected cash (the $150 float + cash sales − refunds) and the difference. Anything over or short goes to *Cash over and short* (6400).
4. The $150 float stays in the drawer for tomorrow. The rest goes into a **deposit bag**, which the player carries to the **safe** in the office. The result panel ends with the next step and a **Take me to the safe** button; the guide and a tag point the way too.

Two kinds of difference are scored apart. A **miscount** (the player's count differs from what is really in the drawer) costs Accounting score. A **real difference** (wrong change given during the day) shows up correctly in 6400 and is already scored under Checkout. If the player clocks out without cashing up or closing, Omar does it for them, and each costs Accounting score.

### 5.5 Bank reconciliation

The bank statement fills during the day: yesterday's deposit, card settlements, supplier payments, a monthly service charge, and now and then an **unknown direct debit**. The player matches statement lines to ledger lines, posts the service charge, and **flags** anything unexplained to suspense with a query to the bank. Ledger items not yet on the statement (today's deposit, late payments) stay as reconciling items.

### 5.6 Day close

A checklist at the back-office PC: cash-up posted and the bag in the safe, AP inbox empty (or deliberately held), bank reconciled, suspense explained, accruals posted (payroll and utilities post automatically). **Close the day** produces the trial balance, the P&L and the balance sheet, and closes revenue and expense into retained earnings. A day can be closed with open items, but each one costs score.

### 5.7 Reports (PlormOS → Ledger)

Journal (filter by source), trial balance, P&L with the gross margin, balance sheet, AP ageing, GR/IR open items.

---

## 6. Purchase (procure-to-pay)

### 6.1 Suppliers and quotes

Raising a PO now starts with a **request for quotes**: each supplier quotes a unit cost, lead time and terms. Costs follow the commodity markets (section 7.1).

| Supplier | Cost factor (× retail price) | Market pass-through | Delivery | Short lines | Terms |
|---|---|---|---|---|---|
| Plorm Distribution (contract) | 0.55 | 50%, fixed at 09:00 for the day | Scheduled trucks 10:30 and 14:30, cutoff 30 min | 22% | 2/10 net 30 |
| Harbor Wholesale (spot) | 0.47 | 100%, live | Van in about 90 min; $12 freight that follows the power price | 40% | Net 7 |
| QuickShip Express | 0.85 | 30%, live | Courier in about 60 min | 3% | Paid by card on order |

*Short lines* is the chance that each line of a delivery arrives a case or two short. That is what makes the blind count at the dock matter.

`unit cost = retail price × cost factor × (1 + pass-through × Σ product weight × (index / baseline − 1))`

The Purchasing screen puts the three quotes side by side: unit cost, freight, arrival time, total, terms and short-line rate, with the cheapest quote that can still be delivered today marked **Best price**. The player picks a quote, then raises the PO; the screen says first whether it needs Dana's approval or is blocked (no network, over budget, credit hold, no more trucks). Below them are the demand forecast to closing with a **suggested quantity** (Inventory has an *Order N* button that opens Purchasing with it filled in) and a **supplier scorecard** for the day: POs, spend and short lines.

### 6.2 Approval limits (delegation of authority)

| Level | Approval limit per PO |
|---|---|
| Trainee | $150 |
| Store Associate | $300 |
| Senior Associate | $600 |
| Shift Supervisor | $1,200 |
| Assistant Manager | $2,500 |
| Store Manager | $5,000 |

A PO above your limit goes to Dana for approval. She decides within about 20 game minutes, which can miss a truck cutoff. She rejects it if it would break the day's purchasing budget.

### 6.3 Receiving and invoices

Receiving stays a blind count at the dock (v1). The receipt posts to GR/IR; the invoice follows (section 5.3). Supplier performance (late trucks, short shipments, disputes) feeds the scorecard.

---

## 7. Markets

### 7.1 Commodity markets

Five indices trade from 09:00 to 17:00 and carry over between days. Market news from the director moves them (frost in coffee regions, milk surplus, heatwave, fuel price hike).

| Index | Unit | Start | Products it drives (weight) |
|---|---|---|---|
| DAIRY | $/cwt | 18.40 | milk 0.6, yogurt 0.5, ice cream 0.4 |
| COFFEE | ¢/lb | 248.0 | coffee 0.7 |
| GRAIN | ¢/bu | 545 | pasta 0.4, rice 0.4, bread 0.35, croissants 0.35, cereal 0.3, cookies 0.25, popcorn 0.25, lager 0.2 |
| PRODUCE | points | 100 | bananas, apples, tomatoes, avocados 0.6; orange juice 0.4 |
| ENERGY | $/MWh | 62.0 | utilities at close; freight surcharges; frozen food 0.15 |

Effects: supplier quotes move during the day, so *when* you buy matters; a heatwave also lifts demand for ice cream, water and cola.

### 7.2 PlormEx, the stock exchange

| Ticker | Company | Driven by |
|---|---|---|
| PLRM | PlormMart Group (your employer) | Store #001 results: sales against plan, satisfaction, shelf availability, incidents; the daily results release at 16:30 |
| MEAD | Meadowgold Dairies | DAIRY up |
| BEAN | Highland Bean Roasters | COFFEE down (input cost) |
| FRSH | FreshFields Produce | PRODUCE up |
| SHIP | QuickShip Logistics | ENERGY down, express volumes up |
| GRID | GridCo Energy | ENERGY up |
| TILL | TillTech Systems (the POS vendor) | POS and payment incidents down, patches up |
| VALU | ValueVault Stores (competitor) | PLRM's misses up |

The **PLX-8** index is the equal-weighted average. Prices come from an agent-based market (section 7.4).

### 7.3 Your wallet, ESPP and the rules

- **Savings.** A new career starts with **$300** in the wallet.
- **Net pay** (gross − 15% withholding − ESPP) lands in your wallet at each review.
- **ESPP:** enrol in **Markets → My wallet** (the ticker board in the break room opens it); 10% of gross pay buys PLRM at a 15% discount to the closing price, in fractional shares.
- **Trading:** market orders during market hours. You buy at the ask and sell at the bid (0.1% either side of the price), with a $1 commission per trade. Long only: no short selling, no buying on credit. The quote is rounded to the cent before it is shown, and the trade is charged at exactly that quote, so the total on the **Buy** and **Sell** buttons is what moves in the wallet.
- **Insider trading is a firing offence.** From Day 3, Dana sometimes mails confidential news (an acquisition, a lost contract) with an announcement time. Trading an affected stock between that mail and the announcement is a **compliance violation**: Compliance reverses the trade at once, fines you 10% of its value (at least $100, at most what is in your wallet), Dana mails you, and the Compliance score drops hard.
- **Risk:** Markets → My wallet runs a one-day value at risk (95%) on your holdings by Monte Carlo (section 9).
- Net worth (wallet + holdings) is tracked across the career and charted in My wallet.

### 7.4 Price protection (Finance)

Finance can buy a **price cap** on an index for 1 to 5 days: if the index ends above the cap, the supplier-cost increase on that product group is paid back. The seller, PlormRisk, prices it live by Monte Carlo on the GPU (16,384 paths on WebGPU): the premium is the expected payout plus a 15% margin and a 50-cent fee. Policy: the amount covered may not exceed the store's expected contract purchases of that group over the cap's term, and the screen fills in that amount by default. Covering more is speculation: Omar flags it and it costs Finance score.

---

## 8. Finance (treasury and planning)

- **Payment run.** Pick which approved invoices to pay today. Pay Plorm Distribution within 10 days to take the 2% discount; pay everyone before due to avoid late fees; keep the bank above the **$2,000 cash buffer**. Overdue Plorm Distribution invoices (more than 5 days) put the store on **credit hold**: new contract POs are blocked until paid. Same-day cutoff: 15:00.
- **Cash forecast.** Seven days of projected bank balance: expected card settlements (from the demand forecast), scheduled payments, payroll on Fridays and rent on the 1st.
- **Budget vs actual.** Purchasing, maintenance, IT, wages and utilities against the day's budget.
- **Price protection.** Section 7.4.
- **Risk.** Value at risk (95%, one day) of your own holdings, by Monte Carlo, in Markets → My wallet (section 7.3).

---

## 9. GPU compute (WebGPU)

Three WGSL kernels run on the GPU when WebGPU is available, with identical algorithms in TypeScript as the CPU fallback (fewer agents and paths). The compute engine shares the renderer's GPU device; if the 3D view had to fall back to WebGL 2, compute still requests its own WebGPU device. A software adapter (SwiftShader, WARP, llvmpipe) runs workgroups on the CPU, so there the market runs 4,096 agents. For the shared device the game reads the adapter from `GPUDevice.adapterInfo`, because three.js keeps the device but not the adapter (browsers without it are asked for an adapter again, with three.js's options).

| Kernel | Work per run | WebGPU | CPU fallback | Used by |
|---|---|---|---|---|
| `market_step` | agents × 13 instruments, one game minute | 65,536 agents (4,096 on a software GPU) | 4,096 agents | Commodity indices, PlormEx prices |
| `mc_paths` | scenario paths of the indices over 1 to 5 days | 16,384 paths | 1,024 paths | Price-cap premiums, wallet VaR |
| `demand_mc` | scenarios × 32 SKUs, Poisson demand per 15-minute block to closing | 8,192 scenarios | 512 scenarios | Forecasts, suggested PO quantities, cash forecast |

**Market model.** Each agent holds a private belief of each instrument's fair value and a position. Three types: fundamentalists (55%) trade towards their belief, chartists (30%) follow the trend, noise traders (15%) trade randomly. Each minute every agent moves its position a step towards a target capped by its risk budget; the kernel reduces the orders in workgroup memory and writes one partial sum per workgroup and instrument. The CPU adds the partials and a market maker moves each log price by λ × net demand plus a small shared shock. Fair values move with news and, for PLRM, with the player's store results.

**Determinism.** Every random number comes from a counter-based hash (PCG) of the seed, the tick, the agent and the instrument, identical in WGSL and TypeScript, so a run is reproducible and the two engines agree statistically (tests check the moments).

**Scheduling.** Kernels are asynchronous. If a market step is still running when the next game minute arrives, the minutes are batched into the next step (noise scaled by √minutes). Readbacks are small: per-workgroup partials (256 × 16 floats) for the market, scenario outcomes for Monte Carlo.

**Start-up check.** Before the game uses a GPU engine it compares 1,024 PCG hashes against the CPU; any mismatch falls back to the CPU engine. `gpu-check.html` (served by `bun run dev` at `/gpu-check`) runs all three kernels against the CPU with the same inputs and reports the gaps and timings. On a software adapter (SwiftShader) every check passes: market log prices agree within 1.5 × 10⁻⁶, Monte Carlo payouts within 4 × 10⁻⁵, mean demand within 0.003%.

**Markets → Compute** shows which engine is running, the size of each run, its last time in milliseconds, and the market's current strategy mix.

---

## 10. The director (event scheduling)

Each day is planned up front from a seed: shopper arrivals as a Poisson process shaped by a rush curve, plus breakdowns, IT incidents, returns, spills, phishing and service requests. **v2 adds**: market news (one to three a day), supplier invoices and their exceptions, bank notices and the occasional fraud attempt, and confidential mail from Day 3.

**Rush curve** (arrival multiplier): 0.8 before 11:30, **1.45 from 11:30 to 13:30**, 0.9 until 15:30, **1.25** to close.

| Parameter | Formula | Day 1 | Day 3 | Day 6+ |
|---|---|---|---|---|
| Shoppers per hour (base) | min(7, 3.4 + 0.55·d) | 3.95 | 5.05 | 6.7 to 7 |
| Breakdowns | min(4, 1 + ⌈d/2⌉) | 2 | 3 | 4 |
| IT incidents | min(5, 1 + ⌈0.8·d⌉) | 2 | 4 | 5 |
| Returns at the desk | min(4, 1 + ⌈d/2⌉) | 2 | 3 | 4 |
| Spills | min(3, ⌈d/2⌉) | 1 | 2 | 3 |
| Phishing mails | 0 / 1 / 2 | 0 | 1 | 2 (Day 5+) |
| PMs due | 2, or 3 from Day 4 | 2 | 2 | 3 |
| Invoice exceptions (v2) | min(4, d − 1) | 0 | 2 | 4 |
| Market news (v2) | 1 + ⌊d/3⌋, max 3, plus PlormMart's trading update at 16:30 | 1 | 2 | 3 |
| Fraud attempts (v2) | from Day 3, 40% of days | 0 | maybe | maybe |
| Confidential mail (v2) | from Day 3, 30% of days (50% in a quick shift) | 0 | maybe | maybe |

---

## 11. Onboarding

**Day 1: the floor** (v1, unchanged): clock in, mail, open Lane 1, serve two customers, restock milk, receive the truck, repair F-01 with LOTO, fix the printer ticket, raise a PO, the service desk, Mia's password reset, clock out. Accounting and Finance are not scored on Day 1.

**Day 2: the back office** (v2). Omar from Finance walks you through it; the floor is a little quieter.

| # | From | Step | System |
|---|---|---|---|
| 1 | 08:50 | Clock in. | HR |
| 2 | 09:00 | Open Lane 1 and serve a customer. | POS |
| 3 | 09:40 | An invoice from yesterday's delivery is in the AP inbox: compare PO, receipt and invoice, then approve. | Accounting |
| 4 | 10:10 | Yesterday's deposit hit the bank: match it in the bank reconciliation. | Finance |
| 5 | 11:00 | Coffee is up 6% on the market. Request quotes for coffee and order from the best supplier. | Purchase, Markets |
| 6 | 12:10 | The card settlement and a bank charge are on the statement: match one, post the other. | Finance |
| 7 | 13:30 | Payment run: take the early-payment discounts, keep the buffer. | Finance |
| 8 | 14:20 | A supplier invoice does not match. Choose the right action. | Accounting |
| 9 | 15:00 | Visit the ticker board in the break room and enrol in the ESPP. | Markets |
| 10 | 17:00 | When the last shopper has gone, cash up Lane 1 (blind count) and take the deposit bag to the safe. | Accounting |
| 11 | 17:05 | Close the day at the back-office PC. | Accounting |
| 12 | 17:10 | Clock out. | HR |

---

## 12. Performance and review

Eight weighted categories, each 0 to 100. Day 1 leaves out Accounting and Finance.

| Category | Weight | Main inputs |
|---|---|---|
| Customer satisfaction | 20% | Wait times, empty shelves, comfort, service outcomes |
| Checkout (POS) | 12% | Average wait for a till, PLU and coupon errors, drawer variance, missing receipts |
| Shelves and stock (WMS) | 12% | On-shelf availability, spoilage, phantom stock |
| Maintenance (CMMS) | 12% | Open breakdowns, MTTR, PMs on time, safety, step mistakes |
| IT service (ITSM) | 12% | SLA, triage, first-time fix, phishing, wrong resets, problems |
| Compliance and HR | 12% | Age checks, returns by policy, lateness, break, slips, **insider trading** |
| Accounting and close (v2) | 10% | Matching accuracy, fraud caught, cash-up accuracy, bank items explained, suspense cleared, close done |
| Finance and purchasing (v2) | 10% | Discounts captured, no late fees or credit hold, buffer kept, buying below the day's average price, budget, cap policy |

**Average checkout wait** counts every shopper who queued for a till: until a till started serving them, until they gave up, or for as long as they have been in line so far. A lane that serves nobody therefore scores badly on Checkout, rather than looking like a lane with no queue. Shoppers who never queued (a jammed door, the service desk) add no wait.

Grades: **S** ≥ 93, **A** ≥ 85, **B** ≥ 72, **C** ≥ 58, otherwise **D**. The receipt adds the day's P&L (sales, gross margin, operating costs, net result) and a pay slip with withholding, ESPP and net pay.

**Objectives** (three a day) add: *close the day with no open items*, *capture every early-payment discount*, *keep purchase prices below the market average*.

---

## 13. Progression

| Level | XP | Wage | Approval limit | Perk |
|---|---|---|---|---|
| Trainee | 0 | $14.00/h | $150 | Learn the ropes. |
| Store Associate | 500 | $15.50/h | $300 | Comfy shoes: walk 12% faster. |
| Senior Associate | 1,200 | $17.00/h | $600 | Remote fixes: restart a POS or roll back the PC from PlormOS. |
| Shift Supervisor | 2,200 | $19.00/h | $1,200 | Auto-reorder: low stock raises standard POs by itself. |
| Assistant Manager | 3,500 | $22.00/h | $2,500 | Pro toolkit: repair steps 30% faster. |
| Store Manager | 5,000 | $26.00/h | $5,000 | Leo restocks the emptiest shelf every hour. |

Saved in local storage: day, XP, history (score, grade, pay, sales, net result), certificates, known errors, settings, wallet and holdings, ESPP enrolment, and the market state (prices, fair values, baselines) so markets continue between days. **Quick shift** uses Day 3 difficulty, a $600 approval limit, a copy of the market and no wallet changes.

---

## 14. Interface

One design system runs through every screen. The interactive mock-ups are on the design canvas (*ShopPlorm Shift: UI/UX design*); this section is the rulebook.

**Rules.**

- **One action colour.** Primary buttons are action red `#db3517` with white text (5.0:1). The logo tomato `#ff4b2b` is never used behind small white text. One primary button per screen or step, labelled with what it does and, where money moves, how much (*Raise PO · $19.68*, *Post decision*, *Buy · $42.92*).
- **Never colour alone.** Every status carries an icon and a word as well as a colour: pills (*Ordered*, *Overdue*, *Best price*), tags, flags in the AP inbox, the CSAT chip, chart arrows.
- **Targets.** Buttons, steppers, tabs, toggles and rail items are at least 44 px; HUD buttons 48 px; touch Use 76 px. Text is at least 13 px.
- **Focus.** A 3 px ring: blue on light surfaces, yellow on dark ones, ink inside the yellow clock tag. Live screens keep focus while they refresh. Arrow keys move through choice groups (quote cards, AP decisions) without walking the player.
- **Screen states.** Every screen has five: *Normal*; *Read-only* (handheld for Ledger and Finance, with **Locate PC**); *Blocked* (a banner that names the cause and the fix, such as *Offline* with **Open IT service**, or a credit hold with **Open Payments**); *Empty* (a dashed box that says what will arrive and when); *Done* (green, with a tick).
- **Say what will happen.** Before anything posts or orders, a footer says what the press will do (*Within your $150 limit: it goes straight to Plorm Distribution on the 14:30 truck*; *Over your limit: Dana approves it*). A blocked button stays visible and the reason sits beside it.

**HUD.** Top left: the clock as a yellow price tag (time, day and level, a status line in words: *On shift*, *Not clocked in*, *Late! Clock in*, *Paused*, *¼ speed while reading*) with pause / play / 2× buttons; under it the guide card (*Next*, *Step 2 of 12* with a bar, the step, **Show me** or **Open PlormOS**, *Hide tips*). Top right: Sales, CSAT, Energy and, while markets are open, PLX-8 chips; the PlormOS button with its unread badge; sound and pause. Bottom left: toasts, at most three, newest at the bottom and outlined, older ones faded; each can carry **Read** or **Show me**. Bottom centre: the prompt (*E Clock in*).

**World tags.** A tag has a shape (a label with a pointer), an icon and words: *Lane 1 · shopper waiting*, *F-01 · compressor relay failure*, *Dock · delivery to receive*, *Spill · mop it up*. Colour gives urgency and the screen reader hears it as a word: red *Urgent*, yellow *Needs you*, blue *To do*, green *Next*. When the spot is off screen (or under the HUD), important tags pin to the screen edge as white tabs rounded on the side they point to, with an arrow that turns towards the spot; they slide along the edge to stay clear of the HUD, the toasts and each other. Clicking any tag walks you there.

**Badges over people.** A round badge with a pointer, outlined in ink so it reads on any background, says what a shopper needs with an icon: a **clock** while they wait (queue, till, a jammed door, a sale stuck at a frozen till) and a **speech bubble** on blue while they wait at the service desk. Both carry a ring that empties as patience runs out, green, then amber, then red: the ring's length says how much is left, so colour is never the only signal. Short-lived badges: a **box with a slash** (the item was not on the shelf), a **smile** or a **frown** as they leave, an **alert** when they slip on a spill. Mia shows the alert badge while her lane is stalled.

**Name labels.** Coworkers carry a label, name over job, white on ink. It fades in when you are within 4.5 m and keeps one size on screen whatever the zoom; a badge moves up above it.

**PlormOS** (handheld, or the office PC) has twelve apps on a rail grouped by place: Home; **Floor** (Mail, Inventory, Purchasing, Maintenance, IT service, Customers); **Office** (Ledger, Finance, Markets); **You** (People, Performance). Badges count what is new; a red badge means an urgent fault or ticket. The handheld docks on the right of the store view; at the office PC it fills the window. Posting in Ledger and Finance needs the office PC and the office network; the handheld shows them read-only with **Locate PC**.

- **Purchasing:** pick the item and cases (stepper), read the forecast (*Use N*), then choose one of three **quote cards** (supplier, delivery, terms, chance of short lines, total, per unit and freight, *Best price*). The footer says who approves it and when it arrives, then **Raise PO · $X**.
- **Ledger → AP inbox:** a list with flags in words, then the three-way match, then the decision (section 5.3).
- **Markets:** a green-on-black LED ticker with a pause button (it stands still with reduced motion), the PlormEx table, and a trade panel with a shares stepper and totals on the buttons (section 7.3).
- **Inventory (v2)** filters by *low*, *out* and *sell-out risk*, and shows per item: shelf, backroom (with cases due), units to closing (middle case to busy day) and the chance of selling out, with *Order N* for the suggested cases.

**Station screens:** v1 screens plus the cash-up counter: one row per denomination with the pile, a stepper and the value, a footer with *N of M piles counted*, the total and **Post the count**, then a result panel that ends with the next step (section 5.4). The safe is a single press: it locks the deposit bag away.

**Review receipt:** the grade stamp in its own row, performance bars, Dana's remark, one *Work on* tip for the weakest area, objectives (*2 of 3*), the shift log folded under a summary, the store P&L, the pay slip and an XP box with a progress bar to the next level. **Start Day N** is the primary button.

**Phones.** Landscape (and any screen under 500 px tall): a compact clock tag with one pause / play button, the guide as one line (*Next: …*) with an icon button, Sales and CSAT chips, an icon-only PlormOS button, the joystick bottom left, **Use** bottom right with the prompt as a label above it, and only the newest toast. PlormOS goes full screen. Portrait: the app rail turns into a row along the top that scrolls sideways and keeps the open app in view.

**Charts** (price lines, net worth, the cash forecast, costs by account) are drawn at real pixel size in one accent colour on a light grid, with a hover crosshair and tooltip. Line charts label their latest value and the cash forecast its lowest day; only the short ranked list of costs carries a value on every bar, where it reads like a table. Each chart has a table view with the same numbers. Colour is never the only signal: arrows and signs show up and down, and cash-forecast days below the $2,000 buffer are red **and** marked *Below*.

**Controls** (unchanged): WASD / arrows or click to walk, E or Space to use, Tab for PlormOS, Q / R / right-drag / wheel for the camera, P and F for time, Esc to close. Touch: joystick, Use, PlormOS button, drag and pinch.

**Accessibility:** text at least 13 px, 44 px targets, visible focus, focus kept while live screens refresh, arrow keys in choice groups, blocked buttons that stay focusable and announce why, severity spoken on tags, reduced motion honoured (the ticker stops, nothing slides), time slows while reading.

---

## 15. Art and audio

- **Look:** clean low-poly geometry with soft shadows, a bright tiled floor, colour coding by department. The ticker board is an emissive LED wall. People are jointed, low-poly figures with simple faces (eyes, brows, nose), hair styles and builds; shoppers never wear the staff colours (tomato vest, hi-vis yellow), so staff are easy to spot.
- **Palette:** tomato `#ff4b2b` (logo and large shapes), action red `#db3517` (primary buttons, white text), price-tag yellow `#ffd60a`, ink `#17171c`, shop-floor metal `#e9e6e0`, paper `#fbfaf6`. Status pairs a bright fill for shapes with a dark ink for text: good `#3ddc84` / `#0f6b3a`, critical `#ff2d2d` / `#b3120f`, warning `#ffb020` / `#7a4d00`, info `#3d8bff` / `#1b4fb8`.
- **Type:** Archivo for UI and headlines, IBM Plex Mono for numbers, codes, tickers, ledgers and the receipt.
- **Metaphors:** price tag (clock), rugged handheld (PlormOS), thermal receipt and rubber stamp (review), ledger paper with ruled columns (Ledger), green-on-black LED ticker (Markets).
- **Audio:** procedural WebAudio; v2 adds a stock-ticker blip, the safe's door clunk and a ledger "stamp" on close.

---

## 16. Technical design

### 16.1 Toolchain

- **Bun** runs everything: `bun install`, `bun run dev` (HTML dev server that bundles TypeScript and CSS with hot reload; the GPU check is at `/gpu-check`), `bun run build` (one offline bundle in `dist/`), `bun run build:hosted` (three.js loaded from jsDelivr through an import map, for small hosted copies), `bun run preview` (serves `dist/`), `bun test`, `bun run typecheck` (TypeScript 7).
- **TypeScript** everywhere (`src/`, `scripts/`, `tests/`) with `strict`, `noUnusedLocals` and `noUnusedParameters`. The shared state is typed in `core/state.ts` from the types each system exports for its own part of it, and the event bus types every event's data.
- **three.js r187** from npm, imported from `three/webgpu`.

### 16.2 Rendering

`WebGPURenderer` with node materials, PCF shadows and neutral tone mapping. At boot, a two-frame self-test on a tiny on-page canvas checks that WebGPU can actually present; if it cannot (some drivers, headless software GPUs), or if the player picks it in settings, the renderer starts on its WebGL 2 backend. `?webgl2` and `?webgpu` force either for testing.

People are built from a look by one builder (`world/people.ts`). Each moving part (torso, head, upper arms, forearms, legs) is one mesh whose pieces are merged and coloured per vertex, and every person shares one material, so a person costs eight draw calls (and the same again for their shadow) however detailed the outfit. A shopper's own geometry is freed when they leave the store, and a case or the mop you carry is freed when you put it down. Badges and labels are sprites drawn on canvas; the badge icons are the interface's own stroke icons.

### 16.3 State

`G` (the shift: time, inventory, lanes, tickets, work orders, KPIs and, in v2, the ledger, AP, bank, quotes and market snapshot), `R` (runtime-only objects), `CAREER` (persistent, `localStorage` key `shopplorm-shift-v1`, migrated forward). Ledger amounts are integer cents.

### 16.4 Layout

```
game/
  package.json, tsconfig.json, bun.lock
  index.html               shell, loading screen, fonts
  gpu-check.html           runs the WGSL kernels against the CPU engine and reports the gaps
  css/game.css             all UI styles
  scripts/                 dev.ts, build.ts, serve.ts
  src/main.ts              boot, shift lifecycle, frame loop
  src/core/                state (and its types), event bus (typed events), audio, seeded RNG, helpers
  src/data/                catalog, store layout
  src/systems/             store systems: pos, inventory, procurement, cmms, itsm, crm, hr, mail, shopper, director, guide, review
  src/gpu/                 WebGPU device, WGSL kernels, GPU and CPU engines, shared PCG hash, self-test, check page
  src/fin/                 money, chart of accounts, ledger, AP and matching, bank, purchase quotes, demand forecast, treasury, close
  src/markets/             instruments, market model, news, wallet and compliance
  src/world/               scene and renderer, store (with the safe and the ticker board), models, nav, player, customers, staff, tags
  src/ui/                  HUD, PlormOS, station screens, cash-up counter, charts (viz.ts), interactions, input, title, review
  src/ui/apps/             Ledger, Finance and Markets apps for PlormOS
  tests/                   bun test: catalog, ledger and close, matching, cash-up, bank, wallet rules, PCG and engine statistics
```

**Debug hook:** `?debug` exposes `window.ShopPlorm` (state `G`, `R` and `CAREER`, the `gpu` and `compute` engines, `wallet`, `startShift`, `endShift`, `emit(event, data)` and `useAt(key)` to use a station without walking to it).

---

## 17. Roadmap

1. More stores and formats: a convenience store night shift, a warehouse club.
2. Self-checkout with its own incidents and an attendant role.
3. Scheduling and labour: build tomorrow's rota within an hours budget.
4. Cycle counts and stock-adjustment approvals.
5. Change management in ITSM: plan a POS update with a rollback plan.
6. Month-end: accruals, prepayments, depreciation of store equipment, and a management pack.
7. Multi-store treasury: cash pooling between stores and FX for imported goods.
8. Co-op shifts: one player on the floor, one in the back office.
9. Localisation of policy, ID rules, tax and currency.
