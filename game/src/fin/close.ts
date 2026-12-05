// The store's books for one shift: opening balances, the postings from the floor (sales, refunds, stock, payroll),
// the cash-up, the day close, and the Accounting and Finance scores (GDD sections 5, 8 and 12).
import { G, CAREER, CFG, R } from '../core/state.ts';
import { P, PRODUCTS, TAX } from '../data/catalog.ts';
import { randi } from '../core/rng.ts';
import { toast, changed, sfx } from '../core/bus.ts';
import { csat } from '../systems/shopper.ts';
import { osa } from '../systems/inventory.ts';
import { newLedger, post, balance, stockIn, stockOut, avgCost, stockValue, profitAndLoss, balanceSheet, trialBalance } from './ledger.ts';
import { ACCOUNTS, isPnl } from './coa.ts';
import { newAp, carriedInvoices, planAp, openingGrir, inbox } from './ap.ts';
import { newBank, planBank, bankLater, omarFixes, reconSummary, openLines } from './bank.ts';
import { closeAp, settleCaps, BUFFER, type CapPosition } from './treasury.ts';
import { unitCost, SUPPLIERS, type SupplierId } from './purchase.ts';
import { dailyUnits } from './forecast.ts';
import { setStoreSignal, avgPrice } from '../markets/market.ts';
import { INSTRUMENTS, IDX } from '../markets/instruments.ts';
import { fmt, type Cents } from './money.ts';

const c = (dollars: number): Cents => Math.round(dollars * 100);
export const FLOAT: Cents = 15000;

export interface CashUp { expected: Cents; actual: Cents; counted: Cents; overShort: Cents; deposit: Cents; at: number; byOmar: boolean }
export interface Buy { po: string; sku: string; sup: SupplierId; qty: number; unit: Cents; t: number; avgUnit?: Cents }
export interface DayReport {
  pnl: ReturnType<typeof profitAndLoss>;
  bs: ReturnType<typeof balanceSheet>;
  tb: ReturnType<typeof trialBalance>;
  shrinkUnits: number; shrink: Cents; openItems: string[]; at: number; byPlayer: boolean;
}

export interface FinState {
  scored: boolean;                 // Day 1 of a career leaves Accounting and Finance out of the review
  apDecided: number; apCorrect: number; apWrong: string[];
  fraudCaught: number; fraudPaid: number;
  discountsTaken: Cents; discountsMissed: number; lateFees: number; creditHold: boolean;
  bufferBreach: boolean; capBreach: boolean; capsBought: number; quickCaps?: CapPosition[];
  cashup: CashUp | null; bagInSafe: boolean;
  payrollPosted: boolean; utilitiesPosted: boolean;
  closed: DayReport | null;
  buys: Buy[];
  refunds: Cents; storeCredit: Cents;
  openingBank: Cents; depositInTransit: Cents;
  dana: { po: string; at: number }[];      // POs waiting for Dana's approval
  sim: { coupons: Cents };
}

function newFin(scored: boolean): FinState {
  return {
    scored, apDecided: 0, apCorrect: 0, apWrong: [], fraudCaught: 0, fraudPaid: 0, discountsTaken: 0, discountsMissed: 0,
    lateFees: 0, creditHold: false, bufferBreach: false, capBreach: false, capsBought: 0, cashup: null, bagInSafe: false,
    payrollPosted: false, utilitiesPosted: false, closed: null, buys: [], refunds: 0, storeCredit: 0, openingBank: 0,
    depositInTransit: 0, dana: [], sim: { coupons: 0 },
  };
}

// ------------------------------------------------------------------ opening the books
/**
 * Opens today's books after the floor systems and the market are set up: stock at today's contract cost, the till
 * float, the bank, yesterday's deposit on its way to the bank, invoices and receipts carried from earlier days.
 * Head-office equity balances the opening entry.
 */
