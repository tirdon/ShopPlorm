// Heads-up display: shift tag (clock), guide card, KPI chips, toasts, interaction prompt, carry + progress.
import { G, R, CFG, level, levelIndex } from '../core/state.js';
import { P, LEVELS } from '../data/catalog.js';
import { on, emit } from '../core/bus.js';
import { html, raw, fmtTime, money, fmtDate, gameDate, esc, $ } from '../core/util.js';
import { icon } from './icons.js';
import { swapHTML } from './dom.js';
import { unread } from '../systems/mail.js';
import { csat } from '../systems/shopper.js';
import { guideSummary, hint } from '../systems/guide.js';
import { isMuted } from '../core/audio.js';
import { plx } from '../markets/market.ts';

const last = {};
let el = {};

export function initHUD() {
  const hud = $('#hud');
  hud.innerHTML = String(html`
    <div class="hud-left">
      <div class="clocktag" id="clocktag">
        <span class="tag-hole" aria-hidden="true"></span>
        <div class="ct-main"><b class="ct-time" id="ct-time">08:50</b><span class="ct-day" id="ct-day"></span></div>
        <div class="ct-row"><span class="ct-status" id="ct-status"></span>
          <div class="ct-speed" role="group" aria-label="Game speed">
            <button data-speed="0" aria-label="Pause">${raw(icon('pause'))}</button>
            <button data-speed="1" aria-label="Normal speed">${raw(icon('play'))}</button>
            <button data-speed="2" aria-label="Double speed">${raw(icon('ff'))}</button>
          </div>
        </div>
      </div>
      <div class="guide" id="guide" hidden></div>
    </div>
    <div class="hud-right">
      <div class="chips" id="chips"></div>
      <div class="hud-btns">
        <button class="hbtn os-btn" id="btn-os" aria-label="Open PlormOS handheld">${raw(icon('grip'))}<span>PlormOS</span><kbd>Tab</kbd><i class="badge" id="os-badge" hidden></i></button>
        <button class="hbtn" id="btn-mute" aria-label="Sound on or off">${raw(icon('sound'))}</button>
        <button class="hbtn" id="btn-menu" aria-label="Pause menu">${raw(icon('pause'))}</button>
      </div>
    </div>`);
  el = {
    time: $('#ct-time'), day: $('#ct-day'), status: $('#ct-status'), guide: $('#guide'), chips: $('#chips'),
    badge: $('#os-badge'), mute: $('#btn-mute'), toasts: $('#toasts'), prompt: $('#prompt'), carry: $('#carry'),
    progress: $('#progress'), speed: hud.querySelector('.ct-speed'), brk: $('#break'),
  };
  el.speed.addEventListener('click', e => {
    const b = e.target.closest('[data-speed]');
    if (b) emit('speed', Number(b.dataset.speed));
  });
  $('#btn-os').addEventListener('click', () => emit('os:toggle'));
  $('#btn-menu').addEventListener('click', () => emit('menu'));
  el.mute.addEventListener('click', () => emit('mute'));
  el.guide.addEventListener('click', e => {
    const b = e.target.closest('[data-go], [data-app]');
    if (!b) return;
    if (b.dataset.app) emit('os:open', { app: b.dataset.app });
    else emit('goto', b.dataset.go);
  });
  el.toasts.addEventListener('click', e => {
    const t = e.target.closest('.toast');
    if (!t) return;
    if (t.dataset.mail) emit('os:open', { app: 'mail', sel: t.dataset.mail });
    else if (t.dataset.pin) emit('goto', t.dataset.pin);
    t.remove();
  });
  on('toast', addToast);
}

const ICON = { ok: 'check', crit: 'alert', warn: 'alert', info: 'dot', mail: 'mail', news: 'trend' };
function addToast({ text, kind = 'info', pin, mail }) {
  if (G.alerts) { G.alerts.unshift({ t: G.t, text, kind, pin }); if (G.alerts.length > 60) G.alerts.pop(); }
  if (G.mode === 'demo') return;
  const t = document.createElement('button');
  t.type = 'button';
  t.className = `toast toast-${kind}`;
  if (pin) t.dataset.pin = pin;
  if (mail) t.dataset.mail = mail;
  t.innerHTML = `${icon(ICON[kind] || 'dot')}<span>${esc(text)}</span>${pin || mail ? `<em>${mail ? 'Read' : 'Go'}</em>` : ''}`;
  el.toasts.prepend(t);
  while (el.toasts.children.length > 4) el.toasts.lastChild.remove();
  setTimeout(() => t.classList.add('out'), kind === 'crit' ? 9000 : 6000);
  setTimeout(() => t.remove(), kind === 'crit' ? 9600 : 6600);
}
export function clearToasts() { if (el.toasts) el.toasts.innerHTML = ''; }

function set(key, val, fn) { if (last[key] !== val) { last[key] = val; fn(val); } }

