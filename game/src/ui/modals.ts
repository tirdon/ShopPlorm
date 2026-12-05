// Station screens opened in the store: the Lane 1 register, repair procedures, IT diagnosis, racks, parts,
// IT supplies, goods receipt, the service desk, Lane 2, breaks, clocking out, training, root cause, menus and help.
import { G, CFG } from '../core/state.ts';
import { P, PRODUCTS, A, FAULTS, PARTS, CI, KB, IT_ACTIONS, SUPPLIES, POLICY, COURSES, STEP_TEXT, AGE_LIMIT, TAX } from '../data/catalog.ts';
import { emit, toast, sfx, changed } from '../core/bus.ts';
import { html, raw, fmtTime, fmtDur, money, fmtDate, fmtDateShort, gameDate } from '../core/util.ts';
import type { Markup, Safe } from '../core/util.ts';
import { icon } from './icons.ts';
import { openModal, closeModal, modal, confirmBox, refreshModal } from './dom.ts';
import { pill, bar, btn, note, say, msgOf, PRIO_K, swatch } from './kit.ts';
import type { Msg } from './kit.ts';
import { triageForm, slaText } from './os.ts';
import type { Triage } from './os.ts';
import * as POS from '../systems/pos.ts';
import type { Txn, TxnStage, CardResult } from '../systems/pos.ts';
import { pickCase, returnToBack } from '../systems/inventory.ts';
import { dockPOs, countLine, receivePO, SUPPLIERS, TRUCKS } from '../systems/procurement.ts';
import { procedure, startWO, checkStep, hasPart, usePart, completeWO, takePart, returnParts, orderPart, repairSpeed, woFor, assetDown } from '../systems/cmms.ts';
import type { WorkOrder } from '../systems/cmms.ts';
import { ticketForCI, triage, attemptFix, takeSupply, orderSupply, rcaOptions, solveProblem, anyEffect, handheldOnline } from '../systems/itsm.ts';
import type { Ticket } from '../systems/itsm.ts';
import { waitingCases, decideCase } from '../systems/crm.ts';
import type { Decision, ServiceCase } from '../systems/crm.ts';
import type { ImpactLevel } from '../data/catalog.ts';
import type { Customer } from '../world/customers.ts';
import { startBreak, clockOut, completeCourse, inBreakWindow } from '../systems/hr.ts';
import { isMuted } from '../core/audio.ts';

/** How a sale was paid, in words. */
const PAY: Partial<Record<TxnStage, string>> = { card: 'card', cash: 'cash', mobile: 'phone' };
/** A work order's procedure, and the steps done so far: kept while you step away from the screen. */
interface WoProgress { proc: ReturnType<typeof procedure>; done: string[] }
const woState = new Map<string, WoProgress>();
export function resetStations(): void { woState.clear(); posS.last = null; menu.on = false; }

// periodic refresh for screens that show live numbers
function liveTick(every = 0.3): (dt: number) => void {
  let acc = 0;
  return dt => { acc += dt; if (acc >= every) { acc = 0; refreshModal(); } };
}
/** A timed step under way: t of dur done. */
interface Work { t: number; dur: number }
const pctDone = (w: Work): string => Math.min(100, (w.t / w.dur) * 100).toFixed(1);
/** Move a timed step on by dt and its progress bar with it; true once it is done. */
function progress(dt: number, w: Work): boolean {
  w.t += dt;
  const el = modal()?.body.querySelector<HTMLElement>('.wo-progress i');
  if (el) el.style.setProperty('--w', `${pctDone(w)}%`);
  return w.t >= w.dur;
}

// ===================================================================== Lane 1 register (POS)
/** The last sale, for the line under an empty register. */
interface LastSale { name: string; total: number; variance: number; receipt: boolean; stage: TxnStage }
/** The register: the belt item whose PLU you are keying, the digits so far, the message line and the last sale. */
interface PosScreen extends Msg { sel: number | null; plu: string; last: LastSale | null }
const posS: PosScreen = { sel: null, plu: '', msg: null, last: null };

export function openPOS(): void {
  const L = G.lanes[1];
  if (!L.open && G.t < CFG.CLOSE && !G.hr.onBreak) POS.setLane1Open(true);
  Object.assign(posS, { sel: null, plu: '', msg: null });
  const tick = liveTick(0.25);
  openModal({
    id: 'pos', title: 'Lane 1 register', icon: 'pos', cls: 'modal-xl modal-pos',
    sub: posSub(), subFn: posSub,
    render: renderPOS, onAction: posAction, onKey: posKey,
    tick: dt => {
      if (!POS.txn() && POS.counterCustomer()) { POS.startTxn(); Object.assign(posS, { sel: null, plu: '' }); refreshModal(true); return; }
      tick(dt);
    },
  });
}
function posSub(): string {
  const L = G.lanes[1];
  return `${L.open ? 'Open' : 'Closed'} · ${L.queue.length} in the queue · drawer ${money(G.drawer.cash)}`;
}

function laneStrip(n: number): Safe {
  const issues = POS.laneIssues(n);
  const pm = woFor(`CV-${n}`);
  const rows = issues.map(([id, text]) => html`<span class="eq-i"><b>${id}</b> ${text}
    ${id.startsWith('CV') ? btn('Repair', 'wo', { asset: id }, 'btn sm') : id === 'SW-1' ? html`<small>Fix it at the network rack in the office</small>` : btn('Diagnose', 'it', { ci: id }, 'btn sm')}</span>`);
  if (pm && pm.type === 'PM') rows.push(html`<span class="eq-i"><b>CV-${n}</b> PM due ${fmtTime(pm.due)} ${btn('Do PM', 'wo', { asset: `CV-${n}` }, 'btn sm ghost')}</span>`);
  if (!rows.length) return html`<div class="eq ok">${raw(icon('check'))}<span>Lane ${n} equipment: all working</span></div>`;
  return html`<div class="eq ${issues.length ? 'bad' : ''}">${raw(icon(issues.length ? 'alert' : 'wrench'))}${rows}</div>`;
}

function lastLine(l: LastSale): string {
  const ch = l.stage === 'cash' ? (Math.abs(l.variance) < 0.005 ? 'change exact' : l.variance > 0 ? `${money(l.variance)} over` : `${money(-l.variance)} short`) : PAY[l.stage] || 'cleared';
  return `Last sale: ${l.name}, ${money(l.total)} · ${ch}${l.receipt ? '' : ' · no receipt'}`;
}

