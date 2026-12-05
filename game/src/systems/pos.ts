// Point of sale: lanes, queues, the player's transactions at Lane 1, and Mia's automatic Lane 2.
import { P, TAX, AGE_LIMIT } from '../data/catalog.ts';
import { G, R, nextId } from '../core/state.ts';
import { chance } from '../core/rng.ts';
import { toast, sfx, changed, emit } from '../core/bus.ts';
import { round2, yearsBetween, gameDate } from '../core/util.ts';
import { ciEffect, anyEffect } from './itsm.ts';
import { assetDown } from './cmms.ts';
import { adjustMood, finishCustomer } from './shopper.ts';
import { postSale } from '../fin/close.ts';
import type { Mode } from '../core/state.ts';
import type { Product } from '../data/catalog.ts';
import type { Shopper, Coupon, PayMethod } from './shopper.ts';
import type { Customer } from '../world/customers.ts';

export type ItemState = 'belt' | 'scanned' | 'refused';
export interface TxnItem { i: number; sku: string; state: ItemState }
/** A rung-up line. of is the item on the belt it was keyed for: a wrong PLU charges another product. */
export interface TxnLine { sku: string; name: string; price: number; wrong: boolean; of: string }
export type CardResult = 'offline' | 'reader' | 'timeout' | 'declined' | 'approved';
export type TxnStage = 'scan' | PayMethod | 'walkout';
export interface Txn {
  id: string; cust: number; startedAt: number;
  items: TxnItem[]; lines: TxnLine[];
  age: { i: number } | null;        // an age-restricted item waiting for the ID check
  stage: TxnStage;
  coupon: (Coupon & { state: 'pending' | 'applied' | 'declined'; loss?: boolean }) | null;
  pay: PayMethod; cashGiven: number; change: number[]; card: CardResult | null;
  ageNote: { dob: Date; expires: Date; today: Date };
}
export interface Lane {
  id: number; open: boolean;
  queue: number[];                  // customer ids, head first
  counter: number | null;           // the customer being served
  txn: Txn | null; timer: number;
  auto: boolean;                    // a coworker runs it
  miaBreak?: boolean;
}
export interface Drawer { float: number; cash: number }
export interface TxnResult { total: number; variance: number; receipt: boolean; wrong: boolean }

export const DENOMS = [20, 10, 5, 1, 0.25, 0.1, 0.05, 0.01];
export const custById = (id: number) => R.customers.find(c => c.id === id);
/** The shopper a sale is for: they stay in the store until the sale ends or they give up, which ends it too. */
const shopperOf = (t: Txn): Customer => custById(t.cust)!;

export function initPOS(mode: Mode): void {
  G.lanes = {
    1: { id: 1, open: mode === 'demo', queue: [], counter: null, txn: null, timer: 0, auto: mode === 'demo' },
    2: { id: 2, open: true, queue: [], counter: null, txn: null, timer: 0, auto: true, miaBreak: false },
  };
  G.drawer = { float: 150, cash: 150 };
}

// ---------- lane status
export function laneStall(n: number): string | null {
  const L = G.lanes[n];
  if (ciEffect(`POS-${n}`) === 'laneDown') return 'POS frozen';
  if (n === 2 && L.miaBreak) return 'Mia on break';
  if (n === 2 && anyEffect('miaLock')) return 'Mia locked out';
  if (n === 1 && !L.auto && !L.open && L.counter) return 'Lane closed';
  return null;
}
export function laneIssues(n: number): [ci: string, text: string][] {
  const out: [string, string][] = [];
  if (ciEffect(`POS-${n}`)) out.push(['POS-' + n, 'Terminal frozen']);
  if (ciEffect(`PR-${n}`)) out.push(['PR-' + n, 'Printer down']);
  if (ciEffect(`CR-${n}`)) out.push(['CR-' + n, 'Card reader down']);
  if (assetDown(`CV-${n}`)) out.push(['CV-' + n, 'Conveyor stopped']);
  if (!G.env.network) out.push(['SW-1', 'Network down']);
  return out;
}
export const laneSlow = (n: number): boolean => assetDown(`CV-${n}`);
const laneOpenForJoin = (n: number): boolean => (n === 1 ? G.lanes[1].open : !G.lanes[2].miaBreak);

