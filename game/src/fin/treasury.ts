// Treasury: the payment run, the cash forecast, budgets, and price protection (GDD sections 7.4 and 8).
import { G, CAREER } from '../core/state.ts';
import { gameDate } from '../core/util.ts';
import { toast, changed } from '../core/bus.ts';
import { post, balance } from './ledger.ts';
import { payables, discountOf, supplierName, type Invoice } from './ap.ts';
import { bankLater } from './bank.ts';
import { fmt, type Cents } from './money.ts';
import { INSTRUMENTS, IDX, N_INST, EXPOSURE } from '../markets/instruments.ts';
import { monteCarlo, compute } from '../gpu/engine.ts';
import { MAX_INST } from '../gpu/model.ts';
import { unitCost } from './purchase.ts';
import { dailyUnits } from './forecast.ts';

export const BUFFER: Cents = 200000;       // keep at least $2,000 in the bank
export const PAY_CUTOFF = 15 * 60;
const LATE_FEE = 0.015;

// ------------------------------------------------------------------ payment run
export function payInvoices(ids: string[]): { ok: boolean; msg: string } {
  if (G.t > PAY_CUTOFF) return { ok: false, msg: 'The bank’s same-day cutoff (15:00) has passed.' };
  const list = payables().filter(i => ids.includes(i.id));
  if (!list.length) return { ok: false, msg: 'Pick at least one invoice.' };
  let paid = 0, disc = 0;
  for (const inv of list) {
    const d = discountOf(inv);
    if (inv.fraudRoute) {
      // the money goes to the fraudster's account; the real supplier is still owed
      post(G.gl, G.t, 'pay', `Payment ${inv.ref} to new account ${inv.bankChange?.acct}`, { 6900: inv.payable - d, 1010: -(inv.payable - d) });
      G.fin.fraudPaid++;
    } else {
      post(G.gl, G.t, 'pay', `Payment ${inv.ref} to ${supplierName(inv.sup)}`, { 2000: inv.payable, 1010: -(inv.payable - d), 7000: -d });
    }
    if (d) G.fin.discountsTaken += d;
    inv.status = 'paid';
    inv.paidAt = G.t;
    paid += inv.payable - d;
    disc += d;
    bankLater(20 + Math.floor(Math.random() * 15), 'payment', -(inv.payable - d), `Payment to ${inv.fraudRoute ? `account ${inv.bankChange?.acct}` : supplierName(inv.sup)} ${inv.ref}`, inv.id);
  }
  const bank = balance(G.gl, 1010);
  if (bank < BUFFER) G.fin.bufferBreach = true;
  changed();
  return { ok: true, msg: `Released ${fmt(paid)}${disc ? `, taking ${fmt(disc)} in early-payment discounts` : ''}. Bank now ${fmt(bank)}${bank < BUFFER ? ', below the $2,000 buffer' : ''}.` };
}

/** End of day: late fees, missed discounts and credit holds on what was left unpaid. */
export function closeAp() {
  for (const inv of payables()) {
    if (inv.discIn === 0) G.fin.discountsMissed++;
    if (inv.dueIn <= 0) {
      const fee = Math.round(inv.payable * LATE_FEE);
      post(G.gl, G.t, 'close', `Late fee on ${inv.ref}`, { 7200: fee, 2000: -fee });
      G.fin.lateFees++;
      if (inv.sup === 'std' && inv.dueIn <= -5) G.fin.creditHold = true;
    }
  }
}

export interface PayRow { inv: Invoice; discount: Cents; tag: 'discount' | 'overdue' | 'due' | 'later' }
export function paymentRows(): PayRow[] {
  return payables().map(inv => {
    const discount = discountOf(inv);
    const tag: PayRow['tag'] = inv.dueIn < 0 ? 'overdue' : discount && inv.discIn === 0 ? 'discount' : inv.dueIn <= 2 ? 'due' : 'later';
    return { inv, discount, tag };
  }).sort((a, b) => a.inv.dueIn - b.inv.dueIn);
}

// ------------------------------------------------------------------ cash forecast
export interface ForecastDay { label: string; open: Cents; inflow: Cents; outflow: Cents; close: Cents; notes: string[] }

