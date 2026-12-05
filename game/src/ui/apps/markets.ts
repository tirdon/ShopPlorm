// PlormOS → Markets: commodity indices, PlormEx (with trading), your wallet and the ESPP, and the compute engine that
// runs the agent-based market (GDD sections 7 and 9). Trading is personal, so it works from the handheld.
import { G } from '../../core/state.ts';
import { P } from '../../data/catalog.ts';
import { html, raw, fmtTime } from '../../core/util.ts';
import { toast } from '../../core/bus.ts';
import { icon } from '../icons.ts';
import { registerApp, ui, OS } from '../os.ts';
import { gpu } from '../../world/scene.ts';
import { INSTRUMENTS, COMMODITIES, STOCKS, IDX, EXPOSURE, fmtPrice, type Instrument } from '../../markets/instruments.ts';
import { changeToday, plx, isOpen, avgPrice } from '../../markets/market.ts';
import { wallet, trade, setEspp, quote, holdingsValue, netWorth, unrealised, COMMISSION, ESPP_RATE, ESPP_DISCOUNT } from '../../markets/wallet.ts';
import { valueAtRisk } from '../../fin/treasury.ts';
import { compute } from '../../gpu/engine.ts';
import { fmt } from '../../fin/money.ts';
import { sparkline, lineChart, meter, tableView } from '../viz.ts';

const st = { comm: 'COFFEE', stock: 'PLRM', qty: 10, var: null as null | { var95: number; worst: number; paths: number; at: number }, varBusy: false, still: false };
const HOURS = [540, 660, 780, 900, 1020];

const chg = (i: number) => {
  const c = changeToday(i);
  const up = c >= 0;
  return html`<span class="delta ${Math.abs(c) < 0.00005 ? '' : up ? 'up' : 'down'}">${raw(icon(up ? 'up' : 'down'))}${up ? '+' : '−'}${Math.abs(c * 100).toFixed(2)}%</span>`;
};
const status = () => (G.mkt?.status === 'open' ? ui.pill('Market open', 'ok') : G.mkt?.status === 'pre' ? ui.pill('Opens 09:00', 'info') : ui.pill('Closed', 'mute'));

/** The LED board: every price and today's change, scrolling. Moving text needs a way to stop it, so it has a pause
 *  button (and stands still for anyone who asks the system for reduced motion). */
function ticker() {
  const items = INSTRUMENTS.map((x, i) => {
    const c = changeToday(i), up = c >= 0;
    return `<span class="led-i"><b>${x.id}</b> ${fmtPrice(x, G.mkt.px[i])} <em class="${Math.abs(c) < 0.00005 ? '' : up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(c * 100).toFixed(1)}%</em></span>`;
  }).join('');
  return html`<div class="led ${st.still ? 'still' : ''}">
    <div class="led-win" role="marquee" aria-label="Ticker: every price and its change today"><div class="led-run"><span>${raw(items)}</span><span aria-hidden="true">${raw(items)}</span></div></div>
    <button type="button" class="led-btn" data-act="mkt:still" aria-label="${st.still ? 'Play the ticker' : 'Pause the ticker'}" aria-pressed="${st.still ? 'true' : 'false'}">${raw(icon(st.still ? 'play' : 'pause'))}</button>
  </div>`;
}

function bigChart(x: Instrument) {
  const i = IDX[x.id];
  const vals = G.mkt.hist[i];
  return html`${raw(lineChart({
    vals, times: G.mkt.times, w: ui.chartWidth(), label: `${x.name} (${x.id}) today, ${x.unit}`, tx: HOURS,
    fmt: v => fmtPrice(x, v), tfmt: t => fmtTime(t), ref: { v: G.mkt.prevClose[i], label: 'Yesterday’s close' },
  }))}${raw(tableView(`${x.id} every 30 minutes`, ['Time', 'Price'], G.mkt.times.map((t, k) => [t, k] as const).filter(([t], k, a) => t % 30 === 0 || k === a.length - 1).map(([t, k]) => [fmtTime(t), fmtPrice(x, vals[k])])))}`;
}

