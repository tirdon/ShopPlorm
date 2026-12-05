// Small HTML building blocks shared by station screens.
import { html, raw, esc } from '../core/util.js';
import { icon } from './icons.js';

// status pills carry an icon as well as a colour, so the state never rests on colour alone
export const PILL_IC = { ok: 'check', crit: 'alert', warn: 'alert' };
export const pill = (t, k = '') => html`<span class="pill ${k}">${PILL_IC[k] ? raw(icon(PILL_IC[k])) : ''}${t}</span>`;
export const bar = (r, k = '') => raw(`<span class="bar ${k}"><i style="--w:${Math.max(0, Math.min(100, Math.round(r * 100)))}%"></i></span>`);
export function btn(label, act, data = {}, cls = 'btn', disabled = false, ic = '') {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return raw(`<button type="button" class="${cls}" data-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`);
}
const NOTE_IC = { ok: 'check', bad: 'alert', warn: 'alert', info: 'dot' };
export function note(text, kind = 'info') {
  return text ? html`<div class="note ${kind}" role="status">${raw(icon(NOTE_IC[kind] || 'dot'))}<span>${text}</span></div>` : '';
}
export const say = (st, msg, kind = 'info') => { st.msg = msg; st.msgKind = kind; };
export const msgOf = st => note(st.msg, st.msgKind);
export const PRIO_K = { 1: 'crit', 2: 'warn', 3: 'info', 4: 'mute' };
export const swatch = c => raw(`<span class="sw" style="--c:${esc(c)}"></span>`);
