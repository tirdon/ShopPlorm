// The employee: keyboard/joystick movement relative to the camera, click-to-walk, carried items.
import * as THREE from 'three/webgpu';
import { G, R, CFG, hasPerk } from '../core/state.js';
import { P } from '../data/catalog.js';
import { makePerson, animatePerson, box, cyl, at, grp, mat } from './models.js';
import { walkable, findPath } from './nav.js';
import { scene, cam } from './scene.js';

export const PL = { mesh: null, x: 0, z: 0, heading: 0, path: null, onArrive: null, input: { x: 0, z: 0 }, moving: false, carryMesh: null, carryKey: '' };

export function initPlayer() {
  PL.mesh = makePerson({ shirt: '#ffffff', vest: '#ff4b2b', pants: '#2b2f3a', skin: '#c68642', hair: '#1f140b', badge: true, cap: '#ff4b2b' });
  scene.add(PL.mesh);
  return PL;
}

export function placePlayer(x, z) {
  PL.x = x; PL.z = z; PL.path = null; PL.onArrive = null;
  PL.mesh.position.set(x, 0, z);
  G.player.x = x; G.player.z = z;
}

export function setInput(x, z) { PL.input.x = x; PL.input.z = z; }

export function walkTo(x, z, onArrive) {
  const path = findPath(PL.x, PL.z, x, z);
  PL.onArrive = onArrive || null;
  if (!path) { PL.path = null; if (onArrive && Math.hypot(x - PL.x, z - PL.z) < 2.2) { PL.onArrive = null; onArrive(); } return false; }
  PL.path = path;
  if (!path.length) { PL.path = null; if (onArrive) { PL.onArrive = null; onArrive(); } }
  return true;
}
export const stopWalking = () => { PL.path = null; PL.onArrive = null; };

function speed() {
  let s = CFG.WALK;
  if (hasPerk('shoes')) s *= 1.12;
  if (G.player.energy < 25) s *= 0.78;
  if (G.player.carry?.type === 'case') s *= 0.9;
  return s;
}

export function updatePlayer(dt) {
  const ix = PL.input.x, iz = PL.input.z;
  const v = speed();
  let mx = 0, mz = 0;
  if (ix || iz) {
    PL.path = null; PL.onArrive = null;
    // camera-relative: forward is away from the camera
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    mx = rx * ix + fx * -iz; mz = rz * ix + fz * -iz;
    const len = Math.hypot(mx, mz) || 1;
    const mag = Math.min(1, Math.hypot(ix, iz));
    mx = (mx / len) * v * mag * dt; mz = (mz / len) * v * mag * dt;
  } else if (PL.path && PL.path.length) {
    const [tx, tz] = PL.path[0];
    const dx = tx - PL.x, dz = tz - PL.z, d = Math.hypot(dx, dz);
    const step = v * dt;
    if (d <= step) {
      PL.x = tx; PL.z = tz; PL.path.shift();
      if (!PL.path.length) {
        PL.path = null;
        const cb = PL.onArrive; PL.onArrive = null;
        if (cb) cb();
      }
    } else { mx = (dx / d) * step; mz = (dz / d) * step; }
  }
  if (mx || mz) {
    const nx = PL.x + mx, nz = PL.z + mz;
    if (walkable(nx, nz)) { PL.x = nx; PL.z = nz; }
    else if (walkable(nx, PL.z)) PL.x = nx;
    else if (walkable(PL.x, nz)) PL.z = nz;
    const want = Math.atan2(mx, mz);
    let d = want - PL.heading;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    PL.heading += d * Math.min(1, dt * 14);
    PL.moving = true;
  } else PL.moving = false;
  PL.mesh.position.set(PL.x, 0, PL.z);
  PL.mesh.rotation.y = PL.heading;
  G.player.x = PL.x; G.player.z = PL.z;
  syncCarry();
  PL.mesh.userData.rig.holding = !!G.player.carry;
  animatePerson(PL.mesh, PL.moving, dt, v / 3.2);
}

function syncCarry() {
  const c = G.player.carry;
  const key = c ? `${c.type}:${c.sku || ''}` : '';
  if (key === PL.carryKey) return;
  PL.carryKey = key;
  if (PL.carryMesh) { PL.mesh.userData.rig.body.remove(PL.carryMesh); PL.carryMesh = null; }
  if (!c) return;
  if (c.type === 'case') {
    PL.carryMesh = grp(
      at(box(0.5, 0.34, 0.38, '#c8a26b'), 0, 0, 0),
      at(box(0.51, 0.08, 0.39, P[c.sku].color === '#ffffff' ? '#9fb3c8' : P[c.sku].color, { cast: false }), 0, 0.06, 0),
      at(box(0.52, 0.03, 0.06, '#e8d9b5', { cast: false }), 0, 0.18, 0),
    );
    PL.carryMesh.position.set(0, 1.0, 0.36);
  } else if (c.type === 'mop') {
    const stick = at(cyl(0.02, 0.02, 1.5, '#8b5a2b', 6), 0, 0, 0);
    stick.rotation.x = 0.6;
    const head = at(box(0.32, 0.08, 0.12, '#e8e8e8'), 0, -0.68, 0.42);
    PL.carryMesh = grp(stick, head);
    PL.carryMesh.position.set(0.25, 0.95, 0.3);
  }
  if (PL.carryMesh) PL.mesh.userData.rig.body.add(PL.carryMesh);
}

export const playerPos = () => ({ x: PL.x, z: PL.z });
void THREE; void R; void mat;