export function initFinance(day: number, mode: 'career' | 'quick' | 'demo', fraudDay = false) {
  G.gl = newLedger();
  G.ap = newAp();
  G.fin = newFin(mode === 'quick' || (mode === 'career' && day >= 2));
  G.fc = null;
  setStoreSignal(storeSignal);

  const lines: Record<number, Cents> = {};
  let stock = 0;
  for (const p of PRODUCTS) {
    const s = G.inv[p.id];
    const qty = s.shelf + s.back;
    const value = qty * unitCost(p.id, 'std');
    stockIn(G.gl, p.id, qty, value);
    stock += value;
  }
  lines[1000] = FLOAT;
  lines[1200] = stock;
  if (mode !== 'demo') {
    const saved = mode === 'career' ? (CAREER as { fin?: { bank?: Cents; deposit?: Cents } }).fin : undefined;
    const bank = saved?.bank ?? c(6200 + randi(0, 900));
    const deposit = day >= 2 || mode === 'quick' ? saved?.deposit ?? c(randi(380, 620)) : 0;
    G.ap.invoices = day >= 2 || mode === 'quick' ? carriedInvoices(mode === 'quick' ? 3 : day) : [];
    planAp(day, mode, fraudDay);
    G.bank = newBank(bank);
    planBank(day, mode, deposit);
    G.fin.openingBank = bank;
    G.fin.depositInTransit = deposit;
    lines[1010] = bank;
    lines[1030] = deposit;
    lines[2000] = -G.ap.invoices.reduce((s, i) => s + i.payable, 0);
    lines[2010] = -openingGrir();
    lines[2100] = -c(randi(30, 60));
  } else {
    G.bank = newBank(0);
  }
  lines[3000] = -Object.values(lines).reduce((s, v) => s + v, 0);
  post(G.gl, G.t, 'open', 'Opening balances', lines);
  G.gl.openBal = { ...G.gl.bal };
}

// ------------------------------------------------------------------ the floor
/**
 * A sale at a lane. `items` are the products that physically left the store (what was on the belt), `sub` the
 * price of the lines rung up (a wrong PLU charges another product's price), `disc` the coupon.
 */
export function postSale(s: { lane: number; items: string[]; sub: number; disc: number; total: number; pay: string }) {
  if (!G.gl) return;
  const total = c(s.total), sub = c(s.sub), disc = c(s.disc);
  const tax = total - sub + disc;          // tax is whatever balances the rounded till total
  const tender = s.pay === 'cash' ? 1000 : 1020;
  post(G.gl, G.t, 'pos', `Lane ${s.lane} sale, ${s.items.length} item${s.items.length === 1 ? '' : 's'} (${s.pay})`, { [tender]: total, 4200: disc, 4000: -sub, 2100: -tax });
  let cost = 0;
  for (const sku of s.items) cost += stockOut(G.gl, sku, 1, unitCost(sku, 'std'));
  if (cost) post(G.gl, G.t, 'stock', `Cost of Lane ${s.lane} sale`, { 5000: cost, 1200: -cost });
}

/** A return or price adjustment at the service desk. Resaleable goods go back to the backroom. */
export function postRefund(cs: { type: string; sku: string; amount: number; opened?: boolean; defective?: boolean }, decision: string, restock: (sku: string, qty: number) => void) {
  if (!G.gl || decision === 'deny') return;
  const net = c(cs.amount), gross = c(cs.amount * (1 + TAX)), tax = gross - net;
  const credit = decision === 'credit';
  post(G.gl, G.t, 'crm', `${cs.type === 'price' ? 'Price adjustment' : 'Return'}: ${P[cs.sku].name} (${credit ? 'store credit' : 'cash refund'})`,
    { 4100: net, 2100: tax, [credit ? 2300 : 1000]: -gross });
  if (credit) G.fin.storeCredit += gross;
  else { G.fin.refunds += gross; G.drawer.cash = Math.round((G.drawer.cash - gross / 100) * 100) / 100; }
  const p = P[cs.sku];
  if (cs.type === 'return' && !cs.opened && !cs.defective && !p.chilled && !p.frozen) {
    const unit = Math.round(avgCost(G.gl, cs.sku, unitCost(cs.sku, 'std')));
    stockIn(G.gl, cs.sku, 1, unit);
    post(G.gl, G.t, 'stock', `${p.name} back into stock (unopened return)`, { 1200: unit, 5000: -unit });
    restock(cs.sku, 1);
  }
}

/** Stock that left without a sale: spoiled on the shelf, or phantom stock found at the rack. */
export function postShrink(sku: string, qty: number, why: string) {
  if (!G.gl || qty <= 0) return;
  const cost = stockOut(G.gl, sku, qty, unitCost(sku, 'std'));
  if (cost) post(G.gl, G.t, 'stock', `${P[sku].name} ×${qty}: ${why}`, { 5100: cost, 1200: -cost });
}