function renderPOS(): Markup {
  const L = G.lanes[1];
  const t = POS.txn();
  const eq = laneStrip(1);
  if (!t) {
    if (!L.open) {
      return html`<div class="pos-empty">${raw(icon('pos', 'big'))}<h3>Lane 1 is closed</h3>
        <p>${G.t >= CFG.CLOSE ? 'The store is closed for the day.' : 'Shoppers can only use Lane 2 right now.'}</p>
        ${btn('Open Lane 1', 'open', {}, 'btn primary', G.t >= CFG.CLOSE)}</div>${eq}`;
    }
    const coming = !!L.counter;
    return html`<div class="pos-empty">${raw(icon('cart', 'big'))}
      <h3>${coming ? 'Next shopper is walking up' : L.queue.length ? `${L.queue.length} in the queue` : 'No one in line'}</h3>
      <p>${posS.last ? lastLine(posS.last) : 'Shoppers who pick Lane 1 come to you. A sale starts when they reach the counter.'}</p>
      ${msgOf(posS)}
      <div class="row">${btn('Close Lane 1', 'closelane', {}, 'btn ghost')}${btn('Done', 'close', {}, 'btn')}</div></div>${eq}`;
  }
  const c = POS.custById(t.cust);
  if (!c) return html`<p class="empty">The customer left.</p>`;
  const tot = POS.totals(t);
  const head = html`<div class="pos-cust">
    <div class="who"><b>${c.name}</b><small>${t.items.length} item${t.items.length > 1 ? 's' : ''} · pays by ${PAY[t.pay]}</small></div>
    <div class="patience" title="Patience">${raw(icon('clock'))}${bar(c.patience / 100, c.patience < 30 ? 'bad' : c.patience < 60 ? 'warn' : 'good')}</div>
    <span class="txid">${t.id}</span></div>`;
  const receipt = html`<div class="receipt-col">
    <h4>${raw(icon('receipt'))} Sale ${t.id}</h4>
    <ul class="lines">${t.lines.map(l => html`<li><span>${l.name}</span><b>${money(l.price)}</b></li>`)}
      ${t.lines.length ? '' : html`<li class="muted"><span>Scan items from the belt</span></li>`}</ul>
    <dl class="pos-tot"><dt>Subtotal</dt><dd>${money(tot.sub)}</dd>${tot.disc ? html`<dt>Coupon</dt><dd>−${money(tot.disc)}</dd>` : ''}
      <dt>Tax ${Math.round(TAX * 100)}%</dt><dd>${money(tot.tax)}</dd><dt class="grand">Total</dt><dd class="grand">${money(tot.total)}</dd></dl>
    ${t.stage === 'scan' ? btn('Total & take payment', 'pay', {}, 'btn primary wide', !POS.readyToPay(t)) : ''}
  </div>`;
  let main: Markup;
  if (t.stage === 'scan') main = scanStage(t, c);
  else if (t.stage === 'card' || t.stage === 'mobile') main = cardStage(t, tot);
  else if (t.stage === 'cash') main = cashStage(t, tot);
  else main = html`<div class="paybox"><p>${c.name} could not pay and left the basket at the till.</p>${btn('Clear the sale', 'finish', {}, 'btn primary', false, 'x')}</div>`;
  const pluCard = t.stage === 'scan' ? html`<div class="plu-card"><h4>${raw(icon('tag'))} PLU codes</h4><ul>${POS.PLU_LIST.map(p => html`<li><span>${p.name}</span><b>${p.plu}</b></li>`)}</ul></div>` : '';
  return html`${head}<div class="pos-grid"><div class="pos-main">${main}${msgOf(posS)}</div><div class="pos-side">${receipt}${pluCard}</div></div>${eq}`;
}

function scanStage(t: Txn, c: Customer): Safe {
  const belt = html`<div class="belt" role="list" aria-label="Items on the belt">${t.items.map(it => {
    const p = P[it.sku];
    const st = it.state;
    const tagText = st === 'scanned' ? 'Scanned' : st === 'refused' ? 'Refused' : p.plu ? 'Produce: key PLU' : p.age ? `ID check ${AGE_LIMIT}+` : 'Barcode';
    return html`<button type="button" role="listitem" class="item ${st} ${posS.sel === it.i ? 'sel' : ''} ${p.plu ? 'plu-item' : ''}" data-act="scan" data-i="${it.i}" ${st !== 'belt' || t.age ? 'disabled' : ''}>
      ${swatch(p.color)}<b>${p.name}</b><small>${tagText}</small></button>`;
  })}</div>`;
  let panel: Markup = '';
  if (t.age) {
    const it = t.items[t.age.i];
    panel = html`<div class="idcheck">
      <div class="idcard" aria-label="Customer ID card"><div class="id-photo">${raw(icon('person'))}</div>
        <div class="id-data"><small>PlormLand national ID</small><b>${c.name}</b>
          <dl><dt>Born</dt><dd>${fmtDateShort(c.dob)}</dd><dt>Expires</dt><dd>${fmtDateShort(c.idExpires)}</dd></dl></div></div>
      <div class="id-q"><p><b>${P[it.sku].name}</b> is age restricted. Today is <b>${fmtDate(gameDate(G.day))}</b>. Sell only if they are ${AGE_LIMIT} or older <i>and</i> the ID has not expired.</p>
        <div class="row">${btn('Approve sale', 'age', { v: 'yes' }, 'btn primary', false, 'check')}${btn('Refuse item', 'age', { v: 'no' }, 'btn danger', false, 'x')}</div></div></div>`;
  } else if (posS.sel != null) {
    const p = P[t.items[posS.sel].sku];
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bk', '0', 'ok'];
    panel = html`<div class="plu">
      <div class="plu-top"><span>${swatch(p.color)} Key the PLU for <b>${p.name}</b></span><output class="plu-disp" aria-live="polite">${posS.plu.padEnd(4, '·')}</output></div>
      <div class="keypad">${keys.map(k => (k === 'bk' ? btn('⌫', 'bk', {}, 'key') : k === 'ok' ? btn('Enter', 'plu', {}, 'key ok', posS.plu.length !== 4) : btn(k, 'key', { k }, 'key')))}</div>
      ${btn('Cancel', 'cancelplu', {}, 'btn sm ghost')}</div>`;
  } else if (t.coupon && t.coupon.state === 'pending' && t.items.every(it => it.state !== 'belt')) {
    const cp = t.coupon;
    panel = html`<div class="coupon">
      <div class="cp-card"><b>${money(cp.amount)} OFF</b><span>${P[cp.sku].name}</span><small>Valid until ${fmtDateShort(cp.expires)}</small></div>
      <div class="id-q"><p>The customer hands you a coupon. Today is <b>${fmtDateShort(gameDate(G.day))}</b>. Accept it only if that item is in this sale and the coupon is still valid.</p>
        <div class="row">${btn('Accept coupon', 'coupon', { v: 'yes' }, 'btn primary')}${btn('Decline', 'coupon', { v: 'no' }, 'btn ghost')}</div></div></div>`;
  } else if (t.items.some(it => it.state === 'belt')) {
    panel = html`<p class="hint">${raw(icon('hand'))} Click items to scan them, or press <kbd>Space</kbd> to scan the next one. Produce has no barcode: key its PLU.</p>`;
  } else {
    panel = html`<p class="hint">${raw(icon('check'))} Everything is rung up. Take payment.</p>`;
  }
  return html`${belt}${panel}`;
}

/** A sale's totals, as POS.totals works them out. */
type Totals = ReturnType<typeof POS.totals>;

function cardStage(t: Txn, tot: Totals): Safe {
  const st = t.card;
  const MSG: Record<CardResult, [kind: string, text: string]> = {
    approved: ['ok', 'Approved. Finish the sale and hand over the receipt.'],
    declined: ['bad', 'Declined by the bank. Try again, or ask for another way to pay.'],
    timeout: ['warn', 'Timed out talking to the bank. The network is struggling: try again.'],
    offline: ['bad', 'No network: card and phone payments cannot go through.'],
    reader: ['bad', 'The card reader is not working. Fix it, or ask for cash.'],
  };
  const m = st && MSG[st];
  return html`<div class="paybox">
    <div class="pay-ic">${raw(icon(t.stage === 'card' ? 'card' : 'wifi', 'big'))}</div>
    <p>${t.stage === 'card' ? 'The customer taps a card' : 'The customer pays by phone'}: <b>${money(tot.total)}</b></p>
    ${m ? note(m[1], m[0]) : ''}
    <div class="row">${st === 'approved'
      ? btn('Finish sale', 'finish', {}, 'btn primary', false, 'receipt')
      : html`${btn(st ? 'Try again' : `Charge ${money(tot.total)}`, 'charge', {}, 'btn primary', false, 'card')}${st ? btn('Ask for cash instead', 'askcash', {}, 'btn ghost') : ''}`}</div></div>`;
}

