// People in the store: shoppers, staff and you, all dressed by one builder from a look (data/looks.ts).
// Each moving part (torso, head, upper arms, forearms, legs) is one mesh whose pieces are merged and coloured
// per vertex, so a person costs eight draw calls however detailed the outfit.
// Also here: what people hold (basket, shopping bag, handheld), the status badges over heads and name labels.
import * as THREE from 'three/webgpu';
import { canvasTex, FONT } from './models.ts';
import { drawIcon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import type { Look, Build } from '../data/looks.ts';

/** A piece of a body part: shared geometry, its colour and where it sits on the part. */
type Piece = [geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4];
/** One arm's angles: [upper-arm pitch (− raises it forward), upper arm towards the body, forearm pitch, forearm turned in]. */
type Arm4 = [number, number, number, number];
/** A pose moves both arms, or with { L } or { R } only that one. */
type Pose = Arm4 | { L?: Arm4; R?: Arm4 };
export type PoseName = 'carry' | 'handheld' | 'cross' | 'till' | 'reach' | 'mop';
export type PropKind = 'basket' | 'bag';
/** The moving parts of a person and their animation state, kept in userData.rig. */
export interface Rig {
  body: THREE.Group; upper: THREE.Group;
  legL: THREE.Mesh; legR: THREE.Mesh; armL: THREE.Mesh; armR: THREE.Mesh; foreL: THREE.Mesh; foreR: THREE.Mesh; head: THREE.Mesh;
  device: THREE.Mesh | null;        // the handheld, when the look has one
  own: THREE.BufferGeometry[];      // geometry only this person uses: disposePerson frees it
  phase: number; gait: number; stoop: number;
  pose: PoseName | null;
  holding: boolean;                 // carrying a case in both arms
  holdR: boolean;                   // a basket or bag in the right hand
  lookYaw: number;
  prop: THREE.Mesh | null; propKey: string; propY: number;
}
/** A look to build from. device: give them a handheld to hold. */
export type PersonLook = Partial<Look> & { device?: boolean };
/** The rig of a person made by makePerson. */
export const rigOf = (p: THREE.Object3D): Rig | undefined => p.userData.rig;

/** one material for everyone: the colours live in the vertices */
const PEOPLE_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });

// ------------------------------------------------------------- merging pieces into one mesh
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
const _v = new THREE.Vector3(), _n = new THREE.Matrix3(), _c = new THREE.Color();
/** a transform: position, rotation (XYZ) and scale */
const T = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): THREE.Matrix4 =>
  new THREE.Matrix4().compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

/** Merge [geometry, colour, transform] pieces into one indexed geometry with vertex colours. */
function merge(pieces: Piece[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const [g] of pieces) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), col = new Float32Array(nv * 3);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0;
  for (const [g, color, m] of pieces) {
    const P = g.attributes.position, N = g.attributes.normal, n = P.count;
    if (m) _n.getNormalMatrix(m);
    _c.set(color);
    for (let i = 0; i < n; i++) {
      const o = (vo + i) * 3;
      _v.fromBufferAttribute(P, i); if (m) _v.applyMatrix4(m);
      pos[o] = _v.x; pos[o + 1] = _v.y; pos[o + 2] = _v.z;
      _v.fromBufferAttribute(N, i); if (m) _v.applyMatrix3(_n).normalize();
      nor[o] = _v.x; nor[o + 1] = _v.y; nor[o + 2] = _v.z;
      col[o] = _c.r; col[o + 1] = _c.g; col[o + 2] = _c.b;
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) idx[io + k] = g.index.getX(k) + vo;
    else for (let k = 0; k < n; k++) idx[io + k] = vo + k;
    io += g.index ? g.index.count : n;
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}
const shade = (hex: THREE.ColorRepresentation, f: number): string => '#' + new THREE.Color(hex).multiplyScalar(f).getHexString();

