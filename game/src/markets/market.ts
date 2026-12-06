// The live market. Each game minute from 09:00 to 17:00 the CPU moves the public fair values (fundamental noise,
// news, links between stocks and commodities, and PlormMart's own store results) and the shared sentiment; the
// compute engine then runs every agent and the market maker for that minute. Minutes that arrive while a step is
// still running are batched into the next step, up to 16 at a time.
import { G, CAREER, CFG } from '../core/state.ts';
import { INSTRUMENTS, N_INST, IDX } from './instruments.ts';
import { compute, marketStep, onEngineChange } from '../gpu/engine.ts';
import { rng4, normal, pcg } from '../gpu/pcg.ts';
import { MAX_STEPS, type MarketResult } from '../gpu/model.ts';
import { emit } from '../core/bus.ts';

export interface NewsItem {
  id: string;
  at: number;                 // game minute
  inst: string;
  move: number;               // change in log fair value
  gap: number;                // share of the move that happens at once
  vol: number;                // volatility multiplier right after the news
  head: string;
  body: string;
  demand?: Record<string, number>;   // shopper demand multipliers
  also?: [string, number][];         // knock-on moves in other instruments
  confidential?: boolean;            // insider information until it is announced
  applied?: boolean;
}

export interface MarketState {
  baseSeed: number;
  seed: number;
  dayIndex: number;
  px: number[];
  open: number[];
  prevClose: number[];
  logF: number[];
  mood: number[];
  vol: number[];
  gap: number[];
  factor: number;
  kpiF: number;
  hist: number[][];
  times: number[];
  share: number[];
  pull: number[];
  meanPos: number[];
  sumPx: number[];
  nPx: number;
  news: NewsItem[];
  insider: { tickers: string[]; from: number; until: number; label: string } | null;
  status: 'pre' | 'open' | 'closed';
  persist: boolean;
}

export interface MarketSave { seed: number; day: number; px: number[]; logF: number[]; factor: number }

const MIN_PER_DAY = 480;
const REVERT = 0.03 / MIN_PER_DAY;              // weak pull of fair values back towards their long-run anchor
const FACTOR_VOL = 0.007 / Math.sqrt(MIN_PER_DAY); // PlormEx market factor per minute
const MOOD_RHO = 0.98;
const S = { FACTOR: 0xf0, FAIR: 0xf1, MOOD: 0xf2, NIGHT: 0xf3 } as const;

let pending: number[] = [];
let inFlight = false;
let ready: Promise<void> = Promise.resolve();
let storeSignal: () => number = () => 0;

/** The PLRM fair value follows this signal in [-1, 1] (set by the finance module from store KPIs). */
export function setStoreSignal(fn: () => number) { storeSignal = fn; }

const abs = (m: number) => G.mkt.dayIndex * 1440 + m;
const inst = INSTRUMENTS;

function freshSave(seed: number): MarketSave {
  return { seed, day: 0, px: inst.map(x => x.start), logF: inst.map(x => Math.log(x.start)), factor: 0 };
}

/** Sets up today's market from the career save (or a fresh one) and places the agents on the compute engine. */
export function initMarkets(day: number, mode: 'career' | 'quick' | 'demo') {
  pending = [];
  const persist = mode === 'career';
  let save: MarketSave;
  let dayIndex: number;
  if (mode === 'demo') { save = freshSave(4242); dayIndex = 0; }
  else {
    save = CAREER.market ? structuredClone(CAREER.market) : freshSave((Math.random() * 2 ** 31) >>> 0);
    dayIndex = mode === 'career' ? day : 5000 + ((Math.random() * 1e6) | 0);
  }
  const seed = pcg((save.seed + Math.imul(dayIndex, 7919)) >>> 0);
  // overnight: fair values move, prices gap part of the way
  const logF = save.logF.slice();
  const px = save.px.slice();
  let factor = save.factor;
  if (save.day > 0 || mode === 'quick') {
    const nf = 0.6 * FACTOR_VOL * Math.sqrt(MIN_PER_DAY) * normal(rng4(seed, 0, S.NIGHT, 255), 0);
    factor += nf;
    inst.forEach((x, i) => {
      let d = 0.6 * x.dailyVol * normal(rng4(seed, 0, S.NIGHT, i), 0) - 0.3 * (logF[i] - Math.log(x.start));
      if (x.beta) d += x.beta * nf;
      logF[i] += d;
      px[i] = px[i] * Math.exp(0.7 * d);
    });
  }
  G.mkt = {
    baseSeed: save.seed, seed, dayIndex, px, open: px.slice(), prevClose: save.px.slice(), logF, mood: inst.map(() => 0), vol: inst.map(() => 1),
    gap: inst.map(() => 0), factor, kpiF: 0, hist: inst.map(() => []), times: [], share: inst.map(() => 0.3),
    pull: inst.map(() => 0), meanPos: inst.map(() => 0), sumPx: inst.map(() => 0), nPx: 0, news: [], insider: null,
    status: 'pre', persist,
  };
  G.demandMult = {};
  ready = placeAgents();
}

function placeAgents(): Promise<void> {
  const M = G.mkt;
  return compute.engine.initMarket({
    seed: M.seed, x0: M.px.map(Math.log), f0: M.logF, sigma: inst.map(x => x.sigma), lambda: inst.map(x => x.lambda),
  }).catch(err => console.error('market init failed', err));
}

onEngineChange(() => { if (G.mkt) ready = placeAgents(); });

