// Accounts payable: goods receipts, supplier invoices and the three-way match (GDD section 5.3).
import { G } from '../core/state.ts';
import { P, PRODUCTS } from '../data/catalog.ts';
import { randi, pick, sample } from '../core/rng.ts';
import { toast, changed } from '../core/bus.ts';
import { post, stockIn, stockOut } from './ledger.ts';
import { SUPPLIERS, unitCost, freight, type SupplierId } from './purchase.ts';
import type { PurchaseOrder } from '../systems/procurement.ts';
import type { Cents } from './money.ts';
import { fmt } from './money.ts';

export type ApAction = 'approve' | 'fixgrn' | 'shortpay' | 'dispute' | 'reject' | 'fraud';
export type ApIssue = 'qtyUnder' | 'qtyOver' | 'priceContract' | 'priceSpot' | 'duplicate' | 'bankChange' | null;

export const ACTION_LABEL: Record<ApAction, string> = {
  approve: 'Approve', fixgrn: 'Correct the receipt', shortpay: 'Short-pay', dispute: 'Dispute price', reject: 'Reject duplicate', fraud: 'Report fraud',
};
export const ISSUE_LABEL: Record<Exclude<ApIssue, null>, string> = {
  qtyUnder: 'Receipt shows more than was invoiced', qtyOver: 'Invoice bills more than was received',
  priceContract: 'Price above the contract price', priceSpot: 'Spot price moved since the order',
  duplicate: 'Looks like an invoice already processed', bankChange: 'Supplier bank details changed by email',
};

export interface InvLine { sku: string; qty: number; unit: Cents; grnQty: number; poUnit: Cents; poQty?: number }
export interface Invoice {
  id: string; ref: string; sup: SupplierId; po: string | null; lines: InvLine[]; freight: Cents; total: Cents;
  arrived: number; ageDays: number; dueIn: number; discIn: number | null;
  status: 'inbox' | 'approved' | 'held' | 'rejected' | 'paid';
  issue: ApIssue; correct: ApAction; decision?: ApAction; decidedAt?: number; payable: Cents;
  bankChange?: { from: string; acct: string }; fraudRoute?: boolean; carried?: boolean; dupOf?: string; paidAt?: number;
  note?: string;
}
/** A receipt waiting for its invoice. */
interface Grn { po: string; sup: SupplierId; lines: { sku: string; grnQty: number; shipped: number; poUnit: Cents }[]; invAt: number; issue: ApIssue }

export interface ApState {
  invoices: Invoice[];
  grns: Grn[];
  plan: { at: number; issue: ApIssue }[];
  seq: number;
}

const LOOKALIKE: Record<SupplierId, string> = { std: 'plormdistributi0n.com', spot: 'harborwholesa1e.com', exp: 'quickship-billing.com' };

export function newAp(): ApState { return { invoices: [], grns: [], plan: [], seq: 0 }; }

const nextId = () => `AP-${7100 + ++G.ap.seq}`;
const supRef = (sup: SupplierId) => `${{ std: 'PD', spot: 'HW', exp: 'QS' }[sup]}-${randi(20000, 89999)}`;
const lineTotal = (ls: InvLine[]) => ls.reduce((s, l) => s + l.qty * l.unit, 0);

/** Invoices carried from earlier days (already approved, in opening AP). */
export function carriedInvoices(day: number): Invoice[] {
  const out: Invoice[] = [];
  const mk = (sup: SupplierId, ageDays: number, items: number, note: string) => {
    const lines = sample(PRODUCTS.filter((p: { id: string }) => !P[p.id].electronics), items).map((p: { id: string; caseQty: number }) => {
      const qty = p.caseQty * randi(2, 4);
      const unit = unitCost(p.id, sup === 'exp' ? 'std' : sup);
      return { sku: p.id, qty, unit, grnQty: qty, poUnit: unit };
    });
    const s = SUPPLIERS[sup];
    const fr = sup === 'spot' ? freight('spot') : 0;
    const total = lineTotal(lines) + fr;
    out.push({
      id: nextId(), ref: supRef(sup), sup, po: null, lines, freight: fr, total, arrived: -1, ageDays,
      dueIn: s.dueDays - ageDays, discIn: s.discount ? s.discount.days - ageDays : null,
      status: 'approved', issue: null, correct: 'approve', payable: total, carried: true, note,
    });
  };
  mk('std', 10, 4, 'Discount ends today');                 // pay today to take 2%
  mk('spot', 9, 3, 'Overdue');                              // net 7, two days late
  mk('std', 3, 3, 'Discount until day 10');                 // can wait, or take the discount
  if (day >= 3) mk('std', 1, 5, 'Not due for weeks');
  return out;
}

