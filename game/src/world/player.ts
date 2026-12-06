// The employee: keyboard/joystick movement relative to the camera, click-to-walk, carried items.
import * as THREE from 'three/webgpu';
import { G, R, CFG, hasPerk } from '../core/state.ts';
import { P } from '../data/catalog.ts';
import { makePerson, animatePerson, rigOf, box, cyl, at, grp, mat } from './models.ts';
import { walkable, findPath } from './nav.ts';
import { scene, cam } from './scene.ts';
import type { XZ } from '../data/layout.ts';

export interface PlayerBody {
  mesh: THREE.Group | null;          // made by initPlayer
  x: number; z: number; heading: number;
  path: XZ[] | null;                 // click-to-walk waypoints
  onArrive: (() => void) | null;     // called on reaching the end of the path
  input: { x: number; z: number };   // keyboard / joystick, -1..1
  moving: boolean;
  carryMesh: THREE.Group | null;     // what is in your hands
  carryKey: string;                  // what carryMesh was built for
}
export const PL: PlayerBody = { mesh: null, x: 0, z: 0, heading: 0, path: null, onArrive: null, input: { x: 0, z: 0 }, moving: false, carryMesh: null, carryKey: '' };

export function initPlayer(): PlayerBody {
  PL.mesh = makePerson({ shirt: '#ffffff', vest: '#ff4b2b', pants: '#2b2f3a', skin: '#c68642', hair: '#1f140b', badge: true, cap: '#ff4b2b' });
  scene.add(PL.mesh);
  return PL;
}

export function placePlayer(x: number, z: number): void {
  PL.x = x; PL.z = z; PL.path = null; PL.onArrive = null;
  PL.mesh?.position.set(x, 0, z);
  G.player.x = x; G.player.z = z;
}

export function setInput(x: number, z: number): void { PL.input.x = x; PL.input.z = z; }

/** Walk to (x, z) and then call onArrive. False when there is no way there (onArrive is still called when it is close). */
export function walkTo(x: number, z: number, onArrive?: (() => void) | null): boolean {
  const path = findPath(PL.x, PL.z, x, z);
  PL.onArrive = onArrive || null;
  if (!path) { PL.path = null; if (onArrive && Math.hypot(x - PL.x, z - PL.z) < 2.2) { PL.onArrive = null; onArrive(); } return false; }
  PL.path = path;
  if (!path.length) { PL.path = null; if (onArrive) { PL.onArrive = null; onArrive(); } }
  return true;
}
export const stopWalking = () => { PL.path = null; PL.onArrive = null; };

function speed(): number {
  let s = CFG.WALK;
  if (hasPerk('shoes')) s *= 1.12;
  if (G.player.energy < 25) s *= 0.78;
  if (G.player.carry?.type === 'case') s *= 0.9;
  return s;
}

export function updatePlayer(dt: number): void {
  const mesh = PL.mesh, rig = mesh && rigOf(mesh);
  if (!mesh || !rig) return;   // not set up yet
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
  mesh.position.set(PL.x, 0, PL.z);
  mesh.rotation.y = PL.heading;
  G.player.x = PL.x; G.player.z = PL.z;
  syncCarry(rig.body);
  rig.holding = !!G.player.carry;
  animatePerson(mesh, PL.moving, dt, v / 3.2);
}

/** Build what you carry into your arms (body: the rig's body), when it changed. */
function syncCarry(body: THREE.Group): void {
  const c = G.player.carry;
  const key = c ? `${c.type}:${c.type === 'case' ? c.sku : ''}` : '';
  if (key === PL.carryKey) return;
  PL.carryKey = key;
  if (PL.carryMesh) { body.remove(PL.carryMesh); PL.carryMesh = null; }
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
  if (PL.carryMesh) body.add(PL.carryMesh);
}

export const playerPos = (): { x: number; z: number } => ({ x: PL.x, z: PL.z });
void THREE; void R; void mat;
