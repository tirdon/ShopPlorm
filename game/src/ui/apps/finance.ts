// PlormOS → Finance: bank reconciliation, the payment run, the cash forecast, budget against actual and price
// protection (GDD sections 5.5, 7.4 and 8). Posting needs the back-office PC.
import { G } from '../../core/state.ts';
import { html, raw, fmtTime } from '../../core/util.ts';
import { toast } from '../../core/bus.ts';
import { icon } from '../icons.ts';
import { registerApp, ui, OS } from '../os.ts';
import { reconcile, reconSummary, openLines, ACTION_TEXT, type BankAction } from '../../fin/bank.ts';
import { supplierName } from '../../fin/ap.ts';
import { balance } from '../../fin/ledger.ts';
import { payInvoices, paymentRows, cashForecast, budgetRows, quoteCap, buyCap, capList, exposure, BUFFER, PAY_CUTOFF, type CapQuote } from '../../fin/treasury.ts';
import { COMMODITIES, INSTRUMENTS, IDX, fmtPrice } from '../../markets/instruments.ts';
import { fmt } from '../../fin/money.ts';
import { columnChart, meter, tableView } from '../viz.ts';

const st = {
  pick: new Set<string>(),
  cap: { inst: 'COFFEE', strike: 0.05, days: 3, notional: 0, auto: true },
  quote: null as CapQuote | null,
  quoting: false,
};

/** Why posting is off: on the handheld (go to the PC), or at the PC with no network (the OS banner says so, plus how to fix it). */
const readOnly = () => (ui.canPost() ? ''
  : OS.source === 'pc'
    ? html`<div class="banner bad">${raw(icon('wifi'))}<span>Posting needs the network. Fix the office network in IT service, then post here.</span></div>`
    : html`<div class="banner info">${raw(icon('lock'))}<span>Read-only on the handheld. Post at the back-office PC in the office.</span>${ui.locate('pc')}</div>`);
const KIND: Record<string, string> = { deposit: 'Deposit', settle: 'Card settlement', payment: 'Supplier payment', fee: 'Bank charge', unknown: 'Unknown', card: 'Card purchase', cap: 'Price cap' };

function bankTab() {
  const rs = reconSummary();
  const open = openLines();
  const done = G.bank.lines.filter(l => l.action);
  return html`${readOnly()}
    <div class="card"><h4>Bank reconciliation ${ui.pill(rs.difference === 0 && !open.length ? 'Reconciled' : `${open.length} to do`, rs.difference === 0 && !open.length ? 'ok' : 'warn')}</h4>
      <table class="tbl ledgerpaper statement"><tbody>
        <tr><td>Statement balance</td><td class="num">${fmt(rs.statement)}</td></tr>
        <tr><td>Less: items on the statement not in the ledger yet</td><td class="num">${fmt(-rs.unbooked)}</td></tr>
        <tr><td>Add: payments and receipts in the ledger, not on the statement yet</td><td class="num">${fmt(rs.inTransit)}</td></tr>
        <tr class="sub"><td>Ledger balance (1010 Bank)</td><td class="num">${fmt(rs.ledger)}</td></tr>
        <tr class="tot"><td>Difference</td><td class="num">${fmt(rs.difference)}</td></tr>
      </tbody></table></div>
    <div class="card"><h4>Statement lines to reconcile <small>${open.length}</small></h4>
      ${open.length ? html`<ul class="stmt">${open.map(l => html`<li>
        <div><b>${l.desc}</b><small>${fmtTime(l.t)} · ${KIND[l.kind] ?? l.kind}</small></div><b class="amt ${l.amount < 0 ? 'neg' : ''}">${fmt(l.amount, { sign: true })}</b>
        <div class="row">${(['match', 'post', 'flag'] as BankAction[]).map(a => ui.btn(ACTION_TEXT[a], 'fin:rec', { id: l.id, a }, 'btn sm', !ui.canPost()))}</div></li>`)}</ul>`
        : ui.empty('Nothing waiting. Lines appear as the bank processes them during the day.')}
      <p class="tip"><b>Match</b> what the ledger already has (settlements, our payments, yesterday’s deposit). <b>Post</b> known items the ledger does not have yet (bank charges). <b>Flag</b> anything nobody recognises to suspense.</p></div>
    ${done.length ? html`<div class="card"><h4>Reconciled today</h4><ul class="stmt done">${done.map(l => html`<li>
      <div><b>${l.desc}</b><small>${fmtTime(l.t)} · ${ACTION_TEXT[l.action!]}${l.fixedByOmar ? ' · corrected by Omar' : ''}</small></div><b class="amt ${l.amount < 0 ? 'neg' : ''}">${fmt(l.amount, { sign: true })}</b>
      ${l.ok ? ui.pill('Right', 'ok') : ui.pill('Wrong', 'crit')}</li>`)}</ul></div>` : ''}`;
}

