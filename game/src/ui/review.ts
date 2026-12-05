// The end-of-shift review, printed as a thermal receipt with the grade stamped on it.
import { G, CAREER, levelIndex } from '../core/state.ts';
import { STORE, LEVELS } from '../data/catalog.ts';
import { html, raw, money, fmtDate, gameDate, $ } from '../core/util.ts';
import { icon } from './icons.ts';
import { sfx } from '../core/bus.ts';
import { fmt } from '../fin/money.ts';
import type { Review, Grade, applyReview } from '../systems/review.ts';

let el: HTMLElement | null = null;
let H: Record<string, (() => void) | undefined> = {};

const REMARK: Record<Grade, string> = {
  S: 'Outstanding. You ran this place like you own it.',
  A: 'Great shift. The team noticed.',
  B: 'Solid work. A few things slipped; let’s tighten them up.',
  C: 'We need to talk about a few things before tomorrow.',
  D: 'Rough day. Let’s go over the basics together.',
};
const TIP: Record<string, string> = {
  cust: 'Short queues, full shelves and a comfortable store keep shoppers happy.',
  pos: 'Check the PLU card, judge coupons by date and item, and count change carefully.',
  wms: 'Restock empty shelves early, and count every delivery line before you post it.',
  cmms: 'Fix breakdowns fast, lock out before you touch anything, and do PMs before they are due.',
  itsm: 'Triage by impact × urgency, fix within the SLA, report phishing, and raise problems for repeat failures.',
  comp: 'Check IDs, follow the returns policy, clock in by 09:00, take your break, mop spills fast, and never trade on inside information.',
  acct: 'Match every invoice against its PO and receipt, count the drawer carefully, reconcile the bank, and close the day yourself.',
  fin: 'Pay Plorm Distribution within 10 days for the 2% discount, never pay late, keep $2,000 in the bank, and buy when the market is cheap.',
};

/** next: start the next career day; again: another quick shift; title: back to the title screen. */
export function initReview(handlers: { next: () => void; again: () => void; title: () => void }): void {
  H = handlers;
  el = $('#review');
  el.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('[data-rv]');
    if (!b) return;
    sfx('click');
    H[b.dataset.rv ?? '']?.();
  });
}

