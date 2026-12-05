// Shopper agents: walk in, shop the list, queue, pay, leave. Visuals + movement live here; rules in systems/.
import * as THREE from 'three/webgpu';
import { G, R, CFG } from '../core/state.js';
import { P } from '../data/catalog.js';
import { SLOT, ENTRANCE, EXIT_VIA, DESK, LANES, queueSpot } from '../data/layout.js';
import { makePerson, animatePerson, box, bubbleTexture } from './models.js';
import { findPath } from './nav.js';
import { scene } from './scene.js';
import { randf, chance } from '../core/rng.js';
import { on, toast, changed } from '../core/bus.js';
import { takeFromShelf } from '../systems/inventory.js';
import { chooseLane, joinQueue, leaveLane, queueIndex, maybeSwitch, laneStall } from '../systems/pos.js';
import { adjustMood, finishCustomer } from '../systems/shopper.js';
import { openCase, abandonCase } from '../systems/crm.js';

const SPEED = CFG.CUST_WALK;

export function initCustomers() {
  on('spawn:customer', spawn);
}

export function clearCustomers() {
  for (const c of R.customers) scene.remove(c.mesh);
  R.customers.length = 0;
}

function spawn(c) {
  const [sx, sz] = ENTRANCE.spawn;
  c.x = sx + randf(-1.2, 1.2); c.z = sz + randf(-0.5, 2);
  c.mesh = makePerson({ ...c.look });
  c.mesh.position.set(c.x, 0, c.z);
  c.heading = Math.PI;
  const basket = box(0.36, 0.2, 0.26, '#ff4b2b');
  basket.position.set(0.32, 0.72, 0.12);
  basket.visible = false;
  c.mesh.userData.rig.body.add(basket);
  c.basketMesh = basket;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture('…', '#2f6fed'), depthTest: false, transparent: true }));
  sp.scale.set(0.55, 0.55, 1); sp.position.y = 2.2; sp.visible = false; sp.renderOrder = 10;
  c.mesh.add(sp);
  c.bubble = sp; c.bubbleT = 0;
  c.listIdx = 0; c.timer = 0; c.path = null; c.switchT = 0;
  c.state = 'enter';
  scene.add(c.mesh);
  R.customers.push(c);
  G.kpi.custTotal++;
  changed();
}

function showBubble(c, glyph, color, secs = 2) {
  c.bubble.material.map = bubbleTexture(glyph, color);
  c.bubble.material.needsUpdate = true;
  c.bubble.visible = true;
  c.bubbleT = secs;
}

