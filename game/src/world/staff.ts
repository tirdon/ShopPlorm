// Coworkers in the world: Mia runs Lane 2 (and walks to the break room for lunch), Dana works in the office.
import * as THREE from 'three/webgpu';
import { G } from '../core/state.ts';
import { LANES, MANAGER_SPOT, USE } from '../data/layout.ts';
import type { XZ } from '../data/layout.ts';
import { makePerson, animatePerson, bubbleTexture } from './models.ts';
import type { PersonLook } from './models.ts';
import { findPath } from './nav.ts';
import { scene } from './scene.ts';
import { laneStall } from '../systems/pos.ts';

/** A coworker in the world. bubble: the "!" over Mia while her lane is stalled. */
interface Npc {
  mesh: THREE.Group; bubble: THREE.Sprite;
  x: number; z: number; heading: number;
  path: XZ[] | null; dest: XZ | null; moving: boolean;
}
const ST: { mia: Npc | null; dana: Npc | null } = { mia: null, dana: null };   // made by initStaff
const LANE2: XZ = [LANES[2].sx, LANES[2].payZ];
const LUNCH: XZ = [USE.breakTable[0] + 0.9, USE.breakTable[1] - 0.2];

function npc(look: PersonLook, x: number, z: number, heading: number): Npc {
  const mesh = makePerson(look);
  mesh.position.set(x, 0, z);
  mesh.rotation.y = heading;
  const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture('!', '#e5172f'), depthTest: false, transparent: true }));
  bubble.scale.set(0.55, 0.55, 1); bubble.position.y = 2.2; bubble.visible = false; bubble.renderOrder = 10;
  mesh.add(bubble);
  scene.add(mesh);
  return { mesh, bubble, x, z, heading, path: null, dest: null, moving: false };
}

export function initStaff(): void {
  ST.mia = npc({ shirt: '#ffffff', vest: '#ff4b2b', pants: '#2b2f3a', skin: '#e0ac69', hair: '#3b2414', badge: true }, LANE2[0], LANE2[1], -Math.PI / 2);
  ST.dana = npc({ shirt: '#2b3a55', pants: '#1e2230', skin: '#8d5524', hair: '#0f0f0f', badge: true }, MANAGER_SPOT[0], MANAGER_SPOT[1], Math.PI);
}

function walk(n: Npc, dt: number, speed = 1.6): boolean {
  if (!n.path || !n.path.length) { n.moving = false; return true; }
  const [tx, tz] = n.path[0];
  const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
  const step = speed * dt;
  if (d <= step) { n.x = tx; n.z = tz; n.path.shift(); }
  else { n.x += (dx / d) * step; n.z += (dz / d) * step; n.heading = Math.atan2(dx, dz); }
  n.moving = true;
  return !n.path.length;
}

function goal(n: Npc, x: number, z: number): void {
  if (n.dest && n.dest[0] === x && n.dest[1] === z) return;
  n.dest = [x, z];
  n.path = findPath(n.x, n.z, x, z) || [[x, z]];
}

export function updateStaff(dt: number, worldDt: number): void {
  if (!ST.mia || !G.lanes) return;
  const mia = ST.mia;
  const onBreak = !!G.lanes[2].miaBreak;
  const [gx, gz] = onBreak ? LUNCH : LANE2;
  goal(mia, gx, gz);
  const arrived = walk(mia, worldDt * 1.4);
  if (arrived) mia.heading = onBreak ? Math.PI : -Math.PI / 2;
  const stalled = !onBreak && !!laneStall(2);
  mia.bubble.visible = stalled && Math.sin(performance.now() / 260) > -0.3;
  for (const n of [mia, ST.dana!]) {   // initStaff makes both
    n.mesh.position.set(n.x, 0, n.z);
    let d = n.heading - n.mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    n.mesh.rotation.y += d * Math.min(1, dt * 8);
    animatePerson(n.mesh, n.moving, dt, 0.8);
  }
}

// snap Mia back to her lane at the start of a shift
export function resetStaff(): void {
  if (!ST.mia) return;
  Object.assign(ST.mia, { x: LANE2[0], z: LANE2[1], heading: -Math.PI / 2, path: null, dest: null, moving: false });
  ST.mia.mesh.rotation.y = -Math.PI / 2;
}