// ------------------------------------------------------------- shared pieces (never disposed)
const HALF = Math.PI / 2;
const GEO = {
  ball: new THREE.SphereGeometry(1, 8, 6),
  head: new THREE.SphereGeometry(0.165, 18, 14),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 12),
  ring: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true),
  taper: new THREE.CylinderGeometry(1, 0.8, 1, 10),
  cone: new THREE.CylinderGeometry(0.64, 1, 1, 14),
  halfDisc: new THREE.CylinderGeometry(1, 1, 1, 14, 1, false, -HALF, Math.PI),
  torso: new THREE.CapsuleGeometry(0.2, 0.3, 4, 12),
  upper: new THREE.CapsuleGeometry(0.062, 0.16, 3, 8),
  upperBare: new THREE.CapsuleGeometry(0.056, 0.16, 3, 8),
  sleeve: new THREE.CapsuleGeometry(0.069, 0.06, 3, 8),
  fore: new THREE.CapsuleGeometry(0.056, 0.15, 3, 8),
  foreBare: new THREE.CapsuleGeometry(0.05, 0.15, 3, 8),
  hairShort: new THREE.SphereGeometry(0.179, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.47),
  hairBuzz: new THREE.SphereGeometry(0.173, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.45),
  hairCurly: new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
  fringe: new THREE.TorusGeometry(0.156, 0.03, 5, 12, Math.PI),
  beard: new THREE.SphereGeometry(0.173, 12, 6, 0, Math.PI, Math.PI * 0.56, Math.PI * 0.3),
  lens: new THREE.TorusGeometry(0.036, 0.0075, 4, 14),
  capDome: new THREE.SphereGeometry(0.187, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.46),
  beanie: new THREE.SphereGeometry(0.189, 16, 8, 0, Math.PI * 2, 0, HALF),
  cuff: new THREE.TorusGeometry(0.18, 0.026, 5, 16),
  hood: new THREE.TorusGeometry(0.115, 0.05, 6, 12, Math.PI),
  handle: new THREE.TorusGeometry(1, 0.08, 4, 12, Math.PI),
};

// body proportions (metres, before the person's scale)
const HIP = 0.56;           // leg pivots; the upper body pivots here too, for a stoop
const SHOULDER = 0.655;     // above the hip
const NECK = 0.81;          // head pivot, above the hip
const HC = 0.125;           // head centre above the neck pivot
const ELBOW = -0.21;        // below the shoulder
const BUILD: Record<Build, [number, number]> = { slim: [0.88, 0.68], mid: [1, 0.72], broad: [1.16, 0.8] };
const SNEAKERS = new Set(['#f2f2f2', '#2d6cdf', '#9a3328']);
const BAG = '#3d4a5c';   // for a look with a bag but no bag colour
/** What a look leaves out. A jacket top with no jacket colour shows the shirt colour. */
const BASE_LOOK: Look = { skin: '#e0ac69', hair: '#2d1b0e', hairStyle: 'short', top: 'long', shirt: '#3b6fd9', pants: '#2d3436', bottom: 'pants', shoes: '#22252b', build: 'mid' };

function torsoPieces(o: Look, bx: number, bz: number): Piece[] {
  const p: Piece[] = [];
  const fz = 0.2 * bz;                                   // front of the chest
  const top = o.vest || (o.top === 'jacket' ? o.jacket ?? o.shirt : o.shirt);
  const below = o.bottom === 'dress' ? o.shirt : o.pants;
  p.push([GEO.torso, top, T(0, 0.41, 0, 0, 0, 0, bx, 1, bz)]);
  p.push([GEO.taper, below, T(0, 0.06, 0, 0, 0, 0, 0.186 * bx, 0.2, 0.136 * bz / 0.72)]);   // hips
  p.push([GEO.cyl, o.skin, T(0, 0.79, 0, 0, 0, 0, 0.058, 0.14, 0.058)]);                   // neck
  if (o.bottom === 'dress') p.push([GEO.cone, o.shirt, T(0, -0.12, 0, 0, 0, 0, 0.3 * bx, 0.44, 0.24 * bz / 0.72)]);
  if (o.bottom === 'skirt') p.push([GEO.cone, o.pants, T(0, -0.06, 0, 0, 0, 0, 0.28 * bx, 0.32, 0.23 * bz / 0.72)]);
  const collar = o.top === 'tee' || o.top === 'dress' || o.top === 'hoodie' ? shade(o.shirt, 0.8) : o.shirt;
  p.push([GEO.cyl, collar, T(0, 0.745, 0, 0, 0, 0, 0.088, 0.05, 0.082)]);
  if (o.vest) p.push([GEO.box, o.shirt, T(0, 0.64, fz - 0.012, 0.12, 0, 0, 0.075, 0.16, 0.03)]);         // shirt in the vest's V
  if (o.top === 'jacket') p.push([GEO.box, o.shirt, T(0, 0.56, fz - 0.006, 0.05, 0, 0, 0.09, 0.32, 0.026)]); // shirt under an open jacket
  if (o.tie) {
    p.push([GEO.box, o.tie, T(0, 0.5, fz + 0.012, 0.06, 0, 0, 0.045, 0.3, 0.014)]);
    p.push([GEO.box, shade(o.tie, 0.8), T(0, 0.68, fz + 0.002, 0.2, 0, 0, 0.055, 0.045, 0.03)]);
  }
  if (o.top === 'hoodie') {
    p.push([GEO.hood, shade(o.shirt, 0.86), T(0, 0.74, -0.02, -HALF, 0, 0, bx, 1, 1.25)]);
    p.push([GEO.box, shade(o.shirt, 0.88), T(0, 0.28, fz + 0.004, 0, 0, 0, 0.2 * bx, 0.11, 0.02)]);
  }
  if (o.hivis) for (const y of [0.32, 0.47]) p.push([GEO.ring, '#c9ccd1', T(0, y, 0, 0, 0, 0, 0.206 * bx, 0.034, 0.206 * bz)]);
  if (o.badge) p.push([GEO.box, '#ffd60a', T(-0.085 * bx, 0.55, fz + 0.006, 0, 0, 0, 0.085, 0.055, 0.014)]);
  if (o.lanyard) {
    for (const s of [-1, 1]) p.push([GEO.box, o.lanyard, T(s * 0.045, 0.62, fz - 0.002, 0.1, 0, s * 0.3, 0.016, 0.2, 0.008)]);
    p.push([GEO.box, '#ffffff', T(0, 0.47, fz + 0.01, 0, 0, 0, 0.07, 0.095, 0.01)]);
    p.push([GEO.box, o.lanyard, T(0, 0.505, fz + 0.012, 0, 0, 0, 0.07, 0.026, 0.01)]);
  }
  if (o.bag === 'backpack') {
    const bz0 = -fz - 0.068, c = o.bagColor ?? BAG;
    p.push([GEO.box, c, T(0, 0.46, bz0, 0, 0, 0, 0.27, 0.34, 0.14)]);
    p.push([GEO.box, shade(c, 0.78), T(0, 0.6, bz0 - 0.002, 0, 0, 0, 0.276, 0.1, 0.146)]);
    for (const s of [-1, 1]) {
      p.push([GEO.box, shade(c, 0.7), T(s * 0.09 * bx, 0.52, fz + 0.006, 0, 0, 0, 0.034, 0.27, 0.014)]);
      p.push([GEO.box, shade(c, 0.7), T(s * 0.09 * bx, 0.748, 0, 0, 0, 0, 0.034, 0.02, 2 * fz + 0.02)]);
    }
  }
  return p;
}

