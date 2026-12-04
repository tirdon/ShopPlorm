// Purchasing: purchase orders, scheduled trucks, express couriers and goods receipt at the dock.
import { PRODUCTS, P } from '../data/catalog.js';
import { G, nextId, hasPerk } from '../core/state.js';
import { chance, randi } from '../core/rng.js';
import { toast, sfx, changed } from '../core/bus.js';
import { receiveIntoBack } from './inventory.js';
import { fmtTime } from '../core/util.js';

export const SUPPLIERS = {
  std: { name: 'Plorm Distribution', note: 'Next scheduled truck', markup: 0.55 },
  exp: { name: 'QuickShip Express', note: 'Courier in about 60 min', markup: 0.85 },
};
export const TRUCKS = [10 * 60 + 30, 14 * 60 + 30];
const CUTOFF = 30;

export function initProcurement(day, mode) {
  G.proc = { budget: 400 + Math.min(day, 6) * 60, spent: 0, pos: [], trucks: TRUCKS.map(t => ({ t, done: false })), truckHere: false };
  if (mode === 'demo') return;
  // HQ pre-orders a replenishment that rides the first truck
  const lines = PRODUCTS.filter(p => G.inv[p.id].back <= p.caseQty && p.id !== 'cola')
    .slice(0, 5).map(p => ({ sku: p.id, cases: 2 }));
  if (!lines.length) lines.push({ sku: 'water', cases: 2 });
  G.proc.pos.push(makePO(lines, 'std', true, 'HQ auto-replenishment'));
}

function unitCost(sku, supplier) { return P[sku].price * SUPPLIERS[supplier].markup; }
export function poCost(sku, cases, supplier) { return Math.round(unitCost(sku, supplier) * P[sku].caseQty * cases * 100) / 100; }

function makePO(lines, supplier, auto, note) {
  const ls = lines.map(l => ({ sku: l.sku, cases: l.cases, actual: l.cases, counted: false }));
  const cost = auto ? 0 : ls.reduce((s, l) => s + poCost(l.sku, l.cases, supplier), 0);
  const nextTruck = G.proc?.trucks?.find(tr => !tr.done && tr.t - CUTOFF >= G.t);
  return {
    id: nextId('PO'), lines: ls, supplier, cost, auto: !!auto, note: note || '',
    createdAt: G.t, status: 'ordered',
    eta: supplier === 'exp' ? G.t + 60 : nextTruck ? nextTruck.t : null,
  };
}

export function createPO(sku, cases, supplier) {
  const cost = poCost(sku, cases, supplier);
  if (cost > G.proc.budget - G.proc.spent) return { ok: false, msg: 'Over today’s purchasing budget.' };
  const po = makePO([{ sku, cases }], supplier, false);
  po.cost = cost;
  G.proc.spent += cost;
  G.proc.pos.push(po);
  toast(`${po.id} sent to ${SUPPLIERS[supplier].name}: ${cases} × ${P[sku].name} case${cases > 1 ? 's' : ''}${po.eta ? `, due ${fmtTime(po.eta)}` : ', after the last truck'}`, 'ok');
  sfx('chime');
  changed();
  return { ok: true, po };
}

export const onOrder = sku => G.proc.pos.filter(p => p.status !== 'received')
  .reduce((n, p) => n + p.lines.filter(l => l.sku === sku).reduce((a, l) => a + l.cases * P[sku].caseQty, 0), 0);

function arrive(po) {
  po.status = 'arrived';
  po.arrivedAt = G.t;
  for (const l of po.lines) if (chance(0.25) && l.cases > 1) l.actual = l.cases - randi(1, Math.min(2, l.cases - 1));
}

export function onMinuteProcurement(t) {
  for (const tr of G.proc.trucks) {
    if (tr.done || t < tr.t) continue;
    tr.done = true;
    const loads = G.proc.pos.filter(p => p.status === 'ordered' && p.supplier === 'std' && p.createdAt <= tr.t - CUTOFF);
    loads.forEach(arrive);
    if (loads.length) {
      toast(`Truck at the dock with ${loads.length} purchase order${loads.length > 1 ? 's' : ''} to receive`, 'info', { pin: 'dock' });
      sfx('chime');
    }
  }
  for (const po of G.proc.pos) {
    if (po.status === 'ordered' && po.supplier === 'exp' && t >= po.eta) {
      arrive(po);
      toast(`QuickShip van at the dock: ${po.id}`, 'info', { pin: 'dock' });
    }
  }
  G.proc.truckHere = G.proc.pos.some(p => p.status === 'arrived');
  if (hasPerk('reorder') && t % 60 === 0) autoReorder();
}

function autoReorder() {
  for (const p of PRODUCTS) {
    const s = G.inv[p.id];
    if (s.back < p.caseQty && onOrder(p.id) === 0 && G.proc.trucks.some(tr => !tr.done && tr.t - CUTOFF >= G.t)) {
      const r = createPO(p.id, 2, 'std');
      if (r.ok) r.po.note = 'Auto-reorder';
      else break;
    }
  }
}

export const dockPOs = () => G.proc.pos.filter(p => p.status === 'arrived');

export function countLine(po, idx) {
  const l = po.lines[idx];
  l.counted = true;
  changed();
  return l.actual;
}

export function receivePO(po) {
  let blind = 0, short = 0;
  for (const l of po.lines) {
    const unit = P[l.sku].caseQty;
    const recorded = (l.counted ? l.actual : l.cases) * unit;
    receiveIntoBack(l.sku, recorded, l.actual * unit);
    if (!l.counted) { blind++; if (l.actual < l.cases) G.kpi.phantom++; } else G.kpi.receiveCounted++;
    if (l.actual < l.cases) short++;
  }
  po.status = 'received';
  po.receivedAt = G.t;
  G.kpi.receipts++;
  G.kpi.receiveBlind += blind;
  G.proc.truckHere = G.proc.pos.some(p => p.status === 'arrived');
  sfx('success');
  changed();
  return { blind, short };
}
