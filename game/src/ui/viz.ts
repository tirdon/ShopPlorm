// Small SVG charts for PlormOS, drawn at real pixel size: price lines, sparklines, columns, ranked bars and meters.
// One accent hue for the data, hairline grey grid, values labelled sparingly, a hover/focus tooltip on every chart,
// and a table view beside each one so no value depends on hovering.
import { esc } from '../core/util.ts';

export const VIZ = {
  accent: '#257de0', wash: 'rgba(37,125,224,0.10)', track: '#cce3fd', deemph: '#9b9ea6',
  grid: '#ebe8e1', axis: '#c9c4b8', ink: '#17171c', ink2: '#686a72', crit: '#dc3c3d', surface: '#ffffff',
};

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Three to five round ticks covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, want = 4): number[] {
  if (!(hi > lo)) { const d = Math.abs(lo) * 0.05 || 1; lo -= d; hi += d; }
  const raw = (hi - lo) / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => s >= raw) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}

/** Downsamples to at most n points, always keeping the last. */
export function thin<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  const k = xs.length / n;
  const out: T[] = [];
  for (let i = 0; i < n - 1; i++) out.push(xs[Math.floor(i * k)]);
  out.push(xs[xs.length - 1]);
  return out;
}

/** A trend in the de-emphasis grey with today's latest value as an accent dot. Decorative: the row carries the numbers. */
export function sparkline(vals: number[], label: string, w = 92, h = 28): string {
  if (vals.length < 2) return `<svg class="spark" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"></svg>`;
  const v = thin(vals, 60);
  let lo = Math.min(...v), hi = Math.max(...v);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = 5;
  const x = (i: number) => r1(pad + (i / (v.length - 1)) * (w - 2 * pad));
  const y = (p: number) => r1(h - pad - ((p - lo) / (hi - lo)) * (h - 2 * pad));
  const pts = v.map((p, i) => `${x(i)},${y(p)}`).join(' ');
  const lx = x(v.length - 1), ly = y(v[v.length - 1]);
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">`
    + `<polyline points="${pts}" fill="none" stroke="${VIZ.deemph}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<circle cx="${lx}" cy="${ly}" r="4" fill="${VIZ.accent}" stroke="${VIZ.surface}" stroke-width="2"/></svg>`;
}

export interface LineOpts {
  vals: number[]; times: number[]; w: number; h?: number; label: string;
  fmt: (v: number) => string; tfmt: (t: number) => string; tx?: number[]; ref?: { v: number; label: string };
}

