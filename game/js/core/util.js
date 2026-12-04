import { CUR, TODAY_BASE } from '../data/catalog.js';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const round2 = v => Math.round(v * 100) / 100;
export const sum = (arr, f = x => x) => arr.reduce((s, x) => s + f(x), 0);
export const avg = (arr, f = x => x) => (arr.length ? sum(arr, f) / arr.length : 0);

export function fmtTime(min) {
  const m = Math.max(0, Math.floor(min));
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
export function fmtDur(min) {
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m} min`;
}
export const money = v => `${v < 0 ? '−' : ''}${CUR}${Math.abs(v).toFixed(2)}`;
export const pct = v => `${Math.round(v * 100)}%`;

// in-game calendar (Day 1 = TODAY_BASE)
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function gameDate(day) {
  return new Date(TODAY_BASE.y, TODAY_BASE.m - 1, TODAY_BASE.d + (day - 1));
}
export function fmtDate(d) { return `${WD[d.getDay()]} ${d.getDate()} ${MO[d.getMonth()]} ${d.getFullYear()}`; }
export function fmtDateShort(d) { return `${d.getDate()} ${MO[d.getMonth()]} ${d.getFullYear()}`; }
export function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
export function yearsBetween(dob, on) {
  let y = on.getFullYear() - dob.getFullYear();
  if (on.getMonth() < dob.getMonth() || (on.getMonth() === dob.getMonth() && on.getDate() < dob.getDate())) y--;
  return y;
}

// ---- safe HTML building: interpolated values are escaped unless wrapped in raw()
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = s => new Safe(String(s));
export const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const conv = v => (v == null || v === false ? '' : v instanceof Safe ? v.s : Array.isArray(v) ? v.map(conv).join('') : esc(v));
export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += conv(vals[i]) + strings[i + 1];
  return new Safe(out);
}
export function setHTML(el, h) { el.innerHTML = String(h); }
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function storageGet(key) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
}
export function storageSet(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); return true; } catch { return false; }
}
