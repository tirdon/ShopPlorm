// Heads-up display: shift tag (clock), guide card, KPI chips, toasts, interaction prompt, carry + progress.
import { G, R, CFG, level, levelIndex } from '../core/state.ts';
import { P, LEVELS } from '../data/catalog.ts';
import { on, emit } from '../core/bus.ts';
import type { Toast, ToastKind } from '../core/bus.ts';
import { html, raw, fmtTime, money, fmtDate, gameDate, esc, $ } from '../core/util.ts';
import type { Safe } from '../core/util.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';
import { swapHTML } from './dom.ts';
import { unread } from '../systems/mail.ts';
import { csat } from '../systems/shopper.ts';
import { guideSummary, hint } from '../systems/guide.ts';
import type { GuideCard } from '../systems/guide.ts';
import { isMuted } from '../core/audio.ts';
import { plx } from '../markets/market.ts';

/** The HUD's live parts, found once by initHUD. */
interface HudEls {
  time: HTMLElement; day: HTMLElement; status: HTMLElement; guide: HTMLElement; chips: HTMLElement;
  badge: HTMLElement; mute: HTMLElement; toasts: HTMLElement; prompt: HTMLElement; carry: HTMLElement;
  progress: HTMLElement; speed: HTMLElement; brk: HTMLElement; os: HTMLElement; tipsOn: HTMLElement;
}
/** The guide card shows a step of today's guide, or a hint (which has no step count). */
type Tip = Partial<GuideCard> & { text: string };

const last: Record<string, unknown> = {};
let HUD: HudEls | null = null;

export function initHUD(): void {
  const hud = $('#hud');
  hud.innerHTML = String(html`
    <div class="hud-left">
      <div class="clocktag" id="clocktag">
        <span class="tag-hole" aria-hidden="true"></span>
        <b class="ct-time" id="ct-time">08:50</b>
        <span class="ct-lines"><span class="ct-day" id="ct-day"></span><span class="ct-status" id="ct-status"></span></span>
        <div class="ct-speed" role="group" aria-label="Game speed">
          <button type="button" data-speed="0" aria-label="Pause" aria-pressed="false">${raw(icon('pause'))}</button>
          <button type="button" data-speed="1" aria-label="Normal speed" aria-pressed="false">${raw(icon('play'))}</button>
          <button type="button" data-speed="2" aria-label="Double speed" aria-pressed="false"><span class="x2">2×</span></button>
        </div>
      </div>
      <section class="guide" id="guide" aria-label="Guide" hidden></section>
      <button type="button" class="tips-on" id="tips-on" hidden>${raw(icon('info'))}Show tips</button>
    </div>
    <div class="hud-right">
      <div class="chips" id="chips"></div>
      <div class="hud-btns">
        <button type="button" class="hbtn os-btn" id="btn-os" aria-label="Open PlormOS">${raw(icon('grip'))}<span>PlormOS</span><kbd>Tab</kbd><i class="badge" id="os-badge" aria-hidden="true" hidden></i></button>
        <button type="button" class="hbtn" id="btn-mute" aria-label="Sound on" aria-pressed="false">${raw(icon('sound'))}</button>
        <button type="button" class="hbtn" id="btn-menu" aria-label="Pause menu">${raw(icon('pause'))}</button>
      </div>
    </div>`);
  const el: HudEls = {
    time: $('#ct-time'), day: $('#ct-day'), status: $('#ct-status'), guide: $('#guide'), chips: $('#chips'),
    badge: $('#os-badge'), mute: $('#btn-mute'), toasts: $('#toasts'), prompt: $('#prompt'), carry: $('#carry'),
    progress: $('#progress'), speed: hud.querySelector<HTMLElement>('.ct-speed')!, brk: $('#break'), os: $('#btn-os'), tipsOn: $('#tips-on'),
  };
  HUD = el;
  el.tipsOn.addEventListener('click', () => setTips(true));
  el.speed.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-speed]');
    if (b) emit('speed', Number(b.dataset.speed));
  });
  $('#btn-os').addEventListener('click', () => emit('os:toggle'));
  $('#btn-menu').addEventListener('click', () => emit('menu'));
  el.mute.addEventListener('click', () => emit('mute'));
  el.guide.addEventListener('click', e => {
    if ((e.target as Element).closest('[data-hide]')) { setTips(false); return; }
    const b = (e.target as Element).closest<HTMLElement>('[data-go], [data-app]');
    if (!b) return;
    if (b.dataset.app) emit('os:open', { app: b.dataset.app });
    else emit('goto', b.dataset.go ?? '');
  });
  el.toasts.addEventListener('click', e => {
    const t = (e.target as Element).closest<HTMLElement>('.toast');
    if (!t) return;
    if (t.dataset.mail) emit('os:open', { app: 'mail', sel: t.dataset.mail });
    else if (t.dataset.pin) emit('goto', t.dataset.pin);
    t.remove();
  });
  on('toast', addToast);
}