/** A single-series line over the trading day with a soft area wash, an end dot and the latest value at its end. */
export function lineChart(o: LineOpts): string {
  const w = Math.max(240, Math.round(o.w)), h = o.h ?? 190;
  const m = { l: 52, r: 74, t: 12, b: 26 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const n = o.vals.length;
  if (n < 2) return `<div class="viz-empty">${esc(o.label)}: the chart starts when the market opens at 09:00.</div>`;
  const idx = thin(o.vals.map((_, i) => i), Math.min(240, Math.max(60, Math.floor(pw / 2))));
  let lo = Math.min(...o.vals), hi = Math.max(...o.vals);
  if (o.ref) { lo = Math.min(lo, o.ref.v); hi = Math.max(hi, o.ref.v); }
  const ticks = niceTicks(lo, hi, 4);
  lo = Math.min(lo, ticks[0]); hi = Math.max(hi, ticks[ticks.length - 1]);
  const t0 = o.tx?.[0] ?? o.times[0], t1 = o.tx?.[o.tx.length - 1] ?? o.times[n - 1];
  const X = (t: number) => r1(m.l + ((t - t0) / Math.max(1, t1 - t0)) * pw);
  const Y = (v: number) => r1(m.t + ph - ((v - lo) / (hi - lo || 1)) * ph);
  const pts = idx.map(i => `${X(o.times[i])},${Y(o.vals[i])}`);
  const base = r1(m.t + ph);
  let s = `<svg class="viz line" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.label)}" tabindex="0" data-viz="x">`;
  for (const tv of ticks) {
    const yy = Y(tv);
    s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${yy}" y2="${yy}" stroke="${VIZ.grid}" stroke-width="1"/>`;
    s += `<text x="${m.l - 8}" y="${yy + 4}" text-anchor="end" class="tick">${esc(o.fmt(tv))}</text>`;
  }
  for (const t of o.tx ?? []) s += `<text x="${X(t)}" y="${h - 8}" text-anchor="middle" class="tick">${esc(o.tfmt(t))}</text>`;
  s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${base}" y2="${base}" stroke="${VIZ.axis}" stroke-width="1"/>`;
  if (o.ref) {
    const yy = Y(o.ref.v);
    s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${yy}" y2="${yy}" stroke="${VIZ.ink2}" stroke-width="1"/>`;
    s += `<text x="${m.l + 4}" y="${yy - 5}" class="tick">${esc(o.ref.label)}</text>`;
  }
  s += `<polygon points="${pts[0].split(',')[0]},${base} ${pts.join(' ')} ${pts[pts.length - 1].split(',')[0]},${base}" fill="${VIZ.wash}"/>`;
  s += `<polyline points="${pts.join(' ')}" fill="none" stroke="${VIZ.accent}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  const lx = X(o.times[n - 1]), ly = Y(o.vals[n - 1]);
  s += `<circle cx="${lx}" cy="${ly}" r="4" fill="${VIZ.accent}" stroke="${VIZ.surface}" stroke-width="2"/>`;
  s += `<text x="${lx + 9}" y="${ly + 4}" class="end">${esc(o.fmt(o.vals[n - 1]))}</text>`;
  // hit bands: the pointer only has to be near a time, not on the line
  const bands = thin(o.vals.map((_, i) => i), Math.min(120, n));
  bands.forEach((i, k) => {
    const xa = k === 0 ? m.l : (X(o.times[bands[k - 1]]) + X(o.times[i])) / 2;
    const xb = k === bands.length - 1 ? m.l + pw : (X(o.times[i]) + X(o.times[bands[k + 1]])) / 2;
    s += `<rect class="hit" x="${r1(xa)}" y="${m.t}" width="${r1(Math.max(1, xb - xa))}" height="${ph}" data-tip="${esc(o.fmt(o.vals[i]))}" data-sub="${esc(o.tfmt(o.times[i]))}" data-cx="${X(o.times[i])}" data-cy="${Y(o.vals[i])}"/>`;
  });
  return s + '</svg>';
}

export interface Col { label: string; v: number; tip: string; note?: string }

/** Fits a category label to its slot: the full text, its first word, or three letters (the tooltip has the rest). */
function fitLabel(label: string, room: number) {
  const fits = (t: string) => t.length * 7.3 <= room;
  if (fits(label)) return label;
  const first = label.split(' ')[0];
  return fits(first) ? first : first.slice(0, 3);
}

/**
 * Columns from one baseline, 4px rounded at the data end. Only the lowest column carries its value (the rest are in the
 * tooltip and the table view). With a reference line, columns below it turn critical and say so in the note row.
 */
export function columnChart(o: { cols: Col[]; w: number; h?: number; label: string; fmt: (v: number) => string; ref?: { v: number; label: string } }): string {
  const w = Math.max(240, Math.round(o.w)), h = o.h ?? 200;
  const m = { l: 56, r: o.ref ? 62 : 12, t: 22, b: 40 };
  const pw = w - m.l - m.r, ph = h - m.t - m.b;
  const vals = o.cols.map(c => c.v).concat(o.ref ? [o.ref.v] : []);
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const lo = Math.min(0, ticks[0]), hi = Math.max(ticks[ticks.length - 1], 1);
  const Y = (v: number) => r1(m.t + ph - ((v - lo) / (hi - lo)) * ph);
  const slot = pw / o.cols.length;
  const bw = Math.min(24, slot * 0.6);
  let s = `<svg class="viz cols" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.label)}" tabindex="0" data-viz="cols">`;
  for (const tv of ticks) {
    s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${Y(tv)}" y2="${Y(tv)}" stroke="${VIZ.grid}" stroke-width="1"/>`;
    s += `<text x="${m.l - 8}" y="${Y(tv) + 4}" text-anchor="end" class="tick">${esc(o.fmt(tv))}</text>`;
  }
  const y0 = Y(0);
  const lowest = o.cols.reduce((k, c, i) => (c.v < o.cols[k].v ? i : k), 0);
  o.cols.forEach((c, i) => {
    const cx = m.l + slot * (i + 0.5), x = r1(cx - bw / 2), yv = Y(c.v);
    const top = Math.min(y0, yv), hh = Math.max(1, Math.abs(yv - y0));
    const rr = Math.min(4, hh / 2, bw / 2);
    // rounded only at the data end, square at the baseline
    const d = c.v >= 0
      ? `M${x},${y0}V${r1(top + rr)}Q${x},${r1(top)} ${r1(x + rr)},${r1(top)}H${r1(x + bw - rr)}Q${r1(x + bw)},${r1(top)} ${r1(x + bw)},${r1(top + rr)}V${y0}Z`
      : `M${x},${y0}V${r1(top + hh - rr)}Q${x},${r1(top + hh)} ${r1(x + rr)},${r1(top + hh)}H${r1(x + bw - rr)}Q${r1(x + bw)},${r1(top + hh)} ${r1(x + bw)},${r1(top + hh - rr)}V${y0}Z`;
    const below = o.ref != null && c.v < o.ref.v;
    s += `<path d="${d}" fill="${below ? VIZ.crit : VIZ.accent}"/>`;
    if (i === lowest) {
      const ly = c.v >= 0 ? top - 6 : top + hh + 13;
      s += `<text x="${r1(cx)}" y="${r1(ly)}" text-anchor="middle" class="val">${esc(o.fmt(c.v))}</text>`;
    }
    s += `<text x="${r1(cx)}" y="${h - 22}" text-anchor="middle" class="tick">${esc(fitLabel(c.label, slot - 4))}</text>`;
    if (c.note) s += `<text x="${r1(cx)}" y="${h - 8}" text-anchor="middle" class="note">${esc(c.note)}</text>`;
    s += `<rect class="hit" x="${r1(m.l + slot * i)}" y="${m.t}" width="${r1(slot)}" height="${ph}" data-tip="${esc(o.fmt(c.v))}" data-sub="${esc(c.tip)}"/>`;
  });
  s += `<line x1="${m.l}" x2="${m.l + pw}" y1="${y0}" y2="${y0}" stroke="${VIZ.axis}" stroke-width="1"/>`;
  if (o.ref) {
    const yy = Y(o.ref.v);
    s += `<line x1="${m.l}" x2="${m.l + pw + 4}" y1="${yy}" y2="${yy}" stroke="${VIZ.ink2}" stroke-width="1.5" stroke-dasharray="5 3"/>`;
    const sp = o.ref.label.indexOf(' ');
    const [a, b] = sp > 0 ? [o.ref.label.slice(0, sp), o.ref.label.slice(sp + 1)] : [o.ref.label, ''];
    const tx = m.l + pw + 8;
    s += `<text x="${tx}" y="${yy - 3}" class="ref"><tspan x="${tx}">${esc(a)}</tspan>${b ? `<tspan x="${tx}" dy="14">${esc(b)}</tspan>` : ''}</text>`;
  }
  return s + '</svg>';
}