/** Parts, supplies and other spending on the store's purchasing card. */
export function postCardSpend(acct: 6100 | 6200, dollars: number, memo: string) {
  if (!G.gl) return;
  const amt = c(dollars);
  post(G.gl, G.t, acct === 6100 ? 'maint' : 'util', memo, { [acct]: amt, 1010: -amt });
  if (G.mode !== 'demo') bankLater(randi(8, 20), 'card', -amt, `Purchasing card: ${memo}`);
}

/** A QuickShip order is paid by card when it is placed: GR/IR carries it until the courier arrives. */
export function postPrepaidOrder(po: { id: string; cost: number }) {
  const amt = c(po.cost);
  post(G.gl, G.t, 'pay', `${po.id} paid by card to QuickShip Express`, { 2010: amt, 1010: -amt });
  bankLater(randi(8, 20), 'card', -amt, `QuickShip Express card payment ${po.id}`, po.id);
}

/** What the player paid against the day's average market cost, for the purchasing score. */
export function recordBuy(po: { id: string; supplier: SupplierId; lines: { sku: string; cases: number; unit?: number }[] }) {
  for (const l of po.lines) G.fin.buys.push({ po: po.id, sku: l.sku, sup: po.supplier, qty: l.cases * P[l.sku].caseQty, unit: l.unit ?? unitCost(l.sku, po.supplier), t: G.t });
}

// ------------------------------------------------------------------ payroll and accruals
const STAFF_WAGES: Cents = c(8 * 16 + 8 * 15.5);   // Mia and Leo

/** Wages for the day: the player's hours at their rate plus the rest of the team, accrued until payday. */
export function postPayroll(playerHours: number, rate: number) {
  if (!G.gl || G.fin.payrollPosted) return;
  const amt = c(playerHours * rate) + STAFF_WAGES;
  post(G.gl, G.t, 'hr', `Payroll accrual (${playerHours.toFixed(1)} h at ${fmt(c(rate))}, plus Mia and Leo)`, { 6000: amt, 2200: -amt });
  G.fin.payrollPosted = true;
}

/** The day's electricity at the power price: chillers, lights and air handling, more if the store ran hot. */
export function postUtilities() {
  if (!G.gl || G.fin.utilitiesPosted) return;
  const kwh = (G.env as unknown as { storeTemp: number }).storeTemp > 24 ? 620 : 560;
  const perKwh = (G.mkt ? G.mkt.px[IDX.ENERGY] : INSTRUMENTS[IDX.ENERGY].start) / 1000 + 0.095;
  const amt = Math.round(kwh * perKwh * 100);
  post(G.gl, G.t, 'util', `Electricity accrual, ${kwh} kWh at $${perKwh.toFixed(3)}/kWh (GridCo bills monthly)`, { 6600: amt, 2000: -amt });
  G.fin.utilitiesPosted = true;
}

// ------------------------------------------------------------------ cash-up and the safe
const DENOMS = [20, 10, 5, 1, 0.25, 0.1, 0.05, 0.01];

/** What is physically in the drawer, note by note (the float is kept in small change). */
export function drawerContents(cash = G.drawer.cash): Record<string, number> {
  let left = Math.round(cash * 100);
  const out: Record<string, number> = {};
  // keep a realistic float of coins and small notes before the big notes
  const floatMix: [number, number][] = [[0.01, 50], [0.05, 40], [0.1, 50], [0.25, 40], [1, 25], [5, 10], [10, 4]];
  for (const [d, n] of floatMix) {
    const k = Math.min(n, Math.floor(left / Math.round(d * 100)));
    if (k > 0) { out[d] = k; left -= k * Math.round(d * 100); }
  }
  for (const d of DENOMS) {
    const v = Math.round(d * 100);
    const k = Math.floor(left / v);
    if (k > 0) { out[d] = (out[d] ?? 0) + k; left -= k * v; }
  }
  return out;
}

export const expectedCash = (): Cents => balance(G.gl, 1000);