function goTo(c, x, z) {
  c.path = findPath(c.x, c.z, x, z) || [[x, z]];
  c.dest = [x, z];
}
// returns true when arrived
function follow(c, dt) {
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

function nextGoal(c) {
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

export function updateCustomers(dt, dtMin) {
  for (let k = R.customers.length - 1; k >= 0; k--) {
    const c = R.customers[k];
    c.moving = false;
    tick(c, dt, dtMin);
    if (c.gone) {
      scene.remove(c.mesh);
      R.customers.splice(k, 1);
      continue;
    }
    c.mesh.position.set(c.x, 0, c.z);
    let d = c.heading - c.mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    c.mesh.rotation.y += d * Math.min(1, dt * 10);
    animatePerson(c.mesh, c.moving, dt, 0.75);
    c.basketMesh.visible = c.basket.length > 0 && c.state !== 'exit';
    if (c.bubbleT > 0) { c.bubbleT -= dt; if (c.bubbleT <= 0 && !c.waitBubble) c.bubble.visible = false; }
  }
}

function patienceDrain(c, dtMin, base) {
  let r = base;
  if (G.env.storeTemp > 24.5) r *= 1.3;
  if (G.env.light < 0.8) r *= 1.15;
  c.patience -= r * dtMin;
}

function waitBubble(c) {
  const p = c.patience;
  const col = p > 60 ? '#2fa36b' : p > 30 ? '#f39c12' : '#e5172f';
  const glyph = c.state === 'serviceWait' ? '?' : '…';
  const key = glyph + col;
  if (c.bubbleKey !== key) { c.bubbleKey = key; c.bubble.material.map = bubbleTexture(glyph, col); c.bubble.material.needsUpdate = true; }
  c.bubble.visible = true;
  c.waitBubble = true;
}

function tick(c, dt, dtMin) {
  // shoppers slip on spills they walk through
  if (c.state !== 'exit' && !c.slipped && G.spills?.length) {
    for (const s of G.spills) {
      if (Math.hypot(s.x - c.x, s.z - c.z) < 0.7 && chance(0.02)) {
        c.slipped = true;
        G.kpi.slips++;
        adjustMood(c, -25, 'Slipped on a spill nobody cleaned up!');
        showBubble(c, '!', '#e5172f', 2.5);
        toast(`${c.name} slipped on a spill. Clean it up with the mop.`, 'crit', { pin: `spill:${s.id}` });
      }
    }
  }
  switch (c.state) {
    case 'enter': {
      if (G.env.doorStuck) {
        if (!c.waitingOutside) { c.waitingOutside = true; goTo(c, ENTRANCE.wait[0] + randf(-1.2, 1.2), ENTRANCE.wait[1] + randf(0, 1.2)); }
        follow(c, dt);
        patienceDrain(c, dtMin, 4);
        waitBubble(c);
        if (c.patience <= 0) {
          c.waitBubble = false;
          adjustMood(c, -50, 'The entrance door was jammed shut.');
          finishCustomer(c, 'lost');
        }
        return;
      }
      if (c.waitingOutside) { c.waitingOutside = false; c.waitBubble = false; c.bubble.visible = false; c.patience = 100; }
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
        else { c.missed.push(sku); showBubble(c, '!', '#e5172f', 2.2); }
        c.listIdx++;
        nextGoal(c);
      }
      return;
    case 'queue': {
      const L = G.lanes[c.lane];
      const i = queueIndex(c);
      if (i < 0) return;
      const [qx, qz] = queueSpot(c.lane, i);
      if (!c.dest || Math.abs(c.dest[0] - qx) > 0.05 || Math.abs(c.dest[1] - qz) > 0.05) goTo(c, qx, qz);
      follow(c, dt);
      if (!c.moving) c.heading = 0;
      patienceDrain(c, dtMin, (c.lane === 1 && !L.open) || laneStall(c.lane) ? 1.8 : 1.15);
      if (G.t - (c.queuedAt ?? G.t) > 4) waitBubble(c);
      c.switchT -= dt;
      if (c.switchT <= 0) { c.switchT = 4; if (maybeSwitch(c)) c.dest = null; }
      if (c.patience <= 0) abandon(c, 'Gave up waiting in the checkout queue.');
      return;
    }
    case 'toCounter': {
      const L = LANES[c.lane];
      if (!c.path) goTo(c, L.cx, L.payZ);
      if (follow(c, dt)) { c.state = 'atCounter'; c.path = null; c.atCounterSince = G.t; }
      return;
    }
    case 'atCounter': {
      c.heading = Math.PI / 2;
      patienceDrain(c, dtMin, c.servedAt != null ? 0.4 : 1.1);
      if (c.servedAt == null && G.t - c.atCounterSince > 2) waitBubble(c);
      else if (c.servedAt != null) { c.waitBubble = false; c.bubble.visible = false; }
      if (c.patience <= 0) abandon(c, 'Stood at the till and nobody came.');
      return;
    }
    case 'toDesk':
      if (follow(c, dt)) {
        c.state = 'serviceWait'; c.path = null; c.heading = 0;
        if (!c.caseId) openCase(c, c.case);
        toast(`${c.name} is waiting at the service desk`, 'info', { pin: 'desk' });
      }
      return;
    case 'serviceWait': {
      c.heading = 0;
      patienceDrain(c, dtMin, 1.0);
      waitBubble(c);
      if (c.patience <= 0) {
        c.waitBubble = false;
        const cs = G.crm.cases.find(x => x.id === c.caseId);
        if (cs && cs.status === 'waiting') abandonCase(cs, c); else finishCustomer(c, 'lost');
      }
      return;
    }
    case 'exit': {
      c.waitBubble = false;
      if (!c.exitStarted) {
        c.exitStarted = true;
        if (c.mood >= 75) showBubble(c, '+', '#2fa36b', 1.8); else if (c.mood < 40) showBubble(c, '−', '#e5172f', 1.8);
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

function abandon(c, note) {
  const value = c.basket.reduce((s, sku) => s + P[sku].price, 0);
  G.kpi.lostSales += value;
  leaveLane(c);
  // put the basket back on the shelves
  for (const sku of c.basket) G.inv[sku].shelf = Math.min(P[sku].cap, G.inv[sku].shelf + 1);
  c.basket = [];
  adjustMood(c, -40, note);
  c.waitBubble = false;
  finishCustomer(c, 'lost');
  toast(`${c.name} abandoned a basket worth $${value.toFixed(2)}`, 'warn');
}
