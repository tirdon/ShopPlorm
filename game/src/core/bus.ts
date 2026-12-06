// Tiny event bus shared by systems, world and UI. Events lists every event and the data it carries.
import type { SfxName } from './audio.ts';
import type { Shopper } from '../systems/shopper.ts';
import type { Customer } from '../world/customers.ts';
import type { NewsItem } from '../markets/market.ts';
import type { ComputeStatus } from '../gpu/engine.ts';
import type { OsOpen, OsSource } from '../ui/os.ts';
import type { SpillSpawn } from '../ui/interact.ts';

export type ToastKind = 'ok' | 'info' | 'warn' | 'crit' | 'mail' | 'news';
export interface ToastOpts { pin?: string | null; mail?: string }   // pin: a place key the toast walks you to
export interface Toast extends ToastOpts { text: string; kind: ToastKind }

export interface Events {
  changed: void;
  toast: Toast;
  sfx: SfxName;
  goto: string;      // walk to a place key such as 'safe' or 'slot:milk'
  locate: string;    // point at a place key without walking
  beacon: string;    // flash a beacon over a place key
  speed: number;     // 0 pauses, 1 and 2 run
  mute: void;
  menu: void;
  'os:toggle': void;
  'os:open': OsOpen;
  'os:shown': { source: OsSource };
  'os:hidden': void;
  'ui:rca': string;  // problem id
  'ui:quiz': string; // course id
  'spawn:customer': Shopper;
  'spawn:spill': SpillSpawn;
  'customer:done': Customer;
  sale: { lane: number; total: number };
  'break:start': void;
  'shift:end': void;
  'market:open': void;
  'market:close': void;
  'market:tick': void;
  'market:news': NewsItem;
  compute: ComputeStatus;
}
export type EventName = keyof Events;
type Handler = (data: unknown) => void;

const L = new Map<EventName, Set<Handler>>();
export function on<K extends EventName>(ev: K, fn: (data: Events[K]) => void): () => void {
  let set = L.get(ev);
  if (!set) L.set(ev, (set = new Set()));
  set.add(fn as Handler);
  return () => { L.get(ev)?.delete(fn as Handler); };
}
export function emit<K extends EventName>(ev: K, ...data: Events[K] extends void ? [] : [Events[K]]): void;
export function emit(ev: EventName, data?: unknown): void {
  const set = L.get(ev);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(data); } catch (e) { console.error(`[bus:${ev}]`, e); }
  }
}
// convenience wrappers
export const toast = (text: string, kind: ToastKind = 'info', opts: ToastOpts = {}): void => emit('toast', { text, kind, ...opts });
export const sfx = (name: SfxName): void => emit('sfx', name);
export const changed = (): void => emit('changed');