function commTab() {
  const x = INSTRUMENTS[IDX[st.comm]];
  const drives = Object.entries(EXPOSURE).filter(([, ex]) => ex.some(([c]) => c === x.id)).map(([sku, ex]) => `${P[sku].name} ${Math.round(ex.find(([c]) => c === x.id)![1] * 100)}%`);
  const news = G.mkt.news.filter(n => n.applied).slice().reverse();
  return html`
    <div class="scroll"><table class="tbl ticker">
      <thead><tr><th>Index</th><th class="num">Price</th><th class="num">Today</th><th>Trend</th></tr></thead>
      <tbody>${COMMODITIES.map(c => { const i = IDX[c.id]; return html`<tr class="${st.comm === c.id ? 'sel' : ''}">
        <td><button class="rowbtn" data-act="mkt:comm" data-id="${c.id}"><b>${c.id}</b><small>${c.name} · ${c.unit}</small></button></td>
        <td class="num">${fmtPrice(c, G.mkt.px[i])}</td><td class="num">${chg(i)}</td>
        <td>${raw(sparkline(G.mkt.hist[i], `${c.id} today`))}</td></tr>`; })}</tbody></table></div>
    <div class="card"><h4>${x.name} <small>${x.id} · ${x.unit}</small></h4>
      ${bigChart(x)}
      <p class="small">${x.blurb}${drives.length ? ` Share of product cost that follows it: ${drives.join(', ')}.` : ''} Day average so far ${fmtPrice(x, avgPrice(IDX[x.id]))}.</p></div>
    <div class="card"><h4>Market news today</h4>
      ${news.length ? html`<ul class="log">${news.map(n => html`<li><time>${fmtTime(n.at)}</time><span><b>${n.inst}</b> ${n.head}. ${n.body}</span></li>`)}</ul>` : ui.empty('No news yet today.')}</div>`;
}

function exTab() {
  const x = INSTRUMENTS[IDX[st.stock]];
  const w = wallet();
  const q = quote(x.id);
  const h = w?.holdings[x.id];
  const idx = plx(), prev = plx(G.mkt.prevClose);
  const up = idx >= prev;
  return html`
    <div class="stats">
      <div><b>${idx.toFixed(1)}</b><span>PLX-8 index</span></div>
      <div><b><span class="delta ${up ? 'up' : 'down'}">${raw(icon(up ? 'up' : 'down'))}${up ? '+' : '−'}${Math.abs((idx / prev - 1) * 100).toFixed(2)}%</span></b><span>Today</span></div>
      <div><b>${G.mkt.status === 'open' ? 'Open' : G.mkt.status === 'pre' ? '09:00' : 'Closed'}</b><span>PlormEx</span></div>
    </div>
    <div class="scroll"><table class="tbl ticker">
      <thead><tr><th>Ticker</th><th class="num">Price</th><th class="num">Today</th><th>Trend</th><th class="num">You hold</th></tr></thead>
      <tbody>${STOCKS.map(s => { const k = IDX[s.id]; const mine = w?.holdings[s.id]?.qty; return html`<tr class="${st.stock === s.id ? 'sel' : ''}">
        <td><button class="rowbtn" data-act="mkt:stock" data-id="${s.id}"><b>${s.id}</b><small>${s.name}</small></button></td>
        <td class="num">${fmtPrice(s, G.mkt.px[k])}</td><td class="num">${chg(k)}</td>
        <td>${raw(sparkline(G.mkt.hist[k], `${s.id} today`))}</td><td class="num">${mine ? mine.toFixed(mine % 1 ? 3 : 0) : '—'}</td></tr>`; })}</tbody></table></div>
    <div class="card"><h4>${x.name} <small>${x.id}</small></h4>
      ${bigChart(x)}
      <p class="small">${x.blurb}</p>
      ${w ? html`<div class="trade">
        <div><span class="small">Bid</span><b>$${q.bid.toFixed(2)}</b></div><div><span class="small">Ask</span><b>$${q.ask.toFixed(2)}</b></div>
        <div class="fld"><span id="mkt-qty-l">Shares</span><div class="stepper" role="group" aria-labelledby="mkt-qty-l">
          <button type="button" class="btn" data-act="mkt:qty" data-d="-1" aria-label="One share fewer" ${st.qty <= 1 ? 'disabled' : ''}>−</button>
          <input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" data-k="mkt:qty" value="${st.qty}" aria-labelledby="mkt-qty-l">
          <button type="button" class="btn" data-act="mkt:qty" data-d="1" aria-label="One share more" ${st.qty >= 5000 ? 'disabled' : ''}>+</button></div></div>
        <div class="trade-go">
          ${ui.btn(`Buy · ${fmt(Math.round(q.ask * st.qty * 100) + COMMISSION)}`, 'mkt:buy', {}, 'btn primary', !isOpen() || !ui.online())}
          ${ui.btn(`Sell · ${fmt(Math.max(0, Math.round(q.bid * st.qty * 100) - COMMISSION))}`, 'mkt:sell', {}, 'btn', !isOpen() || !ui.online() || !h || h.qty < st.qty)}</div>
      </div>
      ${!isOpen() ? ui.banner('info', 'lock', 'PlormEx is closed.', 'It trades from 09:00 to 17:00. Prices still show the last trade.') : ''}
      <p class="small">Cash ${fmt(w.cash)}${h ? ` · you hold ${h.qty.toFixed(h.qty % 1 ? 3 : 0)} at ${fmt(Math.round(h.cost / h.qty))} average` : ''}. Market orders: 0.1% spread and a $1 commission. Long only.</p>`
        : html`<p class="tip">The title-screen demo has no wallet. Start a shift to trade.</p>`}
    </div>`;
}