/** Posts the count: the deposit goes to the safe, the float stays, and any difference is cash over or short. */
export function postCashUp(counted: Cents, byOmar = false): CashUp {
  const expected = expectedCash();
  const actual = Math.round(G.drawer.cash * 100);
  const deposit = counted - FLOAT;
  const overShort = expected - counted;   // positive: short
  post(G.gl, G.t, 'cash', `Lane 1 cash-up${byOmar ? ' (by Omar)' : ''}: counted ${fmt(counted)} against ${fmt(expected)} expected`, { 1030: deposit, 6400: overShort, 1000: -(expected - FLOAT) });
  G.drawer.cash = Math.round((G.drawer.cash - deposit / 100) * 100) / 100;
  G.fin.cashup = { expected, actual, counted, overShort, deposit, at: G.t, byOmar };
  changed();
  return G.fin.cashup;
}

export function bagToSafe() {
  if (!G.fin.cashup || G.fin.bagInSafe) return false;
  G.fin.bagInSafe = true;
  sfx('safe');
  toast(`Deposit bag of ${fmt(G.fin.cashup.deposit)} locked in the safe.`, 'ok');
  changed();
  return true;
}

// ------------------------------------------------------------------ day close
export interface CloseItem { key: string; label: string; done: boolean; detail: string }

/** The checklist at the back-office PC. */
export function closeChecklist(): CloseItem[] {
  const rs = reconSummary();
  const susp = balance(G.gl, 2900);
  const held = G.ap.invoices.filter(i => i.status === 'held').length;
  return [
    { key: 'cashup', label: 'Cash-up posted and the bag in the safe', done: !!G.fin.cashup && G.fin.bagInSafe, detail: G.fin.cashup ? `${G.fin.cashup.overShort ? `${G.fin.cashup.overShort > 0 ? 'short' : 'over'} ${fmt(Math.abs(G.fin.cashup.overShort))}` : 'balanced'}${G.fin.bagInSafe ? '' : ', bag not in the safe'}` : G.t < CFG.CLOSE ? 'after 17:00' : 'not done' },
    { key: 'ap', label: 'AP inbox empty', done: inbox().length === 0, detail: inbox().length ? `${inbox().length} invoice${inbox().length > 1 ? 's' : ''} waiting` : held ? `${held} held deliberately` : 'clear' },
    { key: 'bank', label: 'Bank statement reconciled', done: openLines().length === 0 && rs.difference === 0, detail: openLines().length ? `${openLines().length} line${openLines().length > 1 ? 's' : ''} to reconcile` : rs.difference ? `difference ${fmt(rs.difference)}` : 'reconciled' },
    { key: 'suspense', label: 'Suspense explained', done: true, detail: susp ? `${fmt(susp)} queried with the bank` : 'nothing in suspense' },
    { key: 'accruals', label: 'Payroll and utilities accrued', done: true, detail: 'posted automatically at close' },
  ];
}

/** Book stock in the WMS: shelves, backroom records, a case in the player's hands and baskets still in the store. */
function wmsBook(sku: string) {
  const s = G.inv[sku];
  const carry = G.player.carry as { type?: string; sku?: string; qty?: number } | null;
  const shoppers = (R.customers as { finished?: boolean; basket: string[] }[] | undefined) ?? [];
  const inBaskets = shoppers.filter(c => !c.finished).reduce((n, c) => n + c.basket.filter(b => b === sku).length, 0);
  return s.shelf + s.back + inBaskets + (carry?.type === 'case' && carry.sku === sku ? carry.qty ?? 0 : 0);
}

/** No shoppers left in the store (the cash-up and the close wait for this). */
export const storeEmpty = () => ((R.customers as { finished?: boolean }[] | undefined) ?? []).every(c => c.finished);

/**
 * Closes the day: accruals, late fees, caps, Omar's fixes for anything left open, the stock count against the WMS,
 * then the reports and the closing entry into retained earnings. Safe to call twice (the second call does nothing).
 */
