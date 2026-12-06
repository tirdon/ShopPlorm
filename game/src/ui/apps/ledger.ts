// PlormOS → Ledger: the AP inbox with the three-way match, the journal, trial balance, P&L, balance sheet and the
// day close (GDD sections 5.3 to 5.7). Posting needs the back-office PC; the handheld is read-only.
import { G, CFG } from '../../core/state.ts';
import { P } from '../../data/catalog.ts';
import { html, raw, fmtTime } from '../../core/util.ts';
import { toast } from '../../core/bus.ts';
import { icon } from '../icons.ts';
import { registerApp, ui, OS } from '../os.ts';
import { inbox, decide, ACTION_LABEL, supplierName, type ApAction, type Invoice } from '../../fin/ap.ts';
import { SUPPLIERS } from '../../fin/purchase.ts';
import { trialBalance, profitAndLoss, balanceSheet, balance, type Source } from '../../fin/ledger.ts';
import { ACCOUNTS, ACCT } from '../../fin/coa.ts';
import { closeChecklist, closeDay, storeEmpty } from '../../fin/close.ts';
import { workedHours, wage } from '../../systems/hr.ts';
import { fmt, fmtAcct } from '../../fin/money.ts';
import { hbars, tableView } from '../viz.ts';

const st: { sel: string | null; src: Source | 'all' } = { sel: null, src: 'all' };
const ACTIONS: [ApAction, string][] = [
  ['approve', 'Everything agrees, or the difference is allowed'],
  ['fixgrn', 'The receipt counted more than arrived: correct it'],
  ['shortpay', 'Billed for more than arrived: pay what came'],
  ['dispute', 'Contract price exceeded: ask for a credit'],
  ['reject', 'Already processed: reject the duplicate'],
  ['fraud', 'Bank details changed by mail: report it'],
];
const STATUS: Record<Invoice['status'], [string, string]> = {
  inbox: ['To check', 'warn'], approved: ['Approved', 'info'], held: ['Held', 'mute'], rejected: ['Rejected', 'mute'], paid: ['Paid', 'ok'],
};

/** Why posting is off: on the handheld (go to the PC), or at the PC with no network (the OS banner says so, plus how to fix it). */
const readOnly = () => (ui.canPost() ? ''
  : OS.source === 'pc'
    ? html`<div class="banner bad">${raw(icon('wifi'))}<span>Posting needs the network. Fix the office network in IT service, then post here.</span></div>`
    : html`<div class="banner info">${raw(icon('lock'))}<span>Read-only on the handheld. Post at the back-office PC in the office.</span>${ui.locate('pc')}</div>`);

// ------------------------------------------------------------------ AP inbox and the three-way match
function apTab() {
  const sel = G.ap.invoices.find(i => i.id === st.sel);
  if (sel) return invoiceDetail(sel);
  const list = inbox();
  const rest = G.ap.invoices.filter(i => i.status !== 'inbox');
  const ageing = [
    ['Not due yet', rest.filter(i => i.status === 'approved' && i.dueIn > 2)],
    ['Due within 2 days', rest.filter(i => i.status === 'approved' && i.dueIn >= 0 && i.dueIn <= 2)],
    ['Overdue', rest.filter(i => i.status === 'approved' && i.dueIn < 0)],
  ] as const;
  const accrued = balance(G.gl, 2000) - rest.filter(i => i.status === 'approved').reduce((s, i) => s + i.payable, 0);
  return html`
    <div class="card"><h4>AP inbox <small>${list.length}</small></h4>
      ${list.length ? html`<ul class="polist">${list.map(i => html`<li><button class="rowbtn" data-act="ledger:sel" data-id="${i.id}">
        <b>${i.id}</b>${ui.pill('To check', 'warn')}<span>${supplierName(i.sup)} · ${i.ref}</span><small>${fmt(i.total)} · arrived ${fmtTime(i.arrived)}</small></button></li>`)}</ul>`
        : ui.empty('Nothing to check. Supplier invoices arrive 20 to 60 minutes after a delivery is received.')}
    </div>
    <div class="card"><h4>AP ageing</h4>
      <table class="tbl"><thead><tr><th>Bucket</th><th class="num">Invoices</th><th class="num">Amount</th></tr></thead><tbody>
      ${ageing.map(([k, xs]) => html`<tr class="${k === 'Overdue' && xs.length ? 'out' : ''}"><td>${k}</td><td class="num">${xs.length}</td><td class="num">${fmt(xs.reduce((s, i) => s + i.payable, 0))}</td></tr>`)}
      ${accrued ? html`<tr><td>Accrued, not invoiced (utilities)</td><td class="num">—</td><td class="num">${fmt(accrued)}</td></tr>` : ''}
      <tr class="tot"><td>Accounts payable (ledger)</td><td></td><td class="num">${fmt(balance(G.gl, 2000))}</td></tr></tbody></table>
      <p class="tip">GR/IR holds ${fmt(balance(G.gl, 2010))}: goods received that are not invoiced yet${G.ap.grns.length ? ` (${G.ap.grns.length} receipt${G.ap.grns.length > 1 ? 's' : ''} waiting for an invoice)` : ''}.</p>
    </div>
    ${rest.length ? html`<div class="card"><h4>Processed and carried invoices</h4><ul class="polist">${rest.map(i => html`<li>
      <b>${i.id}</b>${ui.pill(STATUS[i.status][0], STATUS[i.status][1])}<span>${supplierName(i.sup)} · ${i.ref}${i.note ? ` · ${i.note}` : ''}</span>
      <small>${fmt(i.payable)}${i.discIn != null && i.discIn >= 0 ? ` · 2% discount for ${i.discIn} more day${i.discIn === 1 ? '' : 's'}` : ''} · due ${i.dueIn < 0 ? `${-i.dueIn} days ago` : i.dueIn === 0 ? 'today' : `in ${i.dueIn} days`}</small></li>`)}</ul></div>` : ''}`;
}