const ICON: Record<ToastKind, IconName> = { ok: 'check', crit: 'alert', warn: 'alert', info: 'dot', mail: 'mail', news: 'trend' };
function addToast({ text, kind = 'info', pin, mail }: Toast): void {
  if (G.alerts) { G.alerts.unshift({ t: G.t, text, kind, pin }); if (G.alerts.length > 60) G.alerts.pop(); }
  const el = HUD;
  if (G.mode === 'demo' || !el) return;
  const t = document.createElement('button');
  t.type = 'button';
  t.className = `toast toast-${kind}`;
  if (pin) t.dataset.pin = pin;
  if (mail) t.dataset.mail = mail;
  t.innerHTML = `${icon(ICON[kind] || 'dot')}<span>${esc(text)}</span>${pin || mail ? `<em>${mail ? 'Read' : 'Show me'}</em>` : ''}`;
  el.toasts.append(t);
  while (el.toasts.children.length > 3) el.toasts.firstChild?.remove();
  setTimeout(() => t.classList.add('out'), kind === 'crit' ? 9000 : 6000);
  setTimeout(() => t.remove(), kind === 'crit' ? 9600 : 6600);
}
export function clearToasts(): void { if (HUD) HUD.toasts.innerHTML = ''; }

/** Run fn when val changed since the last time for key: the HUD only touches the DOM for what changed. */
function set<T>(key: string, val: T, fn: (v: T) => void): void { if (last[key] !== val) { last[key] = val; fn(val); } }

const TIPS_KEY = 'plorm.tips';
let tipsOn = (() => { try { return localStorage.getItem(TIPS_KEY) !== 'off'; } catch { return true; } })();
function setTips(on: boolean): void {
  tipsOn = on;
  try { localStorage.setItem(TIPS_KEY, on ? 'on' : 'off'); } catch { /* private mode: keep it for this visit */ }
  last.guide = null;
  updateHUD();
  if (HUD) (on ? HUD.guide.querySelector('button') : HUD.tipsOn)?.focus({ preventScroll: true });
}