export function showReview(r: Review, res: ReturnType<typeof applyReview>, levelTitle: string): void {
  if (!el) return;
  const career = G.mode === 'career';
  const weakest = r.cats.slice().sort((a, b) => a.s - b.s)[0];
  const met = r.objs.filter(o => o.done).length;
  // the XP bar: progress from this level to the next, after today's XP
  const nx = LEVELS[(career ? levelIndex() : 0) + 1];
  const xpNow = CAREER.xp;
  el.innerHTML = String(html`<div class="rv-wrap">
    <article class="receipt" aria-labelledby="rv-title">
      <header class="rc-head">
        <b class="rc-store" id="rv-title">${STORE}</b>
        <span>Store #0042 · Shift review</span>
        <span>${fmtDate(gameDate(G.day))}</span>
        <span>${career ? `Day ${G.day}` : 'Quick shift'} · ${levelTitle}</span>
      </header>
      <div class="rc-stamp"><div class="stamp grade-${r.grade}" role="img" aria-label="Grade ${r.grade}, ${Math.round(r.total)} out of 100"><b>${r.grade}</b><small>${Math.round(r.total)}/100</small></div></div>
      <h2 id="rv-perf">Performance</h2>
      <ul class="rc-cats" aria-labelledby="rv-perf">${r.cats.map(c => html`<li><span>${c.name}</span><i class="rc-bar" aria-hidden="true"><i style="--w:${Math.round(c.s)}%"></i></i><b>${Math.round(c.s)}</b></li>`)}</ul>
      <figure class="rc-remark"><blockquote>“${REMARK[r.grade]}”</blockquote><figcaption>Dana, store manager</figcaption></figure>
      <div class="rc-tip">${raw(icon('alert'))}<b>Work on: ${weakest.name}</b><span>${TIP[weakest.key]}</span></div>
      <h3 class="rc-h">Objectives <small>${met} of ${r.objs.length}</small></h3>
      <ul class="rc-obj">${r.objs.map(o => html`<li class="${o.done ? 'ok' : ''}">${raw(icon(o.done ? 'check' : 'x'))}<span>${o.text}</span><b>${o.label}</b></li>`)}</ul>
      <details class="rc-log"><summary>Shift log · ${r.lines.length} lines${raw(icon('down'))}</summary>
        <dl class="rc-lines">${r.lines.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl></details>
      ${r.books ? html`<h3>Store P&amp;L today</h3>
      <dl class="rc-lines rc-pnl">
        <dt>Net sales</dt><dd>${fmt(r.books.pnl.netSales)}</dd>
        <dt>Cost of goods and shrink</dt><dd>${fmt(-r.books.pnl.cogs)}</dd>
        <dt>Gross margin (${Math.round(r.books.pnl.grossMargin * 100)}%)</dt><dd>${fmt(r.books.pnl.gross)}</dd>
        <dt>Operating costs</dt><dd>${fmt(-r.books.pnl.opex)}</dd>
        <dt>Discounts, caps and fees</dt><dd>${fmt(r.books.pnl.other, { sign: true })}</dd>
        <dt class="tot">Net result</dt><dd class="tot">${fmt(r.books.pnl.net)}</dd>
      </dl>` : ''}
      <h3>Pay slip</h3>
      <dl class="rc-lines">
        <dt>${r.hours.toFixed(2)} h × ${money(r.wage)}</dt><dd>${money(r.base)}</dd>
        <dt>Performance bonus</dt><dd>${money(r.bonus)}</dd>
        <dt>Gross pay</dt><dd>${money(r.pay)}</dd>
        <dt>Withholding (15%)</dt><dd>${fmt(-r.slip.withholding)}</dd>
        ${r.slip.espp ? html`<dt>ESPP: ${r.slip.esppShares.toFixed(3)} PLRM at $${r.slip.esppPrice.toFixed(2)}</dt><dd>${fmt(-r.slip.espp)}</dd>` : ''}
        <dt class="tot">${career ? 'Net pay to your wallet' : 'Net pay'}</dt><dd class="tot">${fmt(r.slip.net)}</dd>
        ${career && r.worth != null ? html`<dt>Your net worth</dt><dd>${fmt(r.worth)}</dd>` : ''}
      </dl>
      ${career ? html`<div class="rc-xp">
          <div class="xp-top"><b>+${r.xp} XP</b><span>${nx ? `${xpNow.toLocaleString('en-US')} / ${nx.xp.toLocaleString('en-US')}` : `${xpNow.toLocaleString('en-US')} XP`}</span></div>
          ${nx ? html`<span class="xp-bar" role="progressbar" aria-label="Progress to ${nx.title}" aria-valuemin="0" aria-valuemax="${nx.xp}" aria-valuenow="${Math.min(nx.xp, xpNow)}"><i style="--w:${Math.round((Math.min(nx.xp, xpNow) / nx.xp) * 100)}%"></i></span>` : ''}
          <span>${res.levelUp && res.level ? html`<b>Promoted to ${res.level.title}!</b> ${res.level.perkText}` : nx ? html`${(nx.xp - xpNow).toLocaleString('en-US')} XP to <b>${nx.title}</b>: ${nx.perkText}` : 'Top of the ladder. The store is yours.'}</span>
        </div>`
        : html`<p class="rc-xp quick">Quick shifts do not count towards your career.</p>`}
      <p class="rc-foot">Thank you for working at ${STORE}!</p>
      <div class="rc-barcode" aria-hidden="true"></div>
    </article>
    <div class="rv-actions">
      ${career ? html`<button type="button" class="btn primary big" data-rv="next">${raw(icon('play'))}<span>Start Day ${CAREER.day}</span></button>`
        : html`<button type="button" class="btn primary big" data-rv="again">${raw(icon('ff'))}<span>Another quick shift</span></button>`}
      <button type="button" class="btn ghost big" data-rv="title">${raw(icon('home'))}<span>Back to title</span></button>
    </div></div>`);
  el.hidden = false;
  el.scrollTop = 0;
  setTimeout(() => sfx('stamp'), 550);
  el.querySelector<HTMLElement>('[data-rv]')?.focus({ preventScroll: true });
}
export function hideReview(): void { if (el) { el.hidden = true; el.innerHTML = ''; } }