function headPieces(o: Look): Piece[] {
  const p: Piece[] = [], h = o.hair, s = o.skin;
  p.push([GEO.head, s, T(0, HC, 0, 0, 0, 0, 0.97, 1, 1)]);
  for (const x of [-1, 1]) {
    p.push([GEO.ball, s, T(x * 0.158, HC - 0.005, -0.005, 0, 0, 0, 0.02, 0.038, 0.03)]);            // ear
    p.push([GEO.ball, '#1a1a1a', T(x * 0.057, HC + 0.015, 0.148, 0, 0, 0, 0.022, 0.024, 0.016)]);   // eye
    p.push([GEO.box, shade(h, 0.9), T(x * 0.06, HC + 0.062, 0.153, 0, 0, x * -0.12, 0.052, 0.012, 0.018)]); // brow
  }
  p.push([GEO.ball, shade(s, 0.93), T(0, HC - 0.01, 0.163, 0, 0, 0, 0.022, 0.03, 0.022)]);            // nose
  p.push([GEO.box, '#7a3b30', T(0, HC - 0.068, 0.152, 0, 0, 0, 0.05, 0.01, 0.012)]);                 // mouth
  const dome = (geo: THREE.BufferGeometry, tilt = -0.52) => p.push([geo, h, T(0, HC, 0, tilt)]);
  switch (o.hairStyle) {
    case 'buzz': dome(GEO.hairBuzz, -0.5); break;
    case 'long':
      dome(GEO.hairShort);
      p.push([GEO.ball, h, T(0, HC - 0.075, -0.06, 0, 0, 0, 0.172, 0.23, 0.12)]);
      break;
    case 'bun':
      dome(GEO.hairShort);
      p.push([GEO.ball, h, T(0, HC + 0.12, -0.12, 0, 0, 0, 0.075, 0.07, 0.075)]);
      break;
    case 'pony':
      dome(GEO.hairShort);
      p.push([GEO.ball, shade(h, 0.8), T(0, HC + 0.05, -0.172, 0, 0, 0, 0.034)]);
      p.push([GEO.ball, h, T(0, HC - 0.06, -0.205, 0.35, 0, 0, 0.05, 0.13, 0.05)]);
      break;
    case 'curly':
      p.push([GEO.hairCurly, h, T(0, HC + 0.01, -0.01, -0.45)]);
      for (const [x, y, z] of [[-0.12, 0.1, -0.08], [0.12, 0.1, -0.08], [0, 0.16, -0.05], [-0.1, 0.02, -0.15], [0.1, 0.02, -0.15], [0, -0.01, -0.18]]) {
        p.push([GEO.ball, h, T(x, HC + y, z, 0, 0, 0, 0.075)]);
      }
      break;
    case 'bald': p.push([GEO.fringe, h, T(0, HC - 0.01, 0, -HALF)]); break;
    default: dome(GEO.hairShort);
  }
  if (o.facial === 'beard') p.push([GEO.beard, h, T(0, HC, 0)]);
  if (o.facial === 'mous') p.push([GEO.box, h, T(0, HC - 0.045, 0.156, 0, 0, 0, 0.09, 0.022, 0.03)]);
  if (o.glasses) {
    const f = '#1d1d22';
    for (const x of [-1, 1]) {
      p.push([GEO.lens, f, T(x * 0.058, HC + 0.015, 0.163)]);
      p.push([GEO.box, f, T(x * 0.125, HC + 0.02, 0.082, 0, -x * 0.36, 0, 0.008, 0.008, 0.174)]);
    }
    p.push([GEO.box, f, T(0, HC + 0.02, 0.166, 0, 0, 0, 0.042, 0.008, 0.008)]);
  }
  const c = o.hatColor || '#2c3e50';
  if (o.hat === 'cap') {
    p.push([GEO.capDome, c, T(0, HC + 0.004, 0, -0.25)]);
    p.push([GEO.halfDisc, c, T(0, HC + 0.058, 0.13, 0.1, 0, 0, 0.13, 0.016, 0.15)]);
    p.push([GEO.ball, shade(c, 0.8), T(0, HC + 0.19, -0.046, 0, 0, 0, 0.02)]);
  } else if (o.hat === 'beanie') {
    p.push([GEO.beanie, c, T(0, HC + 0.01, 0, -0.35, 0, 0, 1, 1.1, 1)]);
    p.push([GEO.cuff, shade(c, 0.85), T(0, HC + 0.01, 0, HALF - 0.35)]);
    p.push([GEO.ball, shade(c, 1.15), T(0, HC + 0.235, -0.071, 0, 0, 0, 0.04)]);
  } else if (o.hat === 'sunhat') {
    p.push([GEO.cyl, c, T(0, HC + 0.13, 0, 0, 0, 0, 0.162, 0.12, 0.162)]);
    p.push([GEO.cyl, shade(c, 0.7), T(0, HC + 0.092, 0, 0, 0, 0, 0.168, 0.035, 0.168)]);
    p.push([GEO.cyl, c, T(0, HC + 0.075, 0, 0, 0, 0, 0.33, 0.014, 0.33)]);
  }
  return p;
}

