// Small HTML building blocks shared by station screens.
import { html, raw, esc } from '../core/util.ts';
import type { Markup, Safe } from '../core/util.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';

// status pills carry an icon as well as a colour, so the state never rests on colour alone
export const PILL_IC: Partial<Record<string, IconName>> = { ok: 'check', crit: 'alert', warn: 'alert' };
export const pill = (t: Markup | number, k = ''): Safe => html`<span class="pill ${k}">${PILL_IC[k] ? raw(icon(PILL_IC[k])) : ''}${t}</span>`;
export const bar = (r: number, k = ''): Safe => raw(`<span class="bar ${k}"><i style="--w:${Math.max(0, Math.min(100, Math.round(r * 100)))}%"></i></span>`);
/** A button that sends act (and its data-* values) to the screen's onAction. */
export function btn(label: string, act: string, data: Record<string, unknown> = {}, cls = 'btn', disabled = false, ic: IconName | '' = ''): Safe {
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return raw(`<button type="button" class="${cls}" data-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`);
}
const NOTE_IC: Partial<Record<string, IconName>> = { ok: 'check', bad: 'alert', warn: 'alert', info: 'dot' };
export function note(text: Markup | null | undefined, kind = 'info'): Markup {
  return text ? html`<div class="note ${kind}" role="status">${raw(icon(NOTE_IC[kind] || 'dot'))}<span>${text}</span></div>` : '';
}
/** A screen's message line: what just happened, and how it went (ok, bad, warn or info). */
export interface Msg { msg?: Markup | null; msgKind?: string }
/** Set a screen's message line. A result with no msg leaves it empty. */
export const say = (st: Msg, msg: Markup | undefined, kind = 'info'): void => { st.msg = msg; st.msgKind = kind; };
export const msgOf = (st: Msg): Markup => note(st.msg, st.msgKind);
export const PRIO_K: Record<number, string> = { 1: 'crit', 2: 'warn', 3: 'info', 4: 'mute' };
export const swatch = (c: string): Safe => raw(`<span class="sw" style="--c:${esc(c)}"></span>`);