const TAG: Record<string, [string, string]> = { discount: ['Discount ends today', 'warn'], overdue: ['Overdue', 'crit'], due: ['Due soon', 'info'], later: ['Not due yet', 'mute'] };

function payTab() {
  const rows = paymentRows();
  for (const id of [...st.pick]) if (!rows.some(r => r.inv.id === id)) st.pick.delete(id);
  const chosen = rows.filter(r => st.pick.has(r.inv.id));
  const out = chosen.reduce((s, r) => s + r.inv.payable - r.discount, 0);
  const disc = chosen.reduce((s, r) => s + r.discount, 0);
  const bank = balance(G.gl, 1010);
  const after = bank - out;
  const late = G.t > PAY_CUTOFF;
  const paid = G.ap.invoices.filter(i => i.status === 'paid');
  return html`${readOnly()}
    <div class="stats">
      <div><b>${whole(bank)}</b><span>In the bank now</span></div>
      <div class="${after < BUFFER ? 'bad' : ''}"><b>${whole(after)}</b><span>After this run</span></div>
      <div><b>${fmt(disc)}</b><span>Discounts in this run</span></div>
    </div>
    <div class="card"><h4>Payment run ${late ? ui.pill('Bank cutoff passed', 'crit') : ui.pill(`Cutoff ${fmtTime(PAY_CUTOFF)}`, 'info')}</h4>
      ${rows.length ? html`<ul class="payrun">${rows.map(r => html`<li class="${st.pick.has(r.inv.id) ? 'on' : ''}">
        <button class="check" data-act="fin:pick" data-id="${r.inv.id}" role="checkbox" aria-checked="${st.pick.has(r.inv.id)}" aria-label="Pay ${r.inv.ref}">${raw(icon(st.pick.has(r.inv.id) ? 'check' : 'box'))}</button>
        <div><b>${supplierName(r.inv.sup)} · ${r.inv.ref}</b><small>${r.inv.dueIn < 0 ? `${-r.inv.dueIn} days overdue` : r.inv.dueIn === 0 ? 'Due today' : `Due in ${r.inv.dueIn} days`}${r.discount ? ` · take ${fmt(r.discount)} off` : ''}</small>${ui.pill(TAG[r.tag][0], TAG[r.tag][1])}</div>
        <b class="amt">${fmt(r.inv.payable - r.discount)}</b></li>`)}</ul>`
        : ui.empty('No approved invoices to pay.')}
      <div class="row-end"><span class="cost">${chosen.length} selected · ${fmt(out)}${after < BUFFER && chosen.length ? ' · below the $2,000 buffer' : ''}</span>
        ${ui.btn('Release payments', 'fin:pay', {}, 'btn primary', !ui.canPost() || late || !chosen.length, 'bank')}</div>
      <p class="tip">Plorm Distribution takes 2% off when paid within 10 days. Late invoices cost a 1.5% fee, and an invoice more than 5 days late puts us on credit hold.</p></div>
    ${paid.length ? html`<div class="card"><h4>Paid today</h4><ul class="polist">${paid.map(i => html`<li><b>${i.ref}</b>${ui.pill('Paid', 'ok')}<span>${supplierName(i.sup)}</span><small>${fmt(i.payable)} at ${fmtTime(i.paidAt ?? 0)}${i.fraudRoute ? ' · to the new account' : ''}</small></li>`)}</ul></div>` : ''}`;
}