function armPieces(o: Look): [up: Piece[], fore: Piece[]] {
  const bare = o.top === 'tee' || o.top === 'dress';
  const sleeve = o.top === 'jacket' ? o.jacket ?? o.shirt : o.shirt;
  const up: Piece[] = [[GEO.ball, sleeve, T(0, -0.005, 0, 0, 0, 0, 0.072)]];
  if (bare) up.push([GEO.upperBare, o.skin, T(0, -0.11, 0)], [GEO.sleeve, sleeve, T(0, -0.05, 0)]);
  else up.push([GEO.upper, sleeve, T(0, -0.1, 0)]);
  const fore: Piece[] = [[bare ? GEO.foreBare : GEO.fore, bare ? o.skin : sleeve, T(0, -0.1, 0)], [GEO.ball, o.skin, T(0, -0.25, 0.005, 0, 0, 0, 0.05, 0.068, 0.04)]];
  if (!bare) fore.push([GEO.cyl, shade(sleeve, 0.85), T(0, -0.19, 0, 0, 0, 0, 0.058, 0.03, 0.058)]); // cuff
  return [up, fore];
}

function legPieces(o: Look): Piece[] {
  const p: Piece[] = [];
  if (o.bottom === 'pants' || !o.bottom) p.push([GEO.taper, o.pants, T(0, -0.25, 0, 0, 0, 0, 0.088, 0.5, 0.088)]);
  else {
    p.push([GEO.taper, o.skin, T(0, -0.25, 0, 0, 0, 0, 0.068, 0.5, 0.068)]);
    if (o.bottom === 'shorts') p.push([GEO.taper, o.pants, T(0, -0.11, 0, 0, 0, 0, 0.096, 0.24, 0.096)]);
  }
  const shoe = o.shoes || '#22252b';
  p.push([GEO.box, shoe, T(0, -0.512, 0.035, 0, 0, 0, 0.15, 0.085, 0.25)]);
  p.push([GEO.box, SNEAKERS.has(shoe) ? '#f0eee8' : shade(shoe, 0.55), T(0, -0.55, 0.037, 0, 0, 0, 0.156, 0.03, 0.262)]);
  return p;
}

/** the handheld PlormOS device, held in front of the chest (shown by the 'handheld' pose) */
const DEVICE = merge([
  [GEO.box, '#26262c', T(0, 0, 0, 0, 0, 0, 0.2, 0.13, 0.024)],
  [GEO.box, '#dfeaff', T(0, 0.004, 0.0125, 0, 0, 0, 0.176, 0.1, 0.002)],
  [GEO.box, '#ff4b2b', T(0, -0.055, 0.0125, 0, 0, 0, 0.05, 0.008, 0.002)],
]);

