// Shopper agents: walk in, shop the list, queue, pay, leave. Visuals + movement live here; rules in systems/.
import { G, R, CFG } from '../core/state.ts';
import { P } from '../data/catalog.ts';
import { SLOT, ENTRANCE, EXIT_VIA, DESK, LANES, queueSpot } from '../data/layout.ts';
import { makePerson, animatePerson, setProp, disposePerson, makeBadge, showBadge, rigOf } from './people.ts';
import type { BadgeKind, PropKind } from './people.ts';
import type { Group, Sprite } from 'three/webgpu';
import type { XZ } from '../data/layout.ts';
import type { Shopper, CustState } from '../systems/shopper.ts';
import { findPath } from './nav.ts';
import { scene } from './scene.ts';
import { randf, chance } from '../core/rng.ts';
import { on, toast, changed } from '../core/bus.ts';
import { takeFromShelf } from '../systems/inventory.ts';
import { chooseLane, joinQueue, leaveLane, queueIndex, maybeSwitch, laneStall } from '../systems/pos.ts';
import { adjustMood, finishCustomer } from '../systems/shopper.ts';
import { openCase, abandonCase } from '../systems/crm.ts';

const SPEED = CFG.CUST_WALK;
const SLIP_RATE = 1.2;   // per second in a spill: about the 2% a frame shoppers had at 60 fps

/** A shopper in the store: who they are and what they came for (systems/shopper.ts), plus where they are and what they are doing. */
export interface Customer extends Shopper {
  mesh: Group;
  x: number; z: number; heading: number;
  path: XZ[] | null;           // waypoints to the current goal
  dest: XZ | null;             // the current goal
  moving: boolean;
  timer: number;               // seconds left looking at a shelf
  listIdx: number;             // the next item on the list
  switchT: number;             // seconds until they think about changing queues again
  badge: Sprite;
  badgeT: number;              // seconds left on a flashed badge
  waiting: boolean;            // the wait badge is up
  waitingOutside: boolean;     // the entrance door is jammed
  atCounterSince?: number;     // store time they reached the till
  slipped: boolean;            // on a spill (once per visit)
  propSig: string;             // what the basket or bag was last built for
  exitStarted: boolean;
  exitLeg: number;             // which leg of the way out they are on
  gone: boolean;               // out of the map: remove them
}

export function initCustomers(): void {
  on('spawn:customer', spawn);
}

export function clearCustomers(): void {
  for (const c of R.customers) { scene.remove(c.mesh); disposePerson(c.mesh); }
  R.customers.length = 0;
}

/** A new shopper walks in from the car park. */
function spawn(s: Shopper): void {
  const [sx, sz] = ENTRANCE.spawn;
  const x = sx + randf(-1.2, 1.2), z = sz + randf(-0.5, 2);
  const mesh = makePerson(s.look);
  mesh.position.set(x, 0, z);
  const badge = makeBadge(1.98);
  mesh.add(badge);
  const c: Customer = Object.assign(s, {
    mesh, x, z, heading: Math.PI, path: null, dest: null, moving: false, timer: 0, listIdx: 0, switchT: 0,
    badge, badgeT: 0, waiting: false, waitingOutside: false, slipped: false, propSig: '',
    exitStarted: false, exitLeg: 0, gone: false, state: 'enter' as const,
  });
  scene.add(mesh);
  R.customers.push(c);
  G.kpi.custTotal++;
  changed();
}

/** Flash a badge over a shopper for a moment: alert (slipped), missing (item not on the shelf), happy or upset (leaving). */
function flashBadge(c: Customer, kind: BadgeKind, secs = 2): void {
  showBadge(c.badge, kind);
  c.badgeT = secs;
}

function goTo(c: Customer, x: number, z: number): void {
  c.path = findPath(c.x, c.z, x, z) || [[x, z]];
  c.dest = [x, z];
}
// returns true when arrived
function follow(c: Customer, dt: number): boolean {
  if (!c.path || !c.path.length) return true;
  const [tx, tz] = c.path[0];
  const dx = tx - c.x, dz = tz - c.z, d = Math.hypot(dx, dz);
  const step = SPEED * dt;
  if (d <= step) { c.x = tx; c.z = tz; c.path.shift(); return !c.path.length; }
  c.x += (dx / d) * step; c.z += (dz / d) * step;
  c.heading = Math.atan2(dx, dz);
  c.moving = true;
  return false;
}

function nextGoal(c: Customer): void {
  if (c.intent === 'service') { c.state = 'toDesk'; goTo(c, DESK.cust[0] + randf(-0.3, 0.3), DESK.cust[1]); return; }
  if (c.listIdx < c.list.length) {
    const s = SLOT[c.list[c.listIdx]];
    c.state = 'shop';
    goTo(c, s.acc[0] + randf(-0.25, 0.25), s.acc[1] + randf(-0.3, 0.3));
    return;
  }
  if (!c.basket.length) {
    adjustMood(c, -10);
    finishCustomer(c, c.missed.length ? 'lost' : 'served');
    return;
  }
  const lane = chooseLane();
  joinQueue(c, lane);
  c.state = 'queue';
  c.path = null;
}