function cashStage(t: Txn, tot: Totals): Safe {
  const due = POS.changeDue(t), given = POS.changeSum(t);
  const counts: Record<number, number> = {};
  for (const v of t.change) counts[v] = (counts[v] || 0) + 1;
  const exact = Math.abs(given - due) < 0.005;
  return html`<div class="paybox cash">
    <p>The customer hands you <b class="cash-note">${money(t.cashGiven)}</b> for a total of <b>${money(tot.total)}</b>.</p>
    <div class="change-due"><span>Change due</span><b>${money(Math.max(0, due))}</b><span>Counted out</span><b class="${exact ? 'ok' : given > due ? 'over' : ''}">${money(given)}</b></div>
    <div class="drawer" aria-label="Cash drawer">${POS.DENOMS.map(v => html`<button type="button" class="denom ${v >= 1 ? 'bill' : 'coin'}" data-act="cash" data-v="${v}">${v >= 1 ? `$${v}` : `${Math.round(v * 100)}¢`}${counts[v] ? html`<i>${counts[v]}</i>` : ''}</button>`)}</div>
    <div class="row">${btn('Undo', 'undo', {}, 'btn ghost', !t.change.length)}${btn(due <= 0.005 ? 'Finish (no change)' : 'Hand over change & finish', 'finish', {}, 'btn primary', false, 'receipt')}</div></div>`;
}

function posAction(a: string, d: Record<string, string>): void {
  posS.msg = null;
  switch (a) {
    case 'open': POS.setLane1Open(true); break;
    case 'closelane': POS.setLane1Open(false); break;
    case 'scan': {
      const r = POS.scanItem(Number(d.i));
      if (r.needPLU) { posS.sel = Number(d.i); posS.plu = ''; } else if (r.msg) say(posS, r.msg, 'bad');
      break;
    }
    case 'key': if (posS.plu.length < 4) posS.plu += d.k; break;
    case 'bk': posS.plu = posS.plu.slice(0, -1); break;
    case 'cancelplu': posS.sel = null; posS.plu = ''; break;
    case 'plu': submitPLU(); break;
    case 'age': POS.ageDecision(d.v === 'yes'); break;
    case 'coupon': POS.couponDecision(d.v === 'yes'); break;
    case 'pay': POS.toPayment(); break;
    case 'charge': POS.chargeCard(); break;
    case 'askcash': POS.askForCash(); break;
    case 'cash': POS.addChange(Number(d.v)); break;
    case 'undo': POS.undoChange(); break;
    case 'finish': finishSale(); break;
    case 'it': openIT(d.ci, openPOS); break;
    case 'wo': { const wo = woFor(d.asset); if (wo) openWO(wo, openPOS); break; }
  }
}
function submitPLU(): void {
  const t = POS.txn();
  if (!t || posS.sel == null) return;
  const r = POS.keyPLU(posS.sel, posS.plu);
  if (!r.ok) { say(posS, r.msg, 'bad'); posS.plu = ''; return; }
  if (r.wrong) say(posS, `That code rang up ${t.lines[t.lines.length - 1].name}. The customer squints at the screen.`, 'warn');
  posS.sel = null; posS.plu = '';
}
function finishSale(): void {
  const t = POS.txn();
  if (!t) return;
  const c = POS.custById(t.cust);
  const stage = t.stage;
  if ((stage === 'card' || stage === 'mobile') && t.card !== 'approved') return;
  const res = POS.finishTxn();
  if (!res) return;
  posS.last = { name: c?.name || 'Customer', total: res.total, variance: res.variance, receipt: res.receipt, stage };
  if (stage === 'cash') {
    const v = res.variance;
    say(posS, Math.abs(v) < 0.005 ? 'Change was exact. Nice counting.' : v > 0 ? `You handed over ${money(v)} too much change.` : `You short-changed them by ${money(-v)}.`, Math.abs(v) < 0.005 ? 'ok' : 'bad');
  } else if (stage === 'walkout') say(posS, 'Sale cleared.', 'info');
  else say(posS, `Sale complete: ${money(res.total)}.`, 'ok');
}
function posKey(e: KeyboardEvent): boolean {
  const t = POS.txn();
  if (!t || t.stage !== 'scan') return false;
  if (posS.sel != null) {
    if (/^[0-9]$/.test(e.key)) { if (posS.plu.length < 4) posS.plu += e.key; sfx('click'); refreshModal(true); return true; }
    if (e.key === 'Backspace') { posS.plu = posS.plu.slice(0, -1); refreshModal(true); return true; }
    if (e.key === 'Enter') { if (posS.plu.length === 4) { posS.msg = null; submitPLU(); } refreshModal(true); return true; }
    return false;
  }
  if (!t.age && (e.key === ' ' || e.key.toLowerCase() === 's') && !(e.target as Element).closest?.('button')) {
    const it = t.items.find(x => x.state === 'belt');
    if (it) { posAction('scan', { i: String(it.i) }); refreshModal(true); return true; }
  }
  return false;
}

// ===================================================================== work orders (CMMS)
/** A work order screen: the order, its progress, the step under way and whether the job is done. */
interface WoScreen extends Msg { wo: WorkOrder; s: WoProgress; working: (Work & { key: string }) | null; finished: boolean }

/** Open a work order. back, when given, is the screen it was opened from: its Back button returns there. */
export function openWO(wo: WorkOrder | null | undefined, back?: () => void): void {
  if (!wo) return;
  let s = woState.get(wo.id);
  if (!s) { s = { proc: procedure(wo), done: [] }; woState.set(wo.id, s); }
  const st: WoScreen = { wo, s, working: null, msg: null, finished: wo.status === 'done' };
  const tick = liveTick(0.5);
  openModal({
    id: 'wo', title: `${wo.id} · ${A[wo.asset].name}`, icon: 'wrench', cls: 'modal-lg',
    sub: `${wo.type === 'PM' ? 'Preventive maintenance' : 'Breakdown'} · ${wo.prio} priority`,
    render: () => renderWO(st, back),
    onAction: (a, d) => woAction(st, a, d, back),
    tick: dt => {
      if (st.working && progress(dt, st.working)) {
        st.s.done.push(st.working.key);
        st.working = null;
        sfx('beep');
        if (st.s.done.length === st.s.proc.steps.length) {
          usePart(st.s.proc.part);
          completeWO(st.wo);
          st.finished = true;
        }
        refreshModal(true);
      } else if (!st.working) tick(dt);
    },
  });
}

