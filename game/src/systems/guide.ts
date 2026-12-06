// Onboarding guide (career day 1) and the "what next" hint for later days.
import { G, CFG } from '../core/state.ts';
import { toast, sfx } from '../core/bus.ts';
import { fmtTime } from '../core/util.ts';
import { wallet } from '../markets/wallet.ts';
import type { Mode } from '../core/state.ts';
import type { ApIssue } from '../fin/ap.ts';
import type { LineKind } from '../fin/bank.ts';

export interface GuideState { done: string[]; day: number }
export interface Flags { restockedMilk: boolean }
/** A guide step: shown from store time `at` until check() passes. target is a place key, app a PlormOS app. */
export interface Step { id: string; at: number; text: string; target: string | null; app?: string; check: () => boolean }
/** What the guide card shows. */
export interface GuideCard { text: string; target: string | null; app?: string; step: number; total: number; waiting?: boolean }

const done = (id: string) => G.guide?.done.includes(id);
const woDone = (asset: string) => G.cmms.wos.some(w => w.asset === asset && w.type === 'CM' && w.status === 'done');

export const STEPS: Step[] = [
  { id: 'clock', at: 0, text: 'Clock in at the time clock in the office.', target: 'timeclock', check: () => G.hr.clockIn != null },
  { id: 'mail', at: 0, text: 'Open PlormOS (Tab, or the handheld button) and read Dana’s welcome mail.', target: null, app: 'mail', check: () => G.mail.some(m => m.tag === 'welcome' && m.read) },
  { id: 'lane', at: 0, text: 'Open Lane 1: walk to the register and press E (or click it).', target: 'lane1', check: () => G.lanes[1].open },
  { id: 'serve', at: 0, text: 'Serve 2 customers at Lane 1: scan everything, take payment, count change.', target: 'lane1', check: () => G.kpi.lane1Txns >= 2 },
  { id: 'restock', at: 600, text: 'Whole Milk is nearly out. Pick a case from the backroom racks and fill the dairy cooler.', target: 'slot:milk', check: () => G.flags.restockedMilk },
  { id: 'receive', at: 631, text: 'Truck at the dock: count each line, then post the goods receipt.', target: 'dock', check: () => G.kpi.receipts >= 1 },
  { id: 'repair', at: 675, text: 'Freezer F-01 alarm: take a relay from the parts cabinet, then repair F-01. Lock out first!', target: 'asset:F-01', check: () => woDone('F-01') },
  { id: 'ticket', at: 751, text: 'IT ticket for Lane 1’s printer: grab a paper roll from IT supplies, triage, and fix it.', target: 'ci:PR-1', check: () => G.itsm.tickets.some(t => t.ci === 'PR-1' && t.status === 'resolved') },
  { id: 'po', at: 810, text: 'Cola is out in the backroom. Raise a purchase order in PlormOS → Purchasing.', target: null, app: 'proc', check: () => G.proc.pos.some(p => !p.auto && p.lines.some(l => l.sku === 'cola')) },
  { id: 'desk', at: 856, text: 'A customer waits at the service desk. Read the policy card and decide.', target: 'desk', check: () => G.crm.cases.some(c => c.status !== 'waiting') },
  { id: 'reset', at: 901, text: 'Mia is locked out of POS-2. Verify it is really her and reset it in PlormOS → IT service.', target: null, app: 'itsm', check: () => G.itsm.tickets.some(t => t.kind === 'request' && t.status === 'resolved') },
  { id: 'clockout', at: CFG.CLOSE, text: 'The store is closed. Clock out at the time clock to get your review.', target: 'timeclock', check: () => G.hr.clockOut != null },
];

const apDone = (issue: ApIssue) => G.ap?.invoices.some(i => (issue ? i.issue === issue : !i.carried && i.issue == null) && !!i.decision) ?? false;
const lineDone = (kind: LineKind) => G.bank?.lines.some(l => l.kind === kind && !!l.action) ?? false;