function cashTab() {
  const days = cashForecast(7);
  const w = ui.chartWidth();
  return html`<div class="card"><h4>Cash forecast, next 7 days</h4>
    <p class="small">Projected bank balance at each day’s close: card takings at today’s pace, invoices on their best payment day, payroll on Fridays and rent on the 1st.</p>
    ${raw(columnChart({
      cols: days.map(d => ({ label: d.label, v: d.close, tip: `${d.label}: ${d.notes.join(', ') || 'no movements'}`, note: d.close < BUFFER ? 'Below' : '' })),
      w, label: 'Projected bank balance at the close of each of the next seven days, with the $2,000 buffer', fmt: v => fmtK(v), ref: { v: BUFFER, label: 'Buffer $2,000' },
    }))}
    ${raw(tableView('Cash forecast', ['Day', 'Opening', 'In', 'Out', 'Closing', 'Notes'], days.map(d => [d.label, fmt(d.open), fmt(d.inflow), fmt(-d.outflow), fmt(d.close), d.notes.join(', ')])))}
  </div>`;
}
/** Whole dollars for the big stat tiles (the statements keep the cents). */
const whole = (c: number) => `${c < 0 ? '−' : ''}$${Math.round(Math.abs(c) / 100).toLocaleString('en-US')}`;
const fmtK = (c: number) => (Math.abs(c) >= 100000 ? `$${(c / 100000).toFixed(1)}K` : fmt(c).replace(/\.\d\d$/, ''));

function budgetTab() {
  const rows = budgetRows();
  return html`<div class="card"><h4>Budget against actual, today</h4>
    ${rows.map(r => raw(meter(r.budget ? r.actual / r.budget : 0, r.name, `${fmt(r.actual)} of ${fmt(r.budget)}`)))}
    <p class="tip">Purchasing covers your purchase orders, parts and IT supplies. Going over the purchasing budget costs Finance score; Dana rejects POs that would break it.</p></div>`;
}

function capsTab() {
  const c = st.cap;
  const limit = exposure(c.inst, c.days);
  if (c.auto) c.notional = Math.max(100, Math.floor(limit / 100) * 100);
  const q = st.quote && st.quote.inst === c.inst && st.quote.days === c.days && st.quote.strikePct === c.strike && st.quote.notional === c.notional ? st.quote : null;
  const held = capList();
  const i = IDX[c.inst];
  return html`${readOnly()}
    <div class="card"><h4>Price protection: buy a cap</h4>
      <p class="small">If the index ends the period above the cap, PlormRisk pays the extra cost on the notional. Policy: cover at most the next days’ expected purchases of that product group.</p>
      <div class="form">
        <label>Index</label>
        <div class="seg wrap">${COMMODITIES.map(x => html`<button class="${c.inst === x.id ? 'on' : ''}" data-act="fin:inst" data-v="${x.id}"><b>${x.id}</b><small>${fmtPrice(x, G.mkt.px[IDX[x.id]])} ${x.unit}</small></button>`)}</div>
        <label>Cap level</label>
        <div class="seg">${[0.03, 0.05, 0.1].map(k => html`<button class="${c.strike === k ? 'on' : ''}" data-act="fin:strike" data-v="${k}"><b>+${Math.round(k * 100)}%</b><small>${fmtPrice(INSTRUMENTS[i], G.mkt.px[i] * (1 + k))}</small></button>`)}</div>
        <label>Days</label>
        <div class="seg">${[1, 2, 3, 4, 5].map(k => html`<button class="${c.days === k ? 'on' : ''}" data-act="fin:days" data-v="${k}">${k}</button>`)}</div>
        <label for="cap-n">Notional <small>(policy limit ${fmt(limit)})</small></label>
        <div class="stepper">${ui.btn('−', 'fin:notional', { d: -1000 }, 'btn sm ghost')}<b id="cap-n">${fmt(c.notional)}</b>${ui.btn('+', 'fin:notional', { d: 1000 }, 'btn sm ghost')}</div>
      </div>
      ${q ? html`<dl class="kv quote">
          <dt>Premium</dt><dd><b>${fmt(q.premium)}</b> (fair value ${fmt(q.fair)} plus PlormRisk’s margin)</dd>
          <dt>Chance it pays</dt><dd>${(q.probPay * 100).toFixed(1)}%</dd>
          <dt>Priced from</dt><dd>${q.paths.toLocaleString('en-US')} Monte Carlo paths on ${q.engine}, ${q.ms.toFixed(1)} ms</dd></dl>` : ''}
      <div class="row-end"><span class="cost">${c.notional > limit ? html`${raw(icon('alert'))} Above the policy limit: speculation` : st.quoting ? 'Pricing…' : q ? 'Quote valid while these settings stay' : 'Get a live quote first'}</span>
        ${ui.btn(st.quoting ? 'Pricing…' : 'Get quote', 'fin:quote', {}, 'btn', st.quoting || !ui.online())}
        ${ui.btn('Buy cap', 'fin:buy', {}, 'btn primary', !q || !ui.canPost() || G.mode === 'demo')}</div></div>
    <div class="card"><h4>Caps held</h4>
      ${held.length ? html`<ul class="polist">${held.map(x => html`<li><b>${x.id}</b>${ui.pill(x.settled ? (x.payout ? `Paid ${fmt(x.payout)}` : 'Expired') : `Until day ${x.expiryDay}`, x.settled ? (x.payout ? 'ok' : 'mute') : 'info')}
        <span>${x.inst} capped at ${fmtPrice(INSTRUMENTS[IDX[x.inst]], x.ref * (1 + x.strikePct))} on ${fmt(x.notional)}</span><small>Premium ${fmt(x.premium)}, bought day ${x.boughtDay}</small></li>`)}</ul>`
        : ui.empty('No caps. They make sense before a big purchase when the index is jumpy.')}</div>
    <p class="tip">${INSTRUMENTS[i].name}: ${INSTRUMENTS[i].unit}. The premium is the average payout over thousands of simulated price paths, plus a margin.</p>`;
}

