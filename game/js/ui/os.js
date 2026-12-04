// PlormOS: the employee handheld (and office PC) running every company system as an app.
import { G, R, CFG, CAREER, level, levelIndex } from '../core/state.js';
import { P, PRODUCTS, A, ASSETS, PARTS, CIS, CI, KB, STAFF, LEVELS, COURSES, SUPPLIES, IT_ACTIONS, PRIORITY, SLA, POLICY } from '../data/catalog.js';
import { SLOT } from '../data/layout.js';
import { on, emit, toast, sfx } from '../core/bus.js';
import { html, raw, fmtTime, fmtDur, money, pct, $, gameDate, fmtDate } from '../core/util.js';
import { icon } from './icons.js';
import { PTR, swapHTML } from './dom.js';
import { unread, reportPhish, clickLink } from '../systems/mail.js';
import { osa } from '../systems/inventory.js';
import { SUPPLIERS, TRUCKS, createPO, poCost, onOrder, dockPOs } from '../systems/procurement.js';
import { activeWOs, pmsDue, orderPart } from '../systems/cmms.js';
import { openTickets, ticketById, triage, handheldOnline, canRemoteFix, resetPassword, resolve, attemptFix, canRaiseProblem, raiseProblem, orderSupply } from '../systems/itsm.js';
import { waitingCases } from '../systems/crm.js';
import { csat } from '../systems/shopper.js';
import { workedHours, wage } from '../systems/hr.js';
import { categoryScores, totalScore, gradeOf, objectiveState, osaAvg, avgWait, mttr } from '../systems/review.js';
import { lane1Waiting, laneStall } from '../systems/pos.js';

export const OS = {
  open: false, app: 'home', source: 'handheld',
  sub: { cmms: 'wo', itsm: 'queue', hr: 'time' },
  sel: {}, invf: 'all', kbq: '',
  po: { sku: 'cola', cases: 2, supplier: 'std' },
  tri: { id: null, impact: null, urgency: null },
  verify: null,
};
const APPS = [
  ['home', 'Home', 'home'], ['mail', 'Mail', 'mail'], ['inv', 'Inventory', 'box'], ['proc', 'Purchasing', 'truck'],
  ['cmms', 'Maintenance', 'wrench'], ['itsm', 'IT service', 'ticket'], ['crm', 'Customers', 'chat'], ['hr', 'People', 'person'], ['kpi', 'Performance', 'chart'],
];
let el = {};
let lastRender = 0;

export function initOS() {
  const os = $('#os');
  os.innerHTML = String(html`
    <div class="os-device">
      <header class="os-top">
        <span class="os-brand">${raw(icon('grip'))}PlormOS</span>
        <span class="os-net" id="os-net"></span>
        <span class="os-time" id="os-time"></span>
        <button class="icon-btn" id="os-close" aria-label="Close PlormOS">${raw(icon('x'))}</button>
      </header>
      <nav class="os-rail" id="os-rail" aria-label="Apps"></nav>
      <main class="os-main" id="os-main" tabindex="-1"></main>
    </div>`);
  el = { os, rail: $('#os-rail'), main: $('#os-main'), net: $('#os-net'), time: $('#os-time') };
  $('#os-close').addEventListener('click', closeOS);
  os.addEventListener('click', onClick);
  os.addEventListener('input', onInput);
  os.addEventListener('change', onInput);
  on('os:toggle', () => (OS.open ? closeOS() : openOS()));
  on('os:open', o => openOS(o));
}

export function openOS(o = {}) {
  if (G.phase !== 'shift') return;
  OS.open = true;
  R.osOpen = true;
  OS.source = o.source || 'handheld';
  if (o.app) OS.app = o.app;
  if (o.sel) OS.sel[OS.app] = o.sel;
  if (o.sub) OS.sub[OS.app] = o.sub;
  el.os.hidden = false;
  el.os.classList.toggle('pc', OS.source === 'pc');
  lastHTML = '';
  document.body.classList.add('os-open');
  render(true);
  if (!el.os.contains(document.activeElement)) el.rail.querySelector('.rail-btn.on')?.focus({ preventScroll: true });
  sfx('click');
}
export function closeOS() {
  OS.open = false;
  R.osOpen = false;
  el.os.hidden = true;
  document.body.classList.remove('os-open');
}

export function online() {
  if (OS.source === 'pc') return G.env.network && !G.itsm.cis['PC-1'].effect;
  return handheldOnline();
}

export function tickOS(force) {
  if (!OS.open) return;
  const now = performance.now();
  if (!force && now - lastRender < 450) return;
  render();
}

let lastHTML = '';
let lastRail = '';
function render(force) {
  lastRender = performance.now();
  if (!force && PTR.down) return;
  renderChrome();
  const body = APP_RENDER[OS.app]();
  const off = !online() ? html`<div class="banner bad">${raw(icon('wifi'))}<span>${OS.source === 'pc' ? 'The office PC has no network.' : 'Handheld offline: showing cached data. Fix the Wi-Fi or use the office PC.'} Network actions are disabled.</span></div>` : '';
  const out = String(html`${off}${body}`);
  if (out === lastHTML) return;
  lastHTML = out;
  swapHTML(el.main, out);
}

