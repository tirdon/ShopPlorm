// Demand to closing time, per product, from the demand_mc kernel (GDD sections 4.2 and 9).
import { G, CFG } from '../core/state.ts';
import { PRODUCTS, P, TAX } from '../data/catalog.ts';
import { POP } from '../systems/shopper.ts';
import { rush, shoppersPerHour } from '../systems/director.ts';
import { onOrder } from '../systems/procurement.ts';
import { demandForecast, compute } from '../gpu/engine.ts';
import { DEMAND_BINS } from '../gpu/model.ts';
import type { Cents } from './money.ts';

const BASKET: [number, number][] = [[1, 2], [2, 4], [3, 4], [4, 3], [5, 2], [6, 1]];

/**
 * Chance that a shopper's list includes each product. Lists draw distinct products by popularity, which is close
 * to Poisson sampling: pi_j = 1 - exp(-L w_j), with L chosen so the expected list length is n.
 */
const inclusion: Record<string, number> = (() => {
  const w = PRODUCTS.map((p: { id: string }) => (POP as Record<string, number>)[p.id] || 1);
  const total = BASKET.reduce((s, [, k]) => s + k, 0);
  const pi = new Array(w.length).fill(0);
  for (const [n, k] of BASKET) {
    let lo = 0, hi = 10;
    for (let it = 0; it < 60; it++) {
      const mid = (lo + hi) / 2;
      const len = w.reduce((s: number, x: number) => s + 1 - Math.exp(-mid * x), 0);
      if (len < n) lo = mid; else hi = mid;
    }
    w.forEach((x: number, j: number) => { pi[j] += (k / total) * (1 - Math.exp(-lo * x)); });
  }
  return Object.fromEntries(PRODUCTS.map((p: { id: string }, j: number) => [p.id, pi[j]]));
})();

export const inclusionOf = (sku: string) => inclusion[sku];

/** Rush-weighted shopping minutes in a full trading day (09:00 to last entry). */
const RUSH_DAY = (() => { let s = 0; for (let t = 540; t < 16 * 60 + 40; t++) s += rush(t); return s; })();

/** Expected units sold per full trading day. */
export function dailyUnits(sku: string): number {
  const cph = G.day ? shoppersPerHour(G.day, G.mode) : 5;
  return (cph / 60) * RUSH_DAY * inclusion[sku] * (G.demandMult?.[sku] ?? 1);
}

export interface SkuForecast {
  sku: string; mean: number; p50: number; p90: number; stock: number;
  sellOutProb: number; sellOutAt: number | null; lostUnits: number; suggestCases: number;
}
export interface Forecast { t: number; rows: Record<string, SkuForecast>; scenarios: number; ms: number; engine: string; revenue: Cents }

let running = false;

/** Runs the forecast from now to the last entry and stores it in G.fc. */
export async function refreshForecast(): Promise<Forecast | null> {
  if (running || !G.inv || G.t >= CFG.LAST_ENTRY) return G.fc ?? null;
  running = true;
  const sid = G.sid;
  try {
    const start = Math.ceil(G.t);
    const blocks: number[] = [];
    const blockStart: number[] = [];
    for (let b0 = start; b0 < CFG.LAST_ENTRY; b0 += 15) {
      let w = 0;
      for (let t = b0; t < Math.min(b0 + 15, CFG.LAST_ENTRY); t++) w += rush(t);
      blocks.push(w);
      blockStart.push(b0);
    }
    if (!blocks.length) return null;
    const cph = shoppersPerHour(G.day, G.mode);
    const stock = (id: string) => G.inv[id].shelf + G.inv[id].back + onOrder(id);
    const sku = new Float32Array(PRODUCTS.length * 4);
    PRODUCTS.forEach((p: { id: string }, j: number) => sku.set([(cph / 60) * inclusion[p.id], stock(p.id), G.demandMult?.[p.id] ?? 1, 0], j * 4));
    const r = await demandForecast({ seed: (G.mkt?.seed ?? 1) ^ Math.floor(G.t), sku, blocks: Float32Array.from(blocks), trafficSd: 0.15 });
    if (G.sid !== sid) return null;
    const nB = blocks.length;
    const rows: Record<string, SkuForecast> = {};
    let revenue = 0;
    PRODUCTS.forEach((p: { id: string; caseQty: number; price: number }, j: number) => {
      const h = r.hist.subarray(j * DEMAND_BINS, (j + 1) * DEMAND_BINS);
      const s = stock(p.id);
      let cum = 0, p50 = 0, p90 = 0, mean = 0, lost = 0, sold = 0;
      for (let u = 0; u < DEMAND_BINS; u++) {
        const c = h[u];
        if (!c) continue;
        const prev = cum;
        cum += c;
        if (prev < r.scenarios * 0.5 && cum >= r.scenarios * 0.5) p50 = u;
        if (prev < r.scenarios * 0.9 && cum >= r.scenarios * 0.9) p90 = u;
        mean += u * c;
        lost += Math.max(0, u - s) * c;
        sold += Math.min(u, s) * c;
      }
      mean /= r.scenarios; lost /= r.scenarios; sold /= r.scenarios;
      const so = r.sellOut.subarray(j * (nB + 1), (j + 1) * (nB + 1));
      const never = so[nB] / r.scenarios;
      let acc = 0, at: number | null = null;
      for (let b = 0; b < nB; b++) { acc += so[b]; if (acc >= r.scenarios * 0.5) { at = blockStart[b]; break; } }
      rows[p.id] = {
        sku: p.id, mean, p50, p90, stock: s, sellOutProb: 1 - never, sellOutAt: at, lostUnits: lost,
        suggestCases: Math.ceil(Math.max(0, p90 - s) / p.caseQty),
      };
      revenue += Math.round(sold * p.price * 100 * (1 + TAX));
    });
    G.fc = { t: G.t, rows, scenarios: r.scenarios, ms: r.ms, engine: compute.status.label, revenue };
    return G.fc;
  } catch (err) {
    console.error('forecast failed', err);
    return null;
  } finally {
    running = false;
  }
}

export const forecastFor = (sku: string) => G.fc?.rows[sku] ?? null;
void P;
