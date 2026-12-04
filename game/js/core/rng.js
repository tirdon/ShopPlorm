// Seeded PRNG (mulberry32) so a day's plan is reproducible from its seed.
let s = 0x2f6b1d;
export function seed(n) { s = (n >>> 0) || 1; }
export function rand() {
  s |= 0; s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randi = (a, b) => a + Math.floor(rand() * (b - a + 1));
export const randf = (a, b) => a + rand() * (b - a);
export const chance = p => rand() < p;
export const pick = arr => arr[Math.floor(rand() * arr.length)];
export function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function sample(arr, n) { return shuffle(arr).slice(0, n); }
export function weighted(items, weightOf) {
  const total = items.reduce((t, x) => t + weightOf(x), 0);
  let r = rand() * total;
  for (const x of items) { r -= weightOf(x); if (r <= 0) return x; }
  return items[items.length - 1];
}
