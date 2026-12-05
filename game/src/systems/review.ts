// Daily objectives, live KPIs and the end-of-shift performance review.
import { G, R, CAREER, levelIndex, saveCareer } from '../core/state.ts';
import { LEVELS } from '../data/catalog.ts';
import { clamp, avg, money, pct, round2 } from '../core/util.ts';
import { sample } from '../core/rng.ts';
import { csat } from './shopper.ts';
import { workedHours, wage } from './hr.ts';
import { dockPOs } from './procurement.ts';
import { accountingScore, financeScore, buyIndex } from '../fin/close.ts';
import { paySlip, payday, netWorth, wallet } from '../markets/wallet.ts';
import type { Level } from '../data/catalog.ts';

/** A daily objective. value() is read live; hi: reach at least target, otherwise stay at or under it. */
export interface ObjectiveDef { text: string; value: () => number; target: number; hi: boolean; fmt: (v: number) => string | number }
export interface Objective extends ObjectiveDef { key: string }
/** A review category: score s out of 100, weight w. */
export interface Category { key: string; name: string; w: number; s: number }
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

const K = () => G.kpi;
export const osaAvg = () => (K().osaSamples ? K().osaSum / K().osaSamples : 1);
/**
 * Average minutes a shopper waited for a till: until one served them, until they gave up, or so far if still in line.
 * The KPI list holds the first two (recorded at service start and when a shopper leaves); the line is counted here.
 */
export const avgWait = (): number => {
  const inLine = R.customers.flatMap(c => (!c.finished && c.servedAt == null && c.queuedAt != null ? [G.t - c.queuedAt] : []));
  return avg([...K().waits, ...inLine]);
};
export const mttr = () => (K().faultsFixed ? K().mttrSum / K().faultsFixed : 0);
export const slaRate = () => {
  const done = K().slaMet, total = K().incidents;
  return total ? done / total : 1;
};

const POOL: Record<string, (day: number) => ObjectiveDef> = {
  lane1: d => ({ text: `Ring up ${money(d === 1 ? 40 : 60 + d * 25)} in sales at Lane 1`, value: () => K().lane1Revenue, target: d === 1 ? 40 : 60 + d * 25, hi: true, fmt: money }),
  csat: d => ({ text: `Finish with customer satisfaction of ${d === 1 ? 70 : 75} or more`, value: () => csat(), target: d === 1 ? 70 : 75, hi: true, fmt: v => Math.round(v) }),
  osa: () => ({ text: 'Keep average shelf availability at 90% or more', value: () => osaAvg(), target: 0.9, hi: true, fmt: pct }),
  sla: () => ({ text: 'Breach no IT service levels', value: () => K().slaBreached, target: 0, hi: false, fmt: v => `${v} breached` }),
  pm: () => ({ text: 'Finish every scheduled PM on time', value: () => K().pmOnTime, target: Math.max(1, K().pmDue), hi: true, fmt: v => `${v} of ${K().pmDue}` }),
  safety: () => ({ text: 'Zero safety violations', value: () => K().safety, target: 0, hi: false, fmt: v => `${v} violations` }),
  wait: () => ({ text: 'Keep the average checkout wait under 6 min', value: () => avgWait(), target: 6, hi: false, fmt: v => `${v.toFixed(1)} min` }),
  receive: () => ({ text: 'Receive every delivery the day it arrives', value: () => dockPOs().length + G.proc.pos.filter(p => p.status === 'ordered' && p.eta && p.eta < G.t).length, target: 0, hi: false, fmt: v => `${v} waiting` }),
  mttr: () => ({ text: 'Fix breakdowns in 30 min or less on average', value: () => mttr(), target: 30, hi: false, fmt: v => `${Math.round(v)} min` }),
  close: () => ({ text: 'Close the day yourself with no open items', value: () => (G.fin?.closed ? G.fin.closed.openItems.length + (G.fin.closed.byPlayer ? 0 : 1) : 99), target: 0, hi: false, fmt: v => (v >= 99 ? 'not closed yet' : v ? `${v} open` : 'clean close') }),
  discounts: () => ({ text: 'Capture every early-payment discount that ends today', value: () => (G.ap?.invoices ?? []).filter(i => i.sup === 'std' && i.discIn === 0 && i.status !== 'paid' && i.status !== 'rejected').length, target: 0, hi: false, fmt: v => (v ? `${v} not paid yet` : 'all taken') }),
  buyBelow: () => ({ text: 'Buy below the day’s average market price', value: () => buyIndex() ?? 1, target: 1, hi: false, fmt: v => `${v <= 1 ? '' : '+'}${((v - 1) * 100).toFixed(1)}% vs average` }),
};