/**
 * Build a person from a look. Returns a group (feet at the origin, facing +z) with userData.rig for animatePerson.
 * Options in the look: device (a handheld to hold), plus everything data/looks.ts describes.
 */
export function makePerson(look: PersonLook = {}): THREE.Group {
  const o: Look & { device?: boolean } = { ...BASE_LOOK, ...look };
  const [bx, bz] = BUILD[o.build] || BUILD.mid;
  const own: THREE.BufferGeometry[] = [];
  const mesh = (geo: THREE.BufferGeometry, shared = false) => {
    if (!shared) own.push(geo);
    const m = new THREE.Mesh(geo, PEOPLE_MAT);
    m.castShadow = true;
    return m;
  };
  const g = new THREE.Group();
  const body = new THREE.Group();
  const upper = new THREE.Group();
  upper.position.y = HIP;
  g.add(body); body.add(upper);
  const legGeo = merge(legPieces(o));
  const legL = mesh(legGeo); legL.position.set(-0.095, HIP, 0);
  const legR = mesh(legGeo, true); legR.position.set(0.095, HIP, 0);
  body.add(legL, legR);
  upper.add(mesh(merge(torsoPieces(o, bx, bz))));
  const [up, fore] = armPieces(o);
  const upGeo = merge(up), foreGeo = merge(fore);
  const ax = 0.2 * bx + 0.075;
  const arm = (side: number): [THREE.Mesh, THREE.Mesh] => {
    const a = mesh(upGeo, side > 0); a.position.set(side * ax, SHOULDER, 0);
    const f = mesh(foreGeo, side > 0); f.position.y = ELBOW; f.rotation.order = 'YXZ';
    a.add(f); upper.add(a);
    return [a, f];
  };
  const [armL, foreL] = arm(-1), [armR, foreR] = arm(1);
  const head = mesh(merge(headPieces(o)));
  head.position.y = NECK; head.rotation.order = 'YXZ';
  upper.add(head);
  let device: THREE.Mesh | null = null;
  if (o.device) {
    device = mesh(DEVICE, true);
    device.position.set(0, 0.42, 0.24 + 0.2 * bz);
    device.rotation.x = -1.87;
    device.visible = false;
    upper.add(device);
  }
  if (o.bag === 'tote') {
    const c = o.bagColor ?? BAG;
    const t = mesh(merge([
      [GEO.box, c, T(0, -0.46, 0, 0, 0, 0, 0.11, 0.3, 0.26)],
      [GEO.handle, shade(c, 0.7), T(0, -0.32, 0, 0, HALF, 0, 0.075)],
    ]));
    foreL.add(t);
  }
  g.scale.setScalar(o.scale || 1);
  const rig: Rig = {
    body, upper, legL, legR, armL, armR, foreL, foreR, head, device, own,
    phase: Math.random() * 6, gait: o.stoop ? 0.75 : 1, stoop: o.stoop || 0,
    pose: null, holding: false, holdR: false, lookYaw: 0, prop: null, propKey: '', propY: 0,
  };
  g.userData.rig = rig;
  return g;
}

// ------------------------------------------------------------- poses and animation
// [upper-arm pitch (− raises it forward), upper arm towards the body, forearm pitch, forearm turned in];
// { L } or { R } poses one arm and leaves the other free
const POSES: Record<PoseName, Pose> = {
  carry: [-0.95, 0.04, -0.5, 0.06],
  handheld: [-0.3, 0.12, -1.15, 0.5],
  cross: [-0.55, -0.08, -1.35, 1.25],
  till: [-0.45, 0.06, -0.85, 0.3],
  reach: { L: [-1.25, 0.12, -0.25, 0.05] },
  mop: { R: [-0.35, -0.1, -0.3, 0] },   // the hand ends up at (0.32, 0.82, 0.22) on a mid build: player.ts hangs the mop there
};
const BASKET: Arm4 = [0.02, -0.22, -0.1, 0];
/** The angles a pose gives one arm, or null when the pose leaves that arm free. */
const armPose = (P: Pose | null, side: 'L' | 'R'): Arm4 | null => (!P ? null : Array.isArray(P) ? P : P[side] ?? null);

function setArm(up: THREE.Object3D, fore: THREE.Object3D, [a, b, c, d]: Arm4, side: number, k: number): void {
  up.rotation.x += (a - up.rotation.x) * k;
  up.rotation.z += (b * side - up.rotation.z) * k;
  fore.rotation.x += (c - fore.rotation.x) * k;
  fore.rotation.y += (d * side - fore.rotation.y) * k;
}

