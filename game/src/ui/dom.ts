// Modal framework, confirm dialog and timed-action progress shared by all UI.
import { R } from '../core/state.ts';
import { html, raw } from '../core/util.ts';
import type { Markup } from '../core/util.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';
import { sfx } from '../core/bus.ts';

/** An element with data-* attributes (HTML, or SVG in icons); disabled where it is a form control. */
export type El = (HTMLElement | SVGElement) & { disabled?: boolean };
/** What a modal shows and how it answers. render runs on every refresh; onAction gets a button's data-act and data-* values. */
export interface ModalOpts {
  id?: string;
  title: Markup;
  sub?: Markup;
  icon?: IconName;
  cls?: string;
  dismiss?: boolean;                       // false: the backdrop and Escape do not close it
  render: () => Markup;
  titleFn?: () => string;                  // a title that changes while it is open
  subFn?: () => string;
  afterRender?: (body: HTMLElement) => void;
  onAction?: (act: string, data: Record<string, string>, el: El, e: MouseEvent) => void;
  onInput?: (e: Event) => void;
  onKey?: (e: KeyboardEvent) => boolean | void;   // true: the key was used
  onClose?: () => void;
  tick?: (dt: number) => void;
}
/** The open modal. */
export interface Modal extends ModalOpts { el: HTMLElement; back: HTMLElement; body: HTMLElement; refresh: (force?: boolean) => void }

let cur: Modal | null = null;
let root: HTMLElement | null = null;

// a live re-render between pointerdown and pointerup would swallow the click, so refreshes wait
export const PTR = { down: false };
window.addEventListener('pointerdown', () => { PTR.down = true; }, true);
window.addEventListener('pointerup', () => { PTR.down = false; }, true);
window.addEventListener('pointercancel', () => { PTR.down = false; }, true);

// Live screens re-render several times a second. Patch the DOM in place instead of replacing it, so buttons stay
// put under the pointer, hover and focus survive, and transitions run. Children are matched by position.
const tpl = document.createElement('template');
const isEl = (n: Node): n is El => n.nodeType === 1;
/** A form field the player may be typing into: its value is left alone while it has focus. */
const fieldOf = (n: Element): HTMLInputElement | HTMLTextAreaElement | null =>
  (n.nodeName === 'INPUT' || n.nodeName === 'TEXTAREA' ? n as HTMLInputElement | HTMLTextAreaElement : null);
function same(o: Node, n: Node): boolean {
  if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) return false;
  return !isEl(o) || !isEl(n) || (o.id === n.id && o.dataset.act === n.dataset.act);
}
function morph(from: Node, to: Node): void {
  const a = [...from.childNodes], b = [...to.childNodes];
  for (let i = 0; i < b.length; i++) {
    const o = a[i], n = b[i];
    if (!o) { from.appendChild(n); continue; }
    if (!same(o, n)) { from.replaceChild(n, o); continue; }
    if (!isEl(o) || !isEl(n)) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
    for (const at of n.attributes) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
    const fo = fieldOf(o), fn = fieldOf(n);
    if (fo && fn && fo !== document.activeElement && fo.value !== fn.value) fo.value = fn.value;
    morph(o, n);
  }
  for (let i = a.length - 1; i >= b.length; i--) a[i].remove();
}
// keyboard focus fallback when the focused element itself was replaced: match by id, or tag and data-* attributes
const sig = (n: El): string => (n.id ? `#${n.id}` : `${n.tagName}|${Object.entries(n.dataset).map(([k, v]) => `${k}=${v}`).join('&')}|${n.getAttribute('aria-label') || ''}`);
/** Put markup into box, patching what is there. scroller: the element whose scroll position to keep. */
export function swapHTML(box: HTMLElement, markup: string, scroller: HTMLElement = box): void {
  const a = document.activeElement as El | null;
  let key: string | null = null, nth = 0;
  if (a && a !== box && box.contains(a)) {
    key = sig(a);
    nth = [...box.querySelectorAll<El>(a.tagName)].filter(n => sig(n) === key).indexOf(a);
  }
  const st = scroller.scrollTop;
  tpl.innerHTML = markup;
  morph(box, tpl.content);
  tpl.innerHTML = '';
  if (scroller.scrollTop !== st) scroller.scrollTop = st;
  if (!key || !a || a.isConnected) return;
  const n = [...box.querySelectorAll<El>(a.tagName)].filter(x => sig(x) === key)[Math.max(0, nth)];
  if (n && !n.disabled) n.focus({ preventScroll: true });
}