export function updateHUD(): void {
  const el = HUD;
  if (!G.kpi || !el) return;
  set('time', fmtTime(G.t), v => { el.time.textContent = v; });
  const lv = level();
  set('day', `${G.mode === 'quick' ? 'Quick shift' : `Day ${G.day}`} · ${lv.title}`, v => { el.day.textContent = v; });
  const slow = document.body.classList.contains('slowmo');
  const st = G.paused ? 'Paused' : slow ? '¼ speed while reading' : G.hr.onBreak ? 'On break' : G.hr.clockOut != null ? 'Clocked out' : G.hr.clockIn != null ? (G.t >= CFG.CLOSE ? 'Store closed' : 'On shift') : G.t < CFG.OPEN ? 'Not clocked in' : 'Late! Clock in';
  set('status', st, v => {
    const k = v.startsWith('Late') ? 'bad' : v === 'On shift' ? 'good' : v === 'Paused' || v.startsWith('¼') ? 'slow' : '';
    el.status.className = `ct-status ${k}`;
    el.status.innerHTML = `${k === 'bad' ? icon('alert') : k === 'good' ? icon('check') : ''}<span>${esc(v)}</span>`;
  });
  const sp = G.paused ? 0 : G.speed;
  set('speed', sp, v => { for (const b of el.speed.children as HTMLCollectionOf<HTMLElement>) { const on = Number(b.dataset.speed) === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); } });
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
      <div class="chip sales"><span>Sales</span><b>${sales}</b></div>
      <div class="chip csat ${cs < 60 ? 'bad' : cs >= 80 ? 'good' : ''}"><span>CSAT</span><b>${cs < 60 ? raw(icon('alert')) : ''}${cs}</b></div>
      <div class="chip energy ${en < 25 ? 'bad' : ''}"><span>Energy</span><b>${en < 25 ? raw(icon('alert')) : ''}${en}%</b><i aria-hidden="true"><i style="--w:${en}%"></i></i></div>
      ${showPlx ? html`<div class="chip plx"><span>PLX-8 · open</span><b>${idx.toFixed(1)} <small class="${dIdx >= 0 ? 'up' : 'down'}">${dIdx >= 0 ? '▲ +' : '▼ −'}${Math.abs(dIdx * 100).toFixed(1)}%</small></b></div>` : ''}`);
  });
  const n = unread();
  set('badge', n, v => { el.badge.hidden = !v; el.badge.textContent = String(v); el.os.setAttribute('aria-label', v ? `Open PlormOS, ${v} unread` : 'Open PlormOS'); });
  set('mute', isMuted(), v => { el.mute.innerHTML = icon(v ? 'mute' : 'sound'); el.mute.setAttribute('aria-label', v ? 'Sound off' : 'Sound on'); el.mute.setAttribute('aria-pressed', String(v)); });
  // guide card
  const g: Tip | null = guideSummary() || hint();
  const gKey = g ? `${tipsOn}|${g.text}|${g.step || ''}|${g.target || ''}|${g.app || ''}` : '';
  set('guide', gKey, () => {
    el.guide.hidden = !g || !tipsOn;
    el.tipsOn.hidden = !g || tipsOn;
    if (!g || !tipsOn) return;
    const step = g.step ?? 0;
    const done = g.total ? Math.round(((g.waiting ? step : step - 1) / g.total) * 100) : 0;
    el.guide.innerHTML = String(html`
      <div class="g-top"><span class="g-step">${g.waiting ? 'UP NEXT' : 'NEXT'}</span>${g.total ? html`<span class="g-count">${g.waiting ? `${g.step} of ${g.total} done` : `Step ${g.step} of ${g.total}`}</span><span class="g-bar" aria-hidden="true"><i style="--w:${done}%"></i></span>` : ''}</div>
      <p>${g.text}</p>
      <div class="g-acts">${g.target ? html`<button type="button" class="g-go" data-go="${g.target}" aria-label="Show me the way">${raw(icon('locate'))}<span>Show me</span></button>` : g.app ? html`<button type="button" class="g-go" data-app="${g.app}" aria-label="Open PlormOS">${raw(icon('grip'))}<span>Open PlormOS</span></button>` : ''}
        <button type="button" class="g-hide" data-hide>Hide tips</button></div>`);
  });
  // carry + belt
  const c = G.player.carry;
  const belt = [...Object.entries(G.player.belt.parts), ...Object.entries(G.player.belt.supplies)].filter(([, k]) => k > 0);
  const carryKey = `${c ? c.type + (c.type === 'case' ? c.sku + (c.qty || '') : '') : ''}|${belt.map(b => b.join(':')).join(',')}`;
  set('carry', carryKey, () => {
    const parts: Safe[] = [];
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

const BELT: Record<string, string> = { relay: 'Relay', gasket: 'Gasket', fanmotor: 'Fan motor', filter: 'Air filter', fanbelt: 'Blower belt', fuse: 'Fuse', driver: 'LED driver', descaler: 'Descaler', paper: 'Paper roll', cable: 'Patch cable', reader: 'Card reader' };
const beltName = (k: string): string => BELT[k] || k;

export function setPrompt(text: string | null | undefined, key = 'E'): void {
  const el = HUD;
  if (!el) return;
  set('prompt', text || '', v => {
    el.prompt.hidden = !v;
    if (v) el.prompt.innerHTML = `<kbd>${esc(key)}</kbd><span>${esc(v)}</span>`;
  });
}

export function hudDateLine(): string { return fmtDate(gameDate(G.day)); }
void LEVELS; void levelIndex;