function invoiceDetail(inv: Invoice) {
  const s = SUPPLIERS[inv.sup];
  const dupOf = inv.dupOf ? G.ap.invoices.find(i => i.id === inv.dupOf) : null;
  const goods = inv.lines.reduce((a, l) => a + l.qty * l.unit, 0);
  const grir = inv.lines.reduce((a, l) => a + Math.min(l.qty, l.grnQty) * l.poUnit, 0);
  const checks: [string, string, string][] = [];
  const lineFlags: [string, string, string][] = [];
  for (const l of inv.lines) {
    const dq = l.qty - l.grnQty, dp = l.unit / l.poUnit - 1;
    const why: string[] = [];
    if (dq > 0) why.push(`billed ${dq} more than received`);
    if (dq < 0) why.push(`received ${-dq} more than billed`);
    if (Math.abs(dp) > 0.0005) why.push(`price ${dp > 0 ? '+' : '−'}${Math.abs(dp * 100).toFixed(1)}% against the PO`);
    if (why.length) lineFlags.push(['warn', P[l.sku].name, why.join('; ').replace(/^./, c => c.toUpperCase())]);
  }
  checks.push(...(lineFlags.length ? lineFlags : [['ok', 'Quantities and prices', 'Every line agrees with the PO and the receipt'] as [string, string, string]]));
  if (inv.bankChange) checks.push(['crit', 'Bank details', `Pay to account ${inv.bankChange.acct}, changed by email from ${inv.bankChange.from}. On file: ${s.domain}.`]);
  else checks.push(['ok', 'Bank details', `Unchanged (account on file with ${s.domain})`]);
  if (dupOf) checks.push(['warn', 'Duplicate check', `Same supplier and amount as ${dupOf.id} (${dupOf.ref}), already ${dupOf.status}.`]);
  else checks.push(['ok', 'Duplicate check', 'No other invoice with this number or amount']);
  return html`
    <button class="back" data-act="ledger:back">${raw(icon('back'))}AP inbox</button>
    ${readOnly()}
    <article class="ticket match">
      <div class="wo-top"><b>${inv.id}</b>${ui.pill(STATUS[inv.status][0], STATUS[inv.status][1])}<span class="small">${s.name} · invoice ${inv.ref} · PO ${inv.po ?? '—'}</span></div>
      <p class="small">Terms ${s.terms}${inv.discIn != null && inv.discIn >= 0 ? ' · 2% early-payment discount if paid within 10 days' : ''} · received ${fmtTime(inv.arrived)}</p>
      <p class="small">Three-way match: what we ordered, what the dock recorded, what the supplier bills. Differences are highlighted.</p>
      <div class="scroll"><table class="tbl threeway">
        <thead><tr><th rowspan="2">Item</th><th colspan="3" class="grp">Quantity</th><th colspan="2" class="grp">Unit price</th></tr>
          <tr><th class="num">PO</th><th class="num">Received</th><th class="num">Billed</th><th class="num">PO</th><th class="num">Billed</th></tr></thead>
        <tbody>${inv.lines.map(l => {
          const dq = l.qty - l.grnQty, dp = l.unit / l.poUnit - 1, bad = dq !== 0 || Math.abs(dp) > 0.0005;
          return html`<tr class="${bad ? 'low' : ''}"><td><b>${P[l.sku].name}</b></td><td class="num">${l.poQty ?? l.grnQty}</td>
            <td class="num ${dq !== 0 ? 'diff' : ''}">${l.grnQty}</td><td class="num ${dq !== 0 ? 'diff' : ''}">${l.qty}</td>
            <td class="num">${fmt(l.poUnit)}</td><td class="num ${Math.abs(dp) > 0.0005 ? 'diff' : ''}">${fmt(l.unit)}</td></tr>`;
        })}</tbody>
      </table></div>
      <dl class="kv">
        <dt>Goods invoiced</dt><dd>${fmt(goods)}</dd>
        ${inv.freight ? html`<dt>Freight</dt><dd>${fmt(inv.freight)}</dd>` : ''}
        <dt>Invoice total</dt><dd><b>${fmt(inv.total)}</b></dd>
        <dt>Received at PO prices (GR/IR)</dt><dd>${fmt(grir)}</dd>
      </dl>
      <ul class="checks">${checks.map(([k, t, d]) => html`<li class="${k}">${raw(icon(k === 'ok' ? 'check' : 'alert'))}<b>${t}</b><span>${d}</span></li>`)}</ul>
      <p class="tip">Contract prices (Plorm Distribution) allow ±2%. Spot prices (Harbor Wholesale) follow the market, so a rise no bigger than the market’s since the order is fine.</p>
      ${inv.status === 'inbox' ? html`<div class="actions6">${ACTIONS.map(([a, d]) => html`<button class="btn ${a === 'fraud' ? 'danger' : a === 'approve' ? 'primary' : ''}" data-act="ledger:decide" data-a="${a}" data-id="${inv.id}" ${ui.canPost() ? '' : 'disabled'}><b>${ACTION_LABEL[a]}</b><small>${d}</small></button>`)}</div>`
        : html`<p class="small">Decided: ${inv.decision ? ACTION_LABEL[inv.decision] : '—'}${inv.decidedAt != null ? ` at ${fmtTime(inv.decidedAt)}` : ''}.</p>`}
    </article>`;
}