function renderWO(st: WoScreen, back?: () => void): Markup {
  const { wo, s } = st;
  const a = A[wo.asset], as = G.cmms.assets[wo.asset];
  const part = s.proc.part;
  const backBtn = back ? btn('Back', 'back', {}, 'btn ghost') : '';
  if (st.finished) {
    return html`<div class="done-panel">${raw(icon('check', 'big'))}<h3>${wo.type === 'CM' ? `${a.name} is back in service` : 'Preventive maintenance done'}</h3>
      <p>${wo.id} closed at ${fmtTime(wo.doneAt ?? G.t)}.${wo.type === 'CM' && as.faultAt != null ? ` Downtime ${fmtDur((wo.doneAt ?? G.t) - as.faultAt)}.` : ' Asset health restored to 100%.'}</p>
      <div class="row-end">${backBtn}${btn('Done', 'close', {}, 'btn primary')}</div></div>`;
  }
  const have = hasPart(part);
  const cab = part ? (G.cmms.parts[part] || 0) : 0;
  const hot = as.temp != null && (a.type === 'freezer' ? as.temp > -10 : as.temp > 8);
  const info = html`<div class="wo-info">
    <p class="lead"><b>${wo.title}</b>${wo.type === 'CM' ? html` · ${FAULTS[wo.task].symptom}` : html` · due ${fmtTime(wo.due)}`}</p>
    <dl class="kv">
      <dt>Reported</dt><dd>${wo.reporter}, ${fmtTime(wo.createdAt)}</dd>
      ${as.temp != null ? html`<dt>Cabinet</dt><dd class="${hot ? 'bad' : ''}">${as.temp.toFixed(1)} °C${hot ? ' · stock spoiling' : ''}</dd>` : ''}
      <dt>Part</dt><dd>${part ? html`${PARTS[part].name} ${have ? pill('On your belt', 'ok') : cab ? pill(`${cab} in the parts cabinet`, 'warn') : pill('None in stock', 'crit')}` : 'None needed'}</dd>
    </dl>
    ${part && !have ? html`<div class="note warn">${raw(icon('box'))}<span>${cab ? 'Grab the part from the parts cabinet in the backroom (by the office door) before you fit it.' : 'The cabinet is empty. Order one express: it arrives in about 45 minutes.'}</span>
      ${cab ? btn('Take me there', 'goparts', {}, 'btn sm') : btn('Order part', 'order', { part }, 'btn sm', !handheldOnline())}</div>` : ''}
  </div>`;
  const remaining = s.proc.options.filter(o => o.key === 'bad' || (!s.done.includes(o.key) && st.working?.key !== o.key));
  return html`${info}
    <div class="proc">
      <h4>Procedure <small>${s.done.length}/${s.proc.steps.length} steps</small></h4>
      <p class="small">Choose the next step. Lockouts, barriers and unplugging always come first; the last step is always a test.</p>
      <ol class="steps-done">${s.done.map(k => html`<li>${raw(icon('check'))}<span>${STEP_TEXT[k]}</span></li>`)}
        ${st.working ? html`<li class="working"><span>${STEP_TEXT[st.working.key]}</span><span class="wo-progress"><i style="--w:${pctDone(st.working)}%"></i></span></li>` : ''}</ol>
      ${msgOf(st)}
      <div class="steps">${remaining.map(o => html`<button type="button" class="step" data-act="step" data-k="${o.key}" ${st.working ? 'disabled' : ''}>${o.text}</button>`)}</div>
    </div>
    ${back ? html`<div class="row-end">${backBtn}</div>` : ''}`;
}

/** How long each kind of step takes, where it differs from the usual 1.1. */
const STEP_TIME: Partial<Record<string, number>> = { swap: 1.7, test: 1.5, clean: 1.7, defrost: 2, rinse: 1.5 };

function woAction(st: WoScreen, a: string, d: Record<string, string>, back?: () => void): void {
  const { wo, s } = st;
  if (a === 'back') { back?.(); return; }
  if (a === 'goparts') { closeModal(); emit('goto', 'parts'); return; }
  if (a === 'order') { const r = orderPart(d.part); if (!r.ok) say(st, r.msg, 'bad'); return; }
  if (a !== 'step' || st.working || st.finished) return;
  st.msg = null;
  const key = d.k, part = s.proc.part;
  if (key === 'swap' && part && s.proc.steps[s.done.length] === 'swap' && !hasPart(part)) {
    say(st, `Right step, but you need a ${PARTS[part].name.toLowerCase()} on your belt first.`, 'warn');
    return;
  }
  const r = checkStep(wo, s.proc.steps, s.done.length, key);
  if (!r.ok) { say(st, r.msg, r.safety ? 'bad' : 'warn'); return; }
  startWO(wo);
  const base = STEP_TIME[key] || 1.1;
  st.working = { key, t: 0, dur: base * repairSpeed() };
}

// ===================================================================== IT diagnosis (ITSM)
/** An IT screen: the device, its open incident, the triage picks, which panels are open and the fix under way. */
interface ItScreen extends Msg {
  ci: string; tk: Ticket | null; tri: Pick<Triage, 'impact' | 'urgency'>;
  kbOpen: boolean; notesOpen: boolean; working: (Work & { a: string }) | null;
}

/** Diagnose an IT device. back, when given, is the screen it was opened from. */
export function openIT(ciId: string, back?: () => void): void {
  const st: ItScreen = { ci: ciId, tk: ticketForCI(ciId) || null, tri: { impact: null, urgency: null }, kbOpen: false, notesOpen: false, msg: null, working: null };
  const tick = liveTick(0.5);
  openModal({
    id: 'it', title: `${ciId} · ${CI[ciId].name}`, icon: 'ticket', cls: 'modal-lg',
    sub: st.tk ? `${st.tk.id} · ${st.tk.kind === 'incident' ? 'Incident' : 'Request'}` : 'No open tickets',
    render: () => renderIT(st, back),
    onAction: (a, d) => itAction(st, a, d, back),
    tick: dt => {
      if (st.working && st.tk && progress(dt, st.working)) {
        const act = st.working.a;
        st.working = null;
        const r = attemptFix(st.tk, act);
        if (r.escalated) say(st, `Escalated. The vendor will fix it remotely around ${fmtTime(st.tk.vendorAt ?? G.t)}.`, 'info');
        else if (r.need) say(st, r.msg, 'warn');
        else if (!r.ok) say(st, r.msg || 'No change.', 'bad');
        refreshModal(true);
      } else if (!st.working) tick(dt);
    },
  });
}