/** A receipt from yesterday whose invoice arrives today; its value is in the opening GR/IR balance. */
function carriedReceipt(invAt: number, issue: ApIssue, n: number): Grn {
  const lines = sample(PRODUCTS.filter((p: { id: string }) => !P[p.id].electronics), n).map((p: { id: string; caseQty: number }) => {
    const q = p.caseQty * randi(1, 3);
    return { sku: p.id, grnQty: q, shipped: q, poUnit: unitCost(p.id, 'std') };
  });
  return { po: `PO-${4000 + randi(10, 99)}`, sup: 'std', lines, invAt, issue };
}

/**
 * Today's AP plan: yesterday's receipts still waiting for invoices (one clean, plus one per planned exception)
 * and the time a duplicate invoice turns up. Exceptions from today's own deliveries (blind receipts of short
 * deliveries, spot prices that moved) come on top of these.
 */
export function planAp(day: number, mode: string, fraudDay: boolean) {
  G.ap.grns = [];
  G.ap.plan = [];
  if (mode === 'demo' || (mode === 'career' && day < 2)) return;
  if (mode === 'career' && day === 2) {
    G.ap.grns.push(carriedReceipt(9 * 60 + 40, null, 3), carriedReceipt(14 * 60 + 20, 'priceContract', 2));
    return;
  }
  const d = mode === 'quick' ? 3 : day;
  G.ap.grns.push(carriedReceipt(randi(9 * 60 + 20, 10 * 60), null, 3));
  const n = Math.min(4, d - 1);
  const issues: ApIssue[] = [];
  for (let i = 0; i < n; i++) issues.push(pick(['qtyOver', 'priceContract', 'duplicate'] as ApIssue[]));
  if (fraudDay) issues[0] = 'bankChange';
  issues.forEach((issue, i) => {
    const at = randi(10 * 60 + 15 + i * 100, 11 * 60 + 30 + i * 100);
    if (issue === 'duplicate') G.ap.plan.push({ at, issue });
    else G.ap.grns.push(carriedReceipt(at, issue, 2));
  });
}

/** Value of yesterday's receipts in GR/IR at the start of the shift. */
export const openingGrir = () => G.ap.grns.reduce((s, g) => s + g.lines.reduce((a, l) => a + l.grnQty * l.poUnit, 0), 0);

// ------------------------------------------------------------------ receipts
/** Posts a goods receipt: inventory in at the PO price against GR/IR, and queues the supplier's invoice. */
export function postReceipt(po: PurchaseOrder) {
  const lines: Grn['lines'] = [];
  const book: Record<number, Cents> = {};
  for (const l of po.lines) {
    const unit = l.unit ?? unitCost(l.sku, po.supplier);
    const caseQty = P[l.sku].caseQty;
    const grnQty = (l.counted ? l.actual : l.cases) * caseQty;
    const value = grnQty * unit;
    stockIn(G.gl, l.sku, grnQty, value);
    book[1200] = (book[1200] ?? 0) + value;
    book[2010] = (book[2010] ?? 0) - value;
    lines.push({ sku: l.sku, grnQty, shipped: l.actual * caseQty, poUnit: unit });
  }
  post(G.gl, G.t, 'grn', `Goods receipt ${po.id} (${SUPPLIERS[po.supplier].name})`, book);
  if (SUPPLIERS[po.supplier].card) return;   // paid by card when ordered
  G.ap.grns.push({ po: po.id, sup: po.supplier, lines, invAt: G.t + randi(20, 60), issue: null });
}

