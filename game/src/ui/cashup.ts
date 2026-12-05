// Lane 1 cash-up after closing (GDD section 6.6): count each pile in the drawer blind, post the count (the float
// stays, the rest goes in the deposit bag, any difference is cash over or short), then take the bag to the safe.
import { G, CFG } from '../core/state.ts';
import { html, raw, fmtTime } from '../core/util.ts';
import { emit, sfx } from '../core/bus.ts';
import { icon } from './icons.ts';
import { openModal, closeModal, refreshModal } from './dom.ts';
import { note } from './kit.ts';
import { setLane1Open } from '../systems/pos.ts';
import { postCashUp, drawerContents, storeEmpty, FLOAT, type CashUp } from '../fin/close.ts';
import { fmt } from '../fin/money.ts';

const DENOMS = [20, 10, 5, 1, 0.25, 0.1, 0.05, 0.01];
const NAME = (d: number) => (d >= 1 ? `$${d} notes` : `${Math.round(d * 100)}¢ coins`);
const cents = (d: number) => Math.round(d * 100);

interface St { piles: Record<string, number>; counts: Record<string, string> }

const shown = (st: St) => DENOMS.filter(d => (st.piles[String(d)] ?? 0) > 0);
const countOf = (st: St, d: number) => {
  const v = st.counts[String(d)];
  return v == null || v === '' ? null : Math.max(0, Math.floor(Number(v) || 0));
};
const total = (st: St) => shown(st).reduce((s, d) => s + (countOf(st, d) ?? 0) * cents(d), 0);

/** Bundles of ten and loose pieces, so a pile can be counted at a glance. */
function pile(d: number, n: number) {
  const k = d >= 1 ? 'note' : 'coin';
  const tens = Math.floor(n / 10), loose = n % 10;
  let s = '';
  for (let i = 0; i < tens; i++) s += `<i class="stk ${k}"><b>10</b></i>`;
  for (let i = 0; i < loose; i++) s += `<i class="pc ${k}"></i>`;
  return raw(`<span class="pile" role="img" aria-label="${tens} bundle${tens === 1 ? '' : 's'} of ten and ${loose} loose">${s}</span>`);
}

function result(cu: CashUp) {
  const miscount = cu.counted - cu.actual;
  return html`
    <div class="cu-done">
      <div class="cu-sum">
        ${note(`Count posted at ${fmtTime(cu.at)}.`, 'ok')}
        <dl class="kv cu-result">
          <dt>You counted</dt><dd>${fmt(cu.counted)}</dd>
          <dt>The register expected</dt><dd>${fmt(cu.expected)}</dd>
          <dt>Difference</dt><dd class="${cu.overShort ? 'bad' : ''}">${cu.overShort === 0 ? 'Balanced' : `${cu.overShort > 0 ? 'Short' : 'Over'} ${fmt(Math.abs(cu.overShort))}`}</dd>
          <dt>Float left in the drawer</dt><dd>${fmt(FLOAT)}</dd>
          <dt>Deposit bag</dt><dd><b>${fmt(cu.deposit)}</b></dd>
        </dl>
        ${miscount ? note(`Your count is ${fmt(Math.abs(miscount))} ${miscount > 0 ? 'more' : 'less'} than the drawer really holds, so the books now show a difference that is not real. Count each pile carefully next time.`, 'warn')
          : cu.overShort ? note('Your count is right, so the difference is real: change given wrongly, or a cash refund. It is posted to 6400 Cash over/short.', 'info')
            : note('Counted right, and the drawer balances.', 'ok')}
      </div>
      ${G.fin.bagInSafe ? html`<div class="cu-next done"><span class="g-step">DONE</span><b>The deposit bag is in the safe.</b><span>Close the day at the back-office PC (Ledger → Close), then clock out.</span></div>`
        : html`<div class="cu-next"><span class="g-step">NEXT</span><b>Lock the deposit bag in the office safe</b><span>The guide card and an arrow point the way. Then close the day at the PC and clock out.</span>
          <button type="button" class="btn primary" data-act="safe" data-autofocus>${raw(icon('locate'))}<span>Take me to the safe</span></button></div>`}
    </div>`;
}