function renderIT(st: ItScreen, back?: () => void): Markup {
  const t = st.tk;
  const c = CI[st.ci], cs = G.itsm.cis[st.ci];
  const backBtn = back ? btn('Back', 'back', {}, 'btn ghost') : '';
  if (!t || t.status === 'resolved' || t.status === 'escalated') {
    const title = !t ? c.name : t.status === 'resolved' ? `${t.id} resolved` : `${t.id} is with the vendor`;
    const text = !t ? `No open incidents. ${cs.effect ? 'Fault reported.' : 'Working normally.'}${cs.fixed ? ' Known error fixed by problem management.' : ''}`
      : t.status === 'resolved' ? `${(t.resolvedAt ?? Infinity) <= t.due ? 'Fixed within its SLA.' : 'Fixed, but after the SLA deadline.'} ${c.name} is back to normal.`
      : `Vendor support expects to fix it around ${fmtTime(t.vendorAt ?? G.t)}.`;
    return html`${msgOf(st)}<div class="done-panel">${raw(icon(t && t.status === 'escalated' ? 'clock' : 'check', 'big'))}<h3>${title}</h3><p>${text}</p>
      <div class="row-end">${backBtn}${btn('Close', 'close', {}, 'btn primary')}</div></div>`;
  }
  const kb = KB.find(k => k.id === t.kb);
  const belt = Object.entries(G.player.belt.supplies).filter(([, n]) => n > 0);
  return html`
    <div class="tk-head">${pill(t.triaged ? `P${t.priority}` : 'Untriaged', t.triaged ? PRIO_K[t.priority ?? 0] : 'new')}<b>${t.title}</b><span class="sla ${t.breached ? 'bad' : ''}">${raw(icon('clock'))}${slaText(t)}</span></div>
    <p>${t.desc}</p>
    <div class="signs"><h4>${raw(icon('locate'))} What you see</h4><ul>${(t.signs || '').split(' · ').map(s => html`<li>${s}</li>`)}</ul></div>
    ${!t.triaged ? triageForm(st.tri, true) : ''}
    ${kb ? html`<div class="kb-box ${st.kbOpen ? 'open' : ''}">${btn(`${kb.id} · ${kb.title}`, 'kb', {}, 'kb-toggle', false, 'book')}${st.kbOpen ? html`<p>${kb.body}</p>` : ''}</div>` : ''}
    <div class="actions"><h4>Fix it</h4>
      ${!t.triaged ? html`<p class="small">Set the priority first: triage comes before any fix.</p>` : ''}
      <div class="steps">${(t.options ?? []).map(o => btn(IT_ACTIONS[o], 'fix', { a: o }, 'step', !t.triaged || !!st.working))}
        ${btn(IT_ACTIONS.vendor, 'vendor', {}, 'step ghost', !t.triaged || !!st.working)}</div>
      ${st.working ? html`<div class="working"><span>${IT_ACTIONS[st.working.a]}…</span><span class="wo-progress"><i style="--w:${pctDone(st.working)}%"></i></span></div>` : ''}
      <p class="small">On your belt: ${belt.length ? belt.map(([k, n]) => `${SUPPLIES[k].name} ×${n}`).join(', ') : 'no IT spares'} · IT supplies shelf is in the office.</p>
    </div>
    ${msgOf(st)}
    ${t.notes.length ? html`<div class="kb-box">${btn(`Work notes (${t.notes.length})`, 'notes', {}, 'kb-toggle', false, 'receipt')}${st.notesOpen ? html`<ul class="log">${t.notes.map(n => html`<li><span>${n}</span></li>`)}</ul>` : ''}</div>` : ''}
    ${back ? html`<div class="row-end">${backBtn}</div>` : ''}`;
}

function itAction(st: ItScreen, a: string, d: Record<string, string>, back?: () => void): void {
  const t = st.tk;
  if (a === 'back') { back?.(); return; }
  if (a === 'kb') { st.kbOpen = !st.kbOpen; return; }
  if (a === 'notes') { st.notesOpen = !st.notesOpen; return; }
  if (!t) return;
  st.msg = null;
  if (a === 'imp') st.tri.impact = d.v as ImpactLevel;
  else if (a === 'urg') st.tri.urgency = d.v as ImpactLevel;
  else if (a === 'triage') {
    if (!st.tri.impact || !st.tri.urgency) return;
    const r = triage(t, st.tri.impact, st.tri.urgency);
    say(st, r.ok ? `Priority P${r.p}: spot on.` : `You picked P${r.p}. The service desk lead changed it to P${r.truth}.`, r.ok ? 'ok' : 'warn');
  } else if ((a === 'fix' || a === 'vendor') && !st.working) {
    const act = a === 'vendor' ? 'vendor' : d.a;
    st.working = { a: act, t: 0, dur: act === 'vendor' ? 0.6 : 1.3 * repairSpeed() };
  }
}

// ===================================================================== backroom racks (WMS)
export function openRack(): void {
  const st: Msg = { msg: null };
  openModal({
    id: 'rack', title: 'Backroom racks', icon: 'box', cls: 'modal-lg',
    sub: 'Pick a case to restock a shelf. Counts are what the stock records say.',
    render: () => renderRack(st), onAction: (a, d) => rackAction(st, a, d),
  });
}
function renderRack(st: Msg): Markup {
  const c = G.player.carry;
  if (c?.type === 'case') {
    return html`<div class="done-panel">${raw(icon('box', 'big'))}<h3>You are carrying ${c.qty} × ${P[c.sku].name}</h3><p>Take it to its shelf, or put it back.</p>
      <div class="row-end">${btn('Put it back on the rack', 'return', {}, 'btn ghost')}${btn('Take me to the shelf', 'goslot', { sku: c.sku }, 'btn primary', false, 'locate')}</div></div>`;
  }
  if (c?.type === 'mop') return html`<div class="done-panel">${raw(icon('drop', 'big'))}<h3>Your hands are full</h3><p>Put the mop back (by the loading dock) before you pick up a case.</p></div>`;
  const rows = PRODUCTS.map(p => ({ p, s: G.inv[p.id] })).sort((x, y) => x.s.shelf / x.p.cap - y.s.shelf / y.p.cap);
  return html`${msgOf(st)}<div class="scroll"><table class="tbl rack">
    <thead><tr><th>Item</th><th>Shelf</th><th class="num">In back</th><th></th></tr></thead>
    <tbody>${rows.map(({ p, s }) => html`<tr class="${s.shelf === 0 ? 'out' : s.shelf / p.cap < 0.35 ? 'low' : ''}">
      <td>${swatch(p.color)}<b>${p.name}</b><small>case of ${p.caseQty}</small></td>
      <td class="shelfcell">${bar(s.shelf / p.cap, s.shelf === 0 ? 'bad' : s.shelf / p.cap < 0.35 ? 'warn' : '')}<small>${s.shelf}/${p.cap}</small></td>
      <td class="num">${s.back}</td>
      <td>${btn(s.back > 0 ? 'Pick case' : 'Empty', 'pick', { sku: p.id }, 'btn sm', s.back <= 0)}</td></tr>`)}</tbody></table></div>`;
}
function rackAction(st: Msg, a: string, d: Record<string, string>): void {
  const c = G.player.carry;
  if (a === 'return' && c?.type === 'case') {
    returnToBack(c.sku, c.qty);
    G.player.carry = null;
    toast(`Put ${c.qty} × ${P[c.sku].name} back on the rack.`, 'info');
    changed();
    return;
  }
  if (a === 'goslot') { closeModal(); emit('locate', `slot:${d.sku}`); return; }
  if (a === 'pick' && !c) {
    const qty = pickCase(d.sku);
    if (!qty) { say(st, `There is no ${P[d.sku].name} on the rack.`, 'warn'); return; }
    G.player.carry = { type: 'case', sku: d.sku, qty };
    sfx('thud');
    changed();
    closeModal();
    toast(`Carrying ${qty} × ${P[d.sku].name}. Take it to the shelf.`, 'info', { pin: `slot:${d.sku}` });
    emit('beacon', `slot:${d.sku}`);
  }
}

// ===================================================================== parts cabinet + IT supplies
export function openParts(): void {
  openModal({
    id: 'parts', title: 'Parts cabinet', icon: 'wrench', cls: 'modal-md', sub: 'Spare parts for work orders. Take what the job needs.',
    render: () => {
      const need: Record<string, string[]> = {};   // part → the work orders that need it
      for (const w of G.cmms.wos) if (w.status !== 'done' && w.part) (need[w.part] ||= []).push(w.id);
      const belt = Object.entries(G.player.belt.parts).filter(([, n]) => n > 0);
      return html`<ul class="shelf-list">${Object.entries(PARTS).map(([k, p]) => {
        const n = G.cmms.parts[k] || 0;
        return html`<li class="${need[k] ? 'need' : ''}"><div><b>${p.name}</b><small>${need[k] ? `Needed for ${need[k].join(', ')}` : 'Spare'}</small></div>
          <span class="count">${n}</span>${btn('Take', 'take', { k }, 'btn sm', n <= 0)}</li>`;
      })}</ul>
      ${belt.length ? html`<div class="row-end"><span class="small">On your belt: ${belt.map(([k, n]) => `${PARTS[k].name} ×${n}`).join(', ')}</span>${btn('Return them', 'ret', {}, 'btn sm ghost')}</div>` : ''}`;
    },
    onAction: (a, d) => {
      if (a === 'take' && takePart(d.k)) toast(`${PARTS[d.k].name} on your tool belt.`, 'ok');
      if (a === 'ret') returnParts();
    },
  });
}

