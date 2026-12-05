// Central state. G = the current shift (plain JSON), R = runtime-only objects, CAREER = persisted progress.
// Each system owns the type of its slice of G; GameState puts them together.
import { LEVELS } from '../data/catalog.ts';
import { storageGet, storageSet } from './util.ts';
import type { ToastKind } from './bus.ts';
import type { Customer } from '../world/customers.ts';
import type { InvRow } from '../systems/inventory.ts';
import type { ProcState } from '../systems/procurement.ts';
import type { Lane, Drawer } from '../systems/pos.ts';
import type { HrState } from '../systems/hr.ts';
import type { ItsmState } from '../systems/itsm.ts';
import type { CmmsState } from '../systems/cmms.ts';
import type { CrmState } from '../systems/crm.ts';
import type { Mail } from '../systems/mail.ts';
import type { GuideState, Flags } from '../systems/guide.ts';
import type { Plan } from '../systems/director.ts';
import type { Objective } from '../systems/review.ts';
import type { Spill } from '../ui/interact.ts';
import type { Ledger } from '../fin/ledger.ts';
import type { ApState } from '../fin/ap.ts';
import type { BankState } from '../fin/bank.ts';
import type { FinState } from '../fin/close.ts';
import type { MarketState, MarketSave } from '../markets/market.ts';
import type { Wallet } from '../markets/wallet.ts';
import type { CapPosition } from '../fin/treasury.ts';
import type { Forecast } from '../fin/forecast.ts';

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

export type Mode = 'career' | 'quick' | 'demo';
/** What the player has in their hands. */
export type Carry = { type: 'case'; sku: string; qty: number } | { type: 'mop' };
export interface Player {
  x: number; z: number; carry: Carry | null; energy: number;
  belt: { parts: Record<string, number>; supplies: Record<string, number> };   // parts and IT supplies taken from the cabinets
}
export interface Alert { t: number; text: string; kind: ToastKind; pin?: string | null }

const newKpi = () => ({
  revenue: 0, lane1Revenue: 0, txns: 0, lane1Txns: 0, itemsSold: 0,
  custTotal: 0, custServed: 0, custLost: 0, lostSales: 0, moods: [] as number[], waits: [] as number[],
  oosEvents: 0, osaSum: 0, osaSamples: 0,
  pluErrors: 0, ageChecks: 0, ageSoldMinor: 0, ageWrongRefuse: 0, couponErrors: 0, drawerVariance: 0, noReceipt: 0,
  faults: 0, faultsFixed: 0, mttrSum: 0, downMinutes: 0, assetMinutes: 0, pmDue: 0, pmOnTime: 0, pmDone: 0,
  safety: 0, stepMistakes: 0, prevented: 0, spoiled: 0,
  incidents: 0, resolved: 0, slaMet: 0, slaBreached: 0, triaged: 0, triageCorrect: 0, ftf: 0, wrongActions: 0,
  escalated: 0, phishReported: 0, phishClicked: 0, wrongReset: 0, problemsFixed: 0, itPrevented: 0,
  cases: 0, casesCorrect: 0, casesAbandoned: 0,
  receipts: 0, receiveCounted: 0, receiveBlind: 0, phantom: 0,
  late: 0, breakTaken: false, earlyOut: false, spills: 0, spillsCleaned: 0, slips: 0,
});
/** The shift's counters, read by the review and the HUD. insider counts insider-dealing violations from the first one. */
export type Kpi = ReturnType<typeof newKpi> & { insider?: number };

export interface GameState {
  day: number; mode: Mode;
  t: number;                 // store time in minutes since midnight
  speed: number; paused: boolean;
  phase: 'shift' | 'review';
  sid: number;               // shift id: async work from an earlier shift checks it and stops
  seq: Record<string, number>;
  player: Player;
  env: { storeTemp: number; light: number; network: boolean; wifi: boolean; doorStuck?: boolean };
  kpi: Kpi;
  alerts: Alert[];           // recent alert log
  guide: GuideState | null;  // tutorial state
  flags: Flags;
  plan: Plan;
  objectives: Objective[];
  inv: Record<string, InvRow>;
  proc: ProcState;
  lanes: Record<number, Lane>;
  drawer: Drawer;
  hr: HrState;
  itsm: ItsmState;
  cmms: CmmsState;
  crm: CrmState;
  mail: Mail[];
  spills: Spill[];
  gl: Ledger;
  ap: ApState;
  bank: BankState;
  fin: FinState;
  mkt: MarketState;
  demandMult: Record<string, number>;
  fc: Forecast | null;
  walletQuick?: Wallet;
}

