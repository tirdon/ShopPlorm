// Tiny event bus shared by systems, world and UI.
const L = new Map();
export function on(ev, fn) {
  if (!L.has(ev)) L.set(ev, new Set());
  L.get(ev).add(fn);
  return () => L.get(ev).delete(fn);
}
export function emit(ev, data) {
  const set = L.get(ev);
  if (!set) return;
  for (const fn of [...set]) {
    try { fn(data); } catch (e) { console.error(`[bus:${ev}]`, e); }
  }
}
// convenience wrappers
export const toast = (text, kind = 'info', opts = {}) => emit('toast', { text, kind, ...opts });
export const sfx = name => emit('sfx', name);
export const changed = () => emit('changed');