/** Ranked horizontal bars (largest first), one hue, the value at each bar's tip. */
export function hbars(o: { rows: { label: string; v: number }[]; w: number; label: string; fmt: (v: number) => string }): string {
  const rows = o.rows.filter(r => r.v > 0).sort((a, b) => b.v - a.v);
  if (!rows.length) return `<div class="viz-empty">${esc(o.label)}: nothing yet.</div>`;
  const w = Math.max(240, Math.round(o.w)), lw = Math.min(190, Math.round(w * 0.38)), vw = 78, row = 26, bh = 14;
  const h = rows.length * row + 6;
  const max = rows[0].v, pw = w - lw - vw - 8;
  let s = `<svg class="viz hbars" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(o.label)}" tabindex="0" data-viz="cols">`;
  rows.forEach((r, i) => {
    const y = i * row + 6, bwid = Math.max(2, (r.v / max) * pw), rr = Math.min(4, bwid / 2);
    s += `<text x="${lw - 8}" y="${y + bh - 2}" text-anchor="end" class="tick">${esc(r.label)}</text>`;
    s += `<path d="M${lw},${y}H${r1(lw + bwid - rr)}Q${r1(lw + bwid)},${y} ${r1(lw + bwid)},${y + rr}V${y + bh - rr}Q${r1(lw + bwid)},${y + bh} ${r1(lw + bwid - rr)},${y + bh}H${lw}Z" fill="${VIZ.accent}"/>`;
    s += `<text x="${r1(lw + bwid + 6)}" y="${y + bh - 2}" class="val">${esc(o.fmt(r.v))}</text>`;
    s += `<rect class="hit" x="0" y="${y - 5}" width="${w}" height="${row}" data-tip="${esc(o.fmt(r.v))}" data-sub="${esc(r.label)}"/>`;
  });
  return s + '</svg>';
}

/** A ratio against its whole: accent fill on a lighter step of the same hue. */
export function meter(ratio: number, label: string, value: string): string {
  const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
  return `<div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(label)}">`
    + `<span class="meter-l">${esc(label)}</span><span class="meter-t"><i style="--w:${pct}%"></i></span><b>${esc(value)}</b></div>`;
}

