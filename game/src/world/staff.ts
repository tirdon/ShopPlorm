// Coworkers in the world, dressed for their jobs. Mia runs Lane 2 (and walks to the break room for lunch),
// Dana works in the office with her tablet, Leo keeps the backroom moving (cases from the dock to the racks,
// empty boxes to the baler), and on career Day 2 Omar from Finance waits by the office PC.
// Walk up to anyone and a label shows their name and job; they look up at you.
import { G } from '../core/state.ts';
import { LANES, MANAGER_SPOT, USE } from '../data/layout.ts';
import type { XZ } from '../data/layout.ts';
import { STAFF_LOOKS } from '../data/looks.ts';
import type { StaffId } from '../data/looks.ts';
import { makePerson, animatePerson, makeBadge, showBadge, nameLabel, updateLabel, lookAt, rigOf } from './people.ts';
import type { Rig } from './people.ts';
import type { Group, Sprite } from 'three/webgpu';
import { box, at, grp } from './models.ts';
import { findPath } from './nav.ts';
import { scene, camera } from './scene.ts';
import { PL } from './player.ts';
import { laneStall } from '../systems/pos.ts';

/** A coworker in the world. */
interface Npc {
  key: StaffId;
  mesh: Group; rig: Rig;
  badge: Sprite;               // a status badge (Mia's stalled lane)
  label: Sprite;               // name and job, shown when you are close
  x: number; z: number; heading: number;
  path: XZ[] | null; dest: XZ | null; moving: boolean;
}
let ST: Record<StaffId, Npc> | null = null;   // made by initStaff
const LANE2: XZ = [LANES[2].sx, LANES[2].payZ];
const LUNCH: XZ = [USE.breakTable[0] + 0.9, USE.breakTable[1] - 0.2];
const OMAR_SPOT: XZ = [4.3, -9.4];
// Leo's rounds, kept clear of the spots where you stand to use the dock and racks
const DOCK: XZ = [-14.1, -9.4];
const RACKS: XZ[] = [[-11.2, -10.05], [-6.7, -10.05], [-2.2, -10.05]];
const BALER: XZ = [-12.2, -6.95];
const NEAR = 4.5;        // name labels show within this many metres of you
const LOOK = 3.5;        // and staff look at you within this
const LABEL_Y = 1.82, BADGE_Y = 1.96;

function npc(key: StaffId, x: number, z: number, heading: number): Npc {
  const L = STAFF_LOOKS[key];
  const mesh = makePerson({ ...L, device: true });
  mesh.position.set(x, 0, z);
  mesh.rotation.y = heading;
  const badge = makeBadge(BADGE_Y);
  const label = nameLabel(L.name, L.role, LABEL_Y);
  mesh.add(badge, label);
  scene.add(mesh);
  const rig = rigOf(mesh)!;   // makePerson always rigs the people it makes
  return { key, mesh, rig, badge, label, x, z, heading, path: null, dest: null, moving: false };
}

// what Leo carries: a sealed case from the dock, or flattened boxes for the baler
function caseMesh(): Group {
  return grp(
    at(box(0.5, 0.34, 0.38, '#c8a26b'), 0, 0, 0),
    at(box(0.51, 0.08, 0.39, '#3d8bff', { cast: false }), 0, 0.06, 0),
    at(box(0.52, 0.03, 0.06, '#e8d9b5', { cast: false }), 0, 0.18, 0),
  );
}
function flatMesh(): Group {
  return grp(
    at(box(0.56, 0.05, 0.44, '#b48a55'), 0, 0, 0),
    at(box(0.54, 0.05, 0.42, '#c8a26b'), 0.01, 0.05, 0.01, 0.06),
    at(box(0.55, 0.05, 0.43, '#b9915c'), -0.01, 0.1, 0, -0.05),
  );
}
type LeoStep = 'toDock' | 'pick' | 'toRack' | 'shelve' | 'toBaler' | 'bale';
type LeoHolds = 'case' | 'flat' | null;
const LEO: { step: LeoStep; wait: number; rack: XZ; case: Group | null; flat: Group | null } =
  { step: 'toDock', wait: 0, rack: RACKS[0], case: null, flat: null };

export function initStaff(): void {
  ST = {
    mia: npc('mia', LANE2[0], LANE2[1], -Math.PI / 2),
    dana: npc('dana', MANAGER_SPOT[0], MANAGER_SPOT[1], Math.PI),
    leo: npc('leo', DOCK[0], DOCK[1], -Math.PI / 2),
    omar: npc('omar', OMAR_SPOT[0], OMAR_SPOT[1], 2.5),
  };
  const body = ST.leo.rig.body;
  LEO.case = caseMesh(); LEO.flat = flatMesh();
  for (const m of [LEO.case, LEO.flat]) { m.position.set(0, 1.0, 0.36); m.visible = false; body.add(m); }
  resetLeo();
}

