// What the employee can use in the store: the nearest-thing prompt, click / tag routing ("goto"),
// carried cases, the mop and spills, and the list of floating tags (pins) over things that need attention.
import * as THREE from 'three/webgpu';
import { G, R, CFG } from '../core/state.ts';
import { P, PRODUCTS, A, CI } from '../data/catalog.ts';
import { USE, SPOT, SLOT, SLOTS } from '../data/layout.ts';
import type { XZ } from '../data/layout.ts';
import { on, toast, sfx, changed } from '../core/bus.ts';
import { PL, walkTo } from '../world/player.ts';
import { S, setBeacon } from '../world/store.ts';
import type { Pin } from '../world/pins.ts';
import { nearestFree, cx, cz } from '../world/nav.ts';
import { restock } from '../systems/inventory.ts';
import { woFor, activeWOs } from '../systems/cmms.ts';
import { ticketForCI, openTickets } from '../systems/itsm.ts';
import { dockPOs } from '../systems/procurement.ts';
import { waitingCases } from '../systems/crm.ts';
import { lane1Waiting, laneStall, laneIssues, counterCustomer } from '../systems/pos.ts';
import { clockIn, coffee } from '../systems/hr.ts';
import { startAction } from './dom.ts';
import { setPrompt } from './hud.ts';
import { closeOS, openOS } from './os.ts';
import { openCashUp, cashupDue } from './cashup.ts';
import { bagToSafe } from '../fin/close.ts';
import { wallet } from '../markets/wallet.ts';
import * as M from './modals.ts';

/** Something in the store you walk up to and use. use: where you stand. label: the prompt (null: nothing to do here now). prio: lower wins. */
interface Usable { key: string; use: XZ; label: () => string | null; act: () => void; prio: () => number }
/** Where goto takes you, and what you do when you get there. */
type Target = Pick<Usable, 'use' | 'act'>;
/** A spill on the floor, where it is and when it happened. */
export interface Spill { id: string; x: number; z: number; t: number }
/** The director's spill: where on the floor it lands. */
export interface SpillSpawn { at: XZ }

const I = new Map<string, Usable>();
const def = (key: string, o: Omit<Usable, 'key' | 'prio'> & { prio?: () => number }) => I.set(key, { key, prio: () => 2, ...o });
let pins: Pin[] = [];
let beaconUntil = 0;

/** The nearest walkable spot within r metres of (x, z). */
export function freeSpot(x: number, z: number, r = 6): XZ | null {
  const f = nearestFree(x, z, r);
  return f ? [cx(f[0]), cz(f[1])] : null;
}