const NUMERIC = /^[\s$−+\-\d.,%KM()]+$/;

/** The table twin of a chart. Columns whose cells are all numbers are right-aligned. */
export function tableView(caption: string, head: string[], rows: (string | number)[][]): string {
  const num = head.map((_, i) => rows.length > 0 && rows.every(r => typeof r[i] === 'number' || NUMERIC.test(String(r[i] ?? ''))));
  const cls = (i: number) => (num[i] ? ' class="num"' : '');
  return `<details class="viz-table"><summary>Table view</summary><div class="scroll"><table class="tbl"><caption>${esc(caption)}</caption>`
    + `<thead><tr>${head.map((x, i) => `<th${cls(i)}>${esc(x)}</th>`).join('')}</tr></thead>`
    + `<tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${cls(i)}>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

// ------------------------------------------------------------------ tooltip and crosshair
let tip: HTMLDivElement | null = null;
let cross: HTMLDivElement | null = null;

function show(hit: Element, clientX?: number, clientY?: number) {
  if (!tip || !cross) return;
  const svg = hit.closest('svg');
  if (!svg) return;
  tip.replaceChildren();
  const v = document.createElement('b');
  v.textContent = hit.getAttribute('data-tip') ?? '';
  const sub = document.createElement('span');
  sub.textContent = hit.getAttribute('data-sub') ?? '';
  tip.append(v, sub);
  tip.hidden = false;
  const box = svg.getBoundingClientRect();
  const sx = box.width / (svg.viewBox.baseVal?.width || box.width);
  const cx = hit.getAttribute('data-cx');
  let x = clientX ?? 0, y = clientY ?? 0;
  if (cx != null) {
    const hb = hit.getBoundingClientRect();
    x = box.left + Number(cx) * sx;
    y = box.top + Number(hit.getAttribute('data-cy')) * sx;
    Object.assign(cross.style, { left: `${x}px`, top: `${hb.top}px`, height: `${hb.height}px` });
    cross.hidden = false;
  } else {
    const hb = hit.getBoundingClientRect();
    x = clientX ?? hb.left + hb.width / 2;
    y = clientY ?? hb.top + hb.height / 2;
    cross.hidden = true;
    hit.classList.add('on');
  }
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  const left = Math.min(window.innerWidth - tw - 8, Math.max(8, x + 14));
  const top = Math.max(8, y - th - 12);
  Object.assign(tip.style, { left: `${left}px`, top: `${top}px` });
}

function hide() {
  if (tip) tip.hidden = true;
  if (cross) cross.hidden = true;
  document.querySelectorAll('svg.viz .hit.on').forEach(n => n.classList.remove('on'));
}

/** Hover and keyboard readouts for every chart inside root (left and right arrows step through a focused chart). */
export function initVizTips(root: HTMLElement) {
  if (!tip) {
    tip = document.createElement('div');
    tip.className = 'viz-tip';
    tip.hidden = true;
    tip.setAttribute('role', 'status');
    cross = document.createElement('div');
    cross.className = 'viz-cross';
    cross.hidden = true;
    document.body.append(cross, tip);
  }
  root.addEventListener('pointermove', e => {
    const hit = (e.target as Element).closest?.('svg.viz .hit');
    document.querySelectorAll('svg.viz .hit.on').forEach(n => { if (n !== hit) n.classList.remove('on'); });
    if (hit) show(hit, e.clientX, e.clientY); else hide();
  });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('scroll', hide, true);
  root.addEventListener('focusin', e => {
    const svg = (e.target as Element).closest?.('svg.viz');
    if (!svg) return;
    const hits = svg.querySelectorAll('.hit');
    const i = Math.min(hits.length - 1, Number((svg as SVGElement).dataset.i ?? hits.length - 1));
    if (hits[i]) show(hits[i]);
  });
  root.addEventListener('focusout', e => { if ((e.target as Element).closest?.('svg.viz')) hide(); });
  root.addEventListener('keydown', e => {
    const svg = (e.target as Element).closest?.('svg.viz') as SVGElement | null;
    if (!svg || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const hits = svg.querySelectorAll('.hit');
    const cur = Number(svg.dataset.i ?? hits.length - 1);
    const next = Math.max(0, Math.min(hits.length - 1, cur + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1)));
    svg.dataset.i = String(next);
    hide();
    show(hits[next]);
  });
}