export function closeDay(byPlayer: boolean, hours: number, rate: number): DayReport | null {
  if (!G.gl || G.fin.closed) return G.fin?.closed ?? null;
  const openItems: string[] = [];
  if (!G.fin.cashup) {
    postCashUp(Math.round(G.drawer.cash * 100), true);
    openItems.push('Omar did the cash-up');
  }
  if (!G.fin.bagInSafe) { G.fin.bagInSafe = true; openItems.push('Deposit bag left out of the safe'); }
  const waiting = inbox().length;
  if (waiting) openItems.push(`${waiting} invoice${waiting > 1 ? 's' : ''} left in the AP inbox`);
  postPayroll(hours, rate);
  postUtilities();
  if (G.mode !== 'demo') {
    closeAp();
    settleCaps();
    const unrec = openLines().length + G.bank.lines.filter(l => l.action && !l.ok).length;
    const fixed = omarFixes();
    if (unrec) openItems.push(`${unrec} bank line${unrec > 1 ? 's' : ''} reconciled by Omar`);
    void fixed;
  }
  // stock count: the ledger follows the WMS book stock; what went missing (abandoned baskets) is shrink
  let shrinkUnits = 0, shrink = 0;
  for (const p of PRODUCTS) {
    const led = G.gl.stock[p.id]?.qty ?? 0;
    const diff = led - wmsBook(p.id);
    if (diff > 0) {
      const cost = stockOut(G.gl, p.id, diff, unitCost(p.id, 'std'));
      post(G.gl, G.t, 'close', `Stock count: ${p.name} ${diff} short of the books`, { 5100: cost, 1200: -cost });
      shrinkUnits += diff; shrink += cost;
    } else if (diff < 0) {
      const unit = Math.round(avgCost(G.gl, p.id, unitCost(p.id, 'std')));
      stockIn(G.gl, p.id, -diff, -diff * unit);
      post(G.gl, G.t, 'close', `Stock count: ${p.name} ${-diff} found`, { 1200: -diff * unit, 5100: diff * unit });
    }
  }
  // the inventory account and the stock records agree after the count
  const drift = balance(G.gl, 1200) - stockValue(G.gl);
  if (drift) post(G.gl, G.t, 'close', 'Stock valuation rounding', { 5100: drift, 1200: -drift });
  const pnl = profitAndLoss(G.gl), bs = balanceSheet(G.gl), tb = trialBalance(G.gl);
  // close revenue and expenses into retained earnings
  const closing: Record<number, Cents> = {};
  let profit = 0;
  for (const a of ACCOUNTS) {
    if (!isPnl(a.no)) continue;
    const b = G.gl.bal[a.no] ?? 0;
    if (!b) continue;
    closing[a.no] = -b;
    profit += b;
  }
  closing[3100] = profit;
  post(G.gl, G.t, 'close', `Close the day: ${pnl.net >= 0 ? 'profit' : 'loss'} of ${fmt(Math.abs(pnl.net))} to retained earnings`, closing);
  G.fin.closed = { pnl, bs, tb, shrinkUnits, shrink, openItems, at: G.t, byPlayer };
  if (G.mode === 'career') {
    (CAREER as { fin?: { bank: Cents; deposit: Cents } }).fin = { bank: balance(G.gl, 1010), deposit: G.fin.cashup?.deposit ?? 0 };
  }
  sfx('stamp');
  changed();
  return G.fin.closed;
}

// ------------------------------------------------------------------ scores and the PLRM signal
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** Sales the plan expected by now (rush-weighted share of a full day of forecast demand). */
export function salesPlan(t = G.t): number {
  const day = PRODUCTS.reduce((s, p) => s + dailyUnits(p.id) * p.price * (1 + TAX), 0);
  const frac = clamp((t - CFG.OPEN) / (CFG.LAST_ENTRY - CFG.OPEN), 0, 1);
  return day * frac;
}

/** PlormMart's trading signal in [-1, 1], from sales against plan, satisfaction, availability and open problems. */
export function storeSignal(): number {
  if (!G.kpi || G.t < CFG.OPEN + 20) return 0;
  const plan = salesPlan();
  const sales = plan > 0 ? clamp(G.kpi.revenue / plan - 1, -1, 1) : 0;
  const sat = clamp((csat() - 72) / 20, -1, 1);
  const shelf = clamp((osa() - 0.85) / 0.15, -1, 1);
  const open = (G.kpi.faults - G.kpi.faultsFixed) + (G.kpi.incidents - G.kpi.resolved);
  return clamp(0.4 * sales + 0.3 * sat + 0.2 * shelf - 0.1 * Math.min(4, open) / 2, -1, 1);
}

export interface ScoreLine { label: string; value: string; ok: boolean }