export function pickObjectives(day: number): Objective[] {
  const keys = day === 1 ? ['lane1', 'csat', 'safety']
    : day === 2 && G.mode === 'career' ? ['lane1', 'close', 'discounts']
    : ['lane1', ...sample(['csat', 'osa', 'sla', 'pm', 'wait', 'receive', 'mttr', 'safety', 'close', 'discounts', 'buyBelow'], 2)];
  G.objectives = keys.map(k => ({ key: k, ...POOL[k](day) }));
  return G.objectives;
}

export function objectiveState(o: Objective): { v: number; done: boolean; ratio: number; label: string | number } {
  const v = o.value();
  const done = o.hi ? v >= o.target : v <= o.target;
  const ratio = o.hi ? clamp(o.target ? v / o.target : 1, 0, 1) : done ? 1 : clamp(o.target / Math.max(v, 0.001), 0, 1);
  return { v, done, ratio, label: o.fmt(v) };
}

export function categoryScores(): Category[] {
  const k = K();
  const custScore = csat();
  const w = avgWait();
  const checkout = clamp(100 - Math.max(0, w - 4) * 6 - k.pluErrors * 6 - k.couponErrors * 5 - Math.min(30, k.drawerVariance * 4) - k.noReceipt * 2, 0, 100);
  const shelves = clamp((osaAvg() - 0.6) / 0.38 * 100 - Math.min(20, k.spoiled) - k.phantom * 4, 0, 100);
  const onboarding = G.mode === 'career' && G.day === 1; // PMs are not taught on day 1
  const pmRate = k.pmDue && !onboarding ? k.pmOnTime / k.pmDue : 1;
  const open = k.faults - k.faultsFixed;
  const maint = clamp(100 - open * 15 - Math.min(45, Math.max(0, mttr() - 25) * 0.9) - (1 - pmRate) * 30 - k.safety * 15 - k.stepMistakes * 2 + k.prevented * 5, 0, 100);
  const triage = k.triaged ? k.triageCorrect / k.triaged : 1;
  const ftf = k.resolved ? k.ftf / k.resolved : 1;
  const it = clamp(slaRate() * 70 + triage * 20 + ftf * 10 - k.phishClicked * 20 - k.wrongReset * 15 + k.problemsFixed * 5 + k.phishReported * 5, 0, 100);
  const wrongCases = k.cases - k.casesCorrect - k.casesAbandoned - G.crm.cases.filter(c => c.status === 'waiting').length;
  const comp = clamp(100 - k.ageSoldMinor * 25 - k.ageWrongRefuse * 6 - Math.max(0, wrongCases) * 10 - k.casesAbandoned * 8
    - Math.min(30, k.late * 1.5) - (G.day > 1 && !k.breakTaken ? 10 : 0) - (k.earlyOut ? 15 : 0) - k.slips * 8 - (k.insider || 0) * 40, 0, 100);
  const cats: Category[] = [
    { key: 'cust', name: 'Customer satisfaction', w: 20, s: custScore },
    { key: 'pos', name: 'Checkout (POS)', w: 12, s: checkout },
    { key: 'wms', name: 'Shelves & stock (WMS)', w: 12, s: shelves },
    { key: 'cmms', name: 'Maintenance (CMMS)', w: 12, s: maint },
    { key: 'itsm', name: 'IT service (ITSM)', w: 12, s: it },
    { key: 'comp', name: 'Compliance & HR', w: 12, s: comp },
  ];
  // Day 1 of a career leaves the back office out
  if (G.fin?.scored) {
    cats.push({ key: 'acct', name: 'Accounting & close', w: 10, s: accountingScore().s });
    cats.push({ key: 'fin', name: 'Finance & purchasing', w: 10, s: financeScore().s });
  }
  return cats;
}