registerApp({
  id: 'fin', name: 'Finance', icon: 'bank', sub: 'bank',
  badge: () => (G.bank ? openLines().length : 0),
  render() {
    if (!G.gl || G.mode === 'demo') return ui.empty('Finance opens with the shift.');
    const sub = OS.sub.fin;
    const body = { bank: bankTab, pay: payTab, cash: cashTab, budget: budgetTab, caps: capsTab }[sub as 'bank']?.() ?? bankTab();
    return html`${ui.head('Finance (Treasury)', 'Bank, payments, cash forecast, budget and price protection')}
      ${ui.subtabs('fin', [['bank', 'Bank', openLines().length], ['pay', 'Payments', paymentRows().filter(r => r.tag === 'discount' || r.tag === 'overdue').length], ['cash', 'Cash forecast'], ['budget', 'Budget'], ['caps', 'Price caps']])}${body}`;
  },
  act(cmd: string, d: DOMStringMap) {
    switch (cmd) {
      case 'rec': {
        const l = G.bank.lines.find(x => x.id === d.id);
        if (!l || !ui.canPost()) return;
        const r = reconcile(l, d.a as BankAction);
        toast(r.msg, r.ok ? 'ok' : 'warn');
        break;
      }
      case 'pick': if (d.id) { if (st.pick.has(d.id)) st.pick.delete(d.id); else st.pick.add(d.id); } break;
      case 'pay': {
        if (!ui.canPost()) return;
        const r = payInvoices([...st.pick]);
        toast(r.msg, r.ok ? 'ok' : 'warn');
        if (r.ok) st.pick.clear();
        break;
      }
      case 'inst': st.cap.inst = d.v ?? 'COFFEE'; st.cap.auto = true; break;
      case 'strike': st.cap.strike = Number(d.v); break;
      case 'days': st.cap.days = Number(d.v); st.cap.auto = true; break;
      case 'notional': st.cap.auto = false; st.cap.notional = Math.max(1000, Math.round((st.cap.notional + Number(d.d)) / 1000) * 1000); break;
      case 'quote': {
        if (st.quoting) return;
        st.quoting = true;
        const c = { ...st.cap };
        quoteCap(c.inst, c.strike, c.days, c.notional)
          .then(q => { st.quote = q; })
          .catch(err => toast(`Quote failed: ${(err as Error).message}`, 'warn'))
          .finally(() => { st.quoting = false; ui.render(true); });
        break;
      }
      case 'buy': {
        if (!st.quote || !ui.canPost()) return;
        const r = buyCap(st.quote);
        toast(r.msg, r.ok ? 'ok' : 'warn');
        st.quote = null;
        break;
      }
    }
    return true;
  },
});