// Day 2: the back office with Omar (GDD section 11)
export const STEPS2: Step[] = [
  { id: 'clock', at: 0, text: 'Clock in at the time clock in the office.', target: 'timeclock', check: () => G.hr.clockIn != null },
  { id: 'serve', at: 540, text: 'Open Lane 1 and serve a customer.', target: 'lane1', check: () => G.kpi.lane1Txns >= 1 },
  { id: 'ap', at: 580, text: 'An invoice is in the AP inbox: at the back-office PC, open Ledger, compare PO, receipt and invoice, then approve.', target: 'pc', app: 'ledger', check: () => apDone(null) },
  { id: 'bank', at: 610, text: 'Yesterday’s deposit reached the bank: Finance → Bank, match it.', target: 'pc', app: 'finance', check: () => lineDone('deposit') },
  { id: 'quotes', at: 660, text: 'Coffee is up 6%. In Purchasing, request quotes for Ground Coffee and order from the best supplier.', target: null, app: 'proc', check: () => G.proc.pos.some(p => !p.auto && p.createdAt >= 655 && p.lines.some(l => l.sku === 'coffee')) },
  { id: 'settle', at: 730, text: 'Finance → Bank: match the card settlement and post the bank charge.', target: 'pc', app: 'finance', check: () => lineDone('settle') && lineDone('fee') },
  { id: 'payrun', at: 810, text: 'Payment run: take the discounts that end today and pay what is overdue. Keep $2,000 in the bank.', target: 'pc', app: 'finance', check: () => G.ap.invoices.some(i => i.status === 'paid') },
  { id: 'mismatch', at: 860, text: 'An invoice does not match its PO. Check it in the AP inbox and choose the right action.', target: 'pc', app: 'ledger', check: () => apDone('priceContract') },
  { id: 'espp', at: 900, text: 'Visit the ticker board in the break room and join the ESPP.', target: 'ticker', check: () => !!wallet()?.espp },
  { id: 'cashup', at: CFG.CLOSE, text: 'When the last shopper has gone, cash up Lane 1, then take the bag to the safe in the office.', target: 'lane1', check: () => !!G.fin?.cashup && G.fin.bagInSafe },
  { id: 'close', at: CFG.CLOSE + 5, text: 'Close the day: Ledger → Close at the back-office PC.', target: 'pc', app: 'ledger', check: () => !!G.fin?.closed },
  { id: 'clockout', at: CFG.CLOSE + 10, text: 'Clock out at the time clock to get your review.', target: 'timeclock', check: () => G.hr.clockOut != null },
];

const steps = () => (G.guide?.day === 2 ? STEPS2 : STEPS);

export function initGuide(day: number, mode: Mode): void {
  G.flags = { restockedMilk: false };
  G.guide = mode === 'career' && (day === 1 || day === 2) ? { done: [], day } : null;
}

export function currentStep(): Step | null {
  if (!G.guide) return null;
  return steps().find(s => !done(s.id) && G.t >= s.at) || null;
}
export function nextStep(): Step | null {
  if (!G.guide) return null;
  return steps().find(s => !done(s.id) && G.t < s.at) || null;
}

export function tickGuide(): void {
  if (!G.guide) return;
  for (const s of steps()) {
    if (done(s.id) || G.t < s.at) continue;
    if (s.check()) {
      G.guide.done.push(s.id);
      sfx('success');
      toast(`Done: ${s.text.split(':')[0].split('.')[0]}`, 'ok');
    }
  }
}

// a free-play hint for later days: the most pressing thing right now
export function hint(): { text: string; target: string } | null {
  if (G.hr.clockIn == null) return { text: 'Clock in at the time clock in the office.', target: 'timeclock' };
  if (G.t >= CFG.CLOSE && G.hr.clockOut == null) {
    if (G.fin?.scored && !G.fin.closed) {
      if (!G.fin.cashup) return { text: 'Store closed. When the last shopper has gone, cash up Lane 1.', target: 'lane1' };
      if (!G.fin.bagInSafe) return { text: 'Take the deposit bag to the safe in the office.', target: 'safe' };
      return { text: 'Close the day at the back-office PC: Ledger → Close.', target: 'pc' };
    }
    return { text: 'Store closed. Clock out at the time clock for your review.', target: 'timeclock' };
  }
  return null;
}

export function guideSummary(): GuideCard | null {
  const s = currentStep();
  const list = steps();
  if (s) return { text: s.text, target: s.target, app: s.app, step: list.indexOf(s) + 1, total: list.length };
  const n = nextStep();
  if (n) return { text: `Nice work. Keep the store running; next task at ${fmtTime(n.at)}. Tip: 2× speed skips quiet stretches.`, target: null, step: list.indexOf(n), total: list.length, waiting: true };
  return null;
}