export function updateCustomers(dt: number, dtMin: number): void {
  for (let k = R.customers.length - 1; k >= 0; k--) {
    const c = R.customers[k];
    c.moving = false;
    tick(c, dt, dtMin);
    if (c.gone) {
      scene.remove(c.mesh);
      disposePerson(c.mesh);
      R.customers.splice(k, 1);
      continue;
    }
    c.mesh.position.set(c.x, 0, c.z);
    let d = c.heading - c.mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    c.mesh.rotation.y += d * Math.min(1, dt * 10);
    dress(c);
    animatePerson(c.mesh, c.moving, dt, 0.75);
    if (c.badgeT > 0) { c.badgeT -= dt; if (c.badgeT <= 0 && !c.waiting) c.badge.visible = false; }
  }
}

function patienceDrain(c: Customer, dtMin: number, base: number): void {
  let r = base;
  if (G.env.storeTemp > 24.5) r *= 1.3;
  if (G.env.light < 0.8) r *= 1.15;
  c.patience -= r * dtMin;
}

/** While a shopper waits, a badge shows what for (a clock, or a speech bubble at the service desk) and a ring of patience left. */
function waitBadge(c: Customer): void {
  if (c.badgeT > 0) return;   // let a flashed badge finish first
  showBadge(c.badge, c.state === 'serviceWait' ? 'help' : 'wait', c.patience / 100);
  c.waiting = true;
}
function stopWaiting(c: Customer): void {
  c.waiting = false;
  if (c.badgeT <= 0) c.badge.visible = false;
}

const WAITS = new Set<CustState>(['queue', 'atCounter', 'serviceWait']);
/** What a shopper holds and how they stand: a basket once inside, a paid-for bag on the way out, arms folded when fed up. */
function dress(c: Customer): void {
  let prop: PropKind | null = null;
  if (c.intent !== 'service') {
    if (c.state === 'exit') prop = c.outcome === 'served' && c.basket.length ? 'bag' : null;
    else if (c.state !== 'enter') prop = 'basket';
  }
  const sig = `${prop}:${c.basket.length}`;
  if (c.propSig !== sig) { c.propSig = sig; setProp(c.mesh, prop, prop ? c.basket.map(sku => P[sku].color) : []); }
  const fedUp = c.patience < 30 && !c.moving && (WAITS.has(c.state) || c.waitingOutside);
  const r = rigOf(c.mesh);
  if (r) r.pose = fedUp ? 'cross' : c.state === 'browse' && c.timer < 0.7 ? 'reach' : null;
}

