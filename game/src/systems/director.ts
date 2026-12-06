// The director plans each shift (shoppers, breakdowns, incidents, memos) and fires events on the clock.
import { ASSETS, A, FAULTS, PMS, INCIDENTS, CIS } from '../data/catalog.ts';
import { G, CFG } from '../core/state.ts';
import { seed, rand, randi, randf, pick, shuffle, weighted } from '../core/rng.ts';
import { emit, toast } from '../core/bus.ts';
import { triggerFault, schedulePM } from './cmms.ts';
import { raiseIncident, raiseRequest } from './itsm.ts';
import { tutorialMail, memo, phishMail, omarMail } from './mail.ts';
import { makeShopper } from './shopper.ts';
import { makeCase } from './crm.ts';
import { A as ASSET } from '../data/catalog.ts';
import type { Mode } from '../core/state.ts';
import type { XZ } from '../data/layout.ts';
import type { MemoKind } from './mail.ts';

/** What each kind of planned event carries. */
interface EventData {
  shopper: {};
  service: { tutorial?: boolean };
  fault: { asset: string; fault: string; reporter: string; force?: boolean };
  incident: { tpl: string; ci: string; reporter: string };
  request: { idx: number };
  phish: {};
  spill: { at: XZ };
  memo: { kind: MemoKind };
  mia: { on: boolean };
  tutorial: { key: string };
  omar: { key: string };
}
export type PlanEvent = { [K in keyof EventData]: { t: number; type: K } & EventData[K] }[keyof EventData];
/** The shift's events in time order; the director fires each when the clock reaches it. */
export type Plan = PlanEvent[];
type Add = <K extends keyof EventData>(t: number, type: K, ...data: {} extends EventData[K] ? [EventData[K]?] : [EventData[K]]) => void;
interface DayParams {
  cph: number;        // shoppers per hour
  faults: number; incidents: number; returns: number; spills: number; phish: number; pms: number; requests: number;
  repeat?: boolean;   // one incident comes back, so a problem record pays off
  miaBreak?: boolean;
}

/** Shoppers per hour before the rush curve. */
export const shoppersPerHour = (day: number, mode: Mode): number => (mode === 'demo' ? 9 : Math.min(7, 3.4 + (mode === 'quick' ? 3 : day) * 0.55));

function params(day: number, mode: Mode): DayParams {
  if (mode === 'demo') return { cph: 9, faults: 0, incidents: 0, returns: 0, spills: 0, phish: 0, pms: 0, requests: 0 };
  const d = mode === 'quick' ? 3 : day;
  // Day 2 is the back-office day: the floor is a little quieter
  if (mode === 'career' && day === 2) return { cph: 3.6, faults: 1, incidents: 2, returns: 1, spills: 1, phish: 0, pms: 2, requests: 0, repeat: false, miaBreak: true };
  return {
    cph: Math.min(7, 3.4 + d * 0.55),
    faults: Math.min(4, 1 + Math.ceil(d / 2)),
    incidents: Math.min(5, 1 + Math.ceil(d * 0.8)),
    returns: Math.min(4, 1 + Math.ceil(d / 2)),
    spills: Math.min(3, Math.ceil(d / 2)),
    phish: d >= 2 ? (d >= 5 ? 2 : 1) : 0,
    pms: d >= 4 ? 3 : 2,
    requests: d >= 2 ? 1 : 0,
    repeat: d >= 3,
    miaBreak: d >= 2,
  };
}

// shopper arrival intensity across the day (lunch and after-work rushes)
export function rush(t: number): number {
  if (t < 11.5 * 60) return 0.8;
  if (t < 13.5 * 60) return 1.45;
  if (t < 15.5 * 60) return 0.9;
  return 1.25;
}

export const SPILL_SPOTS: XZ[] = [[-7, -0.5], [-7, 1.8], [-3, 0.2], [-11, 1.0], [1, -1.2], [-3, 4.5], [-8, 6.2], [5, 2.6], [-1.5, -3.2], [7.5, -3.0], [10.5, 5.5], [-12.4, 6.2]];