function render(st: St) {
  if (G.fin.cashup) return result(G.fin.cashup);
  if (G.t < CFG.CLOSE) return html`<div class="done-panel">${raw(icon('clock', 'big'))}<h3>Not yet</h3><p>The cash-up happens after the store closes at 17:00.</p></div>`;
  if (!storeEmpty()) return html`<div class="done-panel">${raw(icon('person', 'big'))}<h3>Shoppers are still inside</h3><p>Count the drawer when the last shopper has left: a sale after the count would put it out. If a register is down, fix it; at 17:20 Dana walks out anyone still inside.</p></div>`;
  st.piles = drawerContents();
  const ds = shown(st);
  const done = ds.filter(d => countOf(st, d) != null).length;
  const all = done === ds.length;
  const tot = total(st);
  const low = all && tot < FLOAT;
  const why = !all ? `Count every pile to post: ${ds.length - done} left` : low ? 'Less than the $150 float: count again' : 'Ready to post';
  return html`
    <p class="lead">Count each pile and enter how many pieces it holds. The register’s figure stays hidden until you post, so it cannot sway your count.</p>
    <div class="cu-rows">
      <div class="cu-row cu-th" aria-hidden="true"><span>Cash</span><span>In the drawer</span><span>Pieces</span><span class="num">Value</span></div>
      ${ds.map(d => {
        const n = st.piles[String(d)];
        const c = countOf(st, d);
        const k = String(d);
        return html`<div class="cu-row ${c != null ? 'counted' : ''}">
        <b class="cu-d" id="cu-l-${k.replace('.', '-')}">${NAME(d)}</b>${pile(d, n)}
        <div class="stepper" role="group" aria-labelledby="cu-l-${k.replace('.', '-')}">
          <button type="button" class="btn" data-act="dec" data-d="${k}" aria-label="One fewer" ${!c ? 'disabled' : ''}>−</button>
          <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" autocomplete="off" data-d="${k}" value="${st.counts[k] ?? ''}" placeholder="?" aria-label="Pieces of ${NAME(d)}">
          <button type="button" class="btn" data-act="inc" data-d="${k}" aria-label="One more">+</button>
        </div>
        <span class="cu-v num">${c == null ? '—' : fmt(c * cents(d))}</span></div>`;
      })}
    </div>
    <div class="cu-foot">
      <div class="cu-prog"><span class="segs" aria-hidden="true">${ds.map(d => html`<i class="${countOf(st, d) != null ? 'on' : ''}"></i>`)}</span><b>${done} of ${ds.length} piles counted</b>
        <small>The $150 float stays; the rest goes in the deposit bag.</small></div>
      <div class="cu-tot"><span>Counted</span><b id="cu-total">${fmt(tot)}</b></div>
      <div class="cu-post"><button type="button" class="btn primary" data-act="post" aria-describedby="cu-why" aria-disabled="${!all || low ? 'true' : 'false'}"><span>Post the count</span></button><span id="cu-why" class="${all && !low ? 'ok' : ''}">${why}</span></div>
    </div>`;
}

function onAction(st: St, a: string, d: DOMStringMap) {
  if (a === 'safe') { closeModal(); emit('goto', 'safe'); return; }
  if ((a === 'inc' || a === 'dec') && d.d) {
    const now = countOf(st, Number(d.d)) ?? 0;
    st.counts[d.d] = String(Math.max(0, Math.min(999, now + (a === 'inc' ? 1 : -1))));
    return;
  }
  if (a === 'post' && !G.fin.cashup) {
    const ds = shown(st);
    if (!ds.every(x => countOf(st, x) != null) || total(st) < FLOAT) return;
    if (G.lanes[1].open) setLane1Open(false);
    const cu = postCashUp(total(st));
    sfx(cu.overShort === 0 && cu.counted === cu.actual ? 'chime' : 'error');
    // the count's button is gone: put keyboard focus on the next step
    setTimeout(() => (document.querySelector('.modal [data-act="safe"]') as HTMLElement | null)?.focus({ preventScroll: true }), 0);
  }
}

function onInput(st: St, e: Event) {
  const t = e.target as HTMLInputElement;
  if (!t?.dataset?.d) return;
  const clean = t.value.replace(/[^0-9]/g, '').slice(0, 3);
  if (clean !== t.value) t.value = clean;
  st.counts[t.dataset.d] = clean;
  refreshModal(true);
}

/** Opens the cash-up at Lane 1 (after closing). */
export function openCashUp() {
  if (!G.fin || G.mode === 'demo') return;
  const st: St = { piles: drawerContents(), counts: {} };
  openModal({
    id: 'cashup', title: 'Lane 1 cash-up', icon: 'receipt', cls: 'modal-md',
    sub: 'A blind count of the drawer, then the deposit bag goes to the safe.',
    render: () => render(st),
    onAction: (a: string, d: DOMStringMap) => onAction(st, a, d),
    onInput: (e: Event) => onInput(st, e),
  });
}

/** True when Lane 1 should offer the cash-up rather than the register. */
export const cashupDue = () => !!G.fin && !G.fin.cashup && G.mode !== 'demo' && G.t >= CFG.CLOSE;
