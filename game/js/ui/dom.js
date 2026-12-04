// Modal framework, confirm dialog and timed-action progress shared by all UI.
import { R } from '../core/state.js';
import { html, raw } from '../core/util.js';
import { icon } from './icons.js';
import { sfx } from '../core/bus.js';

let cur = null;
let root = null;

// a live re-render between pointerdown and pointerup would swallow the click, so refreshes wait
export const PTR = { down: false };
window.addEventListener('pointerdown', () => { PTR.down = true; }, true);
window.addEventListener('pointerup', () => { PTR.down = false; }, true);
window.addEventListener('pointercancel', () => { PTR.down = false; }, true);

// Live screens re-render several times a second. Patch the DOM in place instead of replacing it, so buttons stay
// put under the pointer, hover and focus survive, and transitions run. Children are matched by position.
const tpl = document.createElement('template');
function same(o, n) {
  return o.nodeType === n.nodeType && o.nodeName === n.nodeName && (o.nodeType !== 1 || (o.id === n.id && o.dataset.act === n.dataset.act));
}
function morph(from, to) {
  const a = [...from.childNodes], b = [...to.childNodes];
  for (let i = 0; i < b.length; i++) {
    const o = a[i], n = b[i];
    if (!o) { from.appendChild(n); continue; }
    if (!same(o, n)) { from.replaceChild(n, o); continue; }
    if (o.nodeType !== 1) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; continue; }
    for (const at of [...o.attributes]) if (!n.hasAttribute(at.name)) o.removeAttribute(at.name);
    for (const at of n.attributes) if (o.getAttribute(at.name) !== at.value) o.setAttribute(at.name, at.value);
    if ((o.nodeName === 'INPUT' || o.nodeName === 'TEXTAREA') && o !== document.activeElement && o.value !== n.value) o.value = n.value;
    morph(o, n);
  }
  for (let i = a.length - 1; i >= b.length; i--) a[i].remove();
}
// keyboard focus fallback when the focused element itself was replaced: match by id, or tag and data-* attributes
const sig = n => (n.id ? `#${n.id}` : `${n.tagName}|${Object.entries(n.dataset).map(([k, v]) => `${k}=${v}`).join('&')}|${n.getAttribute('aria-label') || ''}`);
export function swapHTML(box, markup, scroller = box) {
  const a = document.activeElement;
  let key = null, nth = 0;
  if (a && a !== box && box.contains(a)) {
    key = sig(a);
    nth = [...box.querySelectorAll(a.tagName)].filter(n => sig(n) === key).indexOf(a);
  }
  const st = scroller.scrollTop;
  tpl.innerHTML = markup;
  morph(box, tpl.content);
  tpl.innerHTML = '';
  if (scroller.scrollTop !== st) scroller.scrollTop = st;
  if (!key || a.isConnected) return;
  const n = [...box.querySelectorAll(a.tagName)].filter(x => sig(x) === key)[Math.max(0, nth)];
  if (n && !n.disabled) n.focus({ preventScroll: true });
}

export function initModals(el) {
  root = el;
  root.addEventListener('click', e => {
    if (!cur) return;
    if (e.target === cur.back && cur.dismiss !== false) { closeModal(); return; }
    const b = e.target.closest('[data-act]');
    if (!b || !cur.el.contains(b) || b.disabled) return;
    const act = b.dataset.act;
    if (act === 'close') { closeModal(); return; }
    sfx('click');
    const c = cur;
    c.onAction?.(act, b.dataset, b, e);
    if (cur === c) cur.refresh(true);
  });
  root.addEventListener('input', e => cur?.onInput?.(e));
  root.addEventListener('change', e => cur?.onInput?.(e));
}

export function openModal(o) {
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
  root.appendChild(back);
  const body = el.querySelector('.modal-body');
  let last = '';
  cur = {
    ...o, el, back, body,
    refresh(force) {
      if (!cur || cur.el !== el) return;
      if (!force && PTR.down) return;
      const out = String(o.render());
      if (out === last) return;
      last = out;
      swapHTML(body, out);
      if (typeof o.titleFn === 'function') el.querySelector('#modal-title').textContent = o.titleFn();
      if (typeof o.subFn === 'function') { const s = el.querySelector('#modal-sub'); if (s) s.textContent = o.subFn(); }
      o.afterRender?.(body);
    },
  };
  R.modalOpen = true;
  document.body.classList.add('modal-open');
  cur.refresh(true);
  const f = el.querySelector('[data-autofocus]');
  if (f) f.focus({ preventScroll: true });
  else el.querySelector('.modal-head .icon-btn')?.focus({ preventScroll: true });
  return cur;
}

export function closeModal(silent) {
  if (!cur) return;
  const c = cur;
  cur = null;
  c.back.remove();
  R.modalOpen = false;
  document.body.classList.remove('modal-open');
  if (!silent) c.onClose?.();
}
export const modal = () => cur;
export const modalIs = id => cur?.id === id;
export function refreshModal(force) { cur?.refresh(force); }
export function tickModal(dt) { cur?.tick?.(dt); }
export function modalKey(e) {
  if (!cur) return false;
  if (e.key === 'Escape') { if (cur.dismiss !== false) closeModal(); return true; }
  return !!cur.onKey?.(e);
}

export function confirmBox({ title, text, ok = 'OK', cancel = 'Cancel', icon: ic = 'alert', danger = false, onOk, onCancel }) {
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
export function startAction(label, secs, onDone) {
  R.action = { label, dur: secs, t: 0, onDone };
}
export function tickAction(dt) {
  const a = R.action;
  if (!a) return;
  a.t += dt;
  if (a.t >= a.dur) { R.action = null; a.onDone?.(); }
}
export function cancelAction() { if (R.action) { R.action = null; } }