export function planDay(day: number, mode: Mode, seedValue?: number): void {
  seed(seedValue ?? (day * 7919 + (mode === 'quick' ? 1 : 0) + Math.floor(Math.random() * 1e6)));
  const P = params(day, mode);
  const plan: Plan = [];
  const add: Add = (t, type, ...data) => { plan.push({ t: Math.round(t), type, ...data[0] } as PlanEvent); };

  // shoppers: a Poisson process shaped by the rush curve
  let t = CFG.OPEN + (mode === 'demo' ? -20 : 1.5);
  if (mode === 'demo') for (let i = 0; i < 6; i++) add(CFG.DAY_START + i * 1.5, 'shopper');
  while (true) {
    const rate = (P.cph * rush(t)) / 60;
    t += -Math.log(1 - rand()) / rate;
    if (t >= CFG.LAST_ENTRY) break;
    add(t, 'shopper');
  }
  if (mode === 'demo') { G.plan = plan.sort((a, b) => a.t - b.t); return; }

  if (day === 1 && mode === 'career') tutorialPlan(add);
  else randomPlan(P, day, add);
  if (day === 2 && mode === 'career') backOfficePlan(add);

  add(12 * 60, 'memo', { kind: 'break' });
  add(16 * 60 + 30, 'memo', { kind: 'close' });
  G.plan = plan.sort((a, b) => a.t - b.t);
}

function tutorialPlan(add: Add): void {
  add(CFG.OPEN + 2, 'shopper');
  add(10 * 60, 'tutorial', { key: 'restock' });
  add(10 * 60 + 31, 'tutorial', { key: 'receive' });
  add(11 * 60 + 15, 'fault', { asset: 'F-01', fault: 'relay', reporter: 'Temperature alarm', force: true });
  add(11 * 60 + 15, 'tutorial', { key: 'repair' });
  add(12 * 60 + 30, 'incident', { tpl: 'paperOut', ci: 'PR-1', reporter: 'Lane 1 printer sensor' });
  add(12 * 60 + 31, 'tutorial', { key: 'ticket' });
  add(13 * 60 + 10, 'spill', { at: [-3, 4.5] });
  add(13 * 60 + 30, 'tutorial', { key: 'po' });
  add(14 * 60 + 15, 'service', { tutorial: true });
  add(14 * 60 + 16, 'tutorial', { key: 'desk' });
  add(15 * 60, 'request', { idx: 0 });
  add(15 * 60 + 1, 'tutorial', { key: 'reset' });
  schedulePM('F-02', 'coils', 16 * 60);
}

// Omar's notes for the Day 2 steps (GDD section 11)
function backOfficePlan(add: Add): void {
  const at = { hello: 8 * 60 + 51, ap: 9 * 60 + 41, bank: 10 * 60 + 6, quotes: 10 * 60 + 59, settle: 12 * 60 + 6, payrun: 13 * 60 + 30,
    mismatch: 14 * 60 + 21, espp: 15 * 60, cashup: 17 * 60, close: 17 * 60 + 5 };
  for (const [key, t] of Object.entries(at)) add(t, 'omar', { key });
}

function spread(n: number, t0: number, t1: number): number[] {
  const out: number[] = [];
  const seg = (t1 - t0) / Math.max(1, n);
  for (let i = 0; i < n; i++) out.push(t0 + seg * i + randf(0.1, 0.9) * seg);
  return shuffle(out);
}

