// The employee: keyboard/joystick movement relative to the camera, click-to-walk, carried items.
// You wear the store uniform; while PlormOS is open on the handheld you hold it up and read it as you walk.
import * as THREE from 'three/webgpu';
import { G, R, CFG, hasPerk } from '../core/state.ts';
import { P } from '../data/catalog.ts';
import { box, cyl, at, grp } from './models.ts';
import { makePerson, animatePerson, rigOf } from './people.ts';
import { PLAYER_LOOK } from '../data/looks.ts';
import { on } from '../core/bus.ts';
import { walkable, findPath } from './nav.ts';
import { scene, cam } from './scene.ts';
import type { XZ } from '../data/layout.ts';

const MOP_LEAN = 0.42;   // how far the mop leans forward from upright

export interface PlayerBody {
  mesh: THREE.Group | null;          // made by initPlayer
  x: number; z: number; heading: number;
  path: XZ[] | null;                 // click-to-walk waypoints
  onArrive: (() => void) | null;     // called on reaching the end of the path
  input: { x: number; z: number };   // keyboard / joystick, -1..1
  moving: boolean;
  carryMesh: THREE.Group | null;     // what is in your hands
  carryKey: string;                  // what carryMesh was built for
  reading: boolean;                  // holding up the handheld
}
export const PL: PlayerBody = { mesh: null, x: 0, z: 0, heading: 0, path: null, onArrive: null, input: { x: 0, z: 0 }, moving: false, carryMesh: null, carryKey: '', reading: false };

export function initPlayer(): PlayerBody {
  const mesh = makePerson({ ...PLAYER_LOOK, device: true });
  PL.mesh = mesh;
  scene.add(mesh);
  // the office PC is a desk screen; anywhere else PlormOS is the handheld in your hands
  on('os:shown', o => { PL.reading = o.source !== 'pc'; });
  on('os:hidden', () => { PL.reading = false; });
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
  const carry = G.player.carry;
  rig.holding = carry?.type === 'case';
  rig.pose = carry?.type === 'mop' ? 'mop' : PL.reading && !carry ? 'handheld' : null;
  // sweep the mop from side to side while mopping up
  if (carry?.type === 'mop' && PL.carryMesh) PL.carryMesh.rotation.y = R.action?.label?.startsWith('Mopping') ? Math.sin(R.action.t * 9) * 0.35 : 0;
  animatePerson(mesh, PL.moving, dt, v / 3.2);
}

/** Build what you carry into your hands (body: the rig's body), when it changed. */
function syncCarry(body: THREE.Group): void {
  const c = G.player.carry;
  const key = c ? `${c.type}:${c.type === 'case' ? c.sku : ''}` : '';
  if (key === PL.carryKey) return;
  PL.carryKey = key;
  if (PL.carryMesh) {
    // each pick-up builds its own geometry (materials are shared): free it when you put the thing down
    body.remove(PL.carryMesh);
    PL.carryMesh.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    PL.carryMesh = null;
  }
  if (!c) return;
  if (c.type === 'case') {
    PL.carryMesh = grp(
      at(box(0.5, 0.34, 0.38, '#c8a26b'), 0, 0, 0),
      at(box(0.51, 0.08, 0.39, P[c.sku].color === '#ffffff' ? '#9fb3c8' : P[c.sku].color, { cast: false }), 0, 0.06, 0),
      at(box(0.52, 0.03, 0.06, '#e8d9b5', { cast: false }), 0, 0.18, 0),
    );
    PL.carryMesh.position.set(0, 1.0, 0.36);
  } else if (c.type === 'mop') {
    // in the right hand (the 'mop' pose), the stick leaning forward and the head flat on the floor in front
    const stick = at(cyl(0.02, 0.02, 1.26, '#8b5a2b', 6), 0, -0.18, 0);
    const head = at(box(0.34, 0.07, 0.14, '#e8e8e8'), 0, -0.855, 0);
    head.rotation.x = MOP_LEAN;
    PL.carryMesh = grp(stick, head);
    PL.carryMesh.position.set(0.32, 0.82, 0.22);
    PL.carryMesh.rotation.set(-MOP_LEAN, 0, 0, 'YXZ');   // YXZ: turning it sweeps the head around the hand
  }
  if (PL.carryMesh) body.add(PL.carryMesh);
}

export const playerPos = (): { x: number; z: number } => ({ x: PL.x, z: PL.z });