export function chooseLane(): number {
  const opts = [1, 2].filter(laneOpenForJoin);
  if (!opts.length) return 2;
  let best = opts[0], bestScore = Infinity;
  // onboarding: while the trainee is learning the till, shoppers lean towards Lane 1
  const learning = G.guide && !G.guide.done.includes('serve');
  for (const n of opts) {
    const L = G.lanes[n];
    const score = L.queue.length + (L.counter ? 1 : 0) + (laneStall(n) ? 3 : 0) + (n === 2 ? 0.1 : 0) - (n === 1 && learning ? 2.5 : 0);
    if (score < bestScore) { best = n; bestScore = score; }
  }
  return best;
}

export function joinQueue(c: Shopper, n: number): void {
  c.lane = n;
  G.lanes[n].queue.push(c.id);
  if (c.queuedAt == null) c.queuedAt = G.t;
  changed();
}
export function leaveLane(c: Shopper): void {
  for (const L of Object.values(G.lanes)) {
    L.queue = L.queue.filter(id => id !== c.id);
    if (L.counter === c.id) { L.counter = null; L.txn = null; L.timer = 0; }
  }
  changed();
}
export const queueIndex = (c: Shopper): number => (c.lane ? G.lanes[c.lane].queue.indexOf(c.id) : -1);

// switch lanes if the other one is much shorter (called by shoppers every few seconds)
export function maybeSwitch(c: Shopper): boolean {
  if (c.lane == null) return false;
  const other = c.lane === 1 ? 2 : 1;
  if (!laneOpenForJoin(other)) return false;
  const mine = G.lanes[c.lane], theirs = G.lanes[other];
  const myPos = mine.queue.indexOf(c.id);
  if (myPos < 0) return false;
  const stalled = !!laneStall(c.lane) || (c.lane === 1 && !G.lanes[1].open);
  const theirLen = theirs.queue.length + (theirs.counter ? 1 : 0);
  if ((stalled && theirLen <= myPos + 1) || theirLen + 2 <= myPos) {
    mine.queue.splice(myPos, 1);
    joinQueue(c, other);
    return true;
  }
  return false;
}

// move the head of each queue to the counter when it frees up
export function advanceQueues(): void {
  for (const L of Object.values(G.lanes)) {
    if (!L.counter && L.queue.length) {
      const c = custById(L.queue[0]);
      if (!c) { L.queue.shift(); continue; }
      L.queue.shift();
      L.counter = c.id;
      c.state = 'toCounter';
      c.path = null;
      changed();
    }
  }
}

export function cardBlocked(n: number): 'offline' | 'reader' | null {
  if (!G.env.network) return 'offline';
  if (ciEffect(`CR-${n}`)) return 'reader';
  return null;
}

// ---------- Mia (and the demo cashier on Lane 1)
export function tickPOS(dtMin: number): void {
  advanceQueues();
  for (const L of Object.values(G.lanes)) {
    if (!L.auto || !L.counter) continue;
    const c = custById(L.counter);
    if (!c || c.state !== 'atCounter') continue;
    if (laneStall(L.id)) continue;
    if (c.servedAt == null) startService(c);
    let need = 5 + c.basket.length * 1.6;
    if (laneSlow(L.id)) need *= 1.5;
    if (ciEffect(`PR-${L.id}`)) need += 3;
    if (anyEffect('slowPay') && c.pay !== 'cash') need += 2;
    L.timer += dtMin;
    if (L.timer < need) continue;
    L.timer = 0;
    autoComplete(L, c);
  }
}