function walk(n: Npc, dt: number, speed = 1.6): boolean {
  if (!n.path || !n.path.length) { n.moving = false; return true; }
  if (dt <= 0) { n.moving = false; return false; }   // the world is paused: stand still rather than walk on the spot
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

function hold(what: LeoHolds): void {
  if (LEO.case) LEO.case.visible = what === 'case';
  if (LEO.flat) LEO.flat.visible = what === 'flat';
  if (ST) ST.leo.rig.holding = !!what;
}
const pause = (a: number, b: number): number => a + Math.random() * (b - a);

/** Leo's loop, in store time: dock (pick up a case) → a rack (shelve it) → now and then the baler → back to the dock. */
function updateLeo(n: Npc, worldDt: number): void {
  if (LEO.wait > 0) { LEO.wait -= worldDt; n.moving = false; return; }
  const to = (spot: XZ, heading: number, next: LeoStep, wait: number) => {
    goal(n, spot[0], spot[1]);
    if (walk(n, worldDt * 1.25)) { n.heading = heading; LEO.wait = wait; LEO.step = next; }
  };
  switch (LEO.step) {
    case 'toDock': to(DOCK, -Math.PI / 2, 'pick', pause(3, 6)); break;
    case 'pick': hold('case'); LEO.rack = RACKS[Math.floor(Math.random() * RACKS.length)]; LEO.step = 'toRack'; break;
    case 'toRack': to(LEO.rack, Math.PI, 'shelve', pause(5, 9)); break;
    case 'shelve':
      if (Math.random() < 0.35) { hold('flat'); LEO.step = 'toBaler'; } else { hold(null); LEO.step = 'toDock'; }
      break;
    case 'toBaler': to(BALER, 0, 'bale', pause(4, 7)); break;
    case 'bale': hold(null); LEO.step = 'toDock'; break;
  }
}
function resetLeo(): void {
  if (!ST) return;
  Object.assign(ST.leo, { x: DOCK[0], z: DOCK[1], heading: -Math.PI / 2, path: null, dest: null, moving: false });
  ST.leo.mesh.rotation.y = -Math.PI / 2;
  LEO.step = 'pick'; LEO.wait = pause(1, 3);
  hold(null);
}

export function updateStaff(dt: number, worldDt: number): void {
  if (!ST || !G.lanes) return;
  const { mia, dana, leo, omar } = ST;
  const onBreak = !!G.lanes[2].miaBreak;
  const [gx, gz] = onBreak ? LUNCH : LANE2;
  goal(mia, gx, gz);
  const arrived = walk(mia, worldDt * 1.4);
  if (arrived) mia.heading = onBreak ? Math.PI : -Math.PI / 2;
  const stalled = !onBreak && !!laneStall(2);
  const serving = arrived && !onBreak && !stalled && !!G.lanes[2].counter;
  mia.rig.pose = serving ? 'till' : null;
  updateLeo(leo, worldDt);
  omar.mesh.visible = G.mode === 'career' && G.day === 2;
  const live = G.phase === 'shift' && G.mode !== 'demo';
  const viewH = innerHeight || 1;
  for (const n of [mia, dana, leo, omar]) {
    if (!n.mesh.visible) continue;
    n.mesh.position.set(n.x, 0, n.z);
    let d = n.heading - n.mesh.rotation.y;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    n.mesh.rotation.y += d * Math.min(1, dt * 8);
    const near = live ? Math.hypot(PL.x - n.x, PL.z - n.z) : Infinity;
    // Dana reads her tablet until you come over; anyone not busy looks up at you
    if (n === dana) n.rig.pose = near < LOOK ? null : 'handheld';
    lookAt(n.mesh, PL.x, PL.z, near < LOOK && !n.moving && !(n === mia && serving));
    // steps keep pace with store time (fast on your break, slow while you read); standing still runs in real time
    animatePerson(n.mesh, n.moving, n.moving ? worldDt : dt, 0.8);
    // the label sits over the head; a badge (Mia's stalled lane) moves up above it
    const lh = updateLabel(n.label, near < NEAR, dt, camera, viewH);
    n.badge.position.y = lh > 0 ? LABEL_Y + lh + 0.05 : BADGE_Y;
  }
  if (stalled && Math.sin(performance.now() / 260) > -0.3) showBadge(mia.badge, 'alert');
  else mia.badge.visible = false;
}

// snap everyone back to their places at the start of a shift
export function resetStaff(): void {
  if (!ST) return;
  Object.assign(ST.mia, { x: LANE2[0], z: LANE2[1], heading: -Math.PI / 2, path: null, dest: null, moving: false });
  ST.mia.mesh.rotation.y = -Math.PI / 2;
  resetLeo();
}