/** Accounting and close: matching, fraud, cash-up, bank, suspense, close. */
export function accountingScore(): { s: number; lines: ScoreLine[] } {
  const f = G.fin;
  const match = f.apDecided ? f.apCorrect / f.apDecided : 1;
  const cu = f.cashup;
  const cuErr = cu ? Math.abs(cu.counted - cu.actual) : 0;
  const recon = G.bank.lines.length ? G.bank.lines.filter(l => l.ok).length / G.bank.lines.length : 1;
  const left = inbox().length;
  let s = 100 - (1 - match) * 40 - f.fraudPaid * 30 - Math.min(20, cuErr / 100) - (1 - recon) * 25 - left * 6;
  if (cu?.byOmar) s -= 12;
  if (!f.bagInSafe || (f.closed?.openItems ?? []).includes('Deposit bag left out of the safe')) s -= 5;
  if (f.closed && !f.closed.byPlayer) s -= 10;
  if (f.fraudCaught) s += 5;
  return {
    s: clamp(s, 0, 100),
    lines: [
      { label: 'Invoices matched correctly', value: `${f.apCorrect}/${f.apDecided}`, ok: match >= 0.99 },
      { label: 'Fraud attempts', value: f.fraudCaught || f.fraudPaid ? `${f.fraudCaught} caught, ${f.fraudPaid} paid` : 'none', ok: !f.fraudPaid },
      { label: 'Cash-up', value: cu ? (cu.byOmar ? 'done by Omar' : cuErr ? `counted ${fmt(cuErr)} wrong` : 'counted right') : 'not done', ok: !!cu && !cu.byOmar && !cuErr },
      { label: 'Bank lines reconciled right', value: `${G.bank.lines.filter(l => l.ok).length}/${G.bank.lines.length}`, ok: recon >= 0.99 },
      { label: 'Day closed', value: f.closed ? (f.closed.byPlayer ? 'by you' : 'by Omar') : 'open', ok: !!f.closed?.byPlayer },
    ],
  };
}

/** Average purchase price against the day's average market cost (1 = paid the average). */
export function buyIndex(): number | null {
  const own = G.fin.buys;
  if (!own.length) return null;
  let paid = 0, avg = 0;
  const px = INSTRUMENTS.map((_, i) => avgPrice(i));
  for (const b of own) {
    const a = unitCost(b.sku, b.sup, px);
    paid += b.unit * b.qty;
    avg += (b.sup === 'std' ? b.unit : a) * b.qty;   // contract prices are fixed for the day
  }
  return avg ? paid / avg : null;
}

/** Finance and purchasing: discounts, late fees and credit hold, the buffer, buying prices, budget, cap policy. */
export function financeScore(): { s: number; lines: ScoreLine[] } {
  const f = G.fin;
  const due = G.ap.invoices.filter(i => i.sup === 'std' && i.discIn === 0 && (i.status === 'approved' || i.status === 'paid'));
  const taken = due.filter(i => i.status === 'paid').length;
  const discRate = due.length ? taken / due.length : 1;
  const bi = buyIndex();
  const overBudget = G.proc.spent > G.proc.budget + 0.005;
  const bank = balance(G.gl, 1010);
  const breach = f.bufferBreach || bank < BUFFER;
  let s = 100 - (1 - discRate) * 25 - f.lateFees * 8 - (f.creditHold ? 20 : 0) - (breach ? 15 : 0) - (overBudget ? 10 : 0) - (f.capBreach ? 15 : 0);
  if (bi != null) s += clamp((1 - bi) * 200, -15, 8);
  return {
    s: clamp(s, 0, 100),
    lines: [
      { label: 'Early-payment discounts taken', value: due.length ? `${taken}/${due.length} (${fmt(f.discountsTaken)})` : 'none due', ok: discRate >= 0.99 },
      { label: 'Late fees and credit hold', value: f.lateFees || f.creditHold ? `${f.lateFees} late${f.creditHold ? ', on credit hold' : ''}` : 'none', ok: !f.lateFees && !f.creditHold },
      { label: 'Cash buffer ($2,000)', value: breach ? 'breached' : `kept (${fmt(bank)})`, ok: !breach },
      { label: 'Buying prices against the day’s average', value: bi == null ? 'no purchases' : `${bi <= 1 ? '' : '+'}${((bi - 1) * 100).toFixed(1)}%`, ok: bi == null || bi <= 1.005 },
      { label: 'Price-cap policy', value: f.capBreach ? 'speculation flagged' : 'kept', ok: !f.capBreach },
    ],
  };
}

export const supplierOf = (sup: SupplierId) => SUPPLIERS[sup];