export function updateHUD() {
  if (!G.kpi) return;
  set('time', fmtTime(G.t), v => { el.time.textContent = v; });
  const lv = level();
  set('day', `${G.mode === 'quick' ? 'Quick shift' : `Day ${G.day}`} · ${lv.title}`, v => { el.day.textContent = v; });
  const st = G.hr.onBreak ? 'On break' : G.hr.clockOut != null ? 'Clocked out' : G.hr.clockIn != null ? (G.t >= CFG.CLOSE ? 'Store closed' : 'On shift') : G.t < CFG.OPEN ? 'Not clocked in' : 'Late! Clock in';
  set('status', st, v => { el.status.textContent = v; el.status.className = `ct-status ${v.startsWith('Late') ? 'bad' : v === 'On shift' ? 'good' : ''}`; });
  const sp = G.paused ? 0 : G.speed;
  set('speed', sp, v => { for (const b of el.speed.children) b.classList.toggle('on', Number(b.dataset.speed) === v); });
  // KPI chips
  const sales = money(G.kpi.revenue);
  const cs = Math.round(csat());
  const en = Math.round(G.player.energy);
  const showPlx = G.mode !== 'demo' && G.mkt?.status === 'open';
  const idx = showPlx ? plx() : 0;
  const dIdx = showPlx ? idx / plx(G.mkt.prevClose) - 1 : 0;
  const chips = `${sales}|${cs}|${en}|${G.kpi.custLost}|${showPlx ? idx.toFixed(1) : ''}`;
  set('chips', chips, () => {
    el.chips.innerHTML = String(html`
      <div class="chip" title="Sales today"><span>${raw(icon('receipt'))}<em>Sales</em></span><b>${sales}</b></div>
      <div class="chip ${cs < 60 ? 'bad' : cs >= 80 ? 'good' : ''}" title="Customer satisfaction"><span>${raw(icon('star'))}<em>CSAT</em></span><b>${cs}</b></div>
      <div class="chip energy ${en < 25 ? 'bad' : ''}" title="Your energy"><span>${raw(icon('bolt'))}<em>Energy</em></span><b>${en}%</b><i style="--w:${en}%"></i></div>
      ${showPlx ? html`<div class="chip plx" title="PlormEx PLX-8 index, change today"><span>${raw(icon('trend'))}<em>PLX-8</em></span><b>${idx.toFixed(1)}</b><small class="${dIdx >= 0 ? 'up' : 'down'}">${dIdx >= 0 ? '▲ +' : '▼ −'}${Math.abs(dIdx * 100).toFixed(2)}%</small></div>` : ''}`);
  });
  const n = unread();
  set('badge', n, v => { el.badge.hidden = !v; el.badge.textContent = v; });
  set('mute', isMuted(), v => { el.mute.innerHTML = icon(v ? 'mute' : 'sound'); });
  // guide card
  const g = guideSummary() || hint();
  const gKey = g ? `${g.text}|${g.step || ''}|${g.target || ''}|${g.app || ''}` : '';
  set('guide', gKey, () => {
    el.guide.hidden = !g;
    if (!g) return;
    el.guide.innerHTML = String(html`
      ${g.total ? html`<span class="g-step">${g.waiting ? 'Up next' : `Step ${g.step} of ${g.total}`}</span>` : html`<span class="g-step">Next</span>`}
      <p>${g.text}</p>
      ${g.target ? html`<button type="button" class="g-go" data-go="${g.target}">${raw(icon('locate'))}Show me</button>` : g.app ? html`<button type="button" class="g-go" data-app="${g.app}">${raw(icon('grip'))}Open PlormOS</button>` : ''}`);
  });
  // carry + belt
  const c = G.player.carry;
  const belt = [...Object.entries(G.player.belt.parts), ...Object.entries(G.player.belt.supplies)].filter(([, k]) => k > 0);
  const carryKey = `${c ? c.type + (c.sku || '') + (c.qty || '') : ''}|${belt.map(b => b.join(':')).join(',')}`;
  set('carry', carryKey, () => {
    const parts = [];
    if (c?.type === 'case') parts.push(html`<span class="cp">${raw(icon('box'))}Case: ${P[c.sku].name} ×${c.qty}</span>`);
    if (c?.type === 'mop') parts.push(html`<span class="cp">${raw(icon('drop'))}Mop</span>`);
    for (const [k, n2] of belt) parts.push(html`<span class="cp tool">${raw(icon('wrench'))}${beltName(k)} ×${n2}</span>`);
    el.carry.hidden = !parts.length;
    el.carry.innerHTML = String(html`${parts}`);
  });
  // timed action
  const a = R.action;
  if (a) {
    el.progress.hidden = false;
    el.progress.innerHTML = `<span>${esc(a.label)}</span><i style="--w:${Math.round((a.t / a.dur) * 100)}%"></i>`;
  } else if (!el.progress.hidden) el.progress.hidden = true;
  // break overlay
  const br = G.hr.onBreak;
  set('break', br ? Math.ceil(br.end - G.t) : -1, v => {
    el.brk.hidden = v < 0;
    if (v >= 0) swapHTML(el.brk, String(html`<div class="brk-card"><b>On break</b><p>${v} min left · energy ${Math.round(G.player.energy)}%</p><button type="button" class="btn" data-brk="end">End break early</button></div>`));
  });
}

const BELT = { relay: 'Relay', gasket: 'Gasket', fanmotor: 'Fan motor', filter: 'Air filter', fanbelt: 'Blower belt', fuse: 'Fuse', driver: 'LED driver', descaler: 'Descaler', paper: 'Paper roll', cable: 'Patch cable', reader: 'Card reader' };
const beltName = k => BELT[k] || k;

export function setPrompt(text, key = 'E') {
  set('prompt', text || '', v => {
    el.prompt.hidden = !v;
    if (v) el.prompt.innerHTML = `<kbd>${esc(key)}</kbd><span>${esc(v)}</span>`;
  });
}

export function hudDateLine() { return fmtDate(gameDate(G.day)); }
void LEVELS; void levelIndex;