// The wait in line ends when a till starts serving; shoppers who leave unserved record theirs in finishCustomer.
function startService(c: Shopper): void {
  c.servedAt = G.t;
  const wait = c.servedAt - (c.queuedAt ?? c.servedAt);
  G.kpi.waits.push(wait);
  if (wait > 5) adjustMood(c, -Math.min(40, (wait - 5) * 2), wait > 14 ? 'Waited ages at the checkout.' : null);
}

function autoComplete(L: Lane, c: Customer): void {
  const items = c.basket.filter(sku => {
    const p = P[sku];
    if (!p.age) return true;
    const legal = c.age >= AGE_LIMIT && !c.idExpired;
    if (!legal) adjustMood(c, -5);
    return legal;
  });
  const total = round2(items.reduce((s, sku) => s + P[sku].price, 0) * (1 + TAX));
  let pay = c.pay;
  if (pay !== 'cash' && (cardBlocked(L.id) || (pay === 'mobile' && !G.env.network))) {
    if (c.cash >= total) { pay = 'cash'; adjustMood(c, -6, 'Card machine was down, had to dig out cash.'); }
    else {
      G.kpi.lostSales += total;
      adjustMood(c, -35, 'Could not pay by card, left everything behind.');
      leaveLane(c);
      finishCustomer(c, 'lost');
      return;
    }
  }
  if (ciEffect(`PR-${L.id}`)) { adjustMood(c, -5); G.kpi.noReceipt++; }
  recordSale(L.id, total, items.length);
  if (pay === 'cash') G.drawer.cash = round2(G.drawer.cash + total);
  postSale({ lane: L.id, items, sub: round2(items.reduce((s, sku) => s + P[sku].price, 0)), disc: 0, total, pay });
  leaveLane(c);
  finishCustomer(c, 'served');
}

function recordSale(lane: number, total: number, n: number): void {
  G.kpi.revenue += total;
  G.kpi.txns++;
  G.kpi.itemsSold += n;
  if (lane === 1 && !G.lanes[1].auto) { G.kpi.lane1Revenue += total; G.kpi.lane1Txns++; }
  emit('sale', { lane, total });
}

// ---------- the player's transaction at Lane 1
export function counterCustomer(): Customer | null {
  const L = G.lanes[1];
  const c = L.counter ? custById(L.counter) : null;
  return c && c.state === 'atCounter' ? c : null;
}

export function startTxn(): Txn | null {
  const L = G.lanes[1];
  const c = counterCustomer();
  if (!c || L.txn) return L.txn;
  startService(c);
  const today = gameDate(G.day);
  L.txn = {
    id: nextId('TX'), cust: c.id, startedAt: G.t,
    items: c.basket.map((sku, i) => ({ i, sku, state: 'belt' })),
    lines: [], age: null, stage: 'scan',
    coupon: c.coupon ? { ...c.coupon, state: 'pending' } : null,
    pay: c.pay, cashGiven: 0, change: [], card: null,
    ageNote: { dob: c.dob, expires: c.idExpires, today },
  };
  changed();
  return L.txn;
}

export const txn = () => G.lanes[1].txn;

export function scanItem(i: number): { ok: boolean; msg?: string; needPLU?: boolean; age?: boolean } {
  const t = txn(); if (!t || t.stage !== 'scan') return { ok: false };
  if (ciEffect('POS-1') === 'laneDown') { sfx('error'); return { ok: false, msg: 'Terminal frozen.' }; }
  const it = t.items[i]; if (!it || it.state !== 'belt' || t.age) return { ok: false };
  const p = P[it.sku];
  if (p.plu) return { ok: false, needPLU: true };
  if (p.age) { t.age = { i }; sfx('beep'); changed(); return { ok: true, age: true }; }
  addLine(t, it, p);
  return { ok: true };
}
function addLine(t: Txn, it: TxnItem, p: Product, wrong = false): void {
  it.state = 'scanned';
  t.lines.push({ sku: p.id, name: p.name, price: p.price, wrong, of: it.sku });
  sfx('beep');
  changed();
}