function walletTab() {
  const w = wallet();
  if (!w) return ui.empty('Start a shift to see your wallet.');
  const hv = holdingsValue(w), nw = netWorth(w), pl = unrealised(w);
  const rows = Object.entries(w.holdings);
  const quick = G.mode === 'quick';
  return html`
    ${quick ? html`<div class="banner info">${raw(icon('info'))}<span>Quick shift: this is a practice copy of your wallet. Nothing here changes your career.</span></div>` : ''}
    <div class="stats">
      <div><b>${fmt(w.cash)}</b><span>Cash</span></div>
      <div><b>${fmt(hv)}</b><span>Shares</span></div>
      <div><b>${fmt(nw)}</b><span>Net worth</span></div>
    </div>
    <div class="card espp"><h4>${raw(icon('trend'))} Employee share plan (ESPP) ${w.espp ? ui.pill('Enrolled', 'ok') : ''}</h4>
      <p>Every pay day, ${Math.round(ESPP_RATE * 100)}% of your gross pay buys PlormMart (PLRM) at ${Math.round(ESPP_DISCOUNT * 100)}% below the closing price.</p>
      ${ui.btn(w.espp ? 'Leave the ESPP' : 'Join the ESPP', 'mkt:espp', {}, w.espp ? 'btn ghost' : 'btn primary')}</div>
    <div class="card"><h4>Holdings ${pl ? html`<small>${pl >= 0 ? '+' : ''}${fmt(pl)} unrealised</small>` : ''}</h4>
      ${rows.length ? html`<div class="scroll"><table class="tbl"><thead><tr><th>Ticker</th><th class="num">Shares</th><th class="num">Avg cost</th><th class="num">Price</th><th class="num">Value</th><th class="num">Gain</th></tr></thead>
        <tbody>${rows.map(([t, h]) => { const p = G.mkt.px[IDX[t]], v = Math.round(h.qty * p * 100); return html`<tr><td><b>${t}</b></td><td class="num">${h.qty.toFixed(h.qty % 1 ? 3 : 0)}</td>
          <td class="num">${fmt(Math.round(h.cost / h.qty))}</td><td class="num">$${p.toFixed(2)}</td><td class="num">${fmt(v)}</td><td class="num">${fmt(v - h.cost, { sign: true })}</td></tr>`; })}</tbody></table></div>`
        : ui.empty('No shares yet. Buy on the PlormEx tab, or join the ESPP.')}</div>
    <div class="card"><h4>Risk: value at risk</h4>
      ${rows.length ? html`<p>${st.var ? html`On a bad day (1 in 20), your shares could lose <b>${fmt(Math.round(st.var.var95 * 100))}</b> or more. The worst of ${st.var.paths.toLocaleString('en-US')} simulated days lost ${fmt(Math.round(st.var.worst * 100))}.` : 'Simulate tomorrow thousands of times on the compute engine to see how much your shares could lose.'}</p>
        ${ui.btn(st.varBusy ? 'Simulating…' : 'Run risk check', 'mkt:var', {}, 'btn', st.varBusy)}` : html`<p class="small">Nothing at risk: you hold no shares.</p>`}</div>
    ${w.worth.length >= 2 ? html`<div class="card"><h4>Net worth by day</h4>${raw(lineChart({
      vals: w.worth.map(x => x.value / 100), times: w.worth.map(x => x.day), w: ui.chartWidth(), h: 170, label: 'Your net worth at each review',
      fmt: v => `$${Math.round(v).toLocaleString('en-US')}`, tfmt: d => `Day ${d}`, tx: w.worth.length <= 8 ? w.worth.map(x => x.day) : undefined,
    }))}${raw(tableView('Net worth by day', ['Day', 'Net worth'], w.worth.map(x => [`Day ${x.day}`, fmt(x.value)])))}</div>` : ''}
    <div class="card"><h4>Trades</h4>
      ${w.trades.length ? html`<ul class="polist">${w.trades.slice(0, 20).map(t => html`<li><b>${t.ticker}</b>${ui.pill(t.reversed ? 'Reversed' : t.side === 'espp' ? 'ESPP' : t.side === 'buy' ? 'Bought' : 'Sold', t.reversed ? 'crit' : t.side === 'sell' ? 'info' : 'ok')}
        <span>${t.qty.toFixed(t.qty % 1 ? 3 : 0)} at $${t.price.toFixed(2)}</span><small>Day ${t.day} ${fmtTime(t.t)}${t.fine ? ` · fined ${fmt(t.fine)}` : ''}</small></li>`)}</ul>` : ui.empty('No trades yet.')}
      ${w.violations ? html`<p class="tip">${raw(icon('alert'))} ${w.violations} insider-dealing violation${w.violations > 1 ? 's' : ''} on your record.</p>` : ''}</div>`;
}