function issueInvoice(g: Grn) {
  const s = SUPPLIERS[g.sup];
  const po = G.proc?.pos.find(p => p.id === g.po);
  const ordered = (sku: string, fallback: number) => {
    const pl = po?.lines.find(x => x.sku === sku);
    return pl ? pl.cases * P[sku].caseQty : fallback;
  };
  const lines: InvLine[] = g.lines.map(l => ({ sku: l.sku, qty: l.shipped, unit: l.poUnit, grnQty: l.grnQty, poUnit: l.poUnit, poQty: ordered(l.sku, l.grnQty) }));
  let issue: ApIssue = null;
  if (lines.some(l => l.grnQty > l.qty)) issue = 'qtyUnder';
  else if (g.issue === 'qtyOver') { const l = lines[0]; l.qty += P[l.sku].caseQty; issue = 'qtyOver'; }
  else if (g.issue === 'priceContract') { for (const l of lines) l.unit = Math.round(l.poUnit * 1.06); issue = 'priceContract'; }
  else if (g.sup === 'spot') {
    // spot invoices are priced at delivery: the market may have moved since the order
    for (const l of lines) l.unit = unitCost(l.sku, 'spot');
    if (lines.some(l => Math.abs(l.unit / l.poUnit - 1) > 0.02)) issue = 'priceSpot';
  }
  if (g.issue === 'bankChange' && !issue) issue = 'bankChange';
  const fr = g.sup === 'spot' ? freight('spot') : 0;
  const total = lineTotal(lines) + fr;
  const correct: ApAction = issue === 'qtyUnder' ? 'fixgrn' : issue === 'qtyOver' ? 'shortpay' : issue === 'priceContract' ? 'dispute'
    : issue === 'bankChange' ? 'fraud' : 'approve';
  const inv: Invoice = {
    id: nextId(), ref: supRef(g.sup), sup: g.sup, po: g.po, lines, freight: fr, total, arrived: G.t, ageDays: 0,
    dueIn: s.dueDays, discIn: s.discount ? s.discount.days : null, status: 'inbox', issue, correct, payable: total,
  };
  if (issue === 'bankChange') {
    inv.bankChange = { from: `accounts@${LOOKALIKE[g.sup]}`, acct: `…${randi(1000, 9999)}` };
    emitMail('bec', inv);
  }
  G.ap.invoices.unshift(inv);
  toast(`Invoice ${inv.ref} from ${s.name} is in the AP inbox`, issue ? 'warn' : 'info');
  changed();
}

function issueDuplicate() {
  const orig = G.ap.invoices.find(i => (i.status === 'approved' || i.status === 'paid') && !i.dupOf && i.issue === null);
  if (!orig) return;
  const inv: Invoice = {
    ...structuredClone(orig), id: nextId(), ref: `${orig.ref}-A`, arrived: G.t, status: 'inbox', issue: 'duplicate',
    correct: 'reject', dupOf: orig.id, carried: false, decision: undefined, decidedAt: undefined, payable: orig.total, paidAt: undefined,
    note: 'Resent by the supplier',
  };
  G.ap.invoices.unshift(inv);
  toast(`Invoice ${inv.ref} from ${SUPPLIERS[inv.sup].name} is in the AP inbox`, 'info');
  changed();
}

let mailHook: (kind: 'bec', inv: Invoice) => void = () => {};
export function onApMail(fn: typeof mailHook) { mailHook = fn; }
const emitMail = (kind: 'bec', inv: Invoice) => mailHook(kind, inv);

export function onMinuteAp(m: number) {
  const due = G.ap.grns.filter(x => x.invAt <= m);
  G.ap.grns = G.ap.grns.filter(x => x.invAt > m);
  for (const g of due) issueInvoice(g);
  const dup = G.ap.plan.findIndex(p => p.issue === 'duplicate' && p.at <= m);
  if (dup >= 0) { G.ap.plan.splice(dup, 1); issueDuplicate(); }
}