export function openSupplies(): void {
  openModal({
    id: 'its', title: 'IT supplies', icon: 'server', cls: 'modal-md', sub: 'Spares for the lanes and the network.',
    render: () => {
      const need: Record<string, string[]> = {};   // supply → the tickets that need it
      for (const t of G.itsm.tickets) if (t.status !== 'resolved' && t.supply) (need[t.supply] ||= []).push(t.id);
      return html`<ul class="shelf-list">${Object.entries(SUPPLIES).map(([k, s]) => {
        const n = G.itsm.supplies[k] || 0;
        const mine = G.player.belt.supplies[k] || 0;
        return html`<li class="${need[k] ? 'need' : ''}"><div><b>${s.name}</b><small>${need[k] ? `Open ticket: ${need[k].join(', ')}` : 'Spare'}${mine ? ` · ${mine} on your belt` : ''}</small></div>
          <span class="count">${n}</span>${btn('Take', 'take', { k }, 'btn sm', n <= 0)}${btn('Order', 'order', { k }, 'btn sm ghost', !handheldOnline())}</li>`;
      })}</ul>`;
    },
    onAction: (a, d) => {
      if (a === 'take' && takeSupply(d.k)) toast(`${SUPPLIES[d.k].name} on your belt.`, 'ok');
      if (a === 'order') { const r = orderSupply(d.k); if (!r.ok) toast(r.msg, 'warn'); }
    },
  });
}

// ===================================================================== goods receipt (dock)
export function openReceiving(): void {
  const st: Msg = { msg: null };
  openModal({
    id: 'recv', title: 'Loading dock: goods receipt', icon: 'truck', cls: 'modal-lg',
    sub: 'Count every line before you post. The stock records will trust whatever you post.',
    render: () => {
      const pos = dockPOs();
      if (!pos.length) {
        return html`${msgOf(st)}<div class="done-panel">${raw(icon('truck', 'big'))}<h3>Nothing waiting at the dock</h3>
          <p>Scheduled trucks arrive at ${TRUCKS.map(fmtTime).join(' and ')}. Express orders come by van within the hour.</p>${btn('Close', 'close', {}, 'btn primary')}</div>`;
      }
      return html`${msgOf(st)}${pos.map(po => {
        const open = po.lines.filter(l => !l.counted).length;
        return html`<div class="card po">
          <div class="wo-top"><b>${po.id}</b>${pill(SUPPLIERS[po.supplier].name, 'info')}${po.note ? html`<small>${po.note}</small>` : ''}</div>
          <table class="tbl"><thead><tr><th>Item</th><th class="num">Ordered</th><th class="num">Counted</th><th></th></tr></thead>
          <tbody>${po.lines.map((l, i) => html`<tr class="${l.counted && l.actual < l.cases ? 'low' : ''}">
            <td><b>${P[l.sku].name}</b><small>cases of ${P[l.sku].caseQty}</small></td><td class="num">${l.cases}</td>
            <td class="num">${l.counted ? html`${l.actual}${l.actual < l.cases ? html` ${pill(`short ${l.cases - l.actual}`, 'crit')}` : ''}` : '—'}</td>
            <td>${l.counted ? pill('Counted', 'ok') : btn('Count', 'count', { po: po.id, i }, 'btn sm')}</td></tr>`)}</tbody></table>
          <div class="row-end"><span class="small">${open ? `${open} line${open > 1 ? 's' : ''} not counted yet` : 'All lines counted'}</span>${btn('Post goods receipt', 'post', { po: po.id }, 'btn primary')}</div></div>`;
      })}`;
    },
    onAction: (a, d) => {
      const po = G.proc.pos.find(p => p.id === d.po);
      if (!po) return;
      st.msg = null;
      if (a === 'count') { countLine(po, Number(d.i)); sfx('beep'); }
      if (a === 'post') {
        const r = receivePO(po);
        if (r.blind) say(st, `Posted ${po.id} with ${r.blind} uncounted line${r.blind > 1 ? 's' : ''}. If anything was short, the records are now wrong.`, 'warn');
        else say(st, r.short ? `Posted ${po.id}. The short delivery is recorded correctly.` : `Posted ${po.id}. Stock is on the backroom racks.`, 'ok');
      }
    },
  });
}

// ===================================================================== service desk (CRM)
const DECISION: Record<Decision, string> = { refund: 'Refund', credit: 'Store credit', deny: 'Decline' };
/** The policy rule (an index into POLICY) that decides a case. */
function ruleFor(c: ServiceCase): number {
  if (c.type === 'price') return 6;
  const p = P[c.sku];
  if (p.age) return 0;
  if (c.days > 30) return 1;
  if (p.frozen || p.chilled) return 2;
  if (p.electronics && c.opened && !c.defective) return 3;
  if (!c.receipt) return 4;
  return 5;
}
/** How the last decision went: right or not, the rule that applies, the right call and yours. */
interface DeskResult { ok: boolean; rule: number; correct: Decision; chosen: Decision; name: string }
interface DeskScreen { result: DeskResult | null }