/**
 * Walk cycle, idle sway and poses. rig.pose: 'handheld' | 'cross' | 'till' | 'reach' | 'mop' | null;
 * rig.holding (a carried case) wins over the pose; rig.holdR keeps the right hand on a basket or bag.
 */
export function animatePerson(p: THREE.Object3D, moving: boolean, dt: number, speed = 1): void {
  const r = rigOf(p);
  if (!r) return;
  const k = Math.min(1, dt * 10), kf = Math.min(1, dt * 24);
  let pose: PoseName | null = r.holding ? 'carry' : r.pose;
  if (moving && (pose === 'cross' || pose === 'till' || pose === 'reach')) pose = null;
  let s = 0;
  if (moving) {
    r.phase += dt * 7.5 * speed * r.gait;
    s = Math.sin(r.phase);
    const stride = 0.55 * r.gait;
    r.legL.rotation.x = s * stride; r.legR.rotation.x = -s * stride;
    r.body.position.y = Math.abs(Math.cos(r.phase)) * 0.035 * r.gait;
    r.upper.rotation.y = s * 0.06;
  } else {
    r.phase += dt * 1.6;
    r.legL.rotation.x *= 1 - k; r.legR.rotation.x *= 1 - k;
    r.body.position.y = Math.sin(r.phase) * 0.008;
    r.upper.rotation.y *= 1 - k;
  }
  const P = pose ? POSES[pose] : null;
  const swing = moving ? s * 0.45 * r.gait : 0;
  const free = (sw: number): Arm4 => [sw, 0.05, -0.14 - Math.max(0, -sw) * 0.5, 0];
  const pl = armPose(P, 'L');
  let pr = armPose(P, 'R');
  if (!pr && r.holdR) pr = [BASKET[0] + swing * 0.12, BASKET[1], BASKET[2], 0];
  if (pose === 'till' && pr) pr = [pr[0], pr[1], pr[2], pr[3] + Math.sin(r.phase * 2.6) * 0.3];   // the till pose moves both arms
  setArm(r.armL, r.foreL, pl || free(-swing), 1, pl ? k : kf);
  setArm(r.armR, r.foreR, pr || free(swing), -1, pr ? k : kf);
  const pitch = pose === 'handheld' ? 0.42 : pose === 'till' ? 0.2 : -r.stoop * 0.7;
  r.head.rotation.x += (pitch - r.head.rotation.x) * k;
  r.head.rotation.y += (r.lookYaw - r.head.rotation.y) * k;
  r.upper.rotation.x += (r.stoop + (moving ? 0.035 : 0) - r.upper.rotation.x) * k;
  if (r.device) r.device.visible = pose === 'handheld';
  // to fold their arms, a fed-up shopper puts the basket down at their feet
  if (r.prop) r.prop.position.y += ((pose === 'cross' ? 0 : r.propY) - r.prop.position.y) * k;
}

/** Turn a person's head towards a point on the floor (within reach of the neck), or back to the front. */
export function lookAt(p: THREE.Object3D, x: number, z: number, on = true): void {
  const r = rigOf(p);
  if (!r) return;
  if (!on) { r.lookYaw = 0; return; }
  let d = Math.atan2(x - p.position.x, z - p.position.z) - p.rotation.y;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  r.lookYaw = Math.abs(d) < 1.9 ? Math.max(-1, Math.min(1, d)) : 0;
}

// ------------------------------------------------------------- what a shopper carries
/** A red store basket, or once paid a paper bag, with up to four items showing in their product colours. */
function propGeo(kind: PropKind, colors: string[]): THREE.BufferGeometry {
  const p: Piece[] = [];
  if (kind === 'basket') {
    const red = '#ff4b2b', dark = '#c8341b';
    p.push([GEO.box, dark, T(0, 0.012, 0, 0, 0, 0, 0.24, 0.024, 0.36)]);
    for (const s of [-1, 1]) {
      p.push([GEO.box, red, T(s * 0.114, 0.1, 0, 0, 0, 0, 0.012, 0.2, 0.36)]);
      p.push([GEO.box, red, T(0, 0.1, s * 0.174, 0, 0, 0, 0.24, 0.2, 0.012)]);
    }
    p.push([GEO.box, dark, T(0, 0.2, 0, 0, 0, 0, 0.25, 0.018, 0.37)]);
    p.push([GEO.handle, '#26262c', T(0, 0.2, 0, 0, HALF, 0, 0.13)]);
    colors.slice(0, 4).forEach((c, i) => p.push([GEO.box, c, T((i % 2 ? 1 : -1) * 0.052, 0.16, (i < 2 ? -1 : 1) * 0.08, 0, i * 0.4, 0, 0.085, 0.15 + (i % 3) * 0.02, 0.1)]));
  } else {
    const kraft = '#d2b48c';
    p.push([GEO.box, kraft, T(0, 0.15, 0, 0, 0, 0, 0.17, 0.3, 0.26)]);
    p.push([GEO.box, '#ff4b2b', T(0, 0.17, 0, 0, 0, 0, 0.172, 0.07, 0.262)]);
    p.push([GEO.handle, shade(kraft, 0.75), T(0, 0.3, 0, 0, HALF, 0, 0.07)]);
    colors.slice(0, 2).forEach((c, i) => p.push([GEO.box, c, T(0, 0.3, (i ? 1 : -1) * 0.06, 0, 0.3 * i, 0, 0.08, 0.1, 0.08)]));
  }
  return merge(p);
}

