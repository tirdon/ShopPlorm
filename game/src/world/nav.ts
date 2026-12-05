// Navigation grid (0.5 m cells) with A* and line-of-sight smoothing; shared by the player and shoppers.
import { NAV } from '../data/layout.ts';
import type { XZ } from '../data/layout.ts';

/** A grid cell: column i (x), row j (z). */
export type Cell = [i: number, j: number];

const C = NAV.cell;
export const W = Math.round((NAV.x1 - NAV.x0) / C);
export const H = Math.round((NAV.z1 - NAV.z0) / C);
export const grid = new Uint8Array(W * H);

export const toI = (x: number): number => Math.floor((x - NAV.x0) / C);
export const toJ = (z: number): number => Math.floor((z - NAV.z0) / C);
export const cx = (i: number): number => NAV.x0 + (i + 0.5) * C;
export const cz = (j: number): number => NAV.z0 + (j + 0.5) * C;
const inside = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < W && j < H;
export const free = (i: number, j: number): boolean => inside(i, j) && grid[j * W + i] === 0;
export const walkable = (x: number, z: number): boolean => free(toI(x), toJ(z));

// mark every cell whose centre falls inside the (inflated) rectangle
export function blockRect(x0: number, z0: number, x1: number, z1: number, pad = 0.28): void {
  const a = Math.min(x0, x1) - pad, b = Math.max(x0, x1) + pad;
  const c = Math.min(z0, z1) - pad, d = Math.max(z0, z1) + pad;
  for (let j = Math.max(0, toJ(c)); j <= Math.min(H - 1, toJ(d)); j++) {
    for (let i = Math.max(0, toI(a)); i <= Math.min(W - 1, toI(b)); i++) {
      const x = cx(i), z = cz(j);
      if (x >= a && x <= b && z >= c && z <= d) grid[j * W + i] = 1;
    }
  }
}
export function clearRect(x0: number, z0: number, x1: number, z1: number): void {
  for (let j = Math.max(0, toJ(z0)); j <= Math.min(H - 1, toJ(z1)); j++) {
    for (let i = Math.max(0, toI(x0)); i <= Math.min(W - 1, toI(x1)); i++) grid[j * W + i] = 0;
  }
}

export function nearestFree(x: number, z: number, maxR = 12): Cell | null {
  const i0 = toI(x), j0 = toJ(z);
  if (free(i0, j0)) return [i0, j0];
  for (let r = 1; r <= maxR; r++) {
    let best: Cell | null = null, bd = Infinity;
    for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      const i = i0 + di, j = j0 + dj;
      if (!free(i, j)) continue;
      const d = (cx(i) - x) ** 2 + (cz(j) - z) ** 2;
      if (d < bd) { bd = d; best = [i, j]; }
    }
    if (best) return best;
  }
  return null;
}

// A* scratch buffers, reset lazily with a stamp
const gScore = new Float32Array(W * H);
const came = new Int32Array(W * H);
const closed = new Uint8Array(W * H);
let stamp = 0; const seen = new Uint32Array(W * H);

/** A walkable route from (sx, sz) to (tx, tz) as waypoints, or null when there is none. */
export function findPath(sx: number, sz: number, tx: number, tz: number): XZ[] | null {
  const s = nearestFree(sx, sz), t = nearestFree(tx, tz);
  if (!s || !t) return null;
  const S = s[1] * W + s[0], T = t[1] * W + t[0];
  stamp++;
  const heap: number[] = [], f: number[] = [];
  const push = (n: number) => { heap.push(n); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (f[heap[p]] <= f[n]) break; heap[k] = heap[p]; k = p; } heap[k] = n; };
  const pop = (): number => {
    const top = heap[0], last = heap.pop()!;   // only called while the heap has cells
    if (heap.length) {
      let k = 0; const n = heap.length;
      while (true) {
        const l = 2 * k + 1, r = l + 1;
        if (l >= n) break;
        const m = r < n && f[heap[r]] < f[heap[l]] ? r : l;
        if (f[heap[m]] >= f[last]) break;
        heap[k] = heap[m]; k = m;
      }
      heap[k] = last;
    }
    return top;
  };
  const h = (n: number) => { const dx = Math.abs((n % W) - t[0]), dz = Math.abs(((n / W) | 0) - t[1]); return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz); };
  const touch = (n: number) => { if (seen[n] !== stamp) { seen[n] = stamp; gScore[n] = Infinity; closed[n] = 0; came[n] = -1; } };
  touch(S); gScore[S] = 0; f[S] = h(S); push(S);
  let found = false, iter = 0;
  while (heap.length && iter++ < 20000) {
    const n = pop();
    if (n === T) { found = true; break; }
    if (closed[n]) continue;
    closed[n] = 1;
    const ni = n % W, nj = (n / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const i = ni + di, j = nj + dj;
      if (!free(i, j)) continue;
      if (di && dj && (!free(ni + di, nj) || !free(ni, nj + dj))) continue;
      const m = j * W + i;
      touch(m);
      if (closed[m]) continue;
      const g = gScore[n] + (di && dj ? 1.4142 : 1);
      if (g < gScore[m]) { gScore[m] = g; came[m] = n; f[m] = g + h(m); push(m); }
    }
  }
  if (!found) return null;
  const cells: number[] = [];
  for (let n = T; n !== -1 && n !== S; n = came[n]) cells.push(n);
  cells.reverse();
  const pts = cells.map((n): XZ => [cx(n % W), cz((n / W) | 0)]);
  // use the exact target if it is walkable
  if (walkable(tx, tz)) pts.push([tx, tz]);
  return smooth([sx, sz], pts);
}

export function lineClear(a: XZ, b: XZ): boolean {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const steps = Math.ceil(d / 0.2);
  for (let k = 1; k < steps; k++) {
    const x = a[0] + (b[0] - a[0]) * (k / steps), z = a[1] + (b[1] - a[1]) * (k / steps);
    if (!walkable(x, z)) return false;
  }
  return true;
}

function smooth(start: XZ, pts: XZ[]): XZ[] {
  if (pts.length <= 1) return pts;
  const out: XZ[] = [];
  let cur = start, i = 0;
  while (i < pts.length) {
    let far = i;
    for (let k = pts.length - 1; k > i; k--) if (lineClear(cur, pts[k])) { far = k; break; }
    out.push(pts[far]);
    cur = pts[far];
    i = far + 1;
  }
  return out;
}
