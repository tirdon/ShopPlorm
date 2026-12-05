// Title screen over the live demo store: start or continue the career, quick shift, how to play.
import { CAREER, levelIndex, resetCareer } from '../core/state.ts';
import { LEVELS } from '../data/catalog.ts';
import { html, raw, money, $ } from '../core/util.ts';
import { icon } from './icons.ts';
import type { IconName } from './icons.ts';
import { sfx } from '../core/bus.ts';
import { confirmBox } from './dom.ts';

/** What the title screen's buttons do. */
export interface TitleHandlers { onStart: (mode: 'career' | 'quick') => void; onHelp: () => void }

let el: HTMLElement | null = null;
let H: TitleHandlers = { onStart: () => {}, onHelp: () => {} };

export function initTitle(handlers: TitleHandlers): void {
  H = handlers;
  el = $('#title');
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-t]');
    if (!b) return;
    sfx('click');
    const t = b.dataset.t;
    if (t === 'career') H.onStart('career');
    if (t === 'quick') H.onStart('quick');
    if (t === 'help') H.onHelp();
    if (t === 'reset') {
      confirmBox({
        title: 'Reset your career?', icon: 'alert', danger: true, ok: 'Reset', cancel: 'Keep it',
        text: 'This wipes your level, XP, certificates, payslips and known-error fixes. You start again from Day 1.',
        onOk: () => { resetCareer(); render(); },
      });
    }
  });
}

const SYS: [IconName, string][] = [['pos', 'POS'], ['box', 'Stock'], ['truck', 'Purchasing'], ['wrench', 'Maintenance'], ['ticket', 'IT service'], ['chat', 'Customers'], ['person', 'HR']];

function render(): void {
  if (!el) return;
  const lv = LEVELS[levelIndex()];
  const fresh = CAREER.day <= 1 && CAREER.xp === 0 && !CAREER.history.length;
  const shifts = CAREER.history.length;
  el.innerHTML = String(html`<div class="title-card">
    <h1 class="logo" aria-label="ShopPlorm"><span class="logo-hole" aria-hidden="true"></span><span>Shop</span><span class="hl">Plorm</span></h1>
    <p class="tagline">Your shift at PlormMart. Ring up the till, stock the shelves, fix the freezers, close the IT tickets. One store, every system.</p>
    <ul class="sys-chips" aria-label="Systems you will run">${SYS.map(([ic, n]) => html`<li>${raw(icon(ic))}${n}</li>`)}</ul>
    <div class="title-actions">
      <button type="button" class="btn primary big" data-t="career">${raw(icon('play'))}<span>${fresh ? 'Start Day 1: onboarding' : `Continue: Day ${CAREER.day}`}</span></button>
      <button type="button" class="btn big" data-t="quick">${raw(icon('ff'))}<span>Quick shift</span></button>
      <button type="button" class="btn ghost" data-t="help">${raw(icon('book'))}<span>How to play</span></button>
    </div>
    ${fresh ? html`<p class="career-line">Day 1 walks you through every system, one at a time. Quick shift drops you into a busy day.</p>`
      : html`<p class="career-line">${lv.title} · ${CAREER.xp} XP · ${shifts} shift${shifts === 1 ? '' : 's'} worked · ${money(CAREER.totalPay || 0)} earned
        <button type="button" class="link" data-t="reset">Reset career</button></p>`}
  </div>`);
}

export function showTitle(): void { if (!el) return; render(); el.hidden = false; }
export function hideTitle(): void { if (el) el.hidden = true; }