// ------------------------------------------------------------------ journal and statements
const SOURCES: [Source | 'all', string][] = [['all', 'All'], ['pos', 'Sales'], ['stock', 'Stock'], ['grn', 'Receipts'], ['ap', 'Invoices'], ['pay', 'Payments'], ['bank', 'Bank'], ['card', 'Cards'], ['cash', 'Cash'], ['close', 'Close']];

function journalTab() {
  const list = G.gl.entries.filter(e => st.src === 'all' || e.src === st.src).slice(-60).reverse();
  return html`
    <div class="seg wrap" role="group" aria-label="Filter by source">${SOURCES.map(([k, n]) => html`<button class="${st.src === k ? 'on' : ''}" data-act="ledger:src" data-s="${k}">${n}</button>`)}</div>
    <p class="small">${G.gl.entries.length} entries today${st.src !== 'all' ? `, ${G.gl.entries.filter(e => e.src === st.src).length} shown by source` : ''}. Newest first; the latest 60.</p>
    <div class="journal">${list.map(e => html`<article class="je">
      <header><b>${e.id}</b><time>${fmtTime(e.t)}</time><span>${e.memo}</span></header>
      <table class="tbl ledgerpaper"><tbody>${Object.entries(e.lines).sort((a, b) => b[1] - a[1]).map(([no, v]) => html`<tr>
        <td class="${v < 0 ? 'cr' : ''}">${no} ${ACCT[Number(no)].name}</td><td class="num">${v > 0 ? fmt(v) : ''}</td><td class="num">${v < 0 ? fmt(-v) : ''}</td></tr>`)}</tbody></table>
    </article>`)}</div>
    ${list.length ? '' : ui.empty('No entries for this source yet.')}`;
}