/** Put a basket or a paid-for bag in a person's right hand (kind null takes it away). */
export function setProp(p: THREE.Object3D, kind: PropKind | null, colors: string[] = []): void {
  const r = rigOf(p);
  if (!r) return;
  const key = kind ? `${kind}:${colors.slice(0, 4).join(',')}` : '';
  if (key === r.propKey) return;
  r.propKey = key;
  if (r.prop) { r.body.remove(r.prop); r.prop.geometry.dispose(); r.prop = null; }
  r.holdR = !!kind;
  if (!kind) return;
  const m = new THREE.Mesh(propGeo(kind, colors), PEOPLE_MAT);
  m.castShadow = true;
  const ax = r.armR.position.x;
  r.propY = kind === 'basket' ? 0.42 : 0.43;   // the handle sits in the hand
  m.position.set(ax + 0.1, r.propY, 0.03);
  r.body.add(m);
  r.prop = m;
}

/** Free a person's own geometry and sprite materials once they leave the store. */
export function disposePerson(p: THREE.Object3D): void {
  const r = rigOf(p);
  if (!r) return;
  for (const g of r.own) g.dispose();
  if (r.prop) r.prop.geometry.dispose();
  p.traverse(o => { if (o instanceof THREE.Sprite) o.material.dispose(); });
  r.own.length = 0;
}

// ------------------------------------------------------------- status badges over heads
// An icon on a coloured disc with a pointer, outlined in ink so it reads on any background.
// Waiting badges carry a ring that empties as patience runs out (green, then amber, then red):
// the ring's length says how long is left, so the colour is never the only signal.
export type BadgeKind = 'wait' | 'help' | 'missing' | 'happy' | 'upset' | 'alert';
interface BadgeStyle { disc: string; ink: string; icon: IconName; ring?: boolean; slash?: boolean }
const BADGES: Record<BadgeKind, BadgeStyle> = {
  wait: { disc: '#ffffff', ink: '#17171c', icon: 'clock', ring: true },
  help: { disc: '#1b4fb8', ink: '#ffffff', icon: 'chat', ring: true },
  missing: { disc: '#b3120f', ink: '#ffffff', icon: 'box', slash: true },
  happy: { disc: '#0f6b3a', ink: '#ffffff', icon: 'smile' },
  upset: { disc: '#b3120f', ink: '#ffffff', icon: 'frown' },
  alert: { disc: '#b3120f', ink: '#ffffff', icon: 'alert' },
};
const RING = (lv: number): string => (lv > 6 ? '#3ddc84' : lv > 3 ? '#ffb020' : '#ff2d2d');
const badgeCache = new Map<string, THREE.CanvasTexture>();
/** The texture for a badge kind; level (0–1) is the patience left, drawn in tenths. */
export function badgeTexture(kind: BadgeKind, level = 1): THREE.CanvasTexture {
  const b = BADGES[kind] || BADGES.alert;
  const lv = b.ring ? Math.max(0, Math.min(10, Math.round(level * 10))) : 10;
  const key = `${kind}:${lv}`;
  let t = badgeCache.get(key);
  if (t) return t;
  t = canvasTex(192, 192, (g) => {
    const cx = 96, cy = 84;
    const circle = (r: number) => { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); };
    const pointer = (w: number, tip: number) => { g.beginPath(); g.moveTo(cx - w, cy + 58); g.lineTo(cx, tip); g.lineTo(cx + w, cy + 58); g.closePath(); };
    g.fillStyle = 'rgba(23,23,28,.25)';
    g.beginPath(); g.arc(cx + 2, cy + 5, 77, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#17171c'; pointer(19, 189); g.fill(); circle(77); g.fill();
    g.fillStyle = '#ffffff'; pointer(13, 177); g.fill(); circle(72); g.fill();
    let r = 64;
    if (b.ring) {
      g.lineWidth = 12; g.lineCap = 'round';
      g.strokeStyle = '#d8d3c8'; circle(58); g.stroke();
      if (lv > 0) {
        g.strokeStyle = RING(lv);
        g.beginPath(); g.arc(cx, cy, 58, -HALF, -HALF + (Math.PI * 2 * lv) / 10); g.stroke();
      }
      r = 46;
    }
    g.fillStyle = b.disc; circle(r); g.fill();
    if (b.disc === '#ffffff') { g.lineWidth = 3; g.strokeStyle = '#17171c'; g.stroke(); }
    const ink = kind === 'wait' && lv <= 3 ? '#b3120f' : b.ink;
    drawIcon(g, b.icon, cx, cy, r * 1.3, ink, 2.3);
    if (b.slash) {
      g.lineCap = 'round';
      g.strokeStyle = b.disc; g.lineWidth = 16;
      g.beginPath(); g.moveTo(cx - r * 0.62, cy + r * 0.62); g.lineTo(cx + r * 0.62, cy - r * 0.62); g.stroke();
      g.strokeStyle = ink; g.lineWidth = 7;
      g.beginPath(); g.moveTo(cx - r * 0.62, cy + r * 0.62); g.lineTo(cx + r * 0.62, cy - r * 0.62); g.stroke();
    }
  });
  badgeCache.set(key, t);
  return t;
}