/** Called by the director when news is planned. */
export function scheduleNews(n: NewsItem) { G.mkt.news.push(n); G.mkt.news.sort((a, b) => a.at - b.at); }

export function onMinuteMarket(m: number) {
  const M = G.mkt;
  if (!M) return;
  if (m >= CFG.CLOSE) { if (M.status === 'open') { M.status = 'closed'; emit('market:close'); } return; }
  if (m < CFG.OPEN) return;
  if (M.status === 'pre') { M.status = 'open'; emit('market:open'); }
  pending.push(m);
  void pump();
}

async function pump() {
  if (inFlight || !pending.length) return;
  inFlight = true;
  const sid = G.sid;
  try {
    await ready;
    while (pending.length && G.sid === sid) {
      const minutes = pending.splice(0, MAX_STEPS);
      const input = new Float32Array(minutes.length * N_INST * 4);
      minutes.forEach((m, s) => advance(m, input, s * N_INST * 4));
      const r = await marketStep({ minute0: abs(minutes[0]), steps: minutes.length, input });
      if (G.sid !== sid) return;
      apply(r, minutes);
    }
  } catch (err) {
    console.error('market step failed', err);
  } finally {
    inFlight = false;
  }
}

/** Moves the public state on by one minute and writes the engine's input for it. */
function advance(m: number, out: Float32Array, off: number) {
  const M = G.mkt, t = abs(m), sq = Math.sqrt(MIN_PER_DAY);
  const dFactor = FACTOR_VOL * normal(rng4(M.seed, t, S.FACTOR, 255), 0);
  M.factor += dFactor;
  const dF = new Array<number>(N_INST).fill(0);
  M.gap.fill(0);
  inst.forEach((x, i) => {
    let d = (x.dailyVol / sq) * normal(rng4(M.seed, t, S.FAIR, i), 0) - REVERT * (M.logF[i] - Math.log(x.start));
    if (x.beta) d += x.beta * dFactor;
    if (x.driver) d += x.driver.link * dF[IDX[x.driver.id]];
    dF[i] = d;
  });
  // PlormMart's fair value follows how the store is trading; the competitor takes the other side.
  const dK = (0.04 * storeSignal() - M.kpiF) / 60;
  M.kpiF += dK;
  dF[IDX.PLRM] += dK;
  dF[IDX.VALU] -= 0.5 * dK;
  for (const n of M.news) {
    if (n.applied || n.at !== m) continue;
    n.applied = true;
    if (n.id === 'N-results') n.move = 0.025 * storeSignal();
    const k = IDX[n.inst];
    dF[k] += n.move;
    M.gap[k] += n.move * n.gap;
    M.vol[k] = Math.max(M.vol[k], n.vol);
    for (const [id, mv] of n.also || []) { dF[IDX[id]] += mv; M.gap[IDX[id]] += mv * n.gap; }
    if (n.demand) for (const [sku, f] of Object.entries(n.demand)) G.demandMult[sku] = (G.demandMult[sku] ?? 1) * f;
    emit('market:news', n);
  }
  for (let i = 0; i < N_INST; i++) {
    M.logF[i] += dF[i];
    M.mood[i] = MOOD_RHO * M.mood[i] + Math.sqrt(1 - MOOD_RHO * MOOD_RHO) * normal(rng4(M.seed, t, S.MOOD, i), 0);
    M.vol[i] = 1 + (M.vol[i] - 1) * 0.93;
    out.set([M.logF[i], M.mood[i], M.gap[i], M.vol[i]], off + i * 4);
  }
}

function apply(r: MarketResult, minutes: number[]) {
  const M = G.mkt;
  minutes.forEach((m, s) => {
    for (let i = 0; i < N_INST; i++) {
      const o = (s * N_INST + i) * 4;
      const p = Math.exp(r.history[o]);
      M.px[i] = p;
      M.hist[i].push(p);
      M.sumPx[i] += p;
      M.meanPos[i] = r.history[o + 1];
      M.share[i] = r.history[o + 2];
      M.pull[i] = r.history[o + 3];
    }
    M.nPx++;
    M.times.push(m);
  });
  emit('market:tick');
}

/** Today's average price of an instrument so far (its opening price before the first trade). */
export const avgPrice = (i: number) => (G.mkt.nPx ? G.mkt.sumPx[i] / G.mkt.nPx : G.mkt.open[i]);
export const changeToday = (i: number) => G.mkt.px[i] / G.mkt.prevClose[i] - 1;
export const price = (id: string) => G.mkt.px[IDX[id]];

/** PLX-8: equal-weighted index of the eight listings, 1000 on career day 1. */
export function plx(px: number[] = G.mkt.px): number {
  const st = inst.map((x, i) => [x, i] as const).filter(([x]) => x.kind === 'stock');
  return (1000 * st.reduce((s, [x, i]) => s + px[i] / x.start, 0)) / st.length;
}

export const isOpen = () => G.mkt?.status === 'open';

/** Saves today's close for tomorrow (career only), called when the day's review is applied. */
export function commitMarketDay() {
  const M = G.mkt;
  if (!M?.persist) return;
  CAREER.market = { seed: M.baseSeed, day: G.day, px: M.px.slice(), logF: M.logF.slice(), factor: M.factor };
}

/** Testing hook: run the queue to completion. */
export async function settleMarket() { await ready; while (inFlight || pending.length) { await pump(); await new Promise(r => setTimeout(r, 0)); } }
