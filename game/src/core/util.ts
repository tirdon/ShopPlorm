import { CUR, TODAY_BASE } from '../data/catalog.ts';

export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const round2 = (v: number): number => Math.round(v * 100) / 100;
export function sum(arr: readonly number[]): number;
export function sum<T>(arr: readonly T[], f: (x: T) => number): number;
export function sum<T>(arr: readonly T[], f: (x: T) => number = Number): number { return arr.reduce((s, x) => s + f(x), 0); }
export function avg(arr: readonly number[]): number;
export function avg<T>(arr: readonly T[], f: (x: T) => number): number;
export function avg<T>(arr: readonly T[], f: (x: T) => number = Number): number { return arr.length ? sum(arr, f) / arr.length : 0; }

export function fmtTime(min: number): string {
  const m = Math.max(0, Math.floor(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function fmtDur(min: number): string {
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`;
}
export const money = (v: number): string => `${v < 0 ? '−' : ''}${CUR}${Math.abs(v).toFixed(2)}`;
export const pct = (v: number): string => `${Math.round(v * 100)}%`;

// in-game calendar (Day 1 = TODAY_BASE)
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function gameDate(day: number): Date {
  return new Date(TODAY_BASE.y, TODAY_BASE.m - 1, TODAY_BASE.d + (day - 1));
}
export function fmtDate(d: Date): string { return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]} ${d.getFullYear()}`; }
export function fmtDateShort(d: Date): string { return `${d.getDate()} ${MO[d.getMonth()]} ${d.getFullYear()}`; }
export function addDays(d: Date, n: number): Date { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
export function yearsBetween(dob: Date, on: Date): number {
  let y = on.getFullYear() - dob.getFullYear();
  if (on.getMonth() < dob.getMonth() || (on.getMonth() === dob.getMonth() && on.getDate() < dob.getDate())) y--;
  return y;
}

// ---- safe HTML building: interpolated values are escaped unless wrapped in raw()
class Safe { s: string; constructor(s: string) { this.s = s; } toString() { return this.s; } }
export type { Safe };
/** Markup for setHTML and innerHTML: a Safe from html`` or raw(), or a plain string that is already markup. */
export type Markup = Safe | string;
export const raw = (s: unknown): Safe => new Safe(String(s));
const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: unknown): string => String(s).replace(/[&<>"']/g, c => ENTITY[c]);
const conv = (v: unknown): string => (v == null || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(conv).join('') : esc(v));
export function html(strings: TemplateStringsArray, ...vals: unknown[]): Safe {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += conv(vals[i]) + strings[i + 1];
  return new Safe(out);
}
export function setHTML(el: Element, h: Markup): void { el.innerHTML = String(h); }
/** The first match for a selector the page always has. */
export const $ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E => root.querySelector<E>(sel) as E;
export const $$ = <E extends Element = HTMLElement>(sel: string, root: ParentNode = document): E[] => [...root.querySelectorAll<E>(sel)];

export function storageGet(key: string): unknown {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
}
export function storageSet(key: string, val: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch { return false; }
}