export function initInteract(): void {
  def('timeclock', {
    use: USE.timeclock,
    label: () => (G.hr.clockIn == null ? 'Clock in' : G.hr.clockOut == null ? (G.t < CFG.CLOSE ? 'Clock out early' : 'Clock out') : null),
    act: () => { if (G.hr.clockIn == null) clockIn(); else if (G.hr.clockOut == null) M.openClockOut(); },
    prio: () => (G.hr.clockIn == null ? 0 : 2),
  });
  def('pc', {
    use: USE.pc,
    label: () => (ticketForCI('PC-1') ? 'Fix the office PC' : 'Use the office PC'),
    act: () => (ticketForCI('PC-1') ? M.openIT('PC-1') : openOS({ source: 'pc' })),
  });
  for (const n of [1, 2, 3]) {
    def(`rack${n}`, {
      use: USE[`rack${n}`],
      label: () => (G.player.carry?.type === 'case' ? 'Put the case back' : G.player.carry ? null : 'Pick a case'),
      act: M.openRack,
    });
  }
  def('dock', { use: USE.dock, label: () => (dockPOs().length ? 'Receive the delivery' : 'Loading dock'), act: M.openReceiving, prio: () => (dockPOs().length ? 1 : 3) });
  def('parts', { use: USE.parts, label: () => 'Parts cabinet', act: M.openParts });
  def('itshelf', { use: USE.itshelf, label: () => 'IT supplies', act: M.openSupplies });
  def('mop', { use: USE.mop, label: () => (G.player.carry?.type === 'mop' ? 'Put the mop back' : G.player.carry ? null : 'Take the mop'), act: toggleMop });
  def('breakTable', { use: USE.breakTable, label: () => (G.hr.onBreak || G.hr.breaks.length || G.hr.clockIn == null ? null : 'Take your break'), act: M.openBreak });
  const cashNow = () => cashupDue() && !counterCustomer();
  def('lane1', {
    use: USE.lane1,
    label: () => (cashNow() ? 'Cash up Lane 1' : !G.lanes[1].open ? (G.t < CFG.CLOSE ? 'Open Lane 1' : 'Lane 1 register') : counterCustomer() ? 'Serve the customer' : 'Lane 1 register'),
    act: () => (cashNow() ? openCashUp() : M.openPOS()),
    prio: () => (counterCustomer() || !G.lanes[1].open || cashNow() ? 1 : 2),
  });
  const bagWaiting = () => !!G.fin?.cashup && !G.fin.bagInSafe;
  def('safe', {
    use: USE.safe,
    label: () => (bagWaiting() ? 'Lock the deposit bag in the safe' : 'Office safe'),
    act: () => { if (!bagToSafe()) toast(G.fin?.bagInSafe ? 'Today’s deposit bag is locked in the safe. The bank collects it in the morning.' : 'The safe is for the deposit bag from the cash-up after closing.', 'info'); },
    prio: () => (bagWaiting() ? 0 : 3),
  });
  def('ticker', {
    use: USE.ticker,
    label: () => 'PlormEx ticker board',
    act: () => openOS({ app: 'mkt', sub: wallet() ? 'wallet' : 'ex' }),
    prio: () => 3,
  });
  def('lane2eq', { use: USE.lane2eq, label: () => 'Lane 2 equipment', act: M.openLane2, prio: () => (laneStall(2) || laneIssues(2).length ? 1 : 3) });
  def('desk', { use: USE.desk, label: () => (waitingCases().length ? 'Help the customer' : 'Service desk'), act: M.openDesk, prio: () => (waitingCases().length ? 1 : 3) });
  for (const id of ['F-01', 'F-02', 'C-01', 'HVAC-1', 'DR-1', 'LP-1', 'CM-1']) {
    def(id, {
      use: USE[id],
      label: () => {
        const wo = woFor(id);
        if (wo) return wo.type === 'CM' ? `Repair ${A[id].name}` : `PM: ${wo.title}`;
        return id === 'CM-1' ? 'Get a coffee' : null;
      },
      act: () => {
        const wo = woFor(id);
        if (wo) M.openWO(wo);
        else if (id === 'CM-1') makeCoffee();
        else toast(`${A[id].name} is running normally.`, 'info');
      },
      prio: () => (woFor(id) ? 1 : 3),
    });
  }
  for (const id of ['SW-1', 'AP-1']) {
    def(id, { use: USE[id], label: () => (ticketForCI(id) ? `Fix ${CI[id].name}` : null), act: () => M.openIT(id), prio: () => 1 });
  }
  for (const s of SLOTS) {
    def(`slot:${s.sku}`, {
      use: s.acc,
      label: () => (G.player.carry?.type === 'case' && G.player.carry.sku === s.sku ? (G.inv[s.sku].shelf < P[s.sku].cap ? `Restock ${P[s.sku].name}` : `${P[s.sku].name} shelf is full`) : null),
      act: () => restockSlot(s.sku),
      prio: () => 0,
    });
  }
  on('goto', k => goto(k, true));
  on('locate', k => goto(k, false));
  on('beacon', k => { const r = resolve(k); if (r) beaconAt(r.use, 25); });
  on('spawn:spill', spawnSpill);
  document.getElementById('prompt')!.addEventListener('click', () => interact());
}

// ------------------------------------------------------------------ routing
function nearestRack(): Usable | null {
  let best: Usable | null = null, bd = Infinity;
  for (const n of [1, 2, 3]) {
    const u = USE[`rack${n}`];
    const d = Math.hypot(u[0] - PL.x, u[1] - PL.z);
    if (d < bd) { bd = d; best = I.get(`rack${n}`) ?? null; }
  }
  return best;
}