function randomPlan(P: DayParams, day: number, add: Add): void {
  // breakdowns: weaker assets are likelier to fail
  const faultTimes = spread(P.faults, 9 * 60 + 40, 16 * 60 + 10);
  const used = new Set<string>();
  const faults: { t: number; asset: string; fault: string }[] = [];
  for (const ft of faultTimes) {
    const cand = ASSETS.filter(a => !used.has(a.id));
    const a = weighted(cand, x => 110 - G.cmms.assets[x.id].health + (x.type === 'freezer' ? 25 : 0));
    used.add(a.id);
    const fk = pick(Object.keys(FAULTS).filter(k => FAULTS[k].types.includes(a.type)));
    faults.push({ t: ft, asset: a.id, fault: fk });
    add(ft, 'fault', { asset: a.id, fault: fk, reporter: a.type === 'freezer' || a.type === 'cooler' || a.type === 'hvac' ? 'BMS alarm' : pick(['Mia Santos', 'A customer', 'Leo Park']) });
  }
  // preventive maintenance: linked to some planned breakdowns so doing PM early pays off
  const pmTargets: { asset: string; t: number }[] = faults.filter(f => f.t > 11 * 60).slice(0, P.pms);
  while (pmTargets.length < P.pms) {
    const a = pick(ASSETS.filter(x => !pmTargets.some(p => p.asset === x.id)));
    pmTargets.push({ asset: a.id, t: 16 * 60 + 30 });
  }
  for (const pt of pmTargets) {
    const type = ASSET[pt.asset].type;
    const key = pick(Object.keys(PMS).filter(k => PMS[k].types.includes(type)));
    const due = Math.round(Math.min(pt.t - 20, randf(10.5 * 60, 14.5 * 60)));
    schedulePM(pt.asset, key, Math.max(10 * 60, due));
  }
  // IT incidents
  const tpls = Object.keys(INCIDENTS);
  const times = spread(P.incidents, 9 * 60 + 20, 16 * 60 + 20);
  const busy = new Set<string>();
  const weight: Record<string, number> = { posFreeze: 3, paperOut: 3, paperJam: 2, readerPair: 3, readerDead: 1, switchDown: day >= 3 ? 1.5 : 0.3, uplink: day >= 3 ? 1.2 : 0.3, apDown: 1.5, pcBsod: 1.5 };
  let repeated = false;
  for (const it of times) {
    const key = weighted(tpls, k => weight[k]);
    const ci = pick(CIS.filter(c => c.type === INCIDENTS[key].type)).id;
    if (busy.has(ci)) continue;
    busy.add(ci);
    add(it, 'incident', { tpl: key, ci, reporter: ci.includes('2') ? 'Mia Santos' : 'Monitoring' });
    if (P.repeat && !repeated && ['readerPair', 'posFreeze', 'paperOut'].includes(key) && it < 13 * 60) {
      repeated = true;
      add(it + randi(110, 170), 'incident', { tpl: key, ci, reporter: 'Monitoring' });
    }
  }
  if (P.repeat) add(9 * 60 + 5, 'memo', { kind: 'knownIssue' });
  for (let i = 0; i < P.requests; i++) add(randf(10 * 60, 15 * 60 + 30), 'request', { idx: weighted([0, 1, 2], k => [5, 2, 2][k]) });
  for (let i = 0; i < P.phish; i++) add(randf(9 * 60 + 30, 15 * 60), 'phish');
  for (const rt of spread(P.returns, 9 * 60 + 30, 16 * 60)) add(rt, 'service');
  for (const st of spread(P.spills, 10 * 60, 16 * 60)) add(st, 'spill', { at: pick(SPILL_SPOTS) });
  if (P.miaBreak) {
    add(12 * 60 + 25, 'memo', { kind: 'miaBreak' });
    add(12 * 60 + 30, 'mia', { on: true });
    add(12 * 60 + 50, 'mia', { on: false });
  }
}

export function onMinuteDirector(m: number): void {
  while (G.plan.length && G.plan[0].t <= m) run(G.plan.shift()!);
}

function run(ev: PlanEvent): void {
  switch (ev.type) {
    case 'shopper': emit('spawn:customer', makeShopper(G.day)); break;
    case 'service': {
      const c = makeShopper(G.day, 'service');
      c.case = makeCase(!!ev.tutorial);
      emit('spawn:customer', c);
      break;
    }
    case 'fault': {
      const st = G.cmms.assets[ev.asset];
      if (!ev.force && st.pmDoneAt != null) {
        G.kpi.prevented++;
        toast(`Preventive maintenance paid off: ${A[ev.asset].name} would have failed (${FAULTS[ev.fault].name.toLowerCase()}).`, 'ok');
        break;
      }
      triggerFault(ev.asset, ev.fault, ev.reporter);
      break;
    }
    case 'incident': {
      if (G.itsm.cis[ev.ci].fixed) { G.kpi.itPrevented++; break; }
      raiseIncident(ev.tpl, ev.ci, ev.reporter);
      break;
    }
    case 'request': raiseRequest(ev.idx); break;
    case 'phish': phishMail(); break;
    case 'spill': emit('spawn:spill', { at: ev.at }); break;
    case 'memo': if (!(ev.kind === 'break' && (G.kpi.breakTaken || G.day === 1))) memo(ev.kind); break;
    case 'mia':
      G.lanes[2].miaBreak = ev.on;
      toast(ev.on ? 'Mia is on break: Lane 2 closed until 12:50.' : 'Mia is back on Lane 2.', ev.on ? 'warn' : 'info', { pin: ev.on ? 'lane1' : null });
      break;
    case 'tutorial': tutorialSetup(ev.key); tutorialMail(ev.key); break;
    case 'omar': omarMail(ev.key); break;
  }
}

function tutorialSetup(key: string): void {
  if (key === 'restock') G.inv.milk.shelf = Math.min(G.inv.milk.shelf, 1);
  if (key === 'po') G.inv.cola.back = G.inv.cola.backActual = 0;
}
