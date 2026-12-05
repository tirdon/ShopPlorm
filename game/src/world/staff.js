// Coworkers in the world: Mia runs Lane 2 (and walks to the break room for lunch), Dana works in the office.
import * as THREE from 'three/webgpu';
import { G } from '../core/state.js';
import { LANES, MANAGER_SPOT, USE } from '../data/layout.js';
import { makePerson, animatePerson, bubbleTexture } from './models.js';
import { findPath } from './nav.js';
import { scene } from './scene.js';
import { laneStall } from '../systems/pos.js';

const ST = { mia: null, dana: null };
const LANE2 = [LANES[2].sx, LANES[2].payZ];
const LUNCH = [USE.breakTable[0] + 0.9, USE.breakTable[1] - 0.2];

function npc(look, x, z, heading) {
  const mesh = makePerson(look);
  mesh.position.set(x, 0, z);
  mesh.rotation.y = heading;
  const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bubbleTexture('!', '#e5172f'), depthTest: false, transparent: true }));
  bubble.scale.set(0.55, 0.55, 1); bubble.position.y = 2.2; bubble.visible = false; bubble.renderOrder = 10;
  mesh.add(bubble);
  scene.add(mesh);
  return { mesh, bubble, x, z, heading, path: null, dest: null, moving: false };
}

export function initStaff() {
  ST.mia = npc({ shirt: '#ffffff', vest: '#ff4b2b', pants: '#2b2f3a', skin: '#e0ac69', hair: '#3b2414', badge: true }, LANE2[0], LANE2[1], -Math.PI / 2);
  ST.dana = npc({ shirt: '#2b3a55', pants: '#1e2230', skin: '#8d5524', hair: '#0f0f0f', badge: true }, MANAGER_SPOT[0], MANAGER_SPOT[1], Math.PI);
}

function walk(n, dt, speed = 1.6) {
  if (!n.path || !n.path.length) { n.moving = false; return true; }
  const [tx, tz] = n.path[0];
  const dx = tx - n.x, dz = tz - n.z, d = Math.hypot(dx, dz);
  const step = speed * dt;
  if (d <= step) { n.x = tx; n.z = tz; n.path.shift(); }
  else { n.x += (dx / d) * step; n.z += (dz / d) * step; n.heading = Math.atan2(dx, dz); }
  n.moving = true;
  return !n.path.length;
}

function goal(n, x, z) {
  if (n.dest && n.dest[0] === x && n.dest[1] === z) return;
  n.dest = [x, z];
  n.path = findPath(n.x, n.z, x, z) || [[x, z]];
}

export function updateStaff(dt, worldDt) {
  if (!ST.mia || !G.lanes) return;
  const mia = ST.mia;
  const onBreak = !!G.lanes[2].miaBreak;
  const [gx, gz] = onBreak ? LUNCH : LANE2;
  goal(mia, gx, gz);
  const arrived = walk(mia, worldDt * 1.4);
  if (arrived) mia.heading = onBreak ? Math.PI : -Math.PI / 2;
  const stalled = !onBreak && !!laneStall(2);
  mia.bubble.visible = stalled && Math.sin(performance.now() / 260) > -0.3;
  for (const n of [mia, ST.dana]) {
    n.mesh.position.set(n.x, 0, n.z);
    let d = n.heading - n.mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    n.mesh.rotation.y += d * Math.min(1, dt * 8);
    animatePerson(n.mesh, n.moving, dt, 0.8);
  }
}

// snap Mia back to her lane at the start of a shift
export function resetStaff() {
  if (!ST.mia) return;
  Object.assign(ST.mia, { x: LANE2[0], z: LANE2[1], heading: -Math.PI / 2, path: null, dest: null, moving: false });
  ST.mia.mesh.rotation.y = -Math.PI / 2;
}
