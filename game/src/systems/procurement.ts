// Purchasing: requests for quotes, purchase orders, approval limits, scheduled trucks, vans and couriers, and goods
// receipt at the dock. Unit costs follow the commodity markets (src/fin/purchase.ts); receipts post to the ledger.
import { PRODUCTS, P } from '../data/catalog.ts';
import { G, nextId, hasPerk } from '../core/state.ts';
import { chance, randi } from '../core/rng.ts';
import { toast, sfx, changed } from '../core/bus.ts';
import { receiveIntoBack } from './inventory.ts';
import { fmtTime } from '../core/util.ts';
import { SUPPLIERS as SUP, unitCost, freight, approvalLimit } from '../fin/purchase.ts';
import { postReceipt } from '../fin/ap.ts';
import { postPrepaidOrder, recordBuy } from '../fin/close.ts';
import type { Mode } from '../core/state.ts';
import type { SupplierId } from '../fin/purchase.ts';

/** A PO line: cases ordered, actual = what the truck really brought, counted = checked at the dock. */
export interface PoLine { sku: string; cases: number; actual: number; counted: boolean; unit?: number }
export interface PurchaseOrder {
  id: string; lines: PoLine[]; supplier: SupplierId;
  cost: number;       // dollars charged to today's budget
  freight: number;    // dollars
  auto: boolean; note: string;
  createdAt: number; status: 'approval' | 'ordered' | 'arrived' | 'received' | 'rejected'; eta: number | null;
  orderedAt?: number; arrivedAt?: number; receivedAt?: number; approveAt?: number; marketAtOrder?: number[];
}
export interface Truck { t: number; done: boolean }
export interface ProcState { budget: number; spent: number; pos: PurchaseOrder[]; trucks: Truck[]; truckHere: boolean }
export type CreatePoResult = { ok: false; msg: string } | { ok: true; po: PurchaseOrder; pending?: boolean };

export const SUPPLIERS = SUP;
export const TRUCKS = [10 * 60 + 30, 14 * 60 + 30];
export const CUTOFF = 30;
/** Chance a line arrives a case or two short, by supplier. */
export const SHORT_CHANCE: Record<string, number> = Object.fromEntries(Object.values(SUP).map(s => [s.id, s.short]));

export function initProcurement(day: number, mode: Mode): void {
  G.proc = { budget: 400 + Math.min(day, 6) * 60, spent: 0, pos: [], trucks: TRUCKS.map(t => ({ t, done: false })), truckHere: false };
  if (mode === 'demo') return;
  // HQ pre-orders a replenishment that rides the first truck (head office pays for it, not your budget)
  const lines = PRODUCTS.filter(p => G.inv[p.id].back <= p.caseQty && p.id !== 'cola')
    .slice(0, 5).map(p => ({ sku: p.id, cases: 2 }));
  if (!lines.length) lines.push({ sku: 'water', cases: 2 });
  G.proc.pos.push(makePO(lines, 'std', true, 'HQ auto-replenishment'));
}

export const nextTruck = () => G.proc?.trucks?.find(tr => !tr.done && tr.t - CUTOFF >= G.t) ?? null;

/** Cost in dollars of `cases` cases from a supplier right now, freight included. */
export function poCost(sku: string, cases: number, supplier: SupplierId): number {
  const cents = unitCost(sku, supplier) * P[sku].caseQty * cases + freight(supplier);
  return Math.round(cents) / 100;
}

function etaFor(supplier: SupplierId): number | null {
  const s = SUPPLIERS[supplier];
  if (s.lead != null) return G.t + s.lead;
  return nextTruck()?.t ?? null;
}

function makePO(lines: { sku: string; cases: number }[], supplier: SupplierId, auto: boolean, note?: string): PurchaseOrder {
  const ls = lines.map(l => ({ sku: l.sku, cases: l.cases, actual: l.cases, counted: false, unit: unitCost(l.sku, supplier) }));
  return {
    id: nextId('PO'), lines: ls, supplier, cost: 0, freight: freight(supplier) / 100, auto: !!auto, note: note || '',
    createdAt: G.t, status: 'ordered', eta: etaFor(supplier),
  };
}

function send(po: PurchaseOrder): void {
  po.status = 'ordered';
  po.orderedAt = G.t;
  po.eta = etaFor(po.supplier);
  if (SUPPLIERS[po.supplier].card) postPrepaidOrder(po);
  recordBuy(po);
}

/**
 * Raises a PO. Above your approval limit it waits for Dana, who decides within about 20 minutes (a truck cutoff can
 * pass meanwhile). The contract supplier refuses new orders while the store is on credit hold.
 */