/** What a goto key means: a usable thing (timeclock, slot:milk, spill:S1), an asset or IT item (asset:F-01, ci:POS-1), or the nearest rack. */
export function resolve(key: string | null | undefined): Target | null {
  if (!key) return null;
  const i = key.indexOf(':');
  const kind = i >= 0 ? key.slice(0, i) : key;
  const id = i >= 0 ? key.slice(i + 1) : '';
  if (kind === 'slot' || kind === 'spill') return I.get(key) || null;
  if (kind === 'asset') {
    if (id === 'CV-1') return { use: USE.lane1, act: () => { const wo = woFor('CV-1'); if (wo) M.openWO(wo, M.openPOS); else M.openPOS(); } };
    if (id === 'CV-2') return { use: USE.lane2eq, act: () => { const wo = woFor('CV-2'); if (wo) M.openWO(wo, M.openLane2); else M.openLane2(); } };
    return I.get(id) || null;
  }
  if (kind === 'ci') {
    if (['POS-1', 'PR-1', 'CR-1'].includes(id)) return { use: USE.lane1, act: () => (ticketForCI(id) ? M.openIT(id, M.openPOS) : M.openPOS()) };
    if (['POS-2', 'PR-2', 'CR-2'].includes(id)) return { use: USE.lane2eq, act: () => (ticketForCI(id) ? M.openIT(id, M.openLane2) : M.openLane2()) };
    if (id === 'PC-1') return I.get('pc') ?? null;
    return I.get(id) || null;
  }
  if (key === 'rack') return nearestRack();
  if (key === 'lane2') return I.get('lane2eq') ?? null;
  return I.get(key) || null;
}

function beaconAt(pos: XZ | null, secs = 0): void {
  setBeacon(pos);
  beaconUntil = pos && secs ? performance.now() + secs * 1000 : 0;
}

// walk to a thing; with act, use it on arrival
export function goto(key: string, act = true): void {
  if (G.phase !== 'shift' || G.mode === 'demo' || G.hr?.onBreak) return;
  const r = resolve(key);
  if (!r) return;
  if (R.osOpen) closeOS();
  const [x, z] = r.use;
  beaconAt(r.use);
  const arrive = () => { beaconAt(null); if (act && !R.modalOpen && !R.osOpen) r.act(); };
  if (Math.hypot(x - PL.x, z - PL.z) < 0.6) { arrive(); return; }
  if (!walkTo(x, z, arrive) && Math.hypot(x - PL.x, z - PL.z) >= 2.2) { PL.onArrive = null; beaconAt(null); }
}

// ------------------------------------------------------------------ nearest + use
export function nearest(): { it: Usable; label: string } | null {
  let best: { it: Usable; label: string } | null = null, bestScore = Infinity;
  for (const it of I.values()) {
    const d = Math.hypot(it.use[0] - PL.x, it.use[1] - PL.z);
    if (d > CFG.REACH) continue;
    const label = it.label();
    if (!label) continue;
    const score = it.prio() * 10 + d;
    if (score < bestScore) { bestScore = score; best = { it, label }; }
  }
  return best;
}

export function interact(): void {
  if (G.phase !== 'shift' || G.mode === 'demo' || R.modalOpen || G.hr?.onBreak || R.action) return;
  if (R.osOpen) closeOS();
  const n = nearest();
  if (n) n.it.act();
}

export function updateInteract(): void {
  if (beaconUntil && performance.now() > beaconUntil) beaconAt(null);
  if (G.phase !== 'shift' || G.mode === 'demo' || R.modalOpen || R.osOpen || G.hr?.onBreak || R.action) { setPrompt(''); return; }
  const n = nearest();
  setPrompt(n ? n.label : '');
}

// ------------------------------------------------------------------ cases, mop, coffee
function restockSlot(sku: string): void {
  const c = G.player.carry;
  const s = G.inv[sku];
  if (c?.type !== 'case' || c.sku !== sku) {
    toast(`${P[sku].name}: ${s.shelf}/${P[sku].cap} on the shelf, ${s.back} in the backroom.`, 'info');
    return;
  }
  if (s.shelf >= P[sku].cap) { toast(`The ${P[sku].name} shelf is already full.`, 'info'); return; }
  startAction(`Restocking ${P[sku].name}`, 1.8, () => {
    const cur = G.player.carry;
    if (cur !== c) return;
    const moved = restock(sku, c.qty);
    c.qty -= moved;
    if (sku === 'milk' && moved && G.flags) G.flags.restockedMilk = true;
    if (c.qty <= 0) { G.player.carry = null; toast(`Shelf filled: ${P[sku].name} +${moved}.`, 'ok'); }
    else toast(`Shelf is full with ${c.qty} left in the case. Take it back to the rack.`, 'info', { pin: 'rack' });
    changed();
  });
}