function tbTab() {
  const tb = trialBalance(G.gl);
  return html`<div class="card">
    <h4>Trial balance ${ui.pill(tb.balanced ? 'Balanced' : 'Out of balance', tb.balanced ? 'ok' : 'crit')}</h4>
    <div class="scroll"><table class="tbl ledgerpaper"><thead><tr><th>Account</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
    <tbody>${tb.rows.map(r => html`<tr><td>${r.no} ${r.name}</td><td class="num">${r.dr ? fmt(r.dr) : ''}</td><td class="num">${r.cr ? fmt(r.cr) : ''}</td></tr>`)}
    <tr class="tot"><td>Totals</td><td class="num">${fmt(tb.dr)}</td><td class="num">${fmt(tb.cr)}</td></tr></tbody></table></div>
    <p class="tip">Debits equal credits because every entry balances. ${G.fin.closed ? 'After the close, revenue and expenses are zero: the day’s result is in retained earnings.' : ''}</p></div>`;
}

const pnlNow = () => G.fin.closed?.pnl ?? profitAndLoss(G.gl);
function expenseRows(): { no: number; name: string; v: number }[] {
  if (G.fin.closed) {
    // after the close the balances are zero: read the day's movements from the entries before the closing entry
    const sums: Record<number, number> = {};
    for (const e of G.gl.entries) {
      if (e.memo.startsWith('Close the day')) continue;
      for (const [k, v] of Object.entries(e.lines)) sums[Number(k)] = (sums[Number(k)] ?? 0) + v;
    }
    return ACCOUNTS.filter(a => a.type === 'cogs' || a.type === 'expense').map(a => ({ no: a.no, name: a.name, v: sums[a.no] ?? 0 }));
  }
  return ACCOUNTS.filter(a => a.type === 'cogs' || a.type === 'expense').map(a => ({ no: a.no, name: a.name, v: G.gl.bal[a.no] ?? 0 }));
}

function pnlTab() {
  const p = pnlNow();
  const rows = expenseRows();
  const line = (label: string, v: number, cls = '') => html`<tr class="${cls}"><td>${label}</td><td class="num">${fmtAcct(v)}</td></tr>`;
  return html`
    <div class="card"><h4>Profit and loss, today ${G.fin.closed ? ui.pill(`Closed ${fmtTime(G.fin.closed.at)}`, 'ok') : ui.pill('Live', 'info')}</h4>
      <table class="tbl ledgerpaper statement"><tbody>
        ${line('Sales', p.sales)}${line('Returns and allowances', -p.returns)}${line('Coupon discounts', -p.coupons)}
        ${line('Net sales', p.netSales, 'sub')}
        ${rows.filter(r => r.no < 6000 && r.v).map(r => line(r.name, -r.v))}
        ${line(`Gross margin (${(p.grossMargin * 100).toFixed(1)}%)`, p.gross, 'sub')}
        ${rows.filter(r => r.no >= 6000 && r.v).map(r => line(r.name, -r.v))}
        ${line('Discounts taken, caps and late fees', p.other)}
        ${line('Net result', p.net, 'tot')}
      </tbody></table>
      <p class="tip">Credits in brackets are costs. Sales are net of the 7% sales tax, which is owed to the state (account 2100).</p></div>
    <div class="card"><h4>Costs today by account</h4>
      ${raw(hbars({ rows: rows.map(r => ({ label: r.name, v: r.v })), w: ui.chartWidth(), label: 'Costs today by account, largest first', fmt: v => fmt(v) }))}
      ${raw(tableView('Costs today by account', ['Account', 'Amount'], rows.filter(r => r.v).sort((a, b) => b.v - a.v).map(r => [`${r.no} ${r.name}`, fmt(r.v)])))}</div>`;
}

function bsTab() {
  const b = balanceSheet(G.gl);
  const grp = (types: string[]) => ACCOUNTS.filter(a => types.includes(a.type) && G.gl.bal[a.no]);
  const sign = (no: number) => (['liability', 'equity'].includes(ACCT[no].type) ? -1 : 1);
  return html`<div class="card"><h4>Balance sheet ${ui.pill(b.balanced ? 'Balances' : 'Does not balance', b.balanced ? 'ok' : 'crit')}</h4>
    <table class="tbl ledgerpaper statement"><tbody>
      <tr class="sub"><td>Assets</td><td></td></tr>
      ${grp(['asset']).map(a => html`<tr><td>${a.no} ${a.name}</td><td class="num">${fmt(G.gl.bal[a.no])}</td></tr>`)}
      <tr class="tot"><td>Total assets</td><td class="num">${fmt(b.assets)}</td></tr>
      <tr class="sub"><td>Liabilities</td><td></td></tr>
      ${grp(['liability']).map(a => html`<tr><td>${a.no} ${a.name}</td><td class="num">${fmt(sign(a.no) * G.gl.bal[a.no])}</td></tr>`)}
      <tr class="sub"><td>Equity</td><td></td></tr>
      ${grp(['equity']).map(a => html`<tr><td>${a.no} ${a.name}</td><td class="num">${fmt(sign(a.no) * G.gl.bal[a.no])}</td></tr>`)}
      ${G.fin.closed ? '' : html`<tr><td>Profit so far today</td><td class="num">${fmt(b.profit)}</td></tr>`}
      <tr class="tot"><td>Total liabilities and equity</td><td class="num">${fmt(b.liabilities + b.equity + b.profit)}</td></tr>
    </tbody></table></div>`;
}