function renderChrome() {
  const on1 = online();
  const net = on1 ? (OS.source === 'pc' ? 'Office PC · wired' : 'Handheld · Wi-Fi') : 'Offline';
  if (el.net.textContent !== net) { el.net.className = `os-net ${on1 ? 'ok' : 'bad'}`; el.net.textContent = net; }
  const tm = fmtTime(G.t);
  if (el.time.textContent !== tm) el.time.textContent = tm;
  const badges = {
    mail: unread(),
    inv: PRODUCTS.filter(p => G.inv[p.id].shelf === 0).length,
    proc: dockPOs().length,
    cmms: activeWOs().filter(w => w.type === 'CM').length,
    itsm: openTickets().length,
    crm: waitingCases().length,
  };
  const rail = APPS.map(([id, name, ic]) => `<button type="button" class="rail-btn ${OS.app === id ? 'on' : ''}" data-act="app" data-app="${id}" aria-label="${name}"${OS.app === id ? ' aria-current="page"' : ''}>${icon(ic)}<span>${name}</span>${badges[id] ? `<i class="badge">${badges[id]}</i>` : ''}</button>`).join('');
  if (rail !== lastRail) { lastRail = rail; swapHTML(el.rail, rail); }
}

// --------------------------------------------------------------- helpers
const pill = (t, k = '') => html`<span class="pill ${k}">${t}</span>`;
const bar = (r, k = '') => raw(`<span class="bar ${k}"><i style="--w:${Math.max(0, Math.min(100, Math.round(r * 100)))}%"></i></span>`);
const btn = (label, act, data = {}, cls = 'btn sm', disabled = false, ic = null) =>
  raw(`<button class="${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${String(v).replace(/"/g, '&quot;')}"`).join(' ')} ${disabled ? 'disabled' : ''}>${ic ? icon(ic) : ''}${String(html`${label}`)}</button>`);
const head = (title, sub) => html`<div class="app-head"><h3>${title}</h3>${sub ? html`<p>${sub}</p>` : ''}</div>`;
const subtabs = (app, tabs) => html`<div class="subtabs" role="tablist">${tabs.map(([k, n, c]) => html`<button role="tab" class="${OS.sub[app] === k ? 'on' : ''}" data-act="sub" data-app="${app}" data-sub="${k}">${n}${c ? html`<i>${c}</i>` : ''}</button>`)}</div>`;
const empty = t => html`<p class="empty">${t}</p>`;
const PRIO_K = { 1: 'crit', 2: 'warn', 3: 'info', 4: 'mute' };
const WO_K = { Emergency: 'crit', High: 'warn', Medium: 'info', Low: 'mute' };
const locate = key => btn('Locate', 'locate', { key }, 'btn sm ghost', false, 'locate');
export function slaText(t) {
  if (t.status === 'resolved') return t.resolvedAt <= t.due ? 'Met' : 'Missed';
  const left = Math.round(t.due - G.t);
  return left >= 0 ? `${fmtDur(left)} left` : `Breached ${fmtDur(-left)} ago`;
}

// --------------------------------------------------------------- apps
const APP_RENDER = {
  home() {
    const lv = level();
    const att = attention();
    return html`
      ${head(`Shift overview`, `${fmtDate(gameDate(G.day))} · ${lv.title}`)}
      <div class="cards2">
        <div class="card">
          <h4>Your shift</h4>
          <dl class="kv">
            <dt>Clocked in</dt><dd>${G.hr.clockIn != null ? fmtTime(G.hr.clockIn) : 'Not yet'}</dd>
            <dt>Hours worked</dt><dd>${workedHours().toFixed(1)} h</dd>
            <dt>Energy</dt><dd>${Math.round(G.player.energy)}%</dd>
            <dt>Store</dt><dd>${G.t < CFG.OPEN ? 'Opens 09:00' : G.t < CFG.CLOSE ? 'Open until 17:00' : 'Closed'}</dd>
          </dl>
        </div>
        <div class="card">
          <h4>Today’s objectives</h4>
          ${(G.objectives || []).map(o => { const s = objectiveState(o); return html`<div class="obj ${s.done ? 'done' : ''}"><span>${o.text}</span>${bar(s.ratio, s.done ? 'good' : '')}<small>${s.label}</small></div>`; })}
        </div>
      </div>
      <div class="card">
        <h4>Needs attention <small>${att.length}</small></h4>
        ${att.length ? html`<ul class="att">${att.map(x => html`<li class="${x.k}">${raw(icon(x.ic))}<span>${x.text}</span>${btn('Go', 'go', { key: x.key }, 'btn sm')}</li>`)}</ul>` : empty('Nothing urgent. Walk the floor, restock, or do preventive maintenance.')}
      </div>
      <div class="card">
        <h4>Recent alerts</h4>
        <ul class="log">${(G.alerts || []).slice(0, 8).map(a => html`<li class="${a.kind}"><time>${fmtTime(a.t)}</time><span>${a.text}</span></li>`)}</ul>
      </div>`;
  },

  mail() {
    const sel = G.mail.find(m => m.id === OS.sel.mail);
    if (sel) {
      if (!sel.read) { sel.read = true; }
      const phish = sel.kind === 'phish';
      return html`
        <button class="back" data-act="mailback">${raw(icon('back'))}Inbox</button>
        <article class="mail-read">
          <h3>${sel.subject}</h3>
          <p class="from"><b>From:</b> ${sel.from}<br><b>Received:</b> ${fmtTime(sel.t)}</p>
          ${sel.body.map(p => html`<p>${p}</p>`)}
          ${sel.link ? html`<p>${btn(sel.link, 'link', { id: sel.id }, `btn ${sel.clicked ? 'ghost' : 'primary'}`, sel.clicked || sel.reported)}</p>` : ''}
          <div class="mail-actions">
            ${btn(sel.reported ? 'Reported' : 'Report phishing', 'phish', { id: sel.id }, 'btn sm ghost', sel.reported || sel.clicked || !online(), 'shield')}
            ${sel.clicked ? pill(phish ? 'You opened a phishing link' : 'Opened', 'crit') : ''}
          </div>
          <p class="tip">Genuine company mail comes from <b>@plormmart.com</b>. Look closely at the sender before you click.</p>
        </article>`;
    }
    return html`
      ${head('Mail', `${unread()} unread`)}
      <ul class="mail-list">${G.mail.map(m => html`<li><button class="${m.read ? '' : 'unread'}" data-act="mailsel" data-id="${m.id}">
        <b>${m.from.split(' <')[0]}</b><span>${m.subject}</span><time>${fmtTime(m.t)}</time></button></li>`)}</ul>
      ${G.mail.length ? '' : empty('No mail yet.')}`;
  },

  inv() {
    const rows = PRODUCTS.map(p => ({ p, s: G.inv[p.id], oo: onOrder(p.id) }))
      .filter(r => OS.invf === 'all' || (OS.invf === 'out' ? r.s.shelf === 0 : r.s.shelf / r.p.cap < 0.35))
      .sort((a, b) => a.s.shelf / a.p.cap - b.s.shelf / b.p.cap);
    const outN = PRODUCTS.filter(p => G.inv[p.id].shelf === 0).length;
    return html`
      ${head('Inventory (WMS)', 'Shelf, backroom and inbound stock for every item')}
      <div class="stats">
        <div><b>${pct(osa())}</b><span>On-shelf now</span></div>
        <div><b>${pct(osaAvg())}</b><span>Today’s average</span></div>
        <div class="${outN ? 'bad' : ''}"><b>${outN}</b><span>Out on shelf</span></div>
      </div>
      <div class="seg" role="group" aria-label="Filter">${[['all', 'All'], ['low', 'Low'], ['out', 'Out']].map(([k, n]) => html`<button class="${OS.invf === k ? 'on' : ''}" data-act="invf" data-f="${k}">${n}</button>`)}</div>
      <div class="scroll"><table class="tbl inv">
        <thead><tr><th>Item</th><th>Shelf</th><th class="num">Back</th><th class="num">Inbound</th><th></th></tr></thead>
        <tbody>${rows.map(({ p, s, oo }) => html`<tr class="${s.shelf === 0 ? 'out' : s.shelf / p.cap < 0.35 ? 'low' : ''}">
          <td><span class="sw" style="--c:${p.color}"></span><b>${p.name}</b><small>${SLOT[p.id].fx}</small></td>
          <td class="shelfcell">${bar(s.shelf / p.cap, s.shelf === 0 ? 'bad' : s.shelf / p.cap < 0.35 ? 'warn' : '')}<small>${s.shelf}/${p.cap}</small></td>
          <td class="num">${s.back}</td><td class="num">${oo || '—'}</td>
          <td>${locate(`slot:${p.id}`)}</td></tr>`)}</tbody>
      </table></div>
      <p class="tip">Backroom counts are what the records say. Receiving deliveries without counting them can leave phantom stock.</p>`;
  },

  proc() {
    const left = G.proc.budget - G.proc.spent;
    const po = OS.po;
    const p = P[po.sku];
    const cost = poCost(po.sku, po.cases, po.supplier);
    const next = TRUCKS.find(t => t - 30 >= G.t);
    return html`
      ${head('Purchasing', 'Raise purchase orders against today’s budget')}
      <div class="card">
        <div class="budget"><span>Budget left</span><b>${money(left)}</b>${bar(left / G.proc.budget, left < 60 ? 'warn' : 'good')}</div>
        <div class="form">
          <label for="po-sku">Item</label>
          <select id="po-sku" data-k="sku">${PRODUCTS.slice().sort((a, b) => G.inv[a.id].back - G.inv[b.id].back).map(x => html`<option value="${x.id}" ${x.id === po.sku ? 'selected' : ''}>${x.name} · back ${G.inv[x.id].back}</option>`)}</select>
          <label>Cases <small>(${p.caseQty} per case)</small></label>
          <div class="stepper">${btn('−', 'pocases', { d: -1 }, 'btn sm ghost')}<b>${po.cases}</b>${btn('+', 'pocases', { d: 1 }, 'btn sm ghost')}</div>
          <label>Supplier</label>
          <div class="seg col">${Object.entries(SUPPLIERS).map(([k, s]) => html`<button class="${po.supplier === k ? 'on' : ''}" data-act="posup" data-s="${k}"><b>${s.name}</b><small>${k === 'std' ? (next ? `Truck at ${fmtTime(next)}` : 'No more trucks today') : s.note} · ${money(poCost(po.sku, po.cases, k))}</small></button>`)}</div>
          <div class="row-end"><span class="cost">Total <b>${money(cost)}</b></span>${btn('Submit PO', 'posubmit', {}, 'btn primary', !online() || cost > left || (po.supplier === 'std' && !next))}</div>
        </div>
      </div>
      <div class="card">
        <h4>Purchase orders</h4>
        ${G.proc.pos.length ? html`<ul class="polist">${G.proc.pos.slice().reverse().map(o => html`<li>
          <b>${o.id}</b>${pill(o.status === 'arrived' ? 'At dock' : o.status === 'received' ? 'Received' : 'Ordered', o.status === 'arrived' ? 'warn' : o.status === 'received' ? 'ok' : 'info')}
          <span>${o.lines.map(l => `${l.cases}× ${P[l.sku].name}`).join(', ')}</span>
          <small>${o.note || SUPPLIERS[o.supplier].name}${o.eta && o.status === 'ordered' ? ` · due ${fmtTime(o.eta)}` : ''}${o.cost ? ` · ${money(o.cost)}` : ''}</small>
          ${o.status === 'arrived' ? locate('dock') : ''}</li>`)}</ul>` : empty('No purchase orders yet.')}
        <p class="tip">Scheduled trucks: ${TRUCKS.map(fmtTime).join(' and ')}. Standard orders must be in 30 minutes before.</p>
      </div>`;
  },

  cmms() {
    const sub = OS.sub.cmms;
    const wos = activeWOs();
    const done = G.cmms.wos.filter(w => w.status === 'done');
    const body = {
      wo: () => html`${wos.length ? wos.map(woCard) : empty('No open work orders. Good time for preventive maintenance.')}
        ${done.length ? html`<h4 class="sep">Closed today</h4>${done.map(w => html`<div class="mini">${w.id} · ${A[w.asset].name} · ${w.title} · ${fmtTime(w.doneAt)}</div>`)}` : ''}`,
      assets: () => html`<div class="scroll"><table class="tbl">
        <thead><tr><th>Asset</th><th>Status</th><th>Health</th><th class="num">Reading</th><th></th></tr></thead>
        <tbody>${ASSETS.map(a => { const st = G.cmms.assets[a.id]; return html`<tr class="${st.status !== 'ok' ? 'out' : ''}">
          <td><b>${a.id}</b><small>${a.name.replace(a.id, '').trim() || a.area}</small></td>
          <td>${pill(st.status === 'ok' ? 'Running' : 'Fault', st.status === 'ok' ? 'ok' : 'crit')}</td>
          <td>${bar(st.health / 100, st.health < 35 ? 'bad' : st.health < 60 ? 'warn' : 'good')}</td>
          <td class="num">${st.temp != null ? `${st.temp.toFixed(1)} °C` : a.type === 'hvac' ? `${G.env.storeTemp.toFixed(1)} °C` : '—'}</td>
          <td>${locate(`asset:${a.id}`)}</td></tr>`; })}</tbody></table></div>`,
      pm: () => html`${G.cmms.wos.filter(w => w.type === 'PM').map(w => html`<div class="card wo">
          <div class="wo-top"><b>${w.id}</b>${pill(w.status === 'done' ? 'Done' : w.status === 'overdue' ? 'Overdue' : `Due ${fmtTime(w.due)}`, w.status === 'done' ? 'ok' : w.status === 'overdue' ? 'crit' : 'info')}</div>
          <p><b>${w.title}</b> on ${A[w.asset].name}</p>
          ${w.part ? html`<p class="small">Needs: ${PARTS[w.part].name} (cabinet ${G.cmms.parts[w.part] || 0})</p>` : ''}
          ${w.status !== 'done' ? locate(`asset:${w.asset}`) : ''}</div>`)}
        <p class="tip">Preventive maintenance restores an asset to full health. Done before a breakdown, it stops the breakdown.</p>`,
      parts: () => html`<div class="scroll"><table class="tbl">
        <thead><tr><th>Part</th><th class="num">Cabinet</th><th class="num">On you</th><th class="num">Inbound</th><th></th></tr></thead>
        <tbody>${Object.entries(PARTS).map(([k, p]) => html`<tr class="${(G.cmms.parts[k] || 0) === 0 ? 'low' : ''}">
          <td><b>${p.name}</b><small>${money(p.cost)}</small></td><td class="num">${G.cmms.parts[k] || 0}</td>
          <td class="num">${G.player.belt.parts[k] || 0}</td><td class="num">${G.cmms.partOrders.filter(o => o.part === k && !o.done).length || '—'}</td>
          <td>${btn('Order express', 'orderpart', { part: k }, 'btn sm ghost', !online())}</td></tr>`)}</tbody></table></div>`,
    }[sub]();
    return html`
      ${head('Maintenance (CMMS)', 'Work orders, assets, preventive maintenance and spare parts')}
      ${subtabs('cmms', [['wo', 'Work orders', wos.length], ['assets', 'Assets'], ['pm', 'PM schedule', pmsDue().length], ['parts', 'Parts']])}
      ${body}`;
  },

  itsm() {
    const sub = OS.sub.itsm;
    const open = openTickets();
    const body = {
      queue: () => {
        const sel = ticketById(OS.sel.itsm);
        if (sel) return ticketDetail(sel);
        const closed = G.itsm.tickets.filter(t => t.status === 'resolved');
        return html`
          ${open.length ? html`<ul class="tlist">${open.map(t => html`<li><button data-act="tsel" data-id="${t.id}" class="${t.breached ? 'breach' : ''}">
            ${pill(t.triaged ? `P${t.priority}` : 'New', t.triaged ? PRIO_K[t.priority] : 'new')}
            <b>${t.id}</b><span>${t.title}</span>
            <small>${t.ci || t.kind} · ${t.status} · ${slaText(t)}</small>
            ${bar(Math.max(0, (t.due - G.t) / SLA[t.truePriority]), t.breached ? 'bad' : (t.due - G.t) / SLA[t.truePriority] < 0.3 ? 'warn' : 'good')}
          </button></li>`)}</ul>` : empty('Queue is empty. Nice.')}
          ${closed.length ? html`<h4 class="sep">Resolved today</h4>${closed.map(t => html`<div class="mini">${t.id} · ${t.title} · ${slaText(t)}</div>`)}` : ''}`;
      },
      kb: () => {
        const q = OS.kbq.toLowerCase();
        const list = KB.filter(k => !q || (k.title + k.body).toLowerCase().includes(q));
        return html`<input class="search" type="search" id="kb-q" data-k="kbq" placeholder="Search the knowledge base" value="${OS.kbq}">
          ${list.map(k => html`<article class="kb" id="${k.id}"><h4>${k.id} · ${k.title}</h4><p>${k.body}</p><p class="small"><b>Fix:</b> ${IT_ACTIONS[k.fix]}</p></article>`)}
          ${list.length ? '' : empty('No matching articles.')}`;
      },
      cmdb: () => html`<div class="scroll"><table class="tbl">
          <thead><tr><th>Item</th><th>Status</th><th class="num">Incidents today</th><th></th></tr></thead>
          <tbody>${CIS.map(c => { const s = G.itsm.cis[c.id]; return html`<tr class="${s.effect ? 'out' : ''}">
            <td><b>${c.id}</b><small>${c.name}${s.fixed ? ' · known error fixed' : ''}</small></td>
            <td>${pill(s.effect ? 'Down' : 'OK', s.effect ? 'crit' : 'ok')}</td><td class="num">${s.count}</td>
            <td>${canRaiseProblem(c.id) ? btn('Raise problem', 'prb', { ci: c.id }, 'btn sm', !online()) : locate(`ci:${c.id}`)}</td></tr>`; })}</tbody></table></div>
        <div class="card"><h4>IT supplies in the office</h4>
          <ul class="supplies">${Object.entries(SUPPLIES).map(([k, s]) => html`<li><span>${s.name}</span><b>${G.itsm.supplies[k] || 0}</b>${btn('Order', 'osup', { k }, 'btn sm ghost', !online())}</li>`)}</ul></div>`,
      problems: () => html`${G.itsm.problems.length ? G.itsm.problems.map(p => html`<div class="card wo">
          <div class="wo-top"><b>${p.id}</b>${pill(p.status === 'open' ? 'Investigating' : 'Root cause fixed', p.status === 'open' ? 'warn' : 'ok')}</div>
          <p>Repeat failures on <b>${p.ci}</b> (${CI[p.ci].name})</p>
          ${p.status === 'open' ? btn('Find root cause', 'rca', { id: p.id }, 'btn sm primary', !online()) : html`<p class="small">${p.rootCause}</p>`}</div>`)
        : empty('No problems. Raise one from the CMDB when the same device fails twice.')}`,
    }[sub]();
    return html`
      ${head('IT service (ITSM)', 'Incidents, requests, knowledge base, CMDB and problems')}
      ${subtabs('itsm', [['queue', 'Queue', open.length], ['kb', 'Knowledge'], ['cmdb', 'CMDB'], ['problems', 'Problems', G.itsm.problems.filter(p => p.status === 'open').length]])}
      ${body}`;
  },

  crm() {
    const cases = G.crm.cases;
    return html`
      ${head('Customers (CRM)', 'Satisfaction, service desk cases and what shoppers say')}
      <div class="stats">
        <div class="${csat() < 60 ? 'bad' : ''}"><b>${Math.round(csat())}</b><span>CSAT</span></div>
        <div><b>${G.kpi.custServed}</b><span>Served</span></div>
        <div class="${G.kpi.custLost ? 'bad' : ''}"><b>${G.kpi.custLost}</b><span>Walked out</span></div>
      </div>
      <div class="card"><h4>Service desk</h4>
        ${cases.length ? html`<ul class="polist">${cases.map(c => html`<li><b>${c.id}</b>${pill(c.status === 'waiting' ? 'Waiting' : c.status === 'done' ? (c.decision === c.correct ? 'By policy' : 'Off policy') : 'Gave up', c.status === 'waiting' ? 'warn' : c.status === 'done' && c.decision === c.correct ? 'ok' : 'crit')}
          <span>${c.name}: ${c.type === 'price' ? 'price dispute' : `return of ${P[c.sku].name}`}</span>${c.status === 'waiting' ? locate('desk') : ''}</li>`)}</ul>` : empty('No cases yet today.')}
      </div>
      <div class="card"><h4>Store policy</h4><ol class="policy">${POLICY.map(p => html`<li>${p}</li>`)}</ol></div>
      <div class="card"><h4>Shopper feedback</h4>
        <ul class="feed">${G.crm.feedback.slice(0, 12).map(f => html`<li class="${f.mood >= 70 ? 'good' : f.mood < 40 ? 'bad' : ''}"><b>${f.mood}</b><span>“${f.text}”</span><small>${f.name} · ${fmtTime(f.t)}</small></li>`)}</ul>
        ${G.crm.feedback.length ? '' : empty('Feedback appears as shoppers leave.')}</div>`;
  },

  hr() {
    const sub = OS.sub.hr;
    const li = levelIndex(), lv = LEVELS[li], nx = LEVELS[li + 1];
    const body = {
      time: () => html`<div class="card"><dl class="kv">
          <dt>Clock in</dt><dd>${G.hr.clockIn != null ? fmtTime(G.hr.clockIn) : '—'}${G.hr.late ? html` ${pill(`${G.hr.late} min late`, 'crit')}` : ''}</dd>
          <dt>Breaks</dt><dd>${G.hr.breaks.length ? G.hr.breaks.map(b => `${fmtTime(b.start)}–${fmtTime(b.end)}`).join(', ') : 'None yet'}</dd>
          <dt>Hours so far</dt><dd>${workedHours().toFixed(2)} h at ${money(wage())}/h</dd>
          <dt>Energy</dt><dd>${bar(G.player.energy / 100, G.player.energy < 25 ? 'bad' : 'good')}</dd>
          <dt>Coffees</dt><dd>${G.hr.coffees}</dd></dl></div>
        <p class="tip">Shifts over six hours include a 30-minute break between 11:00 and 15:00 (break room table). Below 25% energy you walk and repair slower.</p>`,
      career: () => html`<div class="card career">
          <p class="lv">${lv.title}</p>
          <p>${CAREER.xp} XP${nx ? ` · ${nx.xp - CAREER.xp} XP to ${nx.title}` : ' · top of the ladder'}</p>
          ${nx ? bar((CAREER.xp - lv.xp) / (nx.xp - lv.xp), 'good') : ''}
          <ol class="ladder">${LEVELS.map((l, i) => html`<li class="${i <= li ? 'on' : ''}"><b>${l.title}</b><span>${money(l.wage)}/h · ${l.perkText}</span></li>`)}</ol>
          ${G.mode !== 'career' ? html`<p class="tip">Quick shifts do not count towards your career.</p>` : ''}</div>`,
      training: () => html`${COURSES.map(c => html`<div class="card course"><div><b>${c.title}</b><small>${c.qs.length} questions · +${c.xp} XP</small></div>
          ${CAREER.training[c.id] ? pill('Certified', 'ok') : btn('Start', 'course', { id: c.id }, 'btn sm primary')}</div>`)}`,
      pay: () => html`${CAREER.history.length ? html`<div class="scroll"><table class="tbl">
          <thead><tr><th>Day</th><th>Grade</th><th class="num">Score</th><th class="num">Sales</th><th class="num">Pay</th></tr></thead>
          <tbody>${CAREER.history.slice().reverse().map(h => html`<tr><td>Day ${h.day}</td><td>${h.grade}</td><td class="num">${h.score}</td><td class="num">${money(h.sales || 0)}</td><td class="num">${money(h.pay)}</td></tr>`)}</tbody></table></div>
          <p class="tip">Career earnings: ${money(CAREER.totalPay || 0)}</p>` : empty('Your first payslip arrives after today’s review.')}`,
    }[sub]();
    return html`${head('People (HR)', 'Timesheet, career ladder, training and payslips')}
      ${subtabs('hr', [['time', 'Timesheet'], ['career', 'Career'], ['training', 'Training'], ['pay', 'Payslips']])}${body}`;
  },

  kpi() {
    const cats = categoryScores();
    const tot = totalScore(cats);
    return html`
      ${head('Performance', 'Live scorecard: this is what your review will use')}
      <div class="grade"><b>${gradeOf(tot)}</b><span>${Math.round(tot)} / 100 projected</span></div>
      <ul class="cats">${cats.map(c => html`<li><span>${c.name}<small>${c.w}%</small></span>${bar(c.s / 100, c.s < 55 ? 'bad' : c.s < 75 ? 'warn' : 'good')}<b>${Math.round(c.s)}</b></li>`)}</ul>
      <div class="stats">
        <div><b>${money(G.kpi.revenue)}</b><span>Sales</span></div>
        <div><b>${avgWait().toFixed(1)}</b><span>Avg wait (min)</span></div>
        <div><b>${Math.round(mttr())}</b><span>MTTR (min)</span></div>
      </div>`;
  },
};

function woCard(w) {
  const st = G.cmms.assets[w.asset];
  const have = w.part ? (G.player.belt.parts[w.part] || 0) : 0, cab = w.part ? (G.cmms.parts[w.part] || 0) : 0;
  return html`<div class="card wo ${w.prio === 'Emergency' ? 'em' : ''}">
    <div class="wo-top"><b>${w.id}</b>${pill(w.prio, WO_K[w.prio])}${pill(w.type === 'PM' ? `PM · due ${fmtTime(w.due)}` : w.status, w.status === 'in progress' ? 'info' : 'mute')}</div>
    <p><b>${A[w.asset].name}</b>: ${w.title}</p>
    <p class="small">${w.reporter} · opened ${fmtTime(w.createdAt)}${st.temp != null && w.type === 'CM' ? ` · now ${st.temp.toFixed(1)} °C` : ''}</p>
    ${w.part ? html`<p class="small">Part: ${PARTS[w.part].name} · ${have ? pill('On your belt', 'ok') : cab ? pill(`${cab} in cabinet`, 'info') : pill('Out of stock: order it', 'crit')}</p>` : html`<p class="small">No parts needed</p>`}
    <div class="row">${locate(`asset:${w.asset}`)}${!have && !cab && w.part ? btn('Order part', 'orderpart', { part: w.part }, 'btn sm', !online()) : ''}</div></div>`;
}

function ticketDetail(t) {
  const tri = OS.tri.id === t.id ? OS.tri : (OS.tri = { id: t.id, impact: null, urgency: null });
  const kb = KB.find(k => k.id === t.kb);
  const net = online();
  let remote = '';
  if (t.status !== 'resolved' && t.triaged) {
    if (t.kind === 'request') {
      const cands = STAFF.filter(s => s.name.split(' ')[0] === STAFF.find(x => x.id === t.who).name.split(' ')[0]);
      remote = html`<div class="card"><h4>Verify identity, then reset</h4><p class="small">Request says: ${t.hint}. Pick the matching directory record.</p>
        <ul class="verify">${cands.map(s => html`<li><button class="${OS.verify === s.id ? 'on' : ''}" data-act="verify" data-emp="${s.id}"><b>${s.name}</b><span>${s.id} · ${s.role} · ${s.dept}</span></button></li>`)}</ul>
        ${btn('Reset password', 'doreset', { id: t.id }, 'btn primary', !OS.verify || !net)}</div>`;
    } else if (t.kind === 'security') {
      remote = html`<div class="card"><h4>Contain it</h4>${btn('Reset my password & sign out all sessions', 'secfix', { id: t.id }, 'btn primary', !net)}</div>`;
    } else if (canRemoteFix(t)) {
      remote = html`<div class="card"><h4>Remote fix (Senior perk)</h4>${btn(IT_ACTIONS[t.fix], 'remotefix', { id: t.id }, 'btn primary', !net)}</div>`;
    }
  }
  return html`
    <button class="back" data-act="tback">${raw(icon('back'))}Queue</button>
    <article class="ticket">
      <div class="wo-top"><b>${t.id}</b>${pill(t.triaged ? `P${t.priority}` : 'Untriaged', t.triaged ? PRIO_K[t.priority] : 'new')}${pill(t.status, 'mute')}</div>
      <h3>${t.title}</h3>
      <p>${t.desc}</p>
      <dl class="kv"><dt>Reported by</dt><dd>${t.reporter} at ${fmtTime(t.createdAt)}</dd>${t.ci ? html`<dt>Config item</dt><dd>${t.ci} · ${CI[t.ci].name}</dd>` : ''}<dt>SLA</dt><dd>${slaText(t)}</dd></dl>
      ${!t.triaged && t.status !== 'resolved' ? triageForm(tri, net) : ''}
      ${remote}
      ${t.ci && t.kind === 'incident' && t.status !== 'resolved' ? html`<div class="row">${locate(`ci:${t.ci}`)}${btn('Escalate to vendor', 'vendor', { id: t.id }, 'btn sm ghost', !net || t.status === 'escalated' || !t.triaged)}</div>` : ''}
      ${kb ? html`<details class="kb"><summary>${kb.id} · ${kb.title}</summary><p>${kb.body}</p></details>` : ''}
      ${t.notes.length ? html`<h4 class="sep">Work notes</h4><ul class="log">${t.notes.map(n => html`<li><span>${n}</span></li>`)}</ul>` : ''}
    </article>`;
}

export function triageForm(tri, net = true) {
  const imp = [['H', 'High', 'Whole store or many customers'], ['M', 'Medium', 'One lane, team or area'], ['L', 'Low', 'One person, not customer-facing']];
  const urg = [['H', 'High', 'Losing sales or unsafe right now'], ['M', 'Medium', 'Degraded, workaround exists'], ['L', 'Low', 'Can wait']];
  const pr = tri.impact && tri.urgency ? PRIORITY[tri.impact + tri.urgency] : null;
  return html`<div class="card triage"><h4>Triage</h4>
    <p class="small">Impact</p><div class="seg">${imp.map(([k, n, d]) => html`<button class="${tri.impact === k ? 'on' : ''}" data-act="imp" data-v="${k}" title="${d}"><b>${n}</b><small>${d}</small></button>`)}</div>
    <p class="small">Urgency</p><div class="seg">${urg.map(([k, n, d]) => html`<button class="${tri.urgency === k ? 'on' : ''}" data-act="urg" data-v="${k}" title="${d}"><b>${n}</b><small>${d}</small></button>`)}</div>
    <div class="row-end"><span class="cost">${pr ? html`Priority <b>P${pr}</b> · SLA ${fmtDur(SLA[pr])}` : 'Pick impact and urgency'}</span>${btn('Set priority', 'triage', {}, 'btn primary', !pr || !net)}</div></div>`;
}

function attention() {
  const out = [];
  const n1 = lane1Waiting();
  if (n1 && G.lanes[1].open) out.push({ k: n1 > 2 ? 'crit' : 'warn', ic: 'cart', text: `${n1} waiting at Lane 1`, key: 'lane1' });
  const st2 = laneStall(2);
  if (st2) out.push({ k: 'warn', ic: 'cart', text: `Lane 2: ${st2}`, key: 'lane2eq' });
  for (const w of activeWOs().filter(w => w.type === 'CM')) out.push({ k: WO_K[w.prio] === 'crit' ? 'crit' : 'warn', ic: 'wrench', text: `${w.id} ${A[w.asset].name}: ${w.title}`, key: `asset:${w.asset}` });
  for (const t of openTickets()) out.push({ k: t.truePriority <= 2 ? 'crit' : 'warn', ic: 'ticket', text: `${t.id} ${t.title} (${slaText(t)})`, key: t.ci && t.kind === 'incident' ? `ci:${t.ci}` : 'itsm' });
  if (dockPOs().length) out.push({ k: 'info', ic: 'truck', text: `${dockPOs().length} delivery waiting at the dock`, key: 'dock' });
  for (const c of waitingCases()) out.push({ k: 'warn', ic: 'chat', text: `${c.name} waiting at the service desk`, key: 'desk' });
  for (const p of PRODUCTS.filter(p => G.inv[p.id].shelf === 0).slice(0, 4)) out.push({ k: 'warn', ic: 'box', text: `${p.name} is out on the shelf`, key: `slot:${p.id}` });
  for (const w of pmsDue().filter(w => w.status === 'overdue' || w.due - G.t < 60)) out.push({ k: 'info', ic: 'wrench', text: `PM ${w.title} on ${w.asset} ${w.status === 'overdue' ? 'overdue' : `due ${fmtTime(w.due)}`}`, key: `asset:${w.asset}` });
  for (const s of G.spills || []) out.push({ k: 'warn', ic: 'drop', text: 'Spill on the sales floor', key: `spill:${s.id}` });
  return out.slice(0, 12);
}

// --------------------------------------------------------------- events
function onInput(e) {
  const t = e.target;
  if (t.dataset.k === 'sku') { OS.po.sku = t.value; render(true); }
  if (t.dataset.k === 'kbq') { OS.kbq = t.value; render(true); }
}

function onClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const d = b.dataset;
  sfx('click');
  switch (d.act) {
    case 'app': OS.app = d.app; el.main.scrollTop = 0; if (d.app === 'itsm') OS.sel.itsm = null; if (d.app === 'mail') OS.sel.mail = null; break;
    case 'sub': OS.sub[d.app] = d.sub; OS.sel.itsm = null; el.main.scrollTop = 0; break;
    case 'locate': emit('locate', d.key); return;
    case 'go':
      if (d.key === 'itsm') { OS.app = 'itsm'; OS.sub.itsm = 'queue'; OS.sel.itsm = null; break; }
      emit('goto', d.key); return;
    case 'mailsel': OS.sel.mail = d.id; el.main.scrollTop = 0; break;
    case 'mailback': OS.sel.mail = null; break;
    case 'phish': reportPhish(G.mail.find(m => m.id === d.id)); break;
    case 'link': clickLink(G.mail.find(m => m.id === d.id)); break;
    case 'invf': OS.invf = d.f; break;
    case 'pocases': OS.po.cases = Math.max(1, Math.min(6, OS.po.cases + Number(d.d))); break;
    case 'posup': OS.po.supplier = d.s; break;
    case 'posubmit': { const r = createPO(OS.po.sku, OS.po.cases, OS.po.supplier); if (!r.ok) toast(r.msg, 'warn'); break; }
    case 'orderpart': { const r = orderPart(d.part); if (!r.ok) toast(r.msg, 'warn'); break; }
    case 'osup': { const r = orderSupply(d.k); if (!r.ok) toast(r.msg, 'warn'); break; }
    case 'tsel': OS.sel.itsm = d.id; OS.verify = null; el.main.scrollTop = 0; break;
    case 'tback': OS.sel.itsm = null; break;
    case 'imp': OS.tri.impact = d.v; break;
    case 'urg': OS.tri.urgency = d.v; break;
    case 'triage': { const t = ticketById(OS.tri.id); if (t) { const r = triage(t, OS.tri.impact, OS.tri.urgency); toast(r.ok ? `Triaged as P${r.p}. Correct.` : `You picked P${r.p}; the service desk lead set P${r.truth}.`, r.ok ? 'ok' : 'warn'); } break; }
    case 'verify': OS.verify = d.emp; break;
    case 'doreset': { const t = ticketById(d.id); if (t) resetPassword(t, OS.verify); OS.verify = null; break; }
    case 'secfix': { const t = ticketById(d.id); if (t) resolve(t, 'Password reset and all sessions revoked.'); break; }
    case 'remotefix': { const t = ticketById(d.id); if (t) attemptFix(t, t.fix); break; }
    case 'vendor': { const t = ticketById(d.id); if (t) attemptFix(t, 'vendor'); break; }
    case 'prb': raiseProblem(d.ci); OS.sub.itsm = 'problems'; break;
    case 'rca': emit('ui:rca', d.id); break;
    case 'course': emit('ui:quiz', d.id); break;
  }
  render(true);
}
void R; void html; void SLOT;
