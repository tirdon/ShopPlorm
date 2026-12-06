// CRM / customer service desk: returns and price disputes judged against store policy.
import { P, RETURNABLES, RETURN_REASONS } from '../data/catalog.ts';
import { G, nextId } from '../core/state.ts';
import { randi, chance, pick } from '../core/rng.ts';
import { toast, sfx, changed } from '../core/bus.ts';
import { round2 } from '../core/util.ts';
import { adjustMood, finishCustomer } from './shopper.ts';
import { returnToBack } from './inventory.ts';
import { postRefund } from '../fin/close.ts';
import type { Shopper } from './shopper.ts';
import type { Customer } from '../world/customers.ts';

export type Decision = 'refund' | 'credit' | 'deny';
export interface PriceCase { type: 'price'; sku: string; tagMatches: boolean; tagPrice: number; paid: number; tagLabel: string; story: string; amount: number }
export interface ReturnCase { type: 'return'; sku: string; defective: boolean; opened: boolean; days: number; receipt: boolean; reason: string; amount: number }
/** What a customer brings to the service desk. */
export type CaseData = PriceCase | ReturnCase;
export type ServiceCase = CaseData & {
  id: string; cust: number; name: string; createdAt: number;
  status: 'waiting' | 'done' | 'abandoned';
  correct: Decision;                       // what the policy says
  decision?: Decision; doneAt?: number;
};
export interface Feedback { t: number; name: string; mood: number; text: string }
export interface CrmState { cases: ServiceCase[]; feedback: Feedback[] }

export function initCRM(): void { G.crm = { cases: [], feedback: [] }; }

export function policyDecision(c: CaseData): Decision {
  if (c.type === 'price') return c.tagMatches ? 'refund' : 'deny';
  const p = P[c.sku];
  if (p.age) return 'deny';
  if (c.days > 30) return 'deny';
  if (p.frozen || p.chilled) return c.defective && c.receipt && c.days <= 2 ? 'refund' : 'deny';
  if (p.electronics && c.opened && !c.defective) return 'deny';
  if (!c.receipt) return c.opened ? 'deny' : 'credit';
  return 'refund';
}

export function makeCase(tutorial = false): CaseData {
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

export function openCase(cust: Shopper, data: CaseData): ServiceCase {
  const base = { id: nextId('CS'), cust: cust.id, name: cust.name, status: 'waiting' as const, createdAt: G.t, ...data };
  const c: ServiceCase = { ...base, correct: policyDecision(base) };
  G.crm.cases.unshift(c);
  cust.caseId = c.id;
  G.kpi.cases++;
  changed();
  return c;
}

export const waitingCases = () => G.crm.cases.filter(c => c.status === 'waiting');

export function decideCase(cs: ServiceCase, decision: Decision, cust?: Customer | null): boolean {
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

export function abandonCase(cs: ServiceCase, cust?: Customer | null): void {
  cs.status = 'abandoned';
  G.kpi.casesAbandoned++;
  if (cust) { adjustMood(cust, -40, 'Nobody came to the service desk.'); finishCustomer(cust, 'lost'); }
  toast(`${cs.name} gave up waiting at the service desk.`, 'warn');
  changed();
}