export function openDesk(): void {
  const st: DeskScreen = { result: null };
  const tick = liveTick(0.5);
  openModal({
    id: 'desk', title: 'Customer service desk', icon: 'chat', cls: 'modal-lg', sub: 'Returns and price questions. The policy card is the rulebook.',
    render: () => renderDesk(st),
    onAction: (a, d) => {
      if (a === 'next') { st.result = null; return; }
      if (a !== 'decide') return;
      const cs = deskCase();
      if (!cs) return;
      const v = d.v as Decision;
      const ok = decideCase(cs, v, POS.custById(cs.cust));
      st.result = { ok, rule: ruleFor(cs), correct: cs.correct, chosen: v, name: cs.name };
    },
    tick,
  });
}
const deskCase = () => waitingCases().slice(-1)[0] || null;
function renderDesk(st: DeskScreen): Markup {
  const policy = html`<div class="policy-card"><h4>${raw(icon('book'))} Store policy</h4><ol>${POLICY.map((p, i) => html`<li class="${st.result && st.result.rule === i ? 'hl' : ''}">${p}</li>`)}</ol></div>`;
  if (st.result) {
    const r = st.result;
    const more = waitingCases().length;
    return html`<div class="desk-grid"><div class="done-panel">${raw(icon(r.ok ? 'check' : 'alert', 'big'))}
      <h3>${r.ok ? 'By the book' : 'Off policy'}</h3>
      <p>${r.ok ? `${DECISION[r.chosen]} was right for ${r.name}: rule ${r.rule + 1}.` : `You chose ${DECISION[r.chosen].toLowerCase()}. Rule ${r.rule + 1} says: ${DECISION[r.correct].toLowerCase()}.`}</p>
      <div class="row-end">${more ? btn('Next customer', 'next', {}, 'btn primary') : btn('Done', 'close', {}, 'btn primary')}</div></div>${policy}</div>`;
  }
  const cs = deskCase();
  if (!cs) return html`<div class="desk-grid"><div class="done-panel">${raw(icon('chat', 'big'))}<h3>No one is waiting</h3><p>Customers with returns or price questions queue here.</p></div>${policy}</div>`;
  const p = P[cs.sku];
  const cust = POS.custById(cs.cust);
  const facts = cs.type === 'price'
    ? html`<p class="quote">“${cs.story}”</p>
      <dl class="kv"><dt>Shelf tag</dt><dd>${cs.tagLabel} · ${money(cs.tagPrice)}</dd><dt>Receipt says</dt><dd>${p.name} · ${money(cs.paid)}</dd><dt>Difference</dt><dd>${money(cs.amount)}</dd></dl>`
    : html`<p class="quote">“${cs.reason}.”</p>
      <dl class="kv"><dt>Item</dt><dd>${p.name} · ${money(cs.amount)}</dd><dt>Bought</dt><dd>${cs.days} day${cs.days === 1 ? '' : 's'} ago</dd>
        <dt>Receipt</dt><dd>${cs.receipt ? 'Yes' : 'No receipt'}</dd><dt>Packaging</dt><dd>${cs.opened ? 'Opened' : 'Sealed'}</dd>
        <dt>Condition</dt><dd>${cs.defective ? 'Faulty: you can see the problem' : 'Works, nothing wrong with it'}</dd></dl>`;
  const actions = cs.type === 'price'
    ? html`${btn(`Refund ${money(cs.amount)}`, 'decide', { v: 'refund' }, 'btn primary')}${btn('Decline', 'decide', { v: 'deny' }, 'btn ghost')}`
    : html`${btn(`Refund ${money(cs.amount)}`, 'decide', { v: 'refund' }, 'btn primary')}${btn('Store credit', 'decide', { v: 'credit' }, 'btn')}${btn('Decline', 'decide', { v: 'deny' }, 'btn ghost')}`;
  return html`<div class="desk-grid"><div class="case">
      <div class="wo-top"><b>${cs.id}</b>${pill(cs.type === 'price' ? 'Price dispute' : 'Return', 'info')}<span>${cs.name}</span>
        ${cust ? html`<span class="patience" title="Patience">${raw(icon('clock'))}${bar(cust.patience / 100, cust.patience < 30 ? 'bad' : cust.patience < 60 ? 'warn' : 'good')}</span>` : ''}</div>
      ${facts}<div class="row">${actions}</div></div>${policy}</div>`;
}

// ===================================================================== Lane 2 (Mia's lane)
export function openLane2(): void {
  openModal({
    id: 'lane2', title: 'Lane 2', icon: 'cart', cls: 'modal-md', sub: 'Mia Santos runs this lane. Keep it trading.',
    render: () => {
      const L = G.lanes[2];
      const stall = POS.laneStall(2);
      const mia = L.miaBreak ? 'On lunch until 12:50' : anyEffect('miaLock') ? 'Locked out of POS-2. Reset her password in PlormOS → IT service.' : stall ? `Stuck: ${stall}` : L.counter ? 'Serving a customer' : 'Waiting for shoppers';
      const rows = [['POS-2', 'ci'], ['PR-2', 'ci'], ['CR-2', 'ci'], ['CV-2', 'asset']];
      return html`<dl class="kv card"><dt>Mia</dt><dd>${mia}</dd><dt>Queue</dt><dd>${L.queue.length + (L.counter ? 1 : 0)} shoppers</dd></dl>
        <ul class="shelf-list">${rows.map(([id, kind]) => {
          const down = kind === 'ci' ? !!G.itsm.cis[id].effect : assetDown(id);
          const wo = kind === 'asset' ? woFor(id) : null;
          return html`<li class="${down ? 'need' : ''}"><div><b>${id}</b><small>${kind === 'ci' ? CI[id].name : A[id].name}</small></div>
            ${pill(down ? 'Fault' : wo?.type === 'PM' ? `PM due ${fmtTime(wo.due)}` : 'OK', down ? 'crit' : wo ? 'info' : 'ok')}
            ${kind === 'ci' ? (down ? btn('Diagnose', 'it', { ci: id }, 'btn sm') : '') : wo ? btn(down ? 'Repair' : 'Do PM', 'wo', { asset: id }, 'btn sm') : ''}</li>`;
        })}</ul>
        ${anyEffect('miaLock') ? html`<div class="row-end">${btn('Open IT service', 'osit', {}, 'btn primary', false, 'ticket')}</div>` : ''}`;
    },
    onAction: (a, d) => {
      if (a === 'it') openIT(d.ci, openLane2);
      if (a === 'wo') { const wo = woFor(d.asset); if (wo) openWO(wo, openLane2); }
      if (a === 'osit') { closeModal(); emit('os:open', { app: 'itsm', sub: 'queue' }); }
    },
    tick: liveTick(0.5),
  });
}

// ===================================================================== breaks, clocking out
export function openBreak(): void {
  if (G.hr.clockIn == null) { toast('Clock in before you take a break.', 'warn'); return; }
  if (G.hr.onBreak) return;
  if (G.hr.breaks.length) { toast('You already had your break today.', 'info'); return; }
  confirmBox({
    title: 'Take your 30-minute break?', icon: 'coffee', ok: 'Start break', cancel: 'Not now',
    text: `Energy refills while you rest and the clock runs six times faster. The store keeps going without you${G.lanes[1].open ? ', so Lane 1 closes and its shoppers move to Lane 2' : ''}. Policy: take it between 11:00 and 15:00.${inBreakWindow(G.t) ? '' : ` It is ${fmtTime(G.t)}, so this break would not count.`}`,
    onOk: () => { if (G.lanes[1].open) POS.setLane1Open(false); startBreak(); emit('break:start'); },
  });
}

export function openClockOut(): void {
  const early = G.t < CFG.CLOSE;
  confirmBox({
    title: early ? 'Clock out early?' : 'Clock out?', icon: 'clock', danger: early,
    ok: early ? 'Clock out and go home' : 'Clock out & see my review', cancel: 'Keep working',
    text: early ? `It is ${fmtTime(G.t)}. Leaving before 17:00 counts as leaving early and ends your shift now.` : 'The store is closed. Clocking out ends your shift and prints your performance review.',
    onOk: () => { clockOut(); emit('shift:end'); },
  });
}

// ===================================================================== training quiz (HR)
export function openQuiz(id: string): void {
  const c = COURSES.find(x => x.id === id);
  if (!c) return;
  const st: { i: number; score: number; picked: number | null; done: boolean; passed: boolean } = { i: 0, score: 0, picked: null, done: false, passed: false };
  openModal({
    id: 'quiz', title: c.title, icon: 'book', cls: 'modal-md', sub: `Training · ${c.qs.length} questions · pass with ${c.qs.length - 1} right`,
    render: () => {
      if (st.done) {
        return html`<div class="done-panel">${raw(icon(st.passed ? 'star' : 'alert', 'big'))}<h3>${st.passed ? 'Certificate earned' : 'Not quite'}</h3>
          <p>${st.score} of ${c.qs.length} correct.${st.passed ? ` +${c.xp} XP on your career.` : ' Have another go.'}</p>
          <div class="row-end">${st.passed ? '' : btn('Retake', 'retake', {}, 'btn')}${btn('Close', 'close', {}, 'btn primary')}</div></div>`;
      }
      const q = c.qs[st.i];
      return html`<p class="small">Question ${st.i + 1} of ${c.qs.length}</p><h3 class="quiz-q">${q.q}</h3>
        <div class="answers">${q.a.map((a, k) => html`<button type="button" class="step ${st.picked == null ? '' : k === q.ok ? 'right' : k === st.picked ? 'wrong' : ''}" data-act="ans" data-i="${k}" ${st.picked != null ? 'disabled' : ''}>${a}</button>`)}</div>
        ${st.picked != null ? html`${note(st.picked === q.ok ? 'Correct.' : `The answer is: ${q.a[q.ok]}.`, st.picked === q.ok ? 'ok' : 'bad')}<div class="row-end">${btn(st.i + 1 < c.qs.length ? 'Next' : 'Finish', 'next', {}, 'btn primary')}</div>` : ''}`;
    },
    onAction: (a, d) => {
      const q = c.qs[st.i];
      if (a === 'ans' && st.picked == null) { st.picked = Number(d.i); if (st.picked === q.ok) { st.score++; sfx('success'); } else sfx('error'); }
      if (a === 'next') { st.i++; st.picked = null; if (st.i >= c.qs.length) { st.done = true; st.passed = completeCourse(c.id, st.score); } }
      if (a === 'retake') Object.assign(st, { i: 0, score: 0, picked: null, done: false, passed: false });
    },
  });
}

