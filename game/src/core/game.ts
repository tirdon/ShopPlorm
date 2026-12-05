// Typed views of the shared state objects for the TypeScript systems. The v1 systems (JavaScript) fill G with
// plain data; these interfaces describe the parts the v2 code reads and the slices it owns.
import { G as G0, CAREER as C0, R as R0, CFG as CFG0 } from './state.js';
import type { Ledger } from '../fin/ledger.ts';
import type { ApState } from '../fin/ap.ts';
import type { BankState } from '../fin/bank.ts';
import type { FinState } from '../fin/close.ts';
import type { MarketState, MarketSave } from '../markets/market.ts';
import type { Wallet } from '../markets/wallet.ts';
import type { CapPosition } from '../fin/treasury.ts';
import type { Forecast } from '../fin/forecast.ts';

export interface InvRow { shelf: number; back: number; backActual: number; sold: number; missed: number; spoiled: number }
export interface PoLine { sku: string; cases: number; actual: number; counted: boolean; unit?: number }
export interface PurchaseOrder {
  id: string; lines: PoLine[]; supplier: 'std' | 'spot' | 'exp'; cost: number; auto: boolean; note: string;
  createdAt: number; status: 'approval' | 'ordered' | 'arrived' | 'received' | 'rejected'; eta: number | null;
  arrivedAt?: number; receivedAt?: number; approveAt?: number; marketAtOrder?: number[];
}

export interface GameState {
  t: number; day: number; mode: 'career' | 'quick' | 'demo'; phase: string; speed: number; paused: boolean;
  sid: number;
  kpi: Record<string, number> & { moods: number[]; waits: number[] };
  inv: Record<string, InvRow>;
  proc: { budget: number; spent: number; pos: PurchaseOrder[]; trucks: { t: number; done: boolean }[]; truckHere: boolean };
  drawer: { float: number; cash: number };
  hr: { clockIn: number | null; clockOut: number | null; onBreak: unknown };
  lanes: Record<number, { open: boolean; auto: boolean; counter: number | null; queue: number[]; txn: unknown }>;
  player: { x: number; z: number; carry: unknown; energy: number };
  env: { network: boolean };
  mail: { id: string; t: number; from: string; subject: string; kind?: string; read?: boolean }[];
  gl: Ledger;
  ap: ApState;
  bank: BankState;
  fin: FinState;
  mkt: MarketState;
  fc: Forecast | null;
  demandMult: Record<string, number>;
  walletQuick?: Wallet;
}

export interface Career {
  day: number; xp: number; history: Record<string, unknown>[]; totalPay: number;
  settings: Record<string, unknown>;
  market?: MarketSave;
  wallet?: Wallet;
  caps?: CapPosition[];
}

export const G = G0 as unknown as GameState;
export const CAREER = C0 as unknown as Career;
export const R = R0 as unknown as Record<string, unknown>;
export const CFG = CFG0 as { OPEN: number; CLOSE: number; DAY_START: number; LAST_ENTRY: number; AUTO_END: number };