// ------------------------------------------------------------------ decisions
/** Applies the player's decision on an inbox invoice and posts it. Returns whether it was the right call. */
export function decide(inv: Invoice, action: ApAction): { ok: boolean; msg: string } {
  if (inv.status !== 'inbox') return { ok: false, msg: 'Already processed.' };
  inv.decision = action;
  inv.decidedAt = G.t;
  const ok = action === inv.correct;
  G.fin.apDecided++;
  if (ok) G.fin.apCorrect++;
  const name = SUPPLIERS[inv.sup].name;
  let msg = '';
  switch (action) {
    case 'approve':
    case 'fraud':
      if (action === 'fraud' && inv.issue !== 'bankChange') { inv.status = 'held'; msg = `Fraud report filed. Omar checked: ${name}'s invoice was genuine.`; break; }
      if (inv.issue === 'bankChange') {
        if (action === 'fraud') { G.fin.fraudCaught++; msg = `Reported. ${name} confirmed by phone: their bank details never changed. Pay the usual account.`; }
        else { inv.fraudRoute = true; msg = `Approved with the new bank details from ${inv.bankChange?.from}.`; }
      }
      if (inv.issue === 'duplicate') { book(inv, inv.total, true); inv.status = 'approved'; msg = msg || 'Approved. This invoice was paid once already.'; break; }
      book(inv, inv.total);
      inv.status = 'approved';
      msg = msg || `Approved ${fmt(inv.total)} for payment.`;
      break;
    case 'fixgrn': {
      if (inv.issue !== 'qtyUnder') { book(inv, inv.total); inv.status = 'approved'; msg = 'The receipt already matched the delivery; approved as invoiced.'; break; }
      const rev: Record<number, Cents> = {};
      for (const l of inv.lines) {
        const phantom = l.grnQty - l.qty;
        if (phantom <= 0) continue;
        const s = G.inv[l.sku];
        // the part of the phantom still on the backroom record leaves stock; any part already written off at the
        // rack comes back out of shrink, because the receipt was wrong, not the stock
        const onRecord = s ? Math.min(s.back, phantom) : phantom;
        const cost = onRecord ? stockOut(G.gl, l.sku, onRecord, l.poUnit) : 0;
        rev[2010] = (rev[2010] ?? 0) + phantom * l.poUnit;
        rev[1200] = (rev[1200] ?? 0) - cost;
        rev[5100] = (rev[5100] ?? 0) - (phantom * l.poUnit - cost);
        if (s) s.back -= onRecord;
        l.grnQty = l.qty;
        G.kpi.phantom = Math.max(0, G.kpi.phantom - 1);
      }
      post(G.gl, G.t, 'ap', `Receipt ${inv.po} corrected to the delivered quantity`, rev);
      book(inv, inv.total);
      inv.status = 'approved';
      msg = `Receipt corrected: the stock record now matches what arrived. Approved ${fmt(inv.total)}.`;
      break;
    }
    case 'shortpay': {
      const amt = inv.lines.reduce((s, l) => s + Math.min(l.qty, l.grnQty) * l.unit, 0) + inv.freight;
      for (const l of inv.lines) l.qty = Math.min(l.qty, l.grnQty);
      book(inv, amt);
      inv.payable = amt;
      inv.status = 'approved';
      msg = inv.issue === 'qtyOver' ? `Short-paid: approved ${fmt(amt)} for what arrived and sent ${name} a debit note.` : `Approved ${fmt(amt)}; nothing was short.`;
      break;
    }
    case 'dispute':
      inv.status = 'held';
      msg = inv.issue === 'priceContract' ? `Disputed. ${name} will send a credit note for the contract price.` : `Disputed. ${name} replies that the price is right; it waits in the inbox again.`;
      if (inv.issue === 'priceContract') queueCorrected(inv);
      else { inv.status = 'inbox'; inv.decision = undefined; }
      break;
    case 'reject':
      inv.status = 'rejected';
      msg = inv.issue === 'duplicate' ? 'Rejected: it duplicates an invoice already processed.' : `Rejected. ${name} will chase it, and the supplier relationship takes a hit.`;
      break;
  }
  if (!ok) G.fin.apWrong.push(`${inv.ref}: ${ACTION_LABEL[action]} (should be ${ACTION_LABEL[inv.correct]})`);
  changed();
  return { ok, msg };
}

/** Clears GR/IR at the PO price; price differences go to PPV and freight to freight in. */
function book(inv: Invoice, payable: Cents, duplicate = false) {
  const lines: Record<number, Cents> = { 2000: -payable };
  if (duplicate) { lines[5200] = payable; }
  else {
    const goods = payable - inv.freight;
    const grir = inv.lines.reduce((s, l) => s + l.qty * l.poUnit, 0);
    lines[2010] = grir;
    lines[5200] = goods - grir;
    lines[5300] = inv.freight;
  }
  post(G.gl, G.t, 'ap', `Invoice ${inv.ref} from ${SUPPLIERS[inv.sup].name}`, lines);
}

function queueCorrected(inv: Invoice) {
  const g: Grn = { po: inv.po ?? '', sup: inv.sup, invAt: G.t + randi(30, 50), issue: null, lines: inv.lines.map(l => ({ sku: l.sku, grnQty: l.grnQty, shipped: l.qty, poUnit: l.poUnit })) };
  G.ap.grns.push(g);
}

export const inbox = () => G.ap.invoices.filter(i => i.status === 'inbox');
export const payables = () => G.ap.invoices.filter(i => i.status === 'approved');
export const supplierName = (sup: SupplierId) => SUPPLIERS[sup].name;
export const discountOf = (inv: Invoice) => (inv.discIn != null && inv.discIn >= 0 ? Math.round(inv.payable * (SUPPLIERS[inv.sup].discount?.pct ?? 0)) : 0);
