// CRM / customer service desk: returns and price disputes judged against store policy.
import { P, RETURNABLES, RETURN_REASONS } from '../data/catalog.js';
import { G, nextId } from '../core/state.js';
import { randi, chance, pick } from '../core/rng.js';
import { toast, sfx, changed } from '../core/bus.js';
import { round2 } from '../core/util.js';
import { adjustMood, finishCustomer } from './shopper.js';
import { returnToBack } from './inventory.js';
import { postRefund } from '../fin/close.ts';

export function initCRM() { G.crm = { cases: [], feedback: [] }; }

export function policyDecision(c) {
  if (c.type === 'price') return c.tagMatches ? 'refund' : 'deny';
  const p = P[c.sku];
  if (p.age) return 'deny';
  if (c.days > 30) return 'deny';
  if (p.frozen || p.chilled) return c.defective && c.receipt && c.days <= 2 ? 'refund' : 'deny';
  if (p.electronics && c.opened && !c.defective) return 'deny';
  if (!c.receipt) return c.opened ? 'deny' : 'credit';
  return 'refund';
}

export function makeCase(tutorial = false) {
  if (!tutorial && chance(0.25)) {
    const sku = pick(['chips', 'cereal', 'coffee', 'juice', 'detergent']);
    const p = P[sku];
    const tagMatches = chance(0.55);
    const tagPrice = round2(p.price - pick([0.3, 0.5, 0.7]));
    return {
      type: 'price', sku, tagMatches, tagPrice, paid: p.price,
      tagLabel: tagMatches ? p.name : `${p.name} (travel size)`,
      story: `The shelf tag said ${tagPrice.toFixed(2)} but I paid ${p.price.toFixed(2)} for ${p.name}.`,
      amount: round2(p.price - tagPrice),
    };
  }
  const sku = tutorial ? 'earbuds' : pick(RETURNABLES);
  const p = P[sku];
  const defective = tutorial ? true : chance(0.45);
  const opened = tutorial ? true : defective || chance(0.5);
  const days = tutorial ? 6 : chance(0.15) ? randi(31, 60) : randi(1, 28);
  const receipt = tutorial ? true : chance(0.72);
  return {
    type: 'return', sku, defective, opened, days, receipt,
    reason: pick(defective ? RETURN_REASONS.defective : RETURN_REASONS.fine),
    amount: p.price,
  };
}

export function openCase(cust, data) {
  const c = { id: nextId('CS'), cust: cust.id, name: cust.name, status: 'waiting', createdAt: G.t, ...data };
  c.correct = policyDecision(c);
  G.crm.cases.unshift(c);
  cust.caseId = c.id;
  G.kpi.cases++;
  changed();
  return c;
}

export const waitingCases = () => G.crm.cases.filter(c => c.status === 'waiting');

export function decideCase(cs, decision, cust) {
  cs.status = 'done';
  cs.decision = decision;
  cs.doneAt = G.t;
  const ok = decision === cs.correct;
  if (ok) G.kpi.casesCorrect++;
  postRefund(cs, decision, returnToBack);
  if (cust) {
    const wait = G.t - cs.createdAt;
    if (wait > 8) adjustMood(cust, -Math.min(30, (wait - 8) * 1.5), 'Long wait at the service desk.');
    if (decision === 'deny' && ok) adjustMood(cust, -10, 'Return refused, but they explained the policy.');
    else if (decision === 'deny') adjustMood(cust, -30, 'They refused a return that should have been fine.');
    else adjustMood(cust, ok ? 12 : 6, ok ? 'Sorted my return quickly.' : null);
    finishCustomer(cust, 'served');
  }
  sfx(ok ? 'success' : 'error');
  changed();
  return ok;
}

export function abandonCase(cs, cust) {
  cs.status = 'abandoned';
  G.kpi.casesAbandoned++;
  if (cust) { adjustMood(cust, -40, 'Nobody came to the service desk.'); finishCustomer(cust, 'lost'); }
  toast(`${cs.name} gave up waiting at the service desk.`, 'warn');
  changed();
}