/** Average takings per trading day, from today's pace (or a planning figure early in the day). */
function dailyTakings() {
  const elapsed = Math.max(0, Math.min(1, (G.t - 540) / 480));
  const plan = 62000;
  const card = elapsed > 0.2 ? balance(G.gl, 1020) + settledToday() : 0;
  const pace = elapsed > 0.2 ? Math.round(card / elapsed) : Math.round(plan * 0.62);
  return { card: pace, cash: Math.round(pace * 0.6) };
}
const settledToday = () => G.gl.entries.filter(e => e.src === 'card').reduce((s, e) => s - (e.lines[1020] ?? 0), 0);

export function cashForecast(days = 7): ForecastDay[] {
  const out: ForecastDay[] = [];
  const t = dailyTakings();
  let bal = balance(G.gl, 1010);
  const due = payables();
  const wagesWeek = 420000;
  for (let k = 0; k < days; k++) {
    const date = gameDate(G.day + k) as Date;
    const notes: string[] = [];
    let inflow = 0, outflow = 0;
    if (k === 0) {
      const leftToSettle = G.t < 16 * 60 ? balance(G.gl, 1020) + Math.round(t.card * Math.max(0, (16 * 60 - G.t) / 480)) : 0;
      inflow += leftToSettle;
      if (leftToSettle) notes.push('Card settlements');
    } else {
      inflow += t.card + t.cash;
      notes.push('Takings');
    }
    for (const inv of due) {
      const payDay = inv.discIn != null && inv.discIn >= 0 ? inv.discIn : Math.max(0, inv.dueIn);
      if (payDay === k) { outflow += inv.payable - discountOf(inv); }
    }
    if (outflow) notes.push('Supplier invoices');
    if (date.getDay() === 5) { outflow += wagesWeek; notes.push('Payroll'); }
    if (date.getDate() === 1) { outflow += 240000; notes.push('Rent'); }
    const open = bal;
    bal = bal + inflow - outflow;
    out.push({ label: date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' }), open, inflow, outflow, close: bal, notes });
  }
  return out;
}

// ------------------------------------------------------------------ budget
export function budgetRows() {
  const spentPo = Math.round(G.proc.spent * 100);
  return [
    { name: 'Purchasing (your POs)', budget: Math.round(G.proc.budget * 100), actual: spentPo },
    { name: 'Repairs and maintenance', budget: 12000, actual: balance(G.gl, 6100) },
    { name: 'IT and communications', budget: 6000, actual: balance(G.gl, 6200) },
    { name: 'Card fees', budget: 1200, actual: balance(G.gl, 6300) },
    { name: 'Utilities', budget: 11000, actual: balance(G.gl, 6600) },
  ];
}

// ------------------------------------------------------------------ price protection (caps)
export interface CapPosition {
  id: string; inst: string; strikePct: number; ref: number; notional: Cents; premium: Cents;
  boughtDay: number; expiryDay: number; settled?: boolean; payout?: Cents; expensed?: boolean;
}
export interface CapQuote { inst: string; strikePct: number; days: number; notional: Cents; premium: Cents; fair: Cents; probPay: number; paths: number; ms: number; engine: string }

/** Monte Carlo inputs for every instrument: daily volatility, news jumps, market factor and commodity links. */
export function mcInputs(): Float32Array {
  const a = new Float32Array(N_INST * 8);
  INSTRUMENTS.forEach((x, i) => {
    const drv = x.driver ? IDX[x.driver.id] : -1;
    a.set([x.dailyVol * 1.15, x.kind === 'commodity' ? 0.12 : 0.06, 0, x.kind === 'commodity' ? 0.06 : 0.04, x.beta ?? 0, drv, x.driver?.link ?? 0, 0], i * 8);
  });
  return a;
}
export const SIGMA_M = 0.007;

/** Purchases exposed to a commodity over the next n days, at today's contract prices. */
export function exposure(inst: string, days: number): Cents {
  let perDay = 0;
  for (const [sku, ex] of Object.entries(EXPOSURE)) {
    const w = ex.find(([c]) => c === inst)?.[1] ?? 0;
    if (w) perDay += dailyUnits(sku) * unitCost(sku, 'std') * w;
  }
  return Math.round(perDay * days);
}

export async function quoteCap(inst: string, strikePct: number, days: number, notional: Cents): Promise<CapQuote> {
  const r = await monteCarlo({ seed: (G.mkt.seed + G.t * 31 + IDX[inst]) >>> 0, days, inst: mcInputs(), sigmaM: SIGMA_M });
  const i = IDX[inst];
  let sum = 0, hits = 0;
  for (let p = 0; p < r.paths; p++) {
    const pay = Math.max(0, Math.exp(r.returns[p * MAX_INST + i]) - (1 + strikePct));
    sum += pay;
    if (pay > 0) hits++;
  }
  const fair = Math.round((sum / r.paths) * notional);
  const premium = Math.round(fair * 1.15) + 50;   // PlormRisk's margin: 15% plus a 50-cent fee
  return { inst, strikePct, days, notional, premium, fair, probPay: hits / r.paths, paths: r.paths, ms: r.ms, engine: compute.status.label };
}

export function buyCap(q: CapQuote): { ok: boolean; msg: string } {
  if (G.mode === 'demo') return { ok: false, msg: 'Not in the demo.' };
  const limit = exposure(q.inst, q.days);
  const breach = q.notional > limit;
  if (breach) G.fin.capBreach = true;
  const id = `CAP-${(G.fin.capsBought++) + 1}`;
  post(G.gl, G.t, 'cap', `${id}: ${q.inst} cap +${Math.round(q.strikePct * 100)}%, ${q.days} days`, { 1300: q.premium, 1010: -q.premium });
  bankLater(5, 'cap', -q.premium, `PlormRisk premium ${id}`, id);
  const pos: CapPosition = { id, inst: q.inst, strikePct: q.strikePct, ref: G.mkt.px[IDX[q.inst]], notional: q.notional, premium: q.premium, boughtDay: G.day, expiryDay: G.day + q.days - 1 };
  capList().push(pos);
  changed();
  return { ok: true, msg: `${id} bought for ${fmt(q.premium)}.${breach ? ' This covers more than the store buys: Omar flags it as speculation.' : ''}` };
}

/** Caps live in the career save (or in today's shift for quick shifts). */
export function capList(): CapPosition[] {
  if (G.mode === 'career') return (CAREER.caps ??= []);
  return (G.fin.quickCaps ??= []);
}

/**
 * At close: premiums of caps bought today are expensed (a cap that outlives the day carries no balance into
 * tomorrow's books), and caps expiring today pay out if the index ended above the cap.
 */
export function settleCaps() {
  for (const c of capList()) {
    if (c.settled) continue;
    if (c.boughtDay === G.day && !c.expensed) {
      post(G.gl, G.t, 'cap', `${c.id} premium expensed`, { 7100: c.premium, 1300: -c.premium });
      c.expensed = true;
    }
    if (c.expiryDay > G.day) continue;
    const now = G.mkt.px[IDX[c.inst]];
    const payout = Math.round(Math.max(0, now / c.ref - (1 + c.strikePct)) * c.notional);
    c.settled = true;
    c.payout = payout;
    if (payout) {
      post(G.gl, G.t, 'cap', `${c.id} expired above the cap: payout`, { 1010: payout, 7100: -payout });
      bankLater(5, 'cap', payout, `PlormRisk payout ${c.id}`, c.id);
      toast(`${c.id} paid out ${fmt(payout)}`, 'ok');
    }
  }
}

/** One-day 95% value at risk of the player's holdings, from Monte Carlo paths. */
export async function valueAtRisk(holdings: Record<string, number>): Promise<{ var95: number; worst: number; paths: number }> {
  const r = await monteCarlo({ seed: (G.mkt.seed ^ 0x5a5a) >>> 0, days: 1, inst: mcInputs(), sigmaM: SIGMA_M });
  const pnl = new Float64Array(r.paths);
  for (let p = 0; p < r.paths; p++) {
    let v = 0;
    for (const [id, qty] of Object.entries(holdings)) v += qty * G.mkt.px[IDX[id]] * (Math.exp(r.returns[p * MAX_INST + IDX[id]]) - 1);
    pnl[p] = v;
  }
  pnl.sort();
  return { var95: -pnl[Math.floor(r.paths * 0.05)], worst: -pnl[0], paths: r.paths };
}