/** A timed action the player is doing, such as mopping; a progress ring shows it. */
export interface Action { label: string; dur: number; t: number; onDone?: () => void }
export interface Runtime {
  customers: Customer[];
  modalOpen: boolean;
  osOpen: boolean;
  action: Action | null;     // timed player action in progress
}

export interface Settings {
  muted: boolean;
  quality: 'auto' | 'low' | 'medium' | 'high';
  renderer: 'auto' | 'webgl2';
  compute: 'auto' | 'cpu';
}
export interface DayRecord { day: number; score: number; grade: string; pay: number; xp: number; sales: number; net: number | null }
export interface Career {
  day: number; xp: number; totalPay: number;
  history: DayRecord[];
  training: Record<string, { at: number; score: number }>;   // course id → certificate
  settings: Settings;
  knownErrors: Record<string, boolean>;                      // CI types with a permanent problem fix
  market?: MarketSave;
  wallet?: Wallet;
  caps?: CapPosition[];
  fin?: unknown;                                             // no longer saved; cleared on reset
}

export const G = {} as GameState;   // filled by newShift() and each system's init
export const R: Runtime = {         // runtime objects that never get saved
  customers: [],
  modalOpen: false,
  osOpen: false,
  action: null,
};

const defaultSettings = (): Settings => ({ muted: false, quality: 'auto', renderer: 'auto', compute: 'auto' });
export const CAREER: Career = {
  day: 1, xp: 0, history: [], training: {}, settings: defaultSettings(),
  knownErrors: {},
  totalPay: 0,
};

export function loadCareer(hot?: { career?: Partial<Career> } | null): Career {
  const saved = ((hot && hot.career) || storageGet(CFG.SAVE_KEY)) as Partial<Career> | null;
  if (saved && typeof saved === 'object') {
    Object.assign(CAREER, saved);
    CAREER.settings = { ...defaultSettings(), ...(saved.settings || {}) };
    CAREER.training = saved.training || {};
    CAREER.knownErrors = saved.knownErrors || {};
    CAREER.history = Array.isArray(saved.history) ? saved.history : [];
  }
  return CAREER;
}
export function saveCareer(): void { storageSet(CFG.SAVE_KEY, CAREER); }
export function resetCareer(): void {
  Object.assign(CAREER, { day: 1, xp: 0, history: [], training: {}, knownErrors: {}, totalPay: 0, market: undefined, wallet: undefined, caps: undefined, fin: undefined });
  saveCareer();
}

export function levelIndex(xp = CAREER.xp): number {
  let i = 0;
  LEVELS.forEach((l, k) => { if (xp >= l.xp) i = k; });
  return i;
}
export const level = () => LEVELS[levelIndex()];
export function hasPerk(p: string): boolean {
  if (G.mode === 'quick') return false;
  const li = levelIndex();
  return LEVELS.slice(0, li + 1).some(l => l.perk === p);
}

const ID_BASE: Record<string, number> = { PO: 4100, WO: 2000, INC: 3000, SR: 5000, PRB: 700, CS: 8000, M: 0, TX: 10400 };
export function nextId(prefix: string): string {
  G.seq[prefix] = (G.seq[prefix] || 0) + 1;
  const base = ID_BASE[prefix] ?? 0;
  return `${prefix}-${base + G.seq[prefix]}`;
}

/** Clears G and starts a shift; each system's init then adds its slice. */
export function newShift(day: number, mode: Mode): GameState {
  for (const k of Object.keys(G)) delete (G as unknown as Record<string, unknown>)[k];
  Object.assign(G, {
    day, mode,                         // mode: 'career' | 'quick' | 'demo'
    t: CFG.DAY_START, speed: 1, paused: false,
    phase: 'shift',
    seq: {},
    player: { x: 0, z: 0, carry: null, belt: { parts: {}, supplies: {} }, energy: 100 },
    env: { storeTemp: 21, light: 1, network: true, wifi: true },
    kpi: newKpi(),
    alerts: [],       // recent alert log {t, text, kind}
    guide: null,      // tutorial state
  } satisfies Partial<GameState>);
  return G;
}

export const isShift = () => G.phase === 'shift';