function closeTab() {
  const items = closeChecklist();
  const c = G.fin.closed;
  if (c) {
    return html`<div class="card"><h4>${raw(icon('check'))} Day closed at ${fmtTime(c.at)}${c.byPlayer ? '' : ' by Omar'}</h4>
      <dl class="kv"><dt>Net result</dt><dd><b>${fmt(c.pnl.net)}</b></dd><dt>Gross margin</dt><dd>${(c.pnl.grossMargin * 100).toFixed(1)}%</dd>
      <dt>Stock count</dt><dd>${c.shrinkUnits ? `${c.shrinkUnits} units short, ${fmt(c.shrink)} to shrink` : 'agrees with the WMS'}</dd>
      <dt>Trial balance</dt><dd>${c.tb.balanced ? 'balanced' : 'out of balance'}</dd>
      <dt>Open items</dt><dd>${c.openItems.length ? c.openItems.join('; ') : 'none'}</dd></dl>
      <p class="tip">Clock out at the time clock for your review.</p></div>`;
  }
  const after = G.t >= CFG.CLOSE, empty = storeEmpty();
  const open = items.filter(i => !i.done).length;
  return html`${readOnly()}<div class="card"><h4>Close the day</h4>
    <ul class="checks">${items.map(i => html`<li class="${i.done ? 'ok' : 'warn'}">${raw(icon(i.done ? 'check' : 'alert'))}<b>${i.label}</b><span>${i.detail}</span></li>`)}</ul>
    <p class="small">Closing posts payroll and utilities, late fees, price caps and a stock count against the WMS, then moves today’s profit into retained earnings. Open items can be left, but each costs score.</p>
    <div class="row-end"><span class="cost">${!after ? 'The day closes after 17:00' : !empty ? 'Wait until the last shopper has left' : open ? `${open} open item${open > 1 ? 's' : ''}` : 'Ready to close'}</span>
      ${ui.btn('Close the day', 'ledger:close', {}, 'btn primary', !ui.canPost() || !after || !empty, 'book')}</div></div>`;
}

registerApp({
  id: 'ledger', name: 'Ledger', icon: 'book', sub: 'ap',
  badge: () => (G.gl ? inbox().length : 0),
  render() {
    if (!G.gl) return ui.empty('The ledger opens with the shift.');
    const sub = OS.sub.ledger;
    const body = { ap: apTab, journal: journalTab, tb: tbTab, pnl: pnlTab, bs: bsTab, close: closeTab }[sub as 'ap']?.() ?? apTab();
    return html`${ui.head('Ledger (Accounting)', 'Supplier invoices, the journal, statements and the day close')}
      ${ui.subtabs('ledger', [['ap', 'AP inbox', inbox().length], ['journal', 'Journal'], ['tb', 'Trial balance'], ['pnl', 'P&L'], ['bs', 'Balance sheet'], ['close', 'Close', G.fin.closed ? 0 : '']])}${body}`;
  },
  act(cmd: string, d: DOMStringMap) {
    switch (cmd) {
      case 'sel': st.sel = d.id ?? null; break;
      case 'back': st.sel = null; break;
      case 'src': st.src = d.s as Source | 'all'; break;
      case 'decide': {
        const inv = G.ap.invoices.find(i => i.id === d.id);
        if (!inv || !ui.canPost()) return;
        const r = decide(inv, d.a as ApAction);
        toast(r.msg, r.ok ? 'ok' : 'warn');
        st.sel = null;
        break;
      }
      case 'close': {
        if (!ui.canPost()) return;
        const r = closeDay(true, workedHours(), wage());
        if (r) toast(`Day closed: net result ${fmt(r.pnl.net)}.`, 'ok');
        break;
      }
    }
    return true;
  },
});