export const PLU_LIST = Object.values(P).filter(p => p.plu);
export function keyPLU(i: number, code: string): { ok: boolean; msg?: string; wrong?: boolean } {
  const t = txn(); if (!t) return { ok: false };
  const it = t.items[i];
  const p = PLU_LIST.find(x => x.plu === code);
  if (!p) { sfx('error'); return { ok: false, msg: `PLU ${code || '—'} not found.` }; }
  const wrong = p.id !== it.sku;
  if (wrong) G.kpi.pluErrors++;
  addLine(t, it, p, wrong);
  return { ok: true, wrong };
}

export function ageDecision(approve: boolean): void {
  const t = txn(); if (!t || !t.age) return;
  const c = shopperOf(t);
  const it = t.items[t.age.i];
  const legal = c.age >= AGE_LIMIT && !c.idExpired;
  G.kpi.ageChecks++;
  if (approve) {
    if (!legal) { G.kpi.ageSoldMinor++; toast(c.idExpired ? 'Compliance breach: sold alcohol on an expired ID.' : 'Compliance breach: sold alcohol to a minor.', 'crit'); sfx('error'); }
    addLine(t, it, P[it.sku]);
  } else {
    it.state = 'refused';
    if (legal) { G.kpi.ageWrongRefuse++; adjustMood(c, -15, 'Refused my beer even though I am of age.'); }
    else adjustMood(c, -4);
    sfx('click');
  }
  t.age = null;
  changed();
}

export function couponValid(t: Txn): boolean {
  const cp = t.coupon; if (!cp) return false;
  const inBasket = t.items.some(it => it.sku === cp.sku && it.state === 'scanned');
  return inBasket && !cp.expired;
}
export function couponDecision(apply: boolean): void {
  const t = txn(); if (!t || !t.coupon) return;
  const valid = couponValid(t);
  const c = shopperOf(t);
  t.coupon.state = apply ? 'applied' : 'declined';
  if (apply && !valid) { G.kpi.couponErrors++; t.coupon.loss = true; }
  if (!apply && valid) { G.kpi.couponErrors++; adjustMood(c, -10, 'Would not take my coupon.'); }
  if (apply && valid) adjustMood(c, 3);
  sfx('click');
  changed();
}

export function totals(t = txn()): { sub: number; disc: number; tax: number; total: number } {
  if (!t) return { sub: 0, disc: 0, tax: 0, total: 0 };
  const sub = round2(t.lines.reduce((s, l) => s + l.price, 0));
  const disc = t.coupon && t.coupon.state === 'applied' ? Math.min(t.coupon.amount, sub) : 0;
  const tax = round2((sub - disc) * TAX);
  return { sub, disc, tax, total: round2(sub - disc + tax) };
}

export function readyToPay(t = txn()): boolean {
  if (!t) return false;
  return t.items.every(it => it.state !== 'belt') && !t.age && (!t.coupon || t.coupon.state !== 'pending');
}

export function toPayment(): void {
  const t = txn(); if (!t || !readyToPay(t)) return;
  const c = shopperOf(t);
  if (!t.lines.length) { finishTxn(true); return; }
  t.stage = t.pay;
  if (t.pay === 'cash') offerCash(t, c);
  changed();
}

function offerCash(t: Txn, c: Shopper): void {
  const { total } = totals(t);
  const notes = [5, 10, 20, 50, 100];
  const hand = notes.find(n => n >= total && n <= c.cash) ?? Math.ceil(total);
  t.stage = 'cash';
  t.cashGiven = hand;
  t.change = [];
}

