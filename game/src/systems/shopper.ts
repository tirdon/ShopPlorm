// Shopper profiles, mood bookkeeping and the end-of-visit accounting.
import { PRODUCTS, P, AGE_LIMIT, FIRST_NAMES, LAST_NAMES } from '../data/catalog.ts';
import { G } from '../core/state.ts';
import { randi, randf, chance, pick, weighted } from '../core/rng.ts';
import { clamp, gameDate, addDays, yearsBetween } from '../core/util.ts';
import { emit, changed } from '../core/bus.ts';
import type { Customer } from '../world/customers.ts';
import type { CaseData } from './crm.ts';

export type Intent = 'shop' | 'service';
export type PayMethod = 'card' | 'cash' | 'mobile';
export type CustState = 'enter' | 'browse' | 'shop' | 'toDesk' | 'serviceWait' | 'queue' | 'toCounter' | 'atCounter' | 'exit';
export type Outcome = 'served' | 'lost';
export interface Coupon { sku: string; amount: number; expires: Date; expired: boolean }
/** What a shopper wears, and their size (world/models.ts builds them from it). */
export interface ShopperLook { shirt: string; pants: string; skin: string; hair: string; scale: number }
/** Who a shopper is and what they came for. The world gives them a body and a route when they walk in (world/customers.ts). */
export interface Shopper {
  id: number; intent: Intent; name: string;
  list: string[]; basket: string[]; missed: string[];   // skus wanted, picked up, not found
  age: number; dob: Date; idExpires: Date; idExpired: boolean;
  pay: PayMethod; cash: number; coupon: Coupon | null; look: ShopperLook;
  mood: number; patience: number; notes: string[];
  state: CustState; lane: number | null; queuedAt: number | null; servedAt: number | null;
  spawnedAt: number;
  case?: CaseData;                                       // what a service-desk visitor brings
  caseId?: string;                                       // their open case at the service desk
  finished?: boolean; outcome?: Outcome;
}

let nextCust = 1;

// popularity weights: staples sell more than wine
export const POP: Record<string, number> = { milk: 3, bread: 2.5, banana: 2.5, water: 2.2, cola: 2, chips: 2, apple: 1.8, eggs: 1, yogurt: 1.6, tomato: 1.5 };

export function makeShopper(day: number, intent: Intent = 'shop'): Shopper {
  const today = gameDate(day);
  const n = weighted([1, 2, 3, 4, 5, 6], k => [2, 4, 4, 3, 2, 1][k - 1]);
  const list: string[] = [];
  while (list.length < n) {
    const p = weighted(PRODUCTS, x => (POP[x.id] || 1) * (G.demandMult?.[x.id] ?? 1));
    if (!list.includes(p.id)) list.push(p.id);
  }
  const wantsAlcohol = list.some(s => P[s].age);
  let age = randi(19, 78);
  if (wantsAlcohol && day >= 2 && chance(0.28)) age = randi(16, AGE_LIMIT - 1);
  if (!wantsAlcohol && chance(0.12)) age = randi(14, 18);
  const dob = new Date(today.getFullYear() - age, randi(0, 11), randi(1, 28));
  const realAge = yearsBetween(dob, today);
  const idExpires = chance(day >= 2 ? 0.12 : 0.04) ? addDays(today, -randi(10, 400)) : addDays(today, randi(60, 2000));
  const pay = weighted(['card', 'cash', 'mobile'] as const, k => ({ card: 5, cash: 3, mobile: 2 }[k]));
  const cash = pay === 'cash' ? randf(30, 120) : chance(0.45) ? randf(10, 60) : 0;
  let coupon: Coupon | null = null;
  if (intent === 'shop' && chance(day === 1 ? 0.12 : 0.18)) {
    const cand = list.filter(s => !P[s].age && !P[s].plu);
    const sku = cand.length && chance(0.7) ? pick(cand) : pick(PRODUCTS.filter(p => !p.age && !p.plu)).id;
    const expired = chance(0.3);
    const ex = expired ? addDays(today, -randi(1, 20)) : addDays(today, randi(1, 30));
    coupon = { sku, amount: [0.5, 1, 1.5, 2][randi(0, 3)], expires: ex, expired };
  }
  const look = {
    shirt: pick(['#2d6cdf', '#16a085', '#8e44ad', '#e67e22', '#2c3e50', '#c0392b', '#f1c40f', '#1abc9c', '#e84393', '#6c5ce7', '#00a8ff', '#ff7675']),
    pants: pick(['#2d3436', '#34495e', '#596275', '#3d3d6b', '#6d4c41', '#1e272e']),
    skin: pick(['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac', '#d29f6f']),
    hair: pick(['#2d1b0e', '#4a2c17', '#0f0f0f', '#a0522d', '#d4a76a', '#7f8c8d', '#f5e6c8']),
    scale: randf(0.9, 1.07),
  };
  return {
    id: nextCust++, intent, name: `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`,
    list, basket: [], missed: [], age: realAge, dob, idExpires, idExpired: idExpires < today,
    pay, cash: Math.round(cash * 100) / 100, coupon, look,
    mood: 78, patience: 100, notes: [], state: 'enter', lane: null, queuedAt: null, servedAt: null,
    spawnedAt: G.t,
  };
}

export function adjustMood(c: Shopper | null | undefined, d: number, note?: string | null): void {
  if (!c) return;
  c.mood = clamp(c.mood + d, 0, 100);
  if (note && !c.notes.includes(note)) c.notes.push(note);
}

const PRAISE = ['Found everything, quick checkout.', 'Nice and tidy store today.', 'Friendly staff, easy trip.', 'In and out in no time.'];

export function finishCustomer(c: Customer, outcome: Outcome): void {
  if (c.finished) return;
  c.finished = true;
  c.outcome = outcome;
  c.state = 'exit';
  c.path = null;
  // environment effects felt during the visit
  if (G.env.storeTemp > 24.5) adjustMood(c, -8, 'It was stuffy and hot inside.');
  if (G.env.light < 0.8) adjustMood(c, -6, 'Half the lights were out.');
  if (c.missed.length) adjustMood(c, -12 * c.missed.length, `Couldn’t find ${P[c.missed[0]].name}.`);
  if (outcome === 'lost') c.mood = Math.min(c.mood, 25);
  if (outcome === 'served' && c.intent === 'shop') G.kpi.custServed++;
  if (outcome === 'lost') G.kpi.custLost++;
  G.kpi.moods.push(c.mood);
  const text = c.notes.length ? c.notes[c.notes.length - 1] : c.mood >= 70 ? pick(PRAISE) : 'It was okay.';
  G.crm.feedback.unshift({ t: G.t, name: c.name, mood: Math.round(c.mood), text });
  if (G.crm.feedback.length > 40) G.crm.feedback.pop();
  emit('customer:done', c);
  changed();
}

export function csat(): number {
  const m = G.kpi.moods;
  return m.length ? m.reduce((s, x) => s + x, 0) / m.length : 80;
}
