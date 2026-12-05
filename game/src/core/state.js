// Central state. G = the current shift (plain JSON), R = runtime-only objects, CAREER = persisted progress.
import { LEVELS } from '../data/catalog.js';
import { storageGet, storageSet } from './util.js';

export const CFG = {
  MIN_PER_SEC: 1.0,          // game minutes per real second at 1x
  DAY_START: 8 * 60 + 50,
  OPEN: 9 * 60,
  CLOSE: 17 * 60,
  LAST_ENTRY: 16 * 60 + 40,
  AUTO_END: 17 * 60 + 45,
  WALK: 4.4,                 // player m/s
  CUST_WALK: 1.75,           // shopper m/s (scaled by game speed)
  REACH: 1.7,                // interaction distance
  SAVE_KEY: 'shopplorm-shift-v1',
};

export const G = {};   // filled by newShift()
export const R = {     // runtime objects that never get saved
  customers: [],
  mia: null,
  world: null,
  modalOpen: false,
  osOpen: false,
  action: null,        // timed player action in progress
};

export const CAREER = {
  day: 1, xp: 0, history: [], training: {}, settings: { muted: false, quality: 'auto', renderer: 'auto', compute: 'auto' },
  knownErrors: {},     // CI types with a permanent problem fix
  totalPay: 0,
};

export function loadCareer(hot) {
  const saved = (hot && hot.career) || storageGet(CFG.SAVE_KEY);
  if (saved && typeof saved === 'object') {
    Object.assign(CAREER, saved);
    CAREER.settings = { muted: false, quality: 'auto', renderer: 'auto', compute: 'auto', ...(saved.settings || {}) };
    CAREER.training = saved.training || {};
    CAREER.knownErrors = saved.knownErrors || {};
    CAREER.history = Array.isArray(saved.history) ? saved.history : [];
  }
  return CAREER;
}
export function saveCareer() { storageSet(CFG.SAVE_KEY, CAREER); }
export function resetCareer() {
  Object.assign(CAREER, { day: 1, xp: 0, history: [], training: {}, knownErrors: {}, totalPay: 0, market: undefined, wallet: undefined, caps: undefined, fin: undefined });
  saveCareer();
}

export function levelIndex(xp = CAREER.xp) {
  let i = 0;
  LEVELS.forEach((l, k) => { if (xp >= l.xp) i = k; });
  return i;
}
export const level = () => LEVELS[levelIndex()];
export function hasPerk(p) {
  if (G.mode === 'quick') return false;
  const li = levelIndex();
  return LEVELS.slice(0, li + 1).some(l => l.perk === p);
}

export function nextId(prefix) {
  G.seq[prefix] = (G.seq[prefix] || 0) + 1;
  const base = { PO: 4100, WO: 2000, INC: 3000, SR: 5000, PRB: 700, CS: 8000, M: 0, TX: 10400 }[prefix] ?? 0;
  return `${prefix}-${base + G.seq[prefix]}`;
}

export function newShift(day, mode) {
  for (const k of Object.keys(G)) delete G[k];
  Object.assign(G, {
    day, mode,                         // mode: 'career' | 'quick' | 'demo'
    t: CFG.DAY_START, speed: 1, paused: false,
    phase: 'shift',
    seq: {},
    player: { x: 0, z: 0, carry: null, belt: { parts: {}, supplies: {} }, energy: 100 },
    env: { storeTemp: 21, light: 1, network: true, wifi: true },
    kpi: {
      revenue: 0, lane1Revenue: 0, txns: 0, lane1Txns: 0, itemsSold: 0,
      custTotal: 0, custServed: 0, custLost: 0, lostSales: 0, moods: [], waits: [],
      oosEvents: 0, osaSum: 0, osaSamples: 0,
      pluErrors: 0, ageChecks: 0, ageSoldMinor: 0, ageWrongRefuse: 0, couponErrors: 0, drawerVariance: 0, noReceipt: 0,
      faults: 0, faultsFixed: 0, mttrSum: 0, downMinutes: 0, assetMinutes: 0, pmDue: 0, pmOnTime: 0, pmDone: 0,
      safety: 0, stepMistakes: 0, prevented: 0, spoiled: 0,
      incidents: 0, resolved: 0, slaMet: 0, slaBreached: 0, triaged: 0, triageCorrect: 0, ftf: 0, wrongActions: 0,
      escalated: 0, phishReported: 0, phishClicked: 0, wrongReset: 0, problemsFixed: 0, itPrevented: 0,
      cases: 0, casesCorrect: 0, casesAbandoned: 0,
      receipts: 0, receiveCounted: 0, receiveBlind: 0, phantom: 0,
      late: 0, breakTaken: false, earlyOut: false, spills: 0, spillsCleaned: 0, slips: 0,
    },
    alerts: [],       // recent alert log {t, text, kind}
    guide: null,      // tutorial state
  });
  return G;
}

export const isShift = () => G.phase === 'shift';
