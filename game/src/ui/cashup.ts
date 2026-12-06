// Lane 1 cash-up after closing (GDD section 6.6): count each pile in the drawer blind, post the count (the float
// stays, the rest goes in the deposit bag, any difference is cash over or short), then take the bag to the safe.
import { G, CFG } from '../core/state.ts';
import { html, raw } from '../core/util.ts';
import { emit, sfx } from '../core/bus.ts';
import { icon } from './icons.ts';
import { openModal, closeModal, refreshModal } from './dom.ts';
import { btn, note } from './kit.ts';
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
    <dl class="kv cu-result">
      <dt>You counted</dt><dd>${fmt(cu.counted)}</dd>
      <dt>The register expected</dt><dd>${fmt(cu.expected)}</dd>
      <dt>Difference</dt><dd class="${cu.overShort ? 'bad' : ''}">${cu.overShort === 0 ? 'Balanced' : `${cu.overShort > 0 ? 'Short' : 'Over'} ${fmt(Math.abs(cu.overShort))}`}</dd>
      <dt>Float left in the drawer</dt><dd>${fmt(FLOAT)}</dd>
      <dt>Deposit bag</dt><dd><b>${fmt(cu.deposit)}</b></dd>
    </dl>
    ${miscount ? note(`Your count is ${fmt(Math.abs(miscount))} ${miscount > 0 ? 'more' : 'less'} than the drawer really holds, so the books now show a difference that is not real. Count each pile carefully next time.`, 'warn')
      : cu.overShort ? note(`The count is right, so the difference is real: change given wrongly or a cash refund. It is posted to 6400 Cash over/short.`, 'info')
        : note('Counted right and the drawer balances.', 'ok')}
    ${G.fin.bagInSafe ? note('The deposit bag is in the safe.', 'ok')
      : html`<div class="row-end"><span class="cost">Next: lock the deposit bag in the office safe</span>${btn('Take me to the safe', 'safe', {}, 'btn primary')}</div>`}`;
}

function render(st: St) {
  if (G.fin.cashup) return result(G.fin.cashup);
  if (G.t < CFG.CLOSE) return html`<div class="done-panel">${raw(icon('clock', 'big'))}<h3>Not yet</h3><p>The cash-up happens after the store closes at 17:00.</p></div>`;
  if (!storeEmpty()) return html`<div class="done-panel">${raw(icon('person', 'big'))}<h3>Shoppers are still inside</h3><p>Count the drawer when the last shopper has left: a sale after the count would put it out. If a register is down, fix it; at 17:20 Dana walks out anyone still inside.</p></div>`;
  st.piles = drawerContents();
  const ds = shown(st);
  const all = ds.every(d => countOf(st, d) != null);
  const tot = total(st);
  return html`
    <p class="lead">Count each pile and type how many pieces it holds. The register’s figure appears after you post, so it cannot sway your count.</p>
    <div class="cu-rows">${ds.map(d => {
      const n = st.piles[String(d)];
      const c = countOf(st, d);
      return html`<div class="cu-row">
        <b class="cu-d">${NAME(d)}</b>${pile(d, n)}
        <label class="cu-in"><span class="sr-only">Pieces of ${NAME(d)}</span><input type="number" inputmode="numeric" min="0" max="999" step="1" data-d="${d}" value="${st.counts[String(d)] ?? ''}" placeholder="0"></label>
        <span class="cu-v num">${c == null ? '—' : fmt(c * cents(d))}</span></div>`;
    })}</div>
    <div class="row-end"><span class="cost">Counted <b id="cu-total">${fmt(tot)}</b>${all && tot < FLOAT ? ' · less than the $150 float: count again' : all ? '' : ' · count every pile'}</span>
      ${btn('Post the count', 'post', {}, 'btn primary', !all || tot < FLOAT)}</div>
    <p class="tip">The $150 float stays in the drawer for tomorrow; everything above it goes in the deposit bag.</p>`;
}

function onAction(st: St, a: string) {
  if (a === 'safe') { closeModal(); emit('goto', 'safe'); return; }
  if (a === 'post' && !G.fin.cashup) {
    if (G.lanes[1].open) setLane1Open(false);
    const cu = postCashUp(total(st));
    sfx(cu.overShort === 0 && cu.counted === cu.actual ? 'chime' : 'error');
  }
}

function onInput(st: St, e: Event) {
  const t = e.target as HTMLInputElement;
  if (!t?.dataset?.d) return;
  st.counts[t.dataset.d] = t.value;
  const out = document.getElementById('cu-total');
  if (out) out.textContent = fmt(total(st));
  if (e.type === 'change') refreshModal(true);
}

/** Opens the cash-up at Lane 1 (after closing). */
export function openCashUp() {
  if (!G.fin || G.mode === 'demo') return;
  const st: St = { piles: drawerContents(), counts: {} };
  openModal({
    id: 'cashup', title: 'Lane 1 cash-up', icon: 'receipt', cls: 'modal-md',
    sub: 'A blind count of the drawer, then the deposit bag goes to the safe.',
    render: () => render(st),
    onAction: (a: string) => onAction(st, a),
    onInput: (e: Event) => onInput(st, e),
  });
}

/** True when Lane 1 should offer the cash-up rather than the register. */
export const cashupDue = () => !!G.fin && !G.fin.cashup && G.mode !== 'demo' && G.t >= CFG.CLOSE;