export const totalScore = (cats: Category[]): number => cats.reduce((s, c) => s + c.s * c.w, 0) / cats.reduce((s, c) => s + c.w, 0);
export const gradeOf = (s: number): Grade => (s >= 93 ? 'S' : s >= 85 ? 'A' : s >= 72 ? 'B' : s >= 58 ? 'C' : 'D');

export function computeReview() {
  const cats = categoryScores();
  const total = totalScore(cats);
  const grade = gradeOf(total);
  const objs = (G.objectives || []).map(o => ({ text: o.text, ...objectiveState(o) }));
  const objXP = objs.filter(o => o.done).length * 50;
  const xp = Math.round(total * 5) + objXP;
  const hours = workedHours();
  const base = round2(hours * wage());
  const bonus = { S: 40, A: 25, B: 10, C: 0, D: 0 }[grade] + objs.filter(o => o.done).length * 5;
  const k = K();
  const lines: [label: string, value: string | number][] = [
    ['Customers served', k.custServed], ['Customers lost', k.custLost], ['Sales', money(k.revenue)], ['Your Lane 1 sales', money(k.lane1Revenue)],
    ['Avg checkout wait', `${avgWait().toFixed(1)} min`], ['Drawer variance', money(k.drawerVariance)], ['Shelf availability', pct(osaAvg())],
    ['Stock spoiled', k.spoiled], ['Breakdowns fixed', `${k.faultsFixed}/${k.faults}`], ['Mean time to repair', `${Math.round(mttr())} min`],
    ['PM on time', `${k.pmOnTime}/${k.pmDue}`], ['Safety violations', k.safety], ['IT tickets in SLA', `${k.slaMet}/${k.incidents}`],
    ['Triage accuracy', k.triaged ? pct(k.triageCorrect / k.triaged) : '—'], ['Phishing reported', k.phishReported + (k.phishClicked ? ` (${k.phishClicked} clicked)` : '')],
    ['Service desk cases by policy', `${k.casesCorrect}/${k.cases}`], ['ID checks', `${k.ageChecks}${k.ageSoldMinor ? `, ${k.ageSoldMinor} breach` : ''}`],
    ['Minutes late', k.late],
  ];
  if (G.fin?.scored) {
    for (const l of [...accountingScore().lines, ...financeScore().lines]) lines.push([l.label, l.value]);
  }
  if (k.insider) lines.push(['Insider-dealing violations', k.insider]);
  const pay = round2(base + bonus);
  const slip = paySlip(pay);
  const w = wallet();
  return { cats, total, grade, objs, xp, hours, base, bonus, pay, lines, wage: wage(), slip, books: G.fin?.closed ?? null, worth: w ? netWorth(w) + slip.net : null, espp: !!w?.espp };
}

export type Review = ReturnType<typeof computeReview>;
export function applyReview(r: Review): { levelUp: boolean; level?: Level } {
  if (G.mode !== 'career') return { levelUp: false };
  const before = levelIndex();
  CAREER.xp += r.xp;
  CAREER.totalPay = round2((CAREER.totalPay || 0) + r.pay);
  CAREER.history.push({ day: G.day, score: Math.round(r.total), grade: r.grade, pay: r.pay, xp: r.xp, sales: round2(G.kpi.revenue), net: r.books ? r.books.pnl.net : null });
  payday(r.slip);
  CAREER.day = G.day + 1;
  saveCareer();
  const after = levelIndex();
  return { levelUp: after > before, level: LEVELS[after] };
}