/** A badge sprite for a person, hidden until set with showBadge. */
export function makeBadge(y = 2.2): THREE.Sprite {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: badgeTexture('alert'), depthTest: false, transparent: true }));
  sp.scale.set(0.6, 0.6, 1);
  sp.center.set(0.5, 0.08);
  sp.position.y = y;
  sp.visible = false;
  sp.renderOrder = 10;
  sp.userData.key = '';
  return sp;
}
export function showBadge(sp: THREE.Sprite, kind: BadgeKind, level = 1): void {
  const t = badgeTexture(kind, level);
  if (sp.material.map !== t) { sp.material.map = t; sp.material.needsUpdate = true; }
  sp.visible = true;
}

// ------------------------------------------------------------- name labels
// Staff carry a label (name over role, white on ink) that fades in when you walk up to them. It keeps one size on
// screen whatever the zoom, so it stays readable.
const LABEL_W = 512, LABEL_H = 136, LABEL_PX = 40;   // drawn size, and its height on screen in CSS pixels
function drawLabel(g: CanvasRenderingContext2D, name: string, role: string): void {
  g.clearRect(0, 0, LABEL_W, LABEL_H);
  g.font = `800 50px ${FONT}`;
  const w1 = g.measureText(name).width;
  g.font = `600 36px ${FONT}`;
  const w2 = g.measureText(role).width;
  const w = Math.min(LABEL_W - 8, Math.max(w1, w2) + 64), x = (LABEL_W - w) / 2;
  g.fillStyle = 'rgba(23,23,28,.94)';
  g.beginPath();
  if (g.roundRect) g.roundRect(x, 4, w, LABEL_H - 8, 24); else g.rect(x, 4, w, LABEL_H - 8);
  g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#ffffff'; g.font = `800 50px ${FONT}`; g.fillText(name, LABEL_W / 2, 50);
  g.fillStyle = '#c9c6bd'; g.font = `600 36px ${FONT}`; g.fillText(role, LABEL_W / 2, 98);
}
export function nameLabel(name: string, role: string, y = 2.05): THREE.Sprite {
  const tex = canvasTex(LABEL_W, LABEL_H, g => drawLabel(g, name, role));
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, opacity: 0, sizeAttenuation: false }));
  sp.center.set(0.5, 0);
  sp.position.y = y;
  sp.visible = false;
  sp.renderOrder = 9;
  // redraw once the store font has loaded, so the label is in Archivo like the rest of the interface
  Promise.all([document.fonts?.load(`800 50px ${FONT}`), document.fonts?.load(`600 36px ${FONT}`)])
    .then(() => { drawLabel((tex.image as HTMLCanvasElement).getContext('2d')!, name, role); tex.needsUpdate = true; })
    .catch(() => {});
  return sp;
}
const _w = new THREE.Vector3();
/**
 * Fade a label towards shown or hidden and keep it LABEL_PX tall on screen (viewH: canvas height in CSS pixels).
 * Returns how tall it stands in the person's own units (0 when hidden), so a badge can sit above it.
 */
export function updateLabel(sp: THREE.Sprite, show: boolean, dt: number, camera: THREE.PerspectiveCamera, viewH: number): number {
  const m = sp.material;
  m.opacity += ((show ? 1 : 0) - m.opacity) * Math.min(1, dt * 7);
  sp.visible = m.opacity > 0.02;
  if (!sp.visible) return 0;
  const s = sp.parent?.scale.x || 1;
  const h = (LABEL_PX * 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, viewH) / s;
  sp.scale.set(h * (LABEL_W / LABEL_H), h, 1);
  sp.getWorldPosition(_w).applyMatrix4(camera.matrixWorldInverse);
  return h * Math.max(0, -_w.z) * m.opacity;
}
