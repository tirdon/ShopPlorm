// Screen-space tags pinned to world positions. A tag has a shape (a label with a pointer), an icon and words, so what it
// means never rests on colour alone. Important ones pin to the screen edge when their spot is off-screen, change to a
// white tab rounded on the side they point to, and show an arrow that points the way.
import * as THREE from 'three/webgpu';
import { camera } from './scene.ts';
import { emit } from '../core/bus.ts';
import { esc } from '../core/util.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import type { XYZ } from '../data/layout.ts';

/** How urgent a tag is: crit (red, alert icon), warn, info, or good (your next step). */
export type PinKind = 'crit' | 'warn' | 'info' | 'good';
/** A tag over a spot in the world. go: where clicking it walks you (the id when unset). edge: pin it to the screen edge when off-screen. */
export interface Pin { id: string; pos: XYZ; text: string; kind: PinKind; icon?: IconName; edge?: boolean; go?: string }
type Size = [w: number, h: number];
/** A tag's button, with its sizes on the spot (_n) and pinned to an edge (_e), measured once per text change. */
interface PinEl extends HTMLButtonElement { _n?: Size | null; _e?: Size | null }
interface Box { left: number; top: number; right: number; bottom: number }

const els = new Map<string, PinEl>();
const v = new THREE.Vector3();
let root: HTMLElement | null = null;
/** HUD areas the tags keep clear of (corners, toasts, prompt, carry), measured twice a second. */
let zones: Box[] = [];
let zonesAt = -1e9;
const ZONES = ['.hud-left', '.hud-right', '#toasts', '#prompt', '#carry', '#progress', '#touch .joy', '#touch .touch-btns'];
// spoken severity, so a screen reader hears what the colour shows
const SEV: Record<PinKind, string> = { crit: 'Urgent', warn: 'Needs you', info: 'To do', good: 'Next' };
const PAD = 10;

export function initPins(el: HTMLElement): void {
  root = el;
  root.addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('.pin');
    if (b) { e.stopPropagation(); emit('goto', b.dataset.go ?? ''); }
  });
}

function measure(): Box[] {
  const out: Box[] = [];
  for (const sel of ZONES) {
    const n = document.querySelector<HTMLElement>(sel);
    if (!n || n.hidden) continue;
    const r = n.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  }
  return out;
}

/** The first zone or placed tag a box centred at (x, y) would cover. */
function hit(x: number, y: number, hw: number, hh: number, boxes: Box[]): Box | null {
  for (const z of boxes) if (x + hw > z.left - 6 && x - hw < z.right + 6 && y + hh > z.top - 6 && y - hh < z.bottom + 6) return z;
  return null;
}

const setCls = (el: HTMLElement, c: string): void => { if (el.className !== c) el.className = c; };
const show = (el: HTMLElement): void => { if (el.style.display) el.style.display = ''; };
/** Width and height of a tag in one state (on the spot, or pinned to an edge), measured once per text change. */
function size(el: PinEl, cls: string, k: '_n' | '_e'): Size {
  let s = el[k];
  if (!s) { setCls(el, cls); show(el); s = el[k] = [el.offsetWidth, el.offsetHeight]; }
  return s;
}

export function updatePins(list: Pin[]): void {
  if (!root) return;
  const W = root.clientWidth || window.innerWidth, H = root.clientHeight || window.innerHeight;
  const now = performance.now();
  if (now - zonesAt > 500) { zones = measure(); zonesAt = now; }
  const placed: Box[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    seen.add(p.id);
    let el = els.get(p.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      root.appendChild(el);
      els.set(p.id, el);
    }
    const sig = `${p.kind}|${p.icon}|${p.text}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.className = `pin pin-${p.kind}`;
      el.innerHTML = `<span class="pin-tag">${icon(p.kind === 'crit' ? 'alert' : p.icon || 'dot')}<span class="pin-t">${esc(p.text)}</span>${icon('arrow', 'pin-dir')}</span>`;
      el.setAttribute('aria-label', `${SEV[p.kind] || 'Tag'}: ${p.text}. Show me the way.`);
      el._n = el._e = null;
    }
    el.dataset.go = p.go || p.id;
    v.set(p.pos[0], p.pos[1], p.pos[2]).project(camera);
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const behind = v.z > 1;
    // on the spot: the tag's pointer sits on the point, so the tag is above it
    const base = `pin pin-${p.kind}`;
    const [w, h] = size(el, base, '_n');
    const onSpot = !behind && x - w / 2 > PAD && x + w / 2 < W - PAD && y - h > PAD && y < H - PAD && !hit(x, y - h / 2, w / 2, h / 2, zones);
    if (onSpot) {
      setCls(el, base);
      show(el);
      el.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(y - h).toFixed(1)}px)`;
      continue;
    }
    if (!p.edge) { el.style.display = 'none'; continue; }
    // off-screen: pin to the edge on the line from the screen centre towards the spot
    if (behind) { x = W - x; y = H - y; }
    const cx = W / 2, cy = H / 2;
    let dx = x - cx, dy = y - cy;
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) dy = 1;
    const ang = Math.atan2(dy, dx);
    const [ew, eh] = size(el, `${base} edge e-r`, '_e');
    const mx = PAD + ew / 2, my = PAD + eh / 2;
    const sx = (W / 2 - mx) / Math.max(Math.abs(dx), 1e-6), sy = (H / 2 - my) / Math.max(Math.abs(dy), 1e-6);
    const s = Math.min(sx, sy);
    x = cx + dx * s; y = cy + dy * s;
    const side = sx < sy ? (dx > 0 ? 'r' : 'l') : (dy > 0 ? 'b' : 't');
    setCls(el, `${base} edge e-${side}`);
    show(el);
    // slide along the edge out of the HUD and away from tags already placed
    const boxes = zones.concat(placed);
    const z = hit(x, y, ew / 2, eh / 2, boxes);
    if (z) {
      // the free spot nearest to it on this edge lies just past one of the boxes; if the edge is full, step inwards
      const along = side === 'l' || side === 'r';
      let best: [number, number] | null = null, bestD = Infinity;
      for (const b of boxes) {
        const ways: [number, number][] = along ? [[x, b.top - eh / 2 - 8], [x, b.bottom + eh / 2 + 8]] : [[b.left - ew / 2 - 8, y], [b.right + ew / 2 + 8, y]];
        for (const [a, c] of ways) {
          if (a < mx || a > W - mx || c < my || c > H - my || hit(a, c, ew / 2, eh / 2, boxes)) continue;
          const d = Math.abs(a - x) + Math.abs(c - y);
          if (d < bestD) { bestD = d; best = [a, c]; }
        }
      }
      if (best) [x, y] = best;
      else if (along) x = side === 'l' ? z.right + ew / 2 + 8 : z.left - ew / 2 - 8;
      else y = side === 't' ? z.bottom + eh / 2 + 8 : z.top - eh / 2 - 8;
    }
    x = Math.max(mx, Math.min(W - mx, x));
    y = Math.max(my, Math.min(H - my, y));
    placed.push({ left: x - ew / 2, right: x + ew / 2, top: y - eh / 2, bottom: y + eh / 2 });
    el.style.setProperty('--a', `${ang.toFixed(2)}rad`);
    el.style.transform = `translate(${(x - ew / 2).toFixed(1)}px, ${(y - eh / 2).toFixed(1)}px)`;
  }
  for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
}

export function clearPins(): void { for (const el of els.values()) el.remove(); els.clear(); }
