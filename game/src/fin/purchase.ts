// Suppliers, market-linked quotes and purchase approval limits (GDD section 6).
import { G } from '../core/state.ts';
import { P } from '../data/catalog.ts';
import { levelIndex } from '../core/state.ts';
import { INSTRUMENTS, IDX, EXPOSURE } from '../markets/instruments.ts';
import type { Cents } from './money.ts';

export type SupplierId = 'std' | 'spot' | 'exp';

export interface Supplier {
  id: SupplierId;
  name: string;
  domain: string;
  factor: number;     // cost as a share of retail price
  pass: number;       // share of commodity moves passed into the price
  live: boolean;      // false: price fixed at the 09:00 market open for the day
  short: number;      // chance a line arrives a case or two short
  lead: number | null; // minutes from order to delivery (null: scheduled trucks)
  terms: string;
  dueDays: number;
  discount?: { pct: number; days: number };
  freight: number;    // dollars per delivery at the baseline power price
  card: boolean;      // paid by card when ordered
}

export const SUPPLIERS: Record<SupplierId, Supplier> = {
  std: { id: 'std', name: 'Plorm Distribution', domain: 'plormdistribution.com', factor: 0.55, pass: 0.5, live: false, short: 0.22, lead: null, terms: '2/10 net 30', dueDays: 30, discount: { pct: 0.02, days: 10 }, freight: 0, card: false },
  spot: { id: 'spot', name: 'Harbor Wholesale', domain: 'harborwholesale.com', factor: 0.47, pass: 1, live: true, short: 0.4, lead: 90, terms: 'Net 7', dueDays: 7, freight: 12, card: false },
  exp: { id: 'exp', name: 'QuickShip Express', domain: 'quickship.com', factor: 0.85, pass: 0.3, live: true, short: 0.03, lead: 60, terms: 'Card on order', dueDays: 0, freight: 0, card: true },
};

/** Market factor for a product: 1 + sum of weight x (index / anchor - 1), at the given prices. */
export function marketFactor(sku: string, px: number[]): number {
  let k = 0;
  for (const [c, w] of EXPOSURE[sku] || []) k += w * (px[IDX[c]] / INSTRUMENTS[IDX[c]].start - 1);
  return k;
}

/** Unit cost in cents from a supplier now. */
export function unitCost(sku: string, sup: SupplierId, px: number[] = G.mkt?.px ?? INSTRUMENTS.map(x => x.start)): Cents {
  const s = SUPPLIERS[sup];
  const ref = s.live ? px : G.mkt?.open ?? px;
  return Math.round(P[sku].price * 100 * s.factor * (1 + s.pass * marketFactor(sku, ref)));
}

/** Freight charged per delivery, in cents (follows the power price). */
export function freight(sup: SupplierId): Cents {
  const s = SUPPLIERS[sup];
  if (!s.freight) return 0;
  const e = IDX.ENERGY;
  const k = G.mkt ? G.mkt.px[e] / INSTRUMENTS[e].start : 1;
  return Math.round(s.freight * 100 * (0.6 + 0.4 * k));
}

export interface Quote { sup: SupplierId; unit: Cents; total: Cents; freight: Cents; eta: number | null; note: string }

/** What each supplier would charge for `cases` cases of sku right now. */
export function quotes(sku: string, cases: number, nextTruck: number | null): Quote[] {
  const qty = P[sku].caseQty * cases;
  return (Object.keys(SUPPLIERS) as SupplierId[]).map(sup => {
    const s = SUPPLIERS[sup];
    const unit = unitCost(sku, sup);
    const fr = freight(sup);
    const eta = s.lead == null ? nextTruck : G.t + s.lead;
    const note = s.lead == null ? (nextTruck ? `Truck ${fmtClock(nextTruck)}` : 'No more trucks today') : `About ${s.lead} min`;
    return { sup, unit, total: unit * qty + fr, freight: fr, eta, note };
  });
}

const fmtClock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;

export const LIMITS = [150, 300, 600, 1200, 2500, 5000];

/** Largest purchase order you can approve yourself, in dollars. */
export function approvalLimit(): number {
  if (G.mode !== 'career') return 600;
  return LIMITS[levelIndex()] ?? 150;
}
