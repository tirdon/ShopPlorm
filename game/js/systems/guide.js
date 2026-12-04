// Onboarding guide (career day 1) and the "what next" hint for later days.
import { G, CFG } from '../core/state.js';
import { toast, sfx } from '../core/bus.js';
import { fmtTime } from '../core/util.js';

const done = id => G.guide?.done.includes(id);
const woDone = asset => G.cmms.wos.some(w => w.asset === asset && w.type === 'CM' && w.status === 'done');

export const STEPS = [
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

export function initGuide(day, mode) {
  G.flags = { restockedMilk: false };
  G.guide = mode === 'career' && day === 1 ? { done: [] } : null;
}

export function currentStep() {
  if (!G.guide) return null;
  return STEPS.find(s => !done(s.id) && G.t >= s.at) || null;
}
export function nextStep() {
  if (!G.guide) return null;
  return STEPS.find(s => !done(s.id) && G.t < s.at) || null;
}

export function tickGuide() {
  if (!G.guide) return;
  for (const s of STEPS) {
    if (done(s.id) || G.t < s.at) continue;
    if (s.check()) {
      G.guide.done.push(s.id);
      sfx('success');
      toast(`Done: ${s.text.split(':')[0].split('.')[0]}`, 'ok');
    }
  }
}

// a free-play hint for later days: the most pressing thing right now
export function hint() {
  if (G.hr.clockIn == null) return { text: 'Clock in at the time clock in the office.', target: 'timeclock' };
  if (G.t >= CFG.CLOSE && G.hr.clockOut == null) return { text: 'Store closed. Clock out at the time clock for your review.', target: 'timeclock' };
  return null;
}

export function guideSummary() {
  const s = currentStep();
  if (s) return { text: s.text, target: s.target, app: s.app, step: STEPS.indexOf(s) + 1, total: STEPS.length };
  const n = nextStep();
  if (n) return { text: `Nice work. Keep the store running; next task at ${fmtTime(n.at)}. Tip: 2× speed skips quiet stretches.`, target: null, step: STEPS.indexOf(n), total: STEPS.length, waiting: true };
  return null;
}