function tick(c: Customer, dt: number, dtMin: number): void {
  // shoppers slip on spills they walk through: a chance per second of store time in the spill
  // (never while the game is paused, and the same at any frame rate)
  if (dt > 0 && c.state !== 'exit' && !c.slipped && G.spills?.length) {
    for (const s of G.spills) {
      if (Math.hypot(s.x - c.x, s.z - c.z) < 0.7 && chance(1 - Math.exp(-SLIP_RATE * dt))) {
        c.slipped = true;
        G.kpi.slips++;
        adjustMood(c, -25, 'Slipped on a spill nobody cleaned up!');
        flashBadge(c, 'alert', 2.5);
        toast(`${c.name} slipped on a spill. Clean it up with the mop.`, 'crit', { pin: `spill:${s.id}` });
        break;
      }
    }
  }
  switch (c.state) {
    case 'enter': {
      if (G.env.doorStuck) {
        if (!c.waitingOutside) { c.waitingOutside = true; goTo(c, ENTRANCE.wait[0] + randf(-1.2, 1.2), ENTRANCE.wait[1] + randf(0, 1.2)); }
        follow(c, dt);
        patienceDrain(c, dtMin, 4);
        waitBadge(c);
        if (c.patience <= 0) {
          stopWaiting(c);
          adjustMood(c, -50, 'The entrance door was jammed shut.');
          finishCustomer(c, 'lost');
        }
        return;
      }
      if (c.waitingOutside) { c.waitingOutside = false; stopWaiting(c); c.patience = 100; }
      if (!c.path) goTo(c, ENTRANCE.inside[0] + randf(-0.5, 0.5), ENTRANCE.inside[1]);
      if (follow(c, dt)) { c.path = null; nextGoal(c); }
      return;
    }
    case 'shop':
      if (follow(c, dt)) { c.state = 'browse'; c.timer = randf(1.6, 3.2); c.path = null; const s = SLOT[c.list[c.listIdx]]; c.heading = Math.atan2(s.x - c.x, s.z - c.z); }
      return;
    case 'browse':
      c.timer -= dt;
      if (c.timer <= 0) {
        const sku = c.list[c.listIdx];
        if (takeFromShelf(sku)) c.basket.push(sku);
        else { c.missed.push(sku); flashBadge(c, 'missing', 2.2); }
        c.listIdx++;
        nextGoal(c);
      }
      return;
    case 'queue': {
      const lane = c.lane;
      if (lane == null) return;   // not in a queue after all (queueIndex would say -1)
      const L = G.lanes[lane];
      const i = queueIndex(c);
      if (i < 0) return;
      const [qx, qz] = queueSpot(lane, i);
      if (!c.dest || Math.abs(c.dest[0] - qx) > 0.05 || Math.abs(c.dest[1] - qz) > 0.05) goTo(c, qx, qz);
      follow(c, dt);
      if (!c.moving) c.heading = 0;
      patienceDrain(c, dtMin, (lane === 1 && !L.open) || laneStall(lane) ? 1.8 : 1.15);
      if (G.t - (c.queuedAt ?? G.t) > 4) waitBadge(c);
      c.switchT -= dt;
      if (c.switchT <= 0) { c.switchT = 4; if (maybeSwitch(c)) c.dest = null; }
      if (c.patience <= 0) abandon(c, 'Gave up waiting in the checkout queue.');
      return;
    }
    case 'toCounter': {
      if (c.lane == null) return;
      const L = LANES[c.lane];
      if (c.waiting) stopWaiting(c);   // next up: walking to the till is not waiting
      if (!c.path) goTo(c, L.cx, L.payZ);
      if (follow(c, dt)) { c.state = 'atCounter'; c.path = null; c.atCounterSince = G.t; }
      return;
    }
    case 'atCounter': {
      c.heading = Math.PI / 2;
      // a frozen till, a locked-out cashier or a cashier gone to lunch halfway through the sale is waiting, not service
      const stalled = c.lane != null && !!laneStall(c.lane);
      const served = c.servedAt != null && !stalled;
      patienceDrain(c, dtMin, served ? 0.4 : stalled ? 1.8 : 1.1);
      if (!served && (stalled || G.t - (c.atCounterSince ?? G.t) > 2)) waitBadge(c);
      else if (served && c.waiting) stopWaiting(c);
      if (c.patience <= 0) abandon(c, c.servedAt != null ? 'Got stuck at the till halfway through paying.' : 'Stood at the till and nobody came.');
      return;
    }
    case 'toDesk':
      if (follow(c, dt)) {
        c.state = 'serviceWait'; c.path = null; c.heading = 0;
        if (!c.caseId && c.case) openCase(c, c.case);
        toast(`${c.name} is waiting at the service desk`, 'info', { pin: 'desk' });
      }
      return;
    case 'serviceWait': {
      c.heading = 0;
      patienceDrain(c, dtMin, 1.0);
      waitBadge(c);
      if (c.patience <= 0) {
        stopWaiting(c);
        const cs = G.crm.cases.find(x => x.id === c.caseId);
        if (cs && cs.status === 'waiting') abandonCase(cs, c); else finishCustomer(c, 'lost');
      }
      return;
    }
    case 'exit': {
      if (c.waiting) stopWaiting(c);
      if (!c.exitStarted) {
        c.exitStarted = true;
        if (c.mood >= 75) flashBadge(c, 'happy', 1.8); else if (c.mood < 40) flashBadge(c, 'upset', 1.8);
        c.path = null; c.exitLeg = 0;
      }
      const legs = [EXIT_VIA, ENTRANCE.inside, ENTRANCE.outside, ENTRANCE.spawn];
      if (!c.path) {
        // skip legs that are behind the shopper already
        if (c.exitLeg === 0 && c.z > 9.8) c.exitLeg = 1;
        const [x, z] = legs[c.exitLeg];
        goTo(c, x + randf(-0.4, 0.4), z);
      }
      if (follow(c, dt)) {
        c.path = null;
        c.exitLeg++;
        if (c.exitLeg >= legs.length) c.gone = true;
      }
      return;
    }
  }
}

function abandon(c: Customer, note: string): void {
  const value = c.basket.reduce((s, sku) => s + P[sku].price, 0);
  G.kpi.lostSales += value;
  leaveLane(c);
  // put the basket back on the shelves
  for (const sku of c.basket) G.inv[sku].shelf = Math.min(P[sku].cap, G.inv[sku].shelf + 1);
  c.basket = [];
  adjustMood(c, -40, note);
  stopWaiting(c);
  finishCustomer(c, 'lost');
  toast(`${c.name} abandoned a basket worth $${value.toFixed(2)}`, 'warn');
}