export function initModals(el: HTMLElement): void {
  root = el;
  root.addEventListener('click', e => {
    if (!cur) return;
    if (e.target === cur.back && cur.dismiss !== false) { closeModal(); return; }
    const b = (e.target as Element).closest<El>('[data-act]');
    if (!b || !cur.el.contains(b) || b.disabled) return;
    const act = b.dataset.act ?? '';   // (always set: the selector asked for it)
    if (act === 'close') { closeModal(); return; }
    sfx('click');
    const c = cur;
    c.onAction?.(act, b.dataset as Record<string, string>, b, e);   // each act reads the data-* values its buttons are built with
    if (cur === c) cur.refresh(true);
  });
  root.addEventListener('input', e => cur?.onInput?.(e));
  root.addEventListener('change', e => cur?.onInput?.(e));
}

export function openModal(o: ModalOpts): Modal {
  closeModal(true);
  const back = document.createElement('div');
  back.className = 'modal-back';
  const el = document.createElement('section');
  el.className = `modal ${o.cls || ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'modal-title');
  el.innerHTML = String(html`
    <header class="modal-head">
      ${o.icon ? raw(`<span class="modal-ic">${icon(o.icon)}</span>`) : ''}
      <div class="modal-titles"><h2 id="modal-title">${o.title}</h2>${o.sub ? html`<p class="modal-sub" id="modal-sub">${o.sub}</p>` : ''}</div>
      <button class="icon-btn" data-act="close" aria-label="Close">${raw(icon('x'))}</button>
    </header>
    <div class="modal-body"></div>`);
  back.appendChild(el);
  root!.appendChild(back);   // initModals runs at boot
  const body = el.querySelector<HTMLElement>('.modal-body')!;
  let last = '';
  cur = {
    ...o, el, back, body,
    refresh(force?: boolean) {
      if (!cur || cur.el !== el) return;
      if (!force && PTR.down) return;
      const out = String(o.render());
      if (out === last) return;
      last = out;
      swapHTML(body, out);
      if (typeof o.titleFn === 'function') el.querySelector('#modal-title')!.textContent = o.titleFn();
      if (typeof o.subFn === 'function') { const s = el.querySelector('#modal-sub'); if (s) s.textContent = o.subFn(); }
      o.afterRender?.(body);
    },
  };
  R.modalOpen = true;
  document.body.classList.add('modal-open');
  cur.refresh(true);
  const f = el.querySelector<HTMLElement>('[data-autofocus]');
  if (f) f.focus({ preventScroll: true });
  else el.querySelector<HTMLElement>('.modal-head .icon-btn')?.focus({ preventScroll: true });
  return cur;
}

export function closeModal(silent?: boolean): void {
  if (!cur) return;
  const c = cur;
  cur = null;
  c.back.remove();
  R.modalOpen = false;
  document.body.classList.remove('modal-open');
  if (!silent) c.onClose?.();
}
export const modal = (): Modal | null => cur;
export const modalIs = (id: string): boolean => cur?.id === id;
export function refreshModal(force?: boolean): void { cur?.refresh(force); }
export function tickModal(dt: number): void { cur?.tick?.(dt); }
/** Hand a key to the open modal. True when it used the key. */
export function modalKey(e: KeyboardEvent): boolean {
  if (!cur) return false;
  if (e.key === 'Escape') { if (cur.dismiss !== false) closeModal(); return true; }
  return !!cur.onKey?.(e);
}

export interface ConfirmOpts { title: Markup; text: Markup; ok?: string; cancel?: string; icon?: IconName; danger?: boolean; onOk?: () => void; onCancel?: () => void }
export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', icon: ic = 'alert', danger = false, onOk, onCancel }: ConfirmOpts): void {
  openModal({
    id: 'confirm', title, icon: ic, cls: 'modal-sm',
    render: () => html`<p class="lead">${text}</p>
      <div class="row-end"><button class="btn ghost" data-act="cancel">${cancel}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok" data-autofocus>${ok}</button></div>`,
    onAction: a => {
      if (a === 'ok') { closeModal(true); onOk?.(); }
      if (a === 'cancel') { closeModal(true); onCancel?.(); }
    },
    onClose: onCancel,
  });
}

// timed actions run by the player (restock, mop, coffee...)
export function startAction(label: string, secs: number, onDone?: () => void): void {
  R.action = { label, dur: secs, t: 0, onDone };
}
export function tickAction(dt: number): void {
  const a = R.action;
  if (!a) return;
  a.t += dt;
  if (a.t >= a.dur) { R.action = null; a.onDone?.(); }
}
export function cancelAction(): void { if (R.action) { R.action = null; } }