export function chargeCard(): CardResult | 'none' {
  const t = txn(); if (!t) return 'none';
  const blocked = t.stage === 'mobile' ? (!G.env.network ? 'offline' : null) : cardBlocked(1);
  if (blocked) { sfx('error'); t.card = blocked; changed(); return blocked; }
  if (anyEffect('slowPay') && chance(0.45)) { sfx('error'); t.card = 'timeout'; changed(); return 'timeout'; }
  if (chance(0.03)) { sfx('error'); t.card = 'declined'; changed(); return 'declined'; }
  t.card = 'approved';
  sfx('cash');
  changed();
  return 'approved';
}

export function askForCash(): boolean {
  const t = txn(); if (!t) return false;
  const c = shopperOf(t);
  const { total } = totals(t);
  if (c.cash >= total) {
    adjustMood(c, -5, 'Card machine let me down, paid cash.');
    offerCash(t, c);
    changed();
    return true;
  }
  G.kpi.lostSales += total;
  adjustMood(c, -35, 'Could not pay, walked out empty-handed.');
  toast(`${c.name} had no cash and left the basket behind.`, 'warn');
  t.stage = 'walkout';
  changed();
  return false;
}

export const changeSum = (t: Txn | null): number => round2((t?.change || []).reduce((s, v) => s + v, 0));
export const changeDue = (t: Txn): number => round2(t.cashGiven - totals(t).total);
export function addChange(v: number): void { const t = txn(); if (!t) return; t.change.push(v); sfx('coin'); changed(); }
export function undoChange(): void { const t = txn(); if (!t) return; t.change.pop(); changed(); }

export function finishTxn(empty = false): TxnResult | null {
  const L = G.lanes[1];
  const t = L.txn; if (!t) return null;
  const c = shopperOf(t);
  const { total } = totals(t);
  const result: TxnResult = { total, variance: 0, receipt: true, wrong: t.lines.some(l => l.wrong) };
  if (t.stage === 'walkout' || empty) {
    leaveLane(c);
    finishCustomer(c, empty ? 'served' : 'lost');
    return result;
  }
  if (t.stage === 'cash') {
    const due = changeDue(t), given = changeSum(t);
    result.variance = round2(given - due);
    G.kpi.drawerVariance += Math.abs(result.variance);
    G.drawer.cash = round2(G.drawer.cash + t.cashGiven - given);
    if (result.variance < -0.001) adjustMood(c, -12, 'Short-changed me!');
  }
  if (t.coupon?.loss) G.kpi.drawerVariance += t.coupon.amount;
  if (ciEffect('PR-1')) { result.receipt = false; G.kpi.noReceipt++; adjustMood(c, -8, 'No receipt, the printer was broken.'); }
  if (result.wrong) {
    const over = t.lines.filter(l => l.wrong).some(l => l.price > P[l.of].price);
    if (over && chance(0.6)) adjustMood(c, -14, 'Pretty sure I was overcharged for produce.');
  }
  const dur = G.t - t.startedAt;
  if (dur < 9) adjustMood(c, 6, 'Fast, friendly checkout!');
  recordSale(1, total, t.lines.length);
  const tt = totals(t);
  postSale({ lane: 1, items: t.lines.map(l => l.of), sub: tt.sub, disc: tt.disc, total: tt.total, pay: t.stage === 'cash' ? 'cash' : 'card' });
  leaveLane(c);
  finishCustomer(c, 'served');
  sfx('cash');
  return result;
}

// customer at Lane 1 gives up while the player is busy elsewhere
export function lane1Waiting(): number {
  const L = G.lanes[1];
  return L.queue.length + (L.counter ? 1 : 0);
}

export function setLane1Open(open: boolean): void {
  G.lanes[1].open = open;
  toast(open ? 'Lane 1 is open. Shoppers will start queuing.' : 'Lane 1 closed to new shoppers.', 'info');
  sfx('click');
  changed();
}

export function cashOnHandHint(c: Shopper): number { return c.cash; }
export function ageOf(c: Shopper): number { return yearsBetween(c.dob, gameDate(G.day)); }