export function createPO(sku: string, cases: number, supplier: SupplierId): CreatePoResult {
  if (supplier === 'std' && G.fin?.creditHold) return { ok: false, msg: 'Plorm Distribution has the store on credit hold: pay the overdue invoice first.' };
  const cost = poCost(sku, cases, supplier);
  if (cost > G.proc.budget - G.proc.spent) return { ok: false, msg: 'Over today’s purchasing budget.' };
  const po = makePO([{ sku, cases }], supplier, false);
  po.cost = cost;
  G.proc.spent += cost;
  G.proc.pos.push(po);
  const name = SUPPLIERS[supplier].name;
  const what = `${cases} × ${P[sku].name} case${cases > 1 ? 's' : ''}`;
  if (cost > approvalLimit()) {
    po.status = 'approval';
    po.eta = null;
    po.approveAt = G.t + randi(15, 25);
    toast(`${po.id} (${what}, $${cost.toFixed(2)}) is over your $${approvalLimit().toLocaleString('en-US')} limit: sent to Dana for approval`, 'info');
    sfx('click');
    changed();
    return { ok: true, po, pending: true };
  }
  send(po);
  toast(`${po.id} sent to ${name}: ${what}${po.eta ? `, due ${fmtTime(po.eta)}` : ', after the last truck'}`, 'ok');
  sfx('chime');
  changed();
  return { ok: true, po };
}

export const onOrder = (sku: string): number => G.proc.pos.filter(p => p.status === 'approval' || p.status === 'ordered' || p.status === 'arrived')
  .reduce((n, p) => n + p.lines.filter(l => l.sku === sku).reduce((a, l) => a + l.cases * P[sku].caseQty, 0), 0);

function arrive(po: PurchaseOrder): void {
  po.status = 'arrived';
  po.arrivedAt = G.t;
  const k = SHORT_CHANCE[po.supplier] ?? 0.22;
  for (const l of po.lines) if (chance(k) && l.cases > 1) l.actual = l.cases - randi(1, Math.min(2, l.cases - 1));
}

function danaDecides(po: PurchaseOrder): void {
  // Dana approves unless the budget has been used up since the PO was raised
  if (G.proc.spent > G.proc.budget + 0.005) {
    po.status = 'rejected';
    G.proc.spent -= po.cost;
    toast(`Dana rejected ${po.id}: today’s purchasing budget is used up.`, 'warn');
    sfx('error');
    return;
  }
  send(po);
  const late = po.supplier === 'std' && !po.eta;
  toast(`Dana approved ${po.id}${late ? ', but the last truck has gone: it comes tomorrow' : po.eta ? `, due ${fmtTime(po.eta)}` : ''}`, late ? 'warn' : 'ok');
  sfx('chime');
}

export function onMinuteProcurement(t: number): void {
  for (const po of G.proc.pos) if (po.status === 'approval' && t >= (po.approveAt ?? Infinity)) danaDecides(po);
  for (const tr of G.proc.trucks) {
    if (tr.done || t < tr.t) continue;
    tr.done = true;
    const loads = G.proc.pos.filter(p => p.status === 'ordered' && p.supplier === 'std' && (p.orderedAt ?? p.createdAt) <= tr.t - CUTOFF);
    loads.forEach(arrive);
    if (loads.length) {
      toast(`Truck at the dock with ${loads.length} purchase order${loads.length > 1 ? 's' : ''} to receive`, 'info', { pin: 'dock' });
      sfx('chime');
    }
  }
  for (const po of G.proc.pos) {
    if (po.status === 'ordered' && po.supplier !== 'std' && po.eta != null && t >= po.eta) {
      arrive(po);
      toast(`${po.supplier === 'exp' ? 'QuickShip courier' : 'Harbor Wholesale van'} at the dock: ${po.id}`, 'info', { pin: 'dock' });
    }
  }
  G.proc.truckHere = G.proc.pos.some(p => p.status === 'arrived');
  if (hasPerk('reorder') && t % 60 === 0) autoReorder();
}

function autoReorder() {
  for (const p of PRODUCTS) {
    const s = G.inv[p.id];
    if (s.back < p.caseQty && onOrder(p.id) === 0 && nextTruck()) {
      const r = createPO(p.id, 2, 'std');
      if (r.ok) r.po.note = 'Auto-reorder';
      else break;
    }
  }
}

export const dockPOs = () => G.proc.pos.filter(p => p.status === 'arrived');

export function countLine(po: PurchaseOrder, idx: number): number {
  const l = po.lines[idx];
  l.counted = true;
  changed();
  return l.actual;
}

export function receivePO(po: PurchaseOrder): { blind: number; short: number } {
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
  if (G.gl) postReceipt(po);
  sfx('success');
  changed();
  return { blind, short };
}