function toggleMop() {
  const c = G.player.carry;
  if (c?.type === 'mop') { G.player.carry = null; toast('Mop back in its bucket.', 'info'); }
  else if (c) { toast('Your hands are full. Put the case back first.', 'warn'); return; }
  else {
    G.player.carry = { type: 'mop' };
    const sp = G.spills?.[0];
    toast(sp ? 'Got the mop. Head to the spill.' : 'Got the mop.', 'info', sp ? { pin: `spill:${sp.id}` } : {});
    if (sp) beaconAt([sp.x, sp.z], 20);
  }
  sfx('click');
  changed();
}

function makeCoffee() {
  if (G.hr.clockIn == null) { toast('Clock in first.', 'info'); return; }
  startAction('Making coffee', 2, () => {
    const r = coffee();
    toast(r.ok ? 'Coffee! Energy +25%.' : r.msg, r.ok ? 'ok' : 'warn');
  });
}

// ------------------------------------------------------------------ spills
let spillSeq = 0;
const PUDDLE = new THREE.MeshStandardMaterial({ color: '#8fd0ff', emissive: '#1f6fa8', emissiveIntensity: 0.25, transparent: true, opacity: 0.78, roughness: 0.05, metalness: 0.15, depthWrite: false });
function spillMesh(): THREE.Group {
  const g = new THREE.Group();
  for (const [x, z, r] of [[0, 0, 0.48], [0.38, 0.18, 0.26], [-0.3, 0.26, 0.22], [0.12, -0.36, 0.24]]) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 22), PUDDLE);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0, z);
    m.renderOrder = 2;
    g.add(m);
  }
  return g;
}
function spawnSpill({ at }: SpillSpawn): void {
  if (!G.spills) G.spills = [];
  const [x, z] = at;
  const id = `S${++spillSeq}`;
  G.spills.push({ id, x, z, t: G.t });
  G.kpi.spills++;
  const mesh = spillMesh();
  mesh.position.set(x, 0.015, z);
  mesh.userData.use = `spill:${id}`;
  S.spills.add(mesh);
  S.pickables.push(mesh);
  const stand: XZ = freeSpot(x, z, 4) || [x, z];
  def(`spill:${id}`, {
    use: stand,
    label: () => (G.player.carry?.type === 'mop' ? 'Mop up the spill' : 'Spill: fetch the mop first'),
    act: () => mopSpill(id),
    prio: () => (G.player.carry?.type === 'mop' ? 0 : 2),
  });
  toast('Someone dropped a drink on the sales floor. Grab the mop from the backroom.', 'warn', { pin: `spill:${id}` });
  sfx('chime');
  changed();
}
function mopSpill(id: string): void {
  if (G.player.carry?.type !== 'mop') { toast('You need the mop. It hangs by the loading dock in the backroom.', 'warn', { pin: 'mop' }); return; }
  startAction('Mopping up', 2.2, () => removeSpill(id, true));
}
function removeSpill(id: string, cleaned: boolean): void {
  G.spills = (G.spills || []).filter(s => s.id !== id);
  const m = S.spills.children.find(c => c.userData.use === `spill:${id}`);
  if (m) {
    S.spills.remove(m);
    const k = S.pickables.indexOf(m);
    if (k >= 0) S.pickables.splice(k, 1);
    m.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
  I.delete(`spill:${id}`);
  if (cleaned) { G.kpi.spillsCleaned++; toast('Floor is dry again. Put the mop back when you are done.', 'ok'); sfx('success'); }
  changed();
}
export function clearSpills(): void {
  for (const m of [...S.spills.children]) {
    S.spills.remove(m);
    const k = S.pickables.indexOf(m);
    if (k >= 0) S.pickables.splice(k, 1);
    m.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }
  for (const k of [...I.keys()]) if (k.startsWith('spill:')) I.delete(k);
  beaconAt(null);
}

// ------------------------------------------------------------------ floating tags
const cut = (s: string, n = 24): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export function refreshPins(): void {
  if (G.phase !== 'shift' || G.mode === 'demo') { pins = []; return; }
  const list: Pin[] = [];
  const L1 = G.lanes[1];
  const n1 = lane1Waiting();
  const st2 = laneStall(2);
  if (L1.open && n1) {
    list.push({ id: 'lane1', pos: SPOT.lane1, text: counterCustomer() && !L1.txn ? 'Lane 1 · shopper waiting' : `Lane 1 · ${n1} waiting`, kind: n1 > 2 ? 'crit' : 'warn', icon: 'cart', edge: true, go: 'lane1' });
  } else if (!L1.open && G.t >= CFG.OPEN && G.t < CFG.CLOSE && G.hr.clockIn != null && !G.hr.onBreak && (G.lanes[2].queue.length >= 3 || st2)) {
    list.push({ id: 'lane1', pos: SPOT.lane1, text: 'Lane 1 · open it', kind: st2 ? 'warn' : 'info', icon: 'cart', edge: !!st2, go: 'lane1' });
  }
  if (st2 && st2 !== 'Mia on break') list.push({ id: 'lane2', pos: [SPOT.lane2[0], SPOT.lane2[1] + 0.5, SPOT.lane2[2]], text: `Lane 2 · ${st2}`, kind: 'warn', icon: 'alert', edge: true, go: st2 === 'POS frozen' ? 'ci:POS-2' : 'lane2eq' });
  for (const w of activeWOs()) {
    if (w.type === 'PM' && !(w.status === 'overdue' || w.due - G.t <= 60)) continue;
    const crit = w.prio === 'Emergency' || w.prio === 'High';
    list.push({ id: `wo:${w.id}`, pos: SPOT[w.asset], text: w.type === 'CM' ? `${w.asset} · ${cut(w.title.replace(/^[A-Z](?=[a-z])/, ch => ch.toLowerCase()))}` : `${w.asset} · PM ${w.status === 'overdue' ? 'overdue' : `due ${fmt(w.due)}`}`, kind: w.type === 'PM' ? 'info' : crit ? 'crit' : 'warn', icon: 'wrench', edge: w.type === 'CM', go: `asset:${w.asset}` });
  }
  for (const t of openTickets()) {
    if (!t.ci || t.kind !== 'incident' || !SPOT[t.ci]) continue;
    list.push({ id: `tk:${t.id}`, pos: SPOT[t.ci], text: `${t.ci} · ${t.triaged ? `P${t.priority} ticket` : 'new ticket'}`, kind: t.truePriority <= 2 ? 'crit' : 'warn', icon: 'ticket', edge: true, go: `ci:${t.ci}` });
  }
  if (dockPOs().length) list.push({ id: 'dock', pos: SPOT.dock, text: 'Dock · delivery to receive', kind: 'info', icon: 'truck', edge: true, go: 'dock' });
  if (waitingCases().length) list.push({ id: 'desk', pos: SPOT.desk, text: `Desk · ${waitingCases().length} waiting`, kind: 'warn', icon: 'chat', edge: true, go: 'desk' });
  for (const s of G.spills || []) list.push({ id: `spill:${s.id}`, pos: [s.x, 0.7, s.z], text: 'Spill · mop it up', kind: 'warn', icon: 'drop', edge: true, go: `spill:${s.id}` });
  const c = G.player.carry;
  if (c?.type === 'case') {
    const s = SLOT[c.sku];
    const rack = resolve('rack')?.use;
    if (G.inv[c.sku].shelf < P[c.sku].cap || !rack) list.push({ id: 'carry', pos: [s.x, 1.5, s.z], text: `Shelf · restock ${P[c.sku].name}`, kind: 'good', icon: 'box', edge: true, go: `slot:${c.sku}` });
    else list.push({ id: 'carry', pos: [rack[0], 1.5, rack[1]], text: 'Rack · return the case', kind: 'info', icon: 'box', edge: true, go: 'rack' });
  } else if (c?.type === 'mop' && !(G.spills || []).length) {
    list.push({ id: 'mop', pos: SPOT.mop, text: 'Mop · put it back', kind: 'info', icon: 'drop', edge: false, go: 'mop' });
  } else {
    for (const p of PRODUCTS) {
      if (G.inv[p.id].shelf > 0) continue;
      const s = SLOT[p.id];
      list.push({ id: `oos:${p.id}`, pos: [s.x, 1.3, s.z], text: `Out · ${p.name}`, kind: 'warn', icon: 'box', edge: false, go: 'rack' });
    }
  }
  if (G.hr.clockIn == null) list.push({ id: 'clock', pos: SPOT.timeclock, text: 'Time clock · clock in', kind: 'info', icon: 'clock', edge: true, go: 'timeclock' });
  else if (G.t >= CFG.CLOSE && G.hr.clockOut == null) list.push({ id: 'clock', pos: SPOT.timeclock, text: 'Time clock · clock out', kind: 'info', icon: 'clock', edge: true, go: 'timeclock' });
  pins = list;
}
const fmt = (m: number): string => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
export const currentPins = (): Pin[] => pins;