function gpuTab() {
  const s = compute.status;
  const x = INSTRUMENTS[IDX[st.comm]];
  const i = IDX[x.id];
  return html`
    <div class="stats">
      <div><b>${s.agents.toLocaleString('en-US')}</b><span>Market agents</span></div>
      <div><b>${s.paths.toLocaleString('en-US')}</b><span>Risk paths</span></div>
      <div><b>${s.scenarios.toLocaleString('en-US')}</b><span>Demand scenarios</span></div>
    </div>
    <div class="card"><h4>${raw(icon('chip'))} Compute engine</h4>
      <dl class="kv">
        <dt>Simulations run on</dt><dd><b>${s.label}</b>${s.sharedDevice ? ' · same GPU device as the 3D view' : ''}</dd>
        <dt>3D view draws with</dt><dd>${gpu.backend === 'webgpu' ? 'WebGPU' : gpu.backend === 'webgl2' ? 'WebGL 2' : '—'}${gpu.fallback ? ` (${gpu.fallback})` : ''}</dd>
        <dt>Check</dt><dd>${s.note}</dd>
        <dt>Last market step</dt><dd>${s.ms.market.toFixed(1)} ms · ${s.marketSteps.toLocaleString('en-US')} minutes simulated</dd>
        <dt>Last risk run</dt><dd>${s.ms.mc ? `${s.ms.mc.toFixed(1)} ms` : 'none yet'}</dd>
        <dt>Last demand forecast</dt><dd>${s.ms.demand ? `${s.ms.demand.toFixed(1)} ms` : 'none yet'}${G.fc ? ` · ${fmtTime(G.fc.t)}` : ''}</dd>
      </dl></div>
    <div class="card"><h4>Inside the ${x.id} market</h4>
      <p class="small">Each agent holds its own view of fair value. Fundamentalists trade towards it, chartists follow the trend, noise traders trade at random; agents switch between the first two by recent profit.</p>
      ${raw(meter(G.mkt.share[i], 'Chartists among switching agents', `${Math.round(G.mkt.share[i] * 100)}%`))}
      ${raw(meter((G.mkt.meanPos[i] + 1) / 2, 'Net position (0 = short, 50 = flat, 100 = long)', `${G.mkt.meanPos[i] >= 0 ? '+' : '−'}${Math.abs(G.mkt.meanPos[i]).toFixed(3)}`))}
      <p class="small">Pick another index on the Commodities tab to look inside it.</p></div>`;
}

registerApp({
  id: 'mkt', name: 'Markets', icon: 'trend', sub: 'comm',
  badge: () => 0,
  render() {
    if (!G.mkt) return ui.empty('Markets open with the shift.');
    const sub = OS.sub.mkt;
    const body = { comm: commTab, ex: exTab, wallet: walletTab, gpu: gpuTab }[sub as 'comm']?.() ?? commTab();
    return html`${ui.head('Markets', html`Commodities, PlormEx and your wallet · ${status()}`)}
      ${ticker()}
      ${ui.subtabs('mkt', [['comm', 'Commodities'], ['ex', 'PlormEx'], ['wallet', 'My wallet'], ['gpu', 'Compute']])}${body}`;
  },
  act(cmd: string, d: DOMStringMap) {
    switch (cmd) {
      case 'comm': st.comm = d.id ?? st.comm; break;
      case 'stock': st.stock = d.id ?? st.stock; break;
      case 'qty': st.qty = Math.max(1, Math.min(5000, st.qty + Number(d.d))); break;
      case 'still': st.still = !st.still; break;
      case 'buy': case 'sell': {
        const r = trade(st.stock, cmd, st.qty);
        toast(r.msg, r.ok ? 'ok' : 'warn');
        break;
      }
      case 'espp': {
        const w = wallet();
        if (!w) return;
        setEspp(!w.espp);
        toast(w.espp ? 'You joined the ESPP: 10% of gross pay buys PLRM at a 15% discount each pay day.' : 'You left the ESPP.', 'ok');
        break;
      }
      case 'var': {
        const w = wallet();
        if (!w || st.varBusy) return;
        st.varBusy = true;
        const qty = Object.fromEntries(Object.entries(w.holdings).map(([t, h]) => [t, h.qty]));
        valueAtRisk(qty).then(r => { st.var = { ...r, at: G.t }; })
          .catch(err => toast(`Risk check failed: ${(err as Error).message}`, 'warn'))
          .finally(() => { st.varBusy = false; ui.render(true); });
        break;
      }
    }
    return true;
  },
  input(key: string, value: string) {
    if (key === 'qty') st.qty = Math.max(1, Math.min(5000, Math.floor(Number(value) || 1)));
  },
});
