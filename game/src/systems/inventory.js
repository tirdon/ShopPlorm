// WMS: shelf stock, backroom stock (recorded vs. actual), restocking and spoilage.
import { PRODUCTS, P } from '../data/catalog.js';
import { G } from '../core/state.js';
import { randi, randf, sample } from '../core/rng.js';
import { toast, sfx, changed } from '../core/bus.js';
import { postShrink } from '../fin/close.ts';

export function initInventory(day, mode) {
  G.inv = {};
  const scarce = new Set(sample(PRODUCTS.map(p => p.id), mode === 'demo' ? 0 : 3));
  for (const p of PRODUCTS) {
    const fill = mode === 'demo' ? randf(0.7, 1) : day === 1 ? randf(0.55, 1) : randf(0.3, 1);
    const shelf = Math.round(p.cap * fill);
    const cases = scarce.has(p.id) ? 0 : randi(1, 3);
    const back = cases * p.caseQty;
    G.inv[p.id] = { shelf, back, backActual: back, sold: 0, missed: 0, spoiled: 0 };
  }
  if (day === 1 && mode === 'career') {
    // the tutorial needs a near-empty milk shelf later and an empty cola backroom
    G.inv.milk.back = G.inv.milk.backActual = 24;
    G.inv.cola.back = G.inv.cola.backActual = 0;
  }
}

export const shelf = sku => G.inv[sku]?.shelf ?? 0;

export function takeFromShelf(sku) {
  const s = G.inv[sku];
  if (!s || s.shelf <= 0) { if (s) s.missed++; G.kpi.oosEvents++; return false; }
  s.shelf--; s.sold++;
  if (s.shelf === 0) toast(`${P[sku].name} just sold out on the shelf`, 'warn', { pin: `slot:${sku}` });
  changed();
  return true;
}

export function pickCase(sku) {
  const s = G.inv[sku], p = P[sku];
  if (!s) return 0;
  if (s.backActual <= 0) {
    if (s.back > 0) {
      G.kpi.phantom++;
      toast(`Records said ${s.back} ${p.name} in the backroom, but the rack is empty. Record corrected.`, 'warn');
      postShrink(sku, s.back, 'phantom stock, the rack was empty');
      s.back = 0;
      changed();
    }
    return 0;
  }
  const qty = Math.min(p.caseQty, s.backActual);
  s.backActual -= qty;
  if (s.back < qty) {
    // physical stock existed that the records did not know about
    s.back = 0;
  } else s.back -= qty;
  changed();
  return qty;
}

export function returnToBack(sku, qty) {
  const s = G.inv[sku];
  s.back += qty; s.backActual += qty;
  changed();
}

export function restock(sku, qty) {
  const s = G.inv[sku], p = P[sku];
  const moved = Math.max(0, Math.min(qty, p.cap - s.shelf));
  s.shelf += moved;
  if (moved) sfx('thud');
  changed();
  return moved;
}

export function spoil(sku, n = 1) {
  const s = G.inv[sku];
  const k = Math.min(n, s.shelf);
  if (k <= 0) return 0;
  s.shelf -= k; s.spoiled += k;
  G.kpi.spoiled += k;
  postShrink(sku, k, 'spoiled');
  changed();
  return k;
}

export function receiveIntoBack(sku, recordedQty, actualQty) {
  const s = G.inv[sku];
  s.back += recordedQty; s.backActual += actualQty;
  changed();
}

export function osa() {
  let ok = 0;
  for (const p of PRODUCTS) if (G.inv[p.id].shelf > 0) ok++;
  return ok / PRODUCTS.length;
}

export function lowStock() {
  return PRODUCTS.map(p => ({ p, s: G.inv[p.id], ratio: G.inv[p.id].shelf / p.cap }))
    .sort((a, b) => a.ratio - b.ratio);
}

export function onMinuteInventory() {
  G.kpi.osaSum += osa();
  G.kpi.osaSamples++;
}