// ===================================================================== problem management: root cause
export function openRCA(pid: string): void {
  const p = G.itsm.problems.find(x => x.id === pid);
  if (!p) return;
  if (!p.order) { const n = rcaOptions(p).length; p.order = [...Array(n).keys()].sort(() => Math.random() - 0.5); }
  const order = p.order;
  const st: Msg = { msg: null };
  openModal({
    id: 'rca', title: `${p.id} · find the root cause`, icon: 'server', cls: 'modal-md',
    sub: `${p.ci} · ${CI[p.ci].name} · ${G.itsm.cis[p.ci].count} incidents today`,
    render: () => {
      if (p.status !== 'open') return html`<div class="done-panel">${raw(icon('check', 'big'))}<h3>Known error fixed</h3><p>${p.rootCause}</p>${btn('Close', 'close', {}, 'btn primary')}</div>`;
      const hist = G.itsm.tickets.filter(t => t.ci === p.ci && t.kind === 'incident');
      const opts = rcaOptions(p);
      return html`<h4>Incident history</h4><ul class="log">${hist.map(t => html`<li><time>${fmtTime(t.createdAt)}</time><span>${t.id} ${t.title}</span></li>`)}</ul>
        <h4>Which root cause explains the repeats?</h4>
        <div class="answers">${order.map(i => btn(opts[i][0], 'rc', { i }, 'step'))}</div>${msgOf(st)}`;
    },
    onAction: (a, d) => {
      if (a !== 'rc') return;
      const r = solveProblem(p, Number(d.i));
      if (!r.ok) say(st, r.msg, 'bad');
    },
  });
}

// ===================================================================== pause menu + help
const menu = { on: false, prev: false };
/** The pause menu. onQuit leaves the shift for the title screen. */
export function openMenu(o: { onQuit: () => void }): void {
  if (!menu.on) { menu.on = true; menu.prev = !!G.paused; }
  G.paused = true;
  openModal({
    id: 'menu', title: 'Paused', icon: 'pause', cls: 'modal-sm',
    render: () => html`<div class="menu-list">
      ${btn('Resume', 'resume', {}, 'btn primary wide', false, 'play')}
      ${btn('How to play', 'help', {}, 'btn wide', false, 'book')}
      ${btn(isMuted() ? 'Sound: off' : 'Sound: on', 'mute', {}, 'btn wide', false, isMuted() ? 'mute' : 'sound')}
      ${btn('Quit to title', 'quit', {}, 'btn ghost wide', false, 'exit')}</div>`,
    onAction: a => {
      if (a === 'resume') closeModal();
      if (a === 'help') openHelp(() => openMenu(o));
      if (a === 'mute') emit('mute');
      if (a === 'quit') {
        confirmBox({
          title: 'Quit this shift?', text: 'Today’s shift is thrown away: no review, no pay, no XP. Your career so far is kept.',
          ok: 'Quit to title', cancel: 'Keep playing', danger: true, icon: 'exit',
          onOk: () => { closeMenu(); o.onQuit(); }, onCancel: () => openMenu(o),
        });
      }
    },
    onClose: closeMenu,
  });
}
export function closeMenu(): void {
  if (!menu.on) return;
  menu.on = false;
  G.paused = menu.prev;
}

/** How to play. back, when given, runs when it closes (the pause menu reopens). */
export function openHelp(back?: () => void): void {
  openModal({
    id: 'help', title: 'How to play', icon: 'book', cls: 'modal-lg', sub: 'Your shift at PlormMart, 08:50 to 17:00',
    render: () => html`<div class="help">
      <p class="lead">You are the new associate. Clock in, open Lane 1, and keep the whole store running until closing: shoppers, shelves, equipment and IT. Tonight your manager grades you in six areas.</p>
      <div class="help-grid">
        <div class="card"><h4>${raw(icon('hand'))} Controls</h4><dl class="kv keys">
          <dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></dt><dd>Walk (or click the floor)</dd>
          <dt><kbd>E</kbd> / <kbd>Space</kbd></dt><dd>Use what is in front of you, or click it</dd>
          <dt><kbd>Tab</kbd></dt><dd>PlormOS handheld</dd>
          <dt><kbd>Q</kbd> <kbd>R</kbd> · right-drag</dt><dd>Turn the camera; wheel zooms</dd>
          <dt><kbd>P</kbd> · <kbd>F</kbd></dt><dd>Pause · fast-forward</dd>
          <dt><kbd>Esc</kbd></dt><dd>Close a screen / pause menu</dd></dl>
          <p class="small">Touch: joystick bottom left, Use and PlormOS buttons bottom right, drag to turn, pinch to zoom.</p></div>
        <div class="card"><h4>${raw(icon('clock'))} Time</h4><p>One real second is one store minute. The clock slows to a quarter while a screen is open, so you can read. Tags float over anything that needs you: click one and you walk there.</p></div>
      </div>
      <h4>The systems</h4>
      <ul class="sys-list">
        <li>${raw(icon('pos'))}<div><b>POS (Lane 1)</b> Scan items, key produce PLUs from the card, check IDs (${AGE_LIMIT}+ and not expired), judge coupons, take card or cash and count the change.</div></li>
        <li>${raw(icon('box'))}<div><b>Stock (WMS)</b> Pick cases from the backroom racks, fill empty shelves. Count deliveries before you post them, or the records drift.</div></li>
        <li>${raw(icon('truck'))}<div><b>Purchasing</b> Raise purchase orders within the daily budget. Trucks at 10:30 and 14:30; express couriers cost more.</div></li>
        <li>${raw(icon('wrench'))}<div><b>Maintenance (CMMS)</b> Breakdowns raise work orders. Take the part, then pick the procedure steps in order: lock out first, test last. Preventive maintenance stops breakdowns before they happen.</div></li>
        <li>${raw(icon('ticket'))}<div><b>IT service (ITSM)</b> Triage incidents by impact × urgency into P1–P4, each with an SLA clock. Read the knowledge base, fix at the device, reset passwords after checking who is asking, report phishing, and raise problems for repeat failures.</div></li>
        <li>${raw(icon('chat'))}<div><b>Customers (CRM)</b> Returns and price disputes at the service desk follow the policy card. Every shopper leaves a mood score: that is your CSAT.</div></li>
        <li>${raw(icon('person'))}<div><b>People (HR)</b> Clock in by 09:00, take a 30-minute break between 11:00 and 15:00, keep your energy up with coffee, earn certificates, climb the career ladder.</div></li>
      </ul></div>`,
    onAction: () => {},
    onClose: back || undefined,
  });
}
