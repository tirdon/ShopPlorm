// Builds the 3D store from the floor plan and keeps its moving parts in sync with the game state.
import * as THREE from 'three/webgpu';
import { FIX, FX, SLOTS, WALLS, AREAS, DOCK_DOOR, ENTRANCE, TRUCK, NAV, LANES } from '../data/layout.ts';
import type { Fixture, FixType, Slot, XZ } from '../data/layout.ts';
import { P, STORE } from '../data/catalog.ts';
import type { Product } from '../data/catalog.ts';
import { G, R } from '../core/state.ts';
import { mat, uniqueMat, box, cyl, sph, at, grp, signPlane, signTexture, tileTexture, speckleTexture, plankTexture, stripeTexture, productGeo, productHeight, canvasTex, FONT } from './models.ts';
import { blockRect } from './nav.ts';
import { scene } from './scene.ts';
import { STOCKS, COMMODITIES, IDX } from '../markets/instruments.ts';
import { plx, changeToday } from '../markets/market.ts';

const BRAND = '#ff4b2b', TAG = '#ffd60a', INK = '#17171c', METAL = '#e9e6e0', DARK = '#3a3d45';

/** A status light on a fixture. */
type Led = THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
/** What an asset shows in the world: a status light, a temperature display (freezers), a fan (the air handler). */
interface AssetLook { led?: Led; disp?: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; lastTemp?: string; fan?: THREE.Group }
/** What an IT item shows: a status light, or a screen or port lights that change colour. */
interface CiLook { led?: Led; screenMat?: THREE.MeshStandardMaterial; portsMat?: THREE.MeshStandardMaterial }
/** A wall that fades out when it is between the camera and you: the storefront fascia (front), or an outside wall facing normal. */
type FadeWall = { mesh: THREE.Mesh; mats: THREE.Material[] } & ({ front: true } | { front?: false; normal: THREE.Vector3; point: THREE.Vector3 });
/** The store's moving and clickable parts, made by buildStore. */
interface StoreParts {
  root: THREE.Group;
  slots: Record<string, { im: THREE.InstancedMesh; max: number }>;   // product displays by sku; max: how many fit
  assets: Record<string, AssetLook>;
  cis: Record<string, CiLook>;
  lanes: Record<number, { num: THREE.Mesh; numMat: THREE.MeshBasicMaterial }>;   // the lane number lights
  pickables: THREE.Object3D[];       // what clicks and taps can hit (userData.use says what it is)
  fadeWalls: FadeWall[];
  door: { left: THREE.Group; right: THREE.Group; open: number; led: Led } | null;   // the entrance doors; open: 0..1
  dockDoor: THREE.Mesh | null;       // the roll-up door, up while the truck is in
  truck: THREE.Group | null;
  truckT: number;                    // 0: away, 1: at the dock
  mop: THREE.Group | null;
  belts: Record<number, THREE.CanvasTexture>;
  beacon: THREE.Group | null;        // the ring and beam over where you are walking to
  spills: THREE.Group;
  safe: { led: Led } | null;
  ticker: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; key: string } | null;
}
export const S: StoreParts = {
  root: new THREE.Group(), slots: {}, assets: {}, cis: {}, lanes: {}, pickables: [],
  fadeWalls: [], door: null, dockDoor: null, truck: null, truckT: 0, mop: null, belts: {}, beacon: null, spills: new THREE.Group(),
  safe: null, ticker: null,
};

const tag = <T extends THREE.Object3D>(obj: T, use: string): T => { obj.userData.use = use; S.pickables.push(obj); return obj; };
const led = (color = '#3ddc84'): Led => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 }));
  return m;
};
/** Light an LED (none: the store has no such fixture). */
function setLed(m: Led | undefined, color: THREE.ColorRepresentation): void { if (!m) return; m.material.color.set(color); m.material.emissive.set(color); }
const OK_C = '#3ddc84', BAD_C = '#ff2d2d', WARN_C = '#ffb020';

export function buildStore(): StoreParts {
  scene.add(S.root);
  S.root.add(S.spills);
  buildGround();
  buildFloors();
  buildWalls();
  for (const f of FIX) buildFixture(f);
  buildSlots();
  buildOutside();
  buildBeacon();
  // navigation: outside world is open, walls and fixtures block
  blockNav();
  return S;
}

// ------------------------------------------------------------------ ground & floors
function buildGround() {
  const asphalt = speckleTexture('#535862', ['#3e434b', '#6a707b', '#2f333a'], { count: 1400 });
  asphalt.repeat.set(30, 30);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), mat('#ffffff', { map: asphalt, rough: 0.95 }));
  g.rotation.x = -Math.PI / 2; g.position.set(0, -0.02, 10); g.receiveShadow = true;
  S.root.add(g);
  const walk = speckleTexture('#d9d4ca', ['#bfb9ad', '#ece8df'], { count: 600 });
  walk.repeat.set(20, 1.5);
  const sw = new THREE.Mesh(new THREE.PlaneGeometry(44, 3), mat('#ffffff', { map: walk }));
  sw.rotation.x = -Math.PI / 2; sw.position.set(0, 0.005, 13.6); sw.receiveShadow = true;
  S.root.add(sw);
  // parking bays
  for (let row = 0; row < 2; row++) for (let i = -9; i <= 9; i++) {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 4.6), mat('#f4f1ea', { basic: true }));
    l.rotation.x = -Math.PI / 2; l.position.set(i * 2.6 + 1.3, 0.01, 19 + row * 6.2);
    S.root.add(l);
  }
  // crosswalk to the door
  for (let i = 0; i < 6; i++) {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.45), mat('#f4f1ea', { basic: true }));
    c.rotation.x = -Math.PI / 2; c.position.set(ENTRANCE.spawn[0], 0.012, 15.6 + i * 0.9);
    S.root.add(c);
  }
}

function buildFloors() {
  const tex = {
    tile: tileTexture('#f1ede5', '#d8d1c4', 4, { noise: 0.025 }),
    concrete: speckleTexture('#c4bfb5', ['#a9a398', '#d6d1c7', '#9b958a'], { count: 1100 }),
    carpet: speckleTexture('#6c7d97', ['#5a6a82', '#7f90aa', '#4f5d72'], { count: 2500, r: 0.8 }),
    wood: plankTexture('#c99a66', '#a97c4c'),
  };
  for (const a of AREAS) {
    const w = a.x1 - a.x0, d = a.z1 - a.z0;
    const t = tex[a.floor].clone();
    t.needsUpdate = true;
    t.repeat.set(w / (a.floor === 'tile' ? 2.4 : 4), d / (a.floor === 'tile' ? 2.4 : 4));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat('#ffffff', { map: t, rough: a.floor === 'tile' ? 0.55 : 0.9, unique: a.id }));
    m.rotation.x = -Math.PI / 2;
    m.position.set((a.x0 + a.x1) / 2, 0.01, (a.z0 + a.z1) / 2);
    m.receiveShadow = true;
    S.root.add(m);
  }
  // safety lines in the backroom aisle + dock apron
  const yl = mat(TAG, { rough: 0.6 });
  [[-16, -9.75, 2, 0.08], [-16, -6.45, 2, 0.08]].forEach(([x0, z, x1]) => {
    const l = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(x1 - x0), 0.08), yl);
    l.rotation.x = -Math.PI / 2; l.position.set((x0 + x1) / 2, 0.015, z); S.root.add(l);
  });
  // brand runner mat inside the entrance
  const runner = new THREE.Mesh(new THREE.PlaneGeometry(3, 1.6), mat('#2a2c33', { rough: 1 }));
  runner.rotation.x = -Math.PI / 2; runner.position.set(-11.5, 0.015, 11.0); runner.receiveShadow = true;
  S.root.add(runner);
}

// ------------------------------------------------------------------ walls
function buildWalls() {
  for (const w of WALLS) {
    const [ax, az] = w.a, [bx, bz] = w.b;
    const len = Math.hypot(bx - ax, bz - az);
    const horiz = Math.abs(bz - az) < 0.01;
    const cxm = (ax + bx) / 2, czm = (az + bz) / 2;
    if (w.glass) {
      // storefront: glass with mullions and a brand fascia
      const glass = box(horiz ? len : 0.06, 2.6, horiz ? 0.06 : len, '#bfe6ff', { transparent: true, opacity: 0.22, rough: 0.1, cast: false, depthWrite: false });
      at(glass, cxm, 1.3, czm); S.root.add(glass);
      for (let k = 0; k <= Math.round(len / 1.5); k++) {
        const t = k / Math.round(len / 1.5);
        const mx = ax + (bx - ax) * t, mz = az + (bz - az) * t;
        S.root.add(at(box(0.08, 2.6, 0.1, DARK), mx, 1.3, mz));
      }
      const fasciaMat = uniqueMat(BRAND, { transparent: true });
      const fascia = box(horiz ? len : 0.3, 0.42, horiz ? 0.3 : len, BRAND, { material: fasciaMat });
      at(fascia, cxm, 2.81, czm);
      S.root.add(fascia);
      S.fadeWalls.push({ mesh: fascia, mats: [fasciaMat], front: true });
      continue;
    }
    const h = w.ext ? 3.0 : 1.25;
    const wallMat = w.ext ? uniqueMat('#f3efe7', { transparent: true }) : mat('#f3efe7');
    const m = box(horiz ? len + 0.2 : 0.22, h, horiz ? 0.22 : len + 0.2, '#f3efe7', { material: wallMat });
    at(m, cxm, h / 2, czm);
    S.root.add(m);
    const capMat = w.ext ? uniqueMat(w.ext ? BRAND : DARK, { transparent: true }) : mat(DARK);
    const cap = box(horiz ? len + 0.22 : 0.26, w.ext ? 0.34 : 0.07, horiz ? 0.26 : len + 0.22, DARK, { material: capMat });
    at(cap, cxm, h + (w.ext ? -0.17 : 0.035), czm);
    S.root.add(cap);
    if (w.ext) {
      const normal = horiz ? new THREE.Vector3(0, 0, Math.sign(czm) || -1) : new THREE.Vector3(Math.sign(cxm), 0, 0);
      S.fadeWalls.push({ mesh: m, mats: [wallMat, capMat], normal, point: new THREE.Vector3(cxm, 0, czm) });
    }
  }
  // dock roll-up door
  const rt = canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#9aa3ad'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#7f8893';
    for (let y = 0; y < h; y += 12) g.fillRect(0, y, w, 4);
    g.fillStyle = TAG; g.fillRect(0, h - 18, w, 18);
  });
  const roll = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.8, DOCK_DOOR.z1 - DOCK_DOOR.z0), mat('#ffffff', { map: rt }));
  at(roll, DOCK_DOOR.x, 1.4, (DOCK_DOOR.z0 + DOCK_DOOR.z1) / 2);
  roll.castShadow = true;
  S.root.add(roll);
  S.dockDoor = roll;
  // entrance doors (DR-1)
  const doorMat = uniqueMat('#d4efff', { transparent: true, opacity: 0.35, rough: 0.1, depthWrite: false });
  const left = grp(box(1.5, 2.4, 0.05, '#d4efff', { material: doorMat, cast: false }), at(box(1.5, 0.1, 0.08, DARK), 0, 1.2, 0), at(box(0.06, 2.4, 0.08, DARK), 0.72, 0, 0));
  const right = grp(box(1.5, 2.4, 0.05, '#d4efff', { material: doorMat, cast: false }), at(box(1.5, 0.1, 0.08, DARK), 0, 1.2, 0), at(box(0.06, 2.4, 0.08, DARK), -0.72, 0, 0));
  at(left, -12.25, 1.2, 12); at(right, -10.75, 1.2, 12);
  const header = at(box(3.4, 0.4, 0.3, DARK), -11.5, 2.6, 12);
  const sensor = at(box(0.3, 0.1, 0.12, '#222'), -11.5, 2.34, 11.8);
  const dl = led(OK_C); at(dl, -11.15, 2.36, 11.73);
  S.root.add(left, right, header, sensor, dl);
  tag(header, 'DR-1');
  S.door = { left, right, open: 0, led: dl };
  S.assets['DR-1'] = { led: dl };
}

// ------------------------------------------------------------------ fixtures
function hangSign(text: string, x: number, z: number, y = 2.45, w = 2.2, opts: { bg?: string; fg?: string; rod?: boolean } = {}): THREE.Mesh {
  const s = signPlane(text, w, 0.48, { bg: opts.bg ?? BRAND, fg: opts.fg ?? '#ffffff', w: 512, h: 112 });
  s.position.set(x, y, z);
  s.rotation.x = -0.35;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.48), mat(DARK));
  back.rotation.y = Math.PI; back.position.z = -0.005;
  s.add(back);
  const rod = at(cyl(0.012, 0.012, 3.0 - y, '#777', 6, { cast: false }), x, y + (3.0 - y) / 2 + 0.2, z);
  S.root.add(s);
  if (opts.rod !== false) S.root.add(rod);
  return s;
}

function buildFixture(f: Fixture): void {
  const g = new THREE.Group();
  g.position.set(f.x, 0, f.z);
  S.root.add(g);
  const B = BUILDERS[f.type];
  if (B) B(f, g);
}

type Builder = (f: Fixture, g: THREE.Group) => void;
const BUILDERS: Record<FixType, Builder> = {
  gondola(f, g) {
    g.add(at(box(f.w, 0.14, f.d, DARK), 0, 0.07, 0));
    g.add(at(box(0.06, 1.62, f.d, '#d9d4ca'), 0, 0.81, 0));
    for (const side of [-1, 1]) {
      for (const y of [0.2, 0.7, 1.2]) {
        g.add(at(box(0.5, 0.03, f.d, METAL, { cast: false }), side * 0.29, y, 0));
        g.add(at(box(0.012, 0.045, f.d - 0.04, TAG, { cast: false }), side * 0.545, y - 0.01, 0));
      }
    }
    for (const e of [-1, 1]) g.add(at(box(f.w + 0.04, 1.64, 0.06, BRAND), 0, 0.82, e * (f.d / 2 + 0.03)));
    g.add(at(box(f.w + 0.02, 0.05, f.d + 0.1, DARK), 0, 1.645, 0));
    hangSign(f.sign ?? '', f.x, f.z + f.d / 2 + 0.15, 2.35, 1.9);
  },
  produce(f, g) {
    const wood = '#b9824c';
    g.add(at(box(f.w, 0.08, f.d, wood), 0, 0.78, 0));
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(at(box(0.08, 0.78, 0.08, '#8a5a2e'), lx * (f.w / 2 - 0.1), 0.39, lz * (f.d / 2 - 0.1)));
    for (const s of [-1, 1]) {
      g.add(at(box(f.w - 0.1, 0.16, 0.05, '#a06c3a'), 0, 0.88, s * (f.d / 2 - 0.05)));
    }
    g.add(at(box(f.w - 0.1, 0.16, 0.05, '#a06c3a'), 0, 0.88, 0));
    g.add(at(box(0.05, 0.18, f.d - 0.1, '#a06c3a'), f.w / 2 - 0.05, 0.86, 0));
    if (f.sign) hangSign(f.sign, f.x, f.z + 1.4, 2.35, 2.0, { bg: '#2f8f4e' });
  },
  freezer(f, g) {
    g.add(at(box(f.w, 0.82, f.d, '#f5f7f8'), 0, 0.41, 0));
    g.add(at(box(f.w + 0.01, 0.12, f.d + 0.01, DARK), 0, 0.06, 0));
    g.add(at(box(f.w - 0.12, 0.02, f.d - 0.12, '#1d3b66', { emissive: '#12305a', ei: 0.6 }), 0, 0.55, 0));
    const lid = box(f.w - 0.04, 0.03, f.d - 0.04, '#cfeeff', { transparent: true, opacity: 0.28, rough: 0.05, cast: false, depthWrite: false });
    g.add(at(lid, 0, 0.84, 0));
    g.add(at(box(f.w, 0.04, 0.04, '#9aa5b1'), 0, 0.84, 0));
    const l = led(OK_C); at(l, f.w / 2 - 0.2, 0.7, f.d / 2 + 0.01); g.add(l);
    const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.14), new THREE.MeshBasicMaterial({ map: tempTexture('-18'), toneMapped: false }));
    at(disp, f.w / 2 - 0.55, 0.7, f.d / 2 + 0.012); g.add(disp);
    if (f.sign) hangSign(f.sign, f.x + 1.7, f.z - 0.3, 2.3, 1.6, { bg: '#1f6fd1' });
    S.assets[f.id] = { led: l, disp, lastTemp: '-18' };
    tag(g, f.id);
  },
  cooler(f, g) {
    const h = 2.1;
    g.add(at(box(f.w, h, 0.06, '#e8ecef'), 0, h / 2, -f.d / 2 + 0.03));
    for (const s of [-1, 1]) g.add(at(box(0.06, h, f.d, '#f2f4f6'), s * (f.w / 2 - 0.03), h / 2, 0));
    g.add(at(box(f.w, 0.3, f.d, DARK), 0, 0.15, 0));
    const head = box(f.w, 0.26, f.d, BRAND);
    g.add(at(head, 0, h - 0.13, 0));
    for (const y of [0.62, 1.07, 1.52]) g.add(at(box(f.w - 0.12, 0.025, f.d - 0.12, '#dfe6ea', { cast: false }), 0, y - 0.04, 0.02));
    g.add(at(box(f.w - 0.2, 0.03, 0.05, '#ffffff', { emissive: '#ffffff', ei: 1.2 }), 0, h - 0.3, 0));
    const glass = box(f.w - 0.08, h - 0.6, 0.02, '#d8f1ff', { transparent: true, opacity: 0.18, rough: 0.05, cast: false, depthWrite: false });
    g.add(at(glass, 0, 0.3 + (h - 0.6) / 2, f.d / 2 - 0.01));
    for (let k = 0; k <= 3; k++) g.add(at(box(0.04, h - 0.6, 0.04, '#9aa5b1', { cast: false }), -f.w / 2 + 0.04 + k * ((f.w - 0.08) / 3), 0.3 + (h - 0.6) / 2, f.d / 2));
    const s = signPlane(f.sign || 'Dairy', f.w - 0.3, 0.2, { bg: BRAND, w: 512, h: 48, size: 0.7 });
    at(s, 0, h - 0.13, f.d / 2 + 0.006); g.add(s);
    const l = led(OK_C); at(l, f.w / 2 - 0.15, h - 0.13, f.d / 2 + 0.01); g.add(l);
    if (f.id === 'C-01') { S.assets[f.id] = { led: l }; tag(g, f.id); }
  },
  wallshelf(f, g) {
    const wood = f.id === 'BK' ? '#c08a55' : '#4a4f5a';
    g.add(at(box(f.w, 1.9, 0.05, f.id === 'BK' ? '#e9d8bf' : '#d6d9de'), 0, 0.95, -f.d / 2 + 0.025));
    g.add(at(box(f.w, 0.14, f.d, DARK), 0, 0.07, 0));
    for (const y of [0.32, 0.82, 1.32]) {
      g.add(at(box(f.w, 0.03, f.d - 0.05, wood, { cast: false }), 0, y, 0));
      g.add(at(box(f.w - 0.02, 0.045, 0.012, TAG, { cast: false }), 0, y - 0.01, f.d / 2 - 0.02));
    }
    for (const s of [-1, 1]) g.add(at(box(0.04, 1.9, f.d, wood), s * (f.w / 2), 0.95, 0));
    const sg = signPlane(f.sign ?? '', f.w * 0.8, 0.32, { bg: f.id === 'BK' ? '#b8692f' : INK, w: 512, h: 72 });
    at(sg, 0, 2.15, -f.d / 2 + 0.06); sg.rotation.x = -0.25; g.add(sg);
  },
  checkout(f, g) {
    if (f.lane == null) return;   // every checkout has a lane
    const lane = f.lane, L = LANES[lane];
    g.add(at(box(f.w, 0.86, f.d, '#f7f5f1'), 0, 0.43, 0));
    g.add(at(box(0.02, 0.5, f.d - 0.2, BRAND, { cast: false }), -f.w / 2 - 0.01, 0.5, 0));
    g.add(at(box(f.w + 0.02, 0.1, f.d + 0.02, DARK), 0, 0.05, 0));
    const beltTex = stripeTexture('#2b2d33', '#3a3d45', 10);
    beltTex.repeat.set(1, 8);
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.02, 1.7), mat('#ffffff', { map: beltTex, unique: `belt${lane}`, rough: 0.7 }));
    at(belt, -0.05, 0.875, -0.45); belt.receiveShadow = true; g.add(belt);
    S.belts[lane] = beltTex;
    g.add(at(box(0.62, 0.03, 0.75, '#c9ced6'), -0.05, 0.875, 0.95));
    // POS terminal facing the cashier (+x)
    const stand = at(cyl(0.03, 0.05, 0.32, '#30333a', 8), 0.22, 1.02, 0.55);
    const screenMat = uniqueMat('#1f8cff', { emissive: '#1f8cff', ei: 0.9, rough: 0.3 });
    const screen = box(0.04, 0.26, 0.38, '#1f8cff', { material: screenMat });
    at(screen, 0.24, 1.3, 0.55); screen.rotation.z = 0.25;
    const bezel = at(box(0.035, 0.3, 0.42, '#1b1d22'), 0.26, 1.3, 0.55); bezel.rotation.z = 0.25;
    const drawer = at(box(0.42, 0.14, 0.46, '#2a2d33'), 0.25, 0.8, 0.55);
    g.add(stand, bezel, screen, drawer);
    // card reader on the customer side
    const reader = at(box(0.1, 0.16, 0.08, '#202227'), -0.32, 0.97, 0.35); reader.rotation.z = -0.3;
    const rl = led(OK_C); at(rl, -0.36, 1.06, 0.35); rl.scale.setScalar(0.6);
    g.add(reader, rl);
    // printer
    const printer = at(box(0.2, 0.14, 0.22, '#e6e8eb'), 0.28, 0.93, 1.1);
    const pl = led(OK_C); at(pl, 0.39, 0.97, 1.1); pl.scale.setScalar(0.6);
    g.add(printer, pl);
    // lane light pole
    const pole = at(cyl(0.035, 0.035, 2.2, '#5b606b', 8), -f.w / 2 + 0.05, 1.1, -f.d / 2 + 0.05);
    const numMat = new THREE.MeshBasicMaterial({ map: signTexture(String(lane), { bg: TAG, fg: INK, w: 128, h: 128, size: 0.7 }), toneMapped: false });
    const num = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), numMat);
    at(num, -f.w / 2 + 0.05, 2.35, -f.d / 2 + 0.05);
    g.add(pole, num);
    S.lanes[lane] = { num, numMat };
    S.cis[`POS-${lane}`] = { screenMat };
    S.cis[`CR-${lane}`] = { led: rl };
    S.cis[`PR-${lane}`] = { led: pl };
    S.assets[`CV-${lane}`] = {};
    tag(g, lane === 1 ? 'lane1' : 'lane2eq');
    // floor arrows for the queue
    const q = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 3.6), mat('#ffffff', { transparent: true, opacity: 0.0, basic: true }));
    q.visible = false;
    g.add(q);
    void L;
  },
  servicedesk(f, g) {
    g.add(at(box(f.w, 1.05, f.d, '#f7f5f1'), 0, 0.525, 0));
    g.add(at(box(f.w + 0.04, 0.06, f.d + 0.1, INK), 0, 1.08, 0));
    g.add(at(box(f.w - 0.2, 0.6, 0.02, BRAND, { cast: false }), 0, 0.55, -f.d / 2 - 0.01));
    const mon = at(box(0.45, 0.3, 0.04, '#1b1d22'), 0.8, 1.3, 0.1); g.add(mon);
    const card = at(box(0.24, 0.01, 0.17, TAG), -0.6, 1.115, -0.05); card.rotation.y = 0.2; g.add(card);
    const s = signPlane('Customer service', 2.4, 0.42, { bg: INK, fg: TAG, w: 512, h: 90 });
    at(s, 0, 2.35, 0.2); s.rotation.x = -0.35; g.add(s);
    tag(g, 'desk');
  },
  pillar(f, g) {
    g.add(at(box(f.w, 3.0, f.d, '#d6d1c8'), 0, 1.5, 0));
    const ap = at(cyl(0.17, 0.17, 0.05, '#f4f4f4', 20), 0, 2.85, f.d / 2 + 0.06);
    ap.rotation.x = Math.PI / 2;
    const l = led(OK_C); at(l, 0, 2.85, f.d / 2 + 0.1); l.scale.setScalar(0.7);
    g.add(ap, l);
    S.cis['AP-1'] = { led: l };
    tag(g, 'AP-1');
  },
  promo(f, g) {
    g.add(at(box(f.w, 0.5, f.d, BRAND), 0, 0.25, 0));
    const colors = ['#ffb000', '#c1121f', '#7cc6f2', '#ff4f8b', '#18c29c', '#ffd84d'];
    let k = 0;
    for (let y = 0; y < 3; y++) for (let i = 0; i < 4 - y; i++) for (let j = 0; j < 2; j++) {
      g.add(at(box(0.3, 0.28, 0.3, colors[k++ % colors.length]), -0.48 + i * 0.32 + y * 0.16, 0.64 + y * 0.29, -0.17 + j * 0.34));
    }
    const s = signPlane('Weekly deals', 1.4, 0.36, { bg: TAG, fg: INK, w: 512, h: 128 });
    at(s, 0, 1.9, 0); s.rotation.x = -0.3; g.add(s);
    g.add(at(cyl(0.02, 0.02, 0.9, '#777', 6), 0, 1.4, -0.05));
  },
  rack(f, g) {
    const up = '#2f5fb3', beam = '#ff7a1a';
    for (const sx of [-1, 0, 1]) for (const sz of [-1, 1]) g.add(at(box(0.08, 2.7, 0.08, up), sx * (f.w / 2 - 0.04), 1.35, sz * (f.d / 2 - 0.04)));
    const cardboard = ['#c8a26b', '#b88e57', '#d4b07a'];
    for (const y of [0.12, 1.2, 2.28]) {
      for (const sz of [-1, 1]) g.add(at(box(f.w, 0.1, 0.07, beam), 0, y, sz * (f.d / 2 - 0.04)));
      g.add(at(box(f.w - 0.1, 0.03, f.d - 0.1, '#d9c39a', { cast: false }), 0, y + 0.06, 0));
      for (let i = 0; i < 5; i++) {
        const bh = 0.35 + ((i * 7 + y * 10) % 3) * 0.12;
        const bx = box(0.56, bh, 0.8, cardboard[(i + Math.round(y)) % 3]);
        at(bx, -f.w / 2 + 0.4 + i * 0.67, y + 0.08 + bh / 2, 0);
        g.add(bx);
        const stripe = box(0.57, 0.06, 0.81, ['#ff4b2b', '#1f7bd8', '#18c29c', '#ffb000', '#ff4f8b'][(i + Math.round(y * 3)) % 5], { cast: false });
        at(stripe, -f.w / 2 + 0.4 + i * 0.67, y + 0.08 + bh * 0.7, 0);
        g.add(stripe);
      }
    }
    tag(g, 'rack');
  },
  ahu(f, g) {
    g.add(at(box(f.w, 1.9, f.d, '#9fb0bf'), 0, 0.95, 0));
    g.add(at(box(0.7, 1.1, 0.7, '#b8c4cf'), 0.3, 2.45, -0.2));
    g.add(at(box(f.w + 0.02, 0.1, f.d + 0.02, DARK), 0, 0.05, 0));
    const ring = at(cyl(0.5, 0.5, 0.06, '#2b2f36', 24), 0, 1.0, f.d / 2 + 0.02); ring.rotation.x = Math.PI / 2;
    const fan = new THREE.Group();
    for (let i = 0; i < 4; i++) { const b = box(0.12, 0.84, 0.02, '#c9d3dc'); b.rotation.z = (i * Math.PI) / 4; fan.add(b); }
    at(fan, 0, 1.0, f.d / 2 + 0.06);
    const hub = at(cyl(0.08, 0.08, 0.06, '#666', 10), 0, 1.0, f.d / 2 + 0.07); hub.rotation.x = Math.PI / 2;
    const l = led(OK_C); at(l, f.w / 2 - 0.15, 1.7, f.d / 2 + 0.01);
    const label = signPlane('HVAC-1', 0.7, 0.18, { bg: INK, fg: '#ffffff', w: 256, h: 64 });
    at(label, -0.35, 1.7, f.d / 2 + 0.01);
    g.add(ring, fan, hub, l, label);
    S.assets['HVAC-1'] = { led: l, fan };
    tag(g, 'HVAC-1');
  },
  cabinet(f, g) {
    g.add(at(box(f.w, 2.0, f.d, '#7d8794'), 0, 1.0, 0));
    g.add(at(box(0.02, 1.9, 0.02, '#5d6672'), -f.w / 2 - 0.01, 1.0, 0));
    g.add(at(box(0.03, 0.18, 0.04, '#ddd'), -f.w / 2 - 0.02, 1.0, -0.12));
    const s = signPlane('Parts', 0.9, 0.26, { bg: TAG, fg: INK, w: 256, h: 72 });
    at(s, 0, 2.3, 0.2); s.rotation.x = -0.3; g.add(s);
    tag(g, 'parts');
  },
  panel(f, g) {
    g.add(at(box(f.w, 1.1, 0.16, '#8a939e'), 0, 1.45, -0.02));
    g.add(at(box(f.w, 0.08, 0.17, TAG), 0, 2.04, -0.02));
    const l = led(OK_C); at(l, 0.3, 1.85, -0.11);
    g.add(l);
    const s = signPlane('LP-1', 0.5, 0.16, { bg: INK, w: 256, h: 80 });
    at(s, -0.15, 1.85, -0.105); s.rotation.y = Math.PI; g.add(s);
    S.assets['LP-1'] = { led: l };
    tag(g, 'LP-1');
  },
  mop(_f, g) {
    g.add(at(cyl(0.22, 0.18, 0.32, TAG, 14), -0.1, 0.16, 0));
    const handle = at(cyl(0.02, 0.02, 1.4, '#8b5a2b', 6), -0.05, 0.8, 0.05); handle.rotation.z = 0.15;
    const head = at(box(0.3, 0.1, 0.12, '#e8e8e8'), -0.12, 0.2, 0.05);
    const mop = grp(handle, head);
    g.add(mop);
    const cone = grp(at(cyl(0.02, 0.2, 0.55, TAG, 4), 0, 0.27, 0));
    at(cone, 0.3, 0, 0.25); g.add(cone);
    S.mop = mop;
    tag(g, 'mop');
  },
  baler(f, g) {
    g.add(at(box(f.w, 1.6, f.d, '#4f6d7a'), 0, 0.8, 0));
    g.add(at(box(f.w - 0.2, 0.5, 0.05, '#2b2f36'), 0, 1.1, f.d / 2 + 0.01));
    for (let i = 0; i < 2; i++) g.add(at(box(0.7, 0.5, 0.6, '#c8a26b'), -0.45 + i * 0.9, 0.25, f.d / 2 + 0.5));
  },
  dock(_f, g) {
    const plate = at(box(1.4, 0.06, 3.0, '#8f979f'), 0.5, 0.03, 0);
    g.add(plate);
    const s = signPlane('Dock', 0.9, 0.26, { bg: TAG, fg: INK, w: 256, h: 72 });
    at(s, 0.9, 2.5, -1.2); s.rotation.x = -0.3; g.add(s);
    tag(g, 'dock');
  },
  timeclock(_f, g) {
    const body = at(box(0.14, 0.42, 0.34, '#2a2d33'), 0, 1.45, 0);
    const scr = at(box(0.01, 0.12, 0.2, '#5df2a5', { emissive: '#3ad48a', ei: 0.8 }), 0.075, 1.55, 0);
    const rack = at(box(0.06, 0.5, 0.3, '#c9ced6'), 0.04, 1.0, 0.42);
    g.add(body, scr, rack);
    const s = signPlane('Time clock', 1.0, 0.24, { bg: BRAND, w: 256, h: 64 });
    at(s, 0.3, 2.25, 0); s.rotation.x = -0.35; g.add(s);
    tag(g, 'timeclock');
  },
  desk(f, g) {
    g.add(at(box(f.w, 0.06, f.d, '#c99a66'), 0, 0.75, 0));
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(at(box(0.05, 0.75, 0.05, DARK), lx * (f.w / 2 - 0.06), 0.375, lz * (f.d / 2 - 0.06)));
    const scrMat = uniqueMat('#2a7fff', { emissive: '#2a7fff', ei: 0.8 });
    const scr = box(0.62, 0.38, 0.03, '#2a7fff', { material: scrMat });
    at(scr, 0, 1.08, -0.15); g.add(scr);
    g.add(at(box(0.66, 0.42, 0.02, '#1b1d22'), 0, 1.08, -0.17));
    g.add(at(box(0.06, 0.2, 0.06, '#1b1d22'), 0, 0.88, -0.2));
    g.add(at(box(0.45, 0.02, 0.15, '#2a2d33'), 0, 0.79, 0.15));
    const tower = at(box(0.2, 0.45, 0.45, '#2a2d33'), 0.75, 0.25, 0);
    g.add(tower);
    const chair = grp(at(box(0.5, 0.08, 0.5, '#30343d'), 0, 0.5, 0), at(box(0.5, 0.55, 0.06, '#30343d'), 0, 0.8, 0.24), at(cyl(0.03, 0.03, 0.45, '#666', 6), 0, 0.24, 0));
    at(chair, 0, 0, 0.75); g.add(chair);
    S.cis['PC-1'] = { screenMat: scrMat };
    tag(g, 'pc');
  },
  netrack(f, g) {
    g.add(at(box(f.w, 2.1, f.d, '#1d1f24'), 0, 1.05, 0));
    const sw = at(box(f.w - 0.1, 0.1, 0.05, '#3a3d45'), 0, 1.5, f.d / 2 + 0.01);
    const portsMat = uniqueMat('#3ddc84', { emissive: '#3ddc84', ei: 1.4 });
    const ports = box(f.w - 0.2, 0.025, 0.01, '#3ddc84', { material: portsMat, cast: false });
    at(ports, 0, 1.5, f.d / 2 + 0.04);
    g.add(sw, ports);
    for (let i = 0; i < 4; i++) g.add(at(box(f.w - 0.1, 0.12, 0.05, '#2a2d33'), 0, 0.6 + i * 0.22, f.d / 2 + 0.01));
    const s = signPlane('SW-1', 0.5, 0.16, { bg: TAG, fg: INK, w: 256, h: 80 });
    at(s, 0, 1.85, f.d / 2 + 0.01); g.add(s);
    S.cis['SW-1'] = { portsMat };
    tag(g, 'SW-1');
  },
  itshelf(f, g) {
    g.add(at(box(f.w, 1.6, f.d, '#d6d9de'), 0, 0.8, 0));
    for (let i = 0; i < 3; i++) {
      const r = at(cyl(0.09, 0.09, 0.12, '#ffffff', 12), -0.1, 1.0, -0.4 + i * 0.25); r.rotation.z = Math.PI / 2; g.add(r);
    }
    g.add(at(box(0.3, 0.12, 0.4, '#1f7bd8'), -0.1, 0.55, 0.3));
    const s = signPlane('IT supplies', 1.0, 0.24, { bg: '#1f7bd8', w: 256, h: 64 });
    at(s, -0.2, 2.0, 0); s.rotation.x = -0.35; g.add(s);
    tag(g, 'itshelf');
  },
  copier(f, g) {
    g.add(at(box(f.w, 1.0, f.d, '#e4e6ea'), 0, 0.5, 0));
    g.add(at(box(f.w - 0.1, 0.08, f.d - 0.1, '#30333a'), 0, 1.04, 0));
  },
  table(f, g) {
    g.add(at(box(f.w, 0.06, f.d, '#f2efe8'), 0, 0.74, 0));
    g.add(at(cyl(0.05, 0.05, 0.72, DARK, 8), 0, 0.36, 0));
    for (const [cxp, czp] of [[-0.55, -0.85], [0.55, -0.85], [-0.55, 0.85], [0.55, 0.85]]) {
      const c = grp(at(box(0.44, 0.06, 0.44, BRAND), 0, 0.46, 0), at(box(0.44, 0.45, 0.05, BRAND), 0, 0.7, czp < 0 ? -0.2 : 0.2), at(cyl(0.025, 0.025, 0.45, DARK, 6), 0, 0.22, 0));
      at(c, cxp, 0, czp); g.add(c);
    }
    const cup = at(cyl(0.04, 0.035, 0.09, '#ffffff', 10), 0.3, 0.81, 0.1); g.add(cup);
    const plant = grp(at(cyl(0.18, 0.14, 0.35, '#c8673c', 10), 0, 0.175, 0), at(sph(0.32, '#3f8f4e', { ws: 8, hs: 6, flat: true }), 0, 0.6, 0));
    at(plant, 1.9, 0, -2.2); g.add(plant);
    tag(g, 'breakTable');
  },
  coffee(f, g) {
    g.add(at(box(f.w, 0.9, f.d, '#c99a66'), 0, 0.45, 0));
    g.add(at(box(f.w + 0.02, 0.04, f.d + 0.02, '#3a3d45'), 0, 0.92, 0));
    const m = at(box(0.42, 0.55, 0.38, '#25272d'), -0.05, 1.22, -0.35);
    const pot = at(cyl(0.08, 0.07, 0.16, '#c7e3f0', 10, { transparent: true, opacity: 0.6 }), -0.18, 1.02, -0.35);
    const l = led(OK_C); at(l, -0.27, 1.4, -0.35);
    g.add(m, pot, l);
    for (let i = 0; i < 3; i++) g.add(at(cyl(0.04, 0.035, 0.09, '#ffffff', 10), -0.1, 0.99, 0.15 + i * 0.12));
    S.assets['CM-1'] = { led: l };
    const s = signPlane('Coffee', 0.8, 0.22, { bg: '#6b3f22', w: 256, h: 70 });
    at(s, -0.3, 2.0, -0.35); s.rotation.x = -0.3; s.rotation.y = -Math.PI / 2 + 0.6; g.add(s);
    tag(g, 'CM-1');
  },
  lockers(f, g) {
    const cols = ['#4c6a8a', '#557497', '#4c6a8a', '#557497', '#4c6a8a', '#557497'];
    for (let i = 0; i < 6; i++) {
      g.add(at(box(f.w / 6 - 0.02, 1.9, f.d, cols[i]), -f.w / 2 + (i + 0.5) * (f.w / 6), 0.95, 0));
      g.add(at(box(0.04, 0.12, 0.02, '#ddd'), -f.w / 2 + (i + 0.5) * (f.w / 6) + 0.18, 1.0, f.d / 2 + 0.01));
    }
  },
  fridge(f, g) {
    g.add(at(box(f.w, 1.8, f.d, '#f4f6f8'), 0, 0.9, 0));
    g.add(at(box(0.03, 0.5, 0.04, '#9aa5b1'), f.w / 2 - 0.12, 1.2, f.d / 2 + 0.02));
  },
  safe(f, g) {
    const steel = '#4a4f58';
    g.add(at(box(f.w, 0.95, f.d, steel, { metal: 0.35, rough: 0.45 }), 0, 0.475, 0));
    g.add(at(box(f.w - 0.1, 0.84, 0.03, '#5d636e', { metal: 0.4, rough: 0.4 }), 0, 0.475, f.d / 2 + 0.015));
    const dial = cyl(0.085, 0.085, 0.04, '#c9ccd2', 20, { metal: 0.6, rough: 0.3 });
    dial.rotation.x = Math.PI / 2;
    g.add(at(dial, -0.07, 0.56, f.d / 2 + 0.05));
    g.add(at(box(0.035, 0.22, 0.05, '#c9ccd2', { metal: 0.6, rough: 0.3 }), 0.19, 0.46, f.d / 2 + 0.05));
    const lamp = led(OK_C);
    at(lamp, 0.19, 0.78, f.d / 2 + 0.04);
    g.add(lamp);
    S.safe = { led: lamp };
    tag(g, 'safe');
  },
  ticker(f, g) {
    const W = 1024, H = 320;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const h = f.w * H / W;
    g.add(at(box(f.w + 0.1, h + 0.1, 0.06, '#1b1d22'), 0, 2.48, 0));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(f.w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    at(scr, 0, 2.48, 0.031);
    g.add(scr);
    S.ticker = { canvas, tex, key: '' };
    drawTicker();
    tag(g, 'ticker');
  },
};

// The PlormEx board in the break room: the PLX-8 index, the eight stocks and the five commodity indices.
function drawTicker() {
  const T = S.ticker;
  if (!T) return;
  const g = T.canvas.getContext('2d')!;
  const W = T.canvas.width, H = T.canvas.height;
  g.fillStyle = '#0d0e11'; g.fillRect(0, 0, W, H);
  const m = G.mkt;
  const UP = '#3ddc84', DOWN = '#ff6b5e', FLAT = '#b9bbc2', INKL = '#f4f1ea';
  g.textBaseline = 'middle';
  // header
  g.fillStyle = '#ff4b2b'; g.fillRect(0, 0, W, 58);
  g.fillStyle = '#ffffff'; g.font = `900 34px ${FONT}`; g.textAlign = 'left';
  g.fillText('PlormEx', 22, 30);
  if (!m) { g.fillStyle = FLAT; g.font = `700 30px ${FONT}`; g.fillText('Waiting for the market feed', 22, 150); T.tex.needsUpdate = true; return; }
  const idx = plx(), prev = plx(m.prevClose), d = idx / prev - 1;
  const arrow = (c: number): string => (Math.abs(c) < 0.00005 ? '■' : c > 0 ? '▲' : '▼');
  g.font = `700 30px ${FONT}`;
  g.fillText(`PLX-8  ${idx.toFixed(1)}  ${arrow(d)} ${d >= 0 ? '+' : '−'}${Math.abs(d * 100).toFixed(2)}%`, 190, 30);
  g.textAlign = 'right';
  g.font = `800 26px ${FONT}`;
  g.fillText(m.status === 'open' ? 'OPEN' : m.status === 'pre' ? 'OPENS 09:00' : 'CLOSED', W - 22, 30);
  // stocks: two rows of four
  const cell = (x: number, y: number, id: string, decimals: number) => {
    const i = IDX[id];
    const c = changeToday(i);
    g.textAlign = 'left';
    g.fillStyle = INKL; g.font = `800 30px ${FONT}`;
    g.fillText(id, x, y);
    g.font = `600 28px ui-monospace, Menlo, Consolas, monospace`;
    g.fillText(m.px[i].toFixed(decimals), x + 108, y);
    g.fillStyle = Math.abs(c) < 0.00005 ? FLAT : c > 0 ? UP : DOWN;
    g.font = `700 24px ui-monospace, Menlo, Consolas, monospace`;
    g.fillText(`${arrow(c)}${c >= 0 ? '+' : '−'}${Math.abs(c * 100).toFixed(1)}%`, x + 108, y + 30);
  };
  STOCKS.forEach((s, k) => cell(22 + (k % 4) * 252, 98 + Math.floor(k / 4) * 82, s.id, 2));
  // commodities crawl line
  g.fillStyle = '#1f2228'; g.fillRect(0, H - 62, W, 62);
  g.font = `700 23px ${FONT}`; g.textAlign = 'left';
  let x = 22;
  for (const c of COMMODITIES) {
    const i = IDX[c.id], ch = changeToday(i);
    g.fillStyle = FLAT; g.fillText(c.id, x, H - 31); x += g.measureText(c.id).width + 8;
    g.fillStyle = Math.abs(ch) < 0.00005 ? FLAT : ch > 0 ? UP : DOWN;
    const t = `${arrow(ch)}${Math.abs(ch * 100).toFixed(1)}%`;
    g.fillText(t, x, H - 31); x += g.measureText(t).width + 26;
  }
  T.tex.needsUpdate = true;
}

function tempTexture(text: string, alarm = false): THREE.CanvasTexture {
  return canvasTex(128, 52, (g, w, h) => {
    g.fillStyle = '#101216'; g.fillRect(0, 0, w, h);
    g.fillStyle = alarm ? '#ff4b4b' : '#5df2ff';
    g.font = `700 34px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(`${text}°C`, w / 2, h / 2 + 2);
  });
}

// ------------------------------------------------------------------ product displays
function buildSlots() {
  const dummy = new THREE.Object3D();
  for (const s of SLOTS) {
    const p = P[s.sku];
    const f = FX[s.fx];
    const geo = productGeo(p.shape);
    const ph = productHeight(p.shape);
    const material = mat(p.color, { rough: 0.6 });
    const im = new THREE.InstancedMesh(geo, material, p.cap);
    im.castShadow = false; im.receiveShadow = true;
    const pos = slotPositions(s, f, p, ph);
    pos.forEach((q, i) => {
      dummy.position.set(q[0], q[1], q[2]);
      dummy.rotation.set(0, q[3] || 0, 0);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
    });
    im.instanceMatrix.needsUpdate = true;
    im.count = Math.min(p.cap, pos.length);
    im.userData.use = `slot:${s.sku}`;
    S.pickables.push(im);
    S.root.add(im);
    // shelf talker price tag
    const tagTex = signTexture(`${p.price.toFixed(2)}`, { bg: TAG, fg: INK, w: 128, h: 64, size: 0.62 });
    const tg = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1), new THREE.MeshBasicMaterial({ map: tagTex, toneMapped: false }));
    placeTag(tg, s, f);
    S.root.add(tg);
    S.slots[s.sku] = { im, max: pos.length };
  }
}

/** Where each item of a product stands on its display: x, y, z and its turn. */
type Placement = [x: number, y: number, z: number, ry: number];
function slotPositions(s: Slot, f: Fixture, p: Product, ph: number): Placement[] {
  const out: Placement[] = [];
  const n = p.cap;
  if (f.type === 'gondola') {
    const levels = [0.215, 0.715, 1.215];
    const per = Math.ceil(n / 3);
    const xs = s.face === 'w' ? f.x - 0.3 : f.x + 0.3;
    const ry = s.face === 'w' ? -Math.PI / 2 : Math.PI / 2;
    for (let k = 0; k < n; k++) {
      const lv = Math.floor(k / per), i = k % per;
      const z = s.z - 1.0 + (i + 0.5) * (2.0 / per);
      out.push([xs, levels[lv] + ph / 2, z, ry]);
    }
  } else if (f.type === 'produce') {
    const cols = 4, rows = Math.ceil(n / cols);
    for (let k = 0; k < n; k++) {
      const i = k % cols, j = Math.floor(k / cols);
      out.push([f.x - 0.6 + i * 0.36 + (j % 2) * 0.1, 0.84 + ph / 2 + (j % 2) * 0.05, s.z - 0.4 + j * (0.8 / Math.max(1, rows - 1)), (k * 1.3) % 6]);
    }
  } else if (f.type === 'freezer') {
    const cols = 4, rows = Math.ceil(n / cols);
    for (let k = 0; k < n; k++) {
      const i = k % cols, j = Math.floor(k / cols);
      out.push([s.x - 0.48 + i * 0.32, 0.58 + ph / 2 + (j % 2) * 0.02, f.z - 0.27 + j * (0.54 / Math.max(1, rows - 1)), 0]);
    }
  } else {
    // cooler / wall shelf: 3 levels facing +z
    const levels = f.type === 'cooler' ? [0.6, 1.05, 1.5] : [0.335, 0.835, 1.335];
    const per = Math.ceil(n / 3);
    for (let k = 0; k < n; k++) {
      const lv = Math.floor(k / per), i = k % per;
      out.push([s.x - 0.6 + (i + 0.5) * (1.2 / per), levels[lv] + ph / 2 - 0.02, f.z + 0.02, 0]);
    }
  }
  return out;
}

function placeTag(tg: THREE.Object3D, s: Slot, f: Fixture): void {
  if (f.type === 'gondola') {
    const side = s.face === 'w' ? -1 : 1;
    tg.position.set(f.x + side * 0.556, 0.68, s.z);
    tg.rotation.y = side * Math.PI / 2;
  } else if (f.type === 'produce') {
    tg.position.set(f.x + f.w / 2 + 0.03, 0.88, s.z);
    tg.rotation.y = Math.PI / 2;
  } else if (f.type === 'freezer') {
    tg.position.set(s.x, 0.66, f.z + f.d / 2 + 0.012);
  } else {
    tg.position.set(s.x, f.type === 'cooler' ? 0.42 : 0.3, f.z + f.d / 2 + 0.015);
  }
}

// ------------------------------------------------------------------ outside dressing
function buildOutside() {
  const carColors = ['#c1121f', '#1f7bd8', '#f4f1ea', '#2b2d33', '#ffb000', '#18a37f', '#7a7f8a'];
  const spots = [[-17.5, 19], [-9.7, 19], [-4.5, 19], [3.3, 19], [11.1, 19], [-14.9, 25.2], [0.7, 25.2], [8.5, 25.2], [16.3, 25.2]];
  spots.forEach(([x, z], i) => S.root.add(car(carColors[i % carColors.length], x, z, i % 2 ? Math.PI : 0)));
  for (const [x, z] of [[-20, 13.2], [-4, 13.4], [5, 13.4], [14, 13.4], [21, 9], [21, -3]]) S.root.add(tree(x, z));
  // pylon sign
  const pole = at(box(0.35, 6, 0.35, DARK), 20.5, 3, 14.5);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, 0.4), [
    mat(BRAND), mat(BRAND), mat(BRAND), mat(BRAND),
    new THREE.MeshBasicMaterial({ map: signTexture(STORE, { bg: BRAND, fg: '#ffffff', w: 512, h: 180, size: 0.5, sub: 'Open 9 to 5' }), toneMapped: false }),
    mat(BRAND),
  ]);
  at(sign, 20.5, 6.3, 14.5);
  sign.rotation.y = -0.35;
  sign.castShadow = true;
  S.root.add(pole, sign);
  // cart corral
  const corral = grp(at(box(2.6, 0.06, 0.06, '#9aa5b1'), 0, 0.9, -0.5), at(box(2.6, 0.06, 0.06, '#9aa5b1'), 0, 0.9, 0.5));
  for (let i = 0; i < 4; i++) corral.add(at(cartMesh(), -0.9 + i * 0.55, 0, 0));
  at(corral, -6.5, 0, 16.6); S.root.add(corral);
  // the delivery truck (hidden until a delivery is at the dock)
  S.truck = truck();
  S.truck.rotation.y = -Math.PI / 2;
  S.truck.visible = false;
  S.root.add(S.truck);
}

function car(color: string, x: number, z: number, ry: number): THREE.Group {
  const g = grp(
    at(box(1.9, 0.62, 4.1, color, { rough: 0.4 }), 0, 0.55, 0),
    at(box(1.65, 0.55, 2.1, '#2c3440', { rough: 0.2 }), 0, 1.12, -0.15),
    at(box(1.67, 0.08, 2.1, color, { rough: 0.4 }), 0, 1.42, -0.15),
  );
  for (const [wx, wz] of [[-0.9, -1.3], [0.9, -1.3], [-0.9, 1.3], [0.9, 1.3]]) {
    const w = at(cyl(0.34, 0.34, 0.24, '#16181c', 14), wx, 0.34, wz); w.rotation.z = Math.PI / 2; g.add(w);
  }
  return at(g, x, 0, z, ry);
}
function tree(x: number, z: number): THREE.Group {
  return grp(at(cyl(0.14, 0.2, 1.6, '#7a5230', 7), x, 0.8, z), at(sph(1.1, '#4f9a5b', { ws: 7, hs: 5, flat: true, cast: true }), x, 2.3, z), at(sph(0.8, '#5fae69', { ws: 7, hs: 5, flat: true, cast: true }), x + 0.5, 2.9, z + 0.2));
}
function cartMesh() {
  return grp(at(box(0.5, 0.42, 0.8, '#c9ced6', { transparent: true, opacity: 0.9 }), 0, 0.75, 0), at(box(0.5, 0.04, 0.04, BRAND), 0, 1.0, 0.42));
}
function truck() {
  const logo = signTexture(STORE, { bg: '#ffffff', fg: BRAND, w: 512, h: 160, size: 0.5 });
  const cargo = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.8, 6.2), [
    mat('#ffffff'), mat('#ffffff'), mat('#ffffff'), mat('#ffffff'),
    mat('#ffffff'), new THREE.MeshStandardMaterial({ map: logo }),
  ]);
  cargo.castShadow = true;
  // the truck is built along +x (cab towards the parking lot)
  const g = grp(
    at(cargo, 0, 1.9, 0),
    at(box(2.4, 1.9, 1.9, BRAND), 0, 1.45, 4.2),
    at(box(2.2, 0.8, 0.05, '#2c3440'), 0, 2.0, 5.16),
    at(box(2.55, 0.3, 8.4, DARK), 0, 0.45, 1.0),
  );
  for (const wz of [-2.2, -1.2, 3.9]) for (const wx of [-1.15, 1.15]) {
    const w = at(cyl(0.48, 0.48, 0.3, '#16181c', 14), wx, 0.48, wz); w.rotation.z = Math.PI / 2; g.add(w);
  }
  return g;
}

function buildBeacon() {
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.6, 32), new THREE.MeshBasicMaterial({ color: TAG, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03;
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 3.2, 24, 1, true), new THREE.MeshBasicMaterial({ color: TAG, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  beam.position.y = 1.6;
  S.beacon = grp(ring, beam);
  S.beacon.visible = false;
  S.root.add(S.beacon);
}

// ------------------------------------------------------------------ navigation blocking
function blockNav() {
  for (const w of WALLS) {
    const [ax, az] = w.a, [bx, bz] = w.b;
    blockRect(ax - 0.12, az - 0.12, bx + 0.12, bz + 0.12, 0.25);
  }
  // dock door is closed for walking
  blockRect(DOCK_DOOR.x - 0.12, DOCK_DOOR.z0, DOCK_DOOR.x + 0.12, DOCK_DOOR.z1, 0.25);
  for (const f of FIX) {
    if (f.type === 'dock' || f.type === 'timeclock' || f.type === 'panel' || f.type === 'ticker') continue;
    blockRect(f.x - f.w / 2, f.z - f.d / 2, f.x + f.w / 2, f.z + f.d / 2, 0.28);
  }
  // outside: keep shoppers off the cars and the building's back yard
  blockRect(20.3, 14.3, 20.7, 14.7, 0.2);
  void NAV;
}

// ------------------------------------------------------------------ per-frame sync
type BeaconRing = THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
const tmpV = new THREE.Vector3();
let blink = 0;
export function updateStore(dt: number, worldDt: number, camPos: THREE.Vector3, playerPos: { x: number; z: number } | null): void {
  const { door, dockDoor, truck, beacon } = S;
  if (!door || !dockDoor || !truck || !beacon) return;   // buildStore has not run yet
  blink += dt;
  const on = Math.sin(blink * 8) > 0;
  if (S.ticker) {
    const key = G.mkt ? `${G.mkt.status}|${G.mkt.seed}|${Math.floor(G.t)}` : '';
    if (key !== S.ticker.key) { S.ticker.key = key; drawTicker(); }
  }
  if (S.safe) setLed(S.safe.led, G.fin?.cashup && !G.fin.bagInSafe ? (on ? WARN_C : '#553a00') : OK_C);
  if (G.inv) for (const sku in S.slots) {
    const s = S.slots[sku];
    const n = Math.max(0, Math.min(s.max, G.inv[sku]?.shelf ?? 0));
    if (s.im.count !== n) s.im.count = n;
  }
  if (G.cmms) {
    for (const id of ['F-01', 'F-02', 'C-01', 'HVAC-1', 'LP-1', 'CM-1', 'DR-1']) {
      const a = S.assets[id], st = G.cmms.assets[id];
      if (!a?.led || !st) continue;
      const due = G.cmms.wos.some(w => w.asset === id && w.type === 'PM' && w.status === 'overdue');
      setLed(a.led, st.status !== 'ok' ? (on ? BAD_C : '#551111') : due ? WARN_C : OK_C);
      if (a.disp && st.temp != null) {
        const txt = st.temp.toFixed(0);
        if (txt !== a.lastTemp) { a.lastTemp = txt; a.disp.material.map?.dispose(); a.disp.material.map = tempTexture(txt, st.temp > -12); }
      }
    }
    const fan = S.assets['HVAC-1'].fan;
    if (fan && G.cmms.assets['HVAC-1'].status === 'ok') fan.rotation.z += worldDt * 9;
    for (const lane of [1, 2]) {
      const tex = S.belts[lane];
      const L = G.lanes?.[lane];
      const moving = L && L.counter && G.cmms.assets[`CV-${lane}`].status === 'ok';
      if (moving) tex.offset.y -= worldDt * 0.6;
    }
  }
  if (G.itsm) {
    for (const n of [1, 2]) {
      const sm = S.cis[`POS-${n}`].screenMat;
      const frozen = G.itsm.cis[`POS-${n}`].effect;
      sm?.color.set(frozen ? '#5c6270' : '#1f8cff'); sm?.emissive.set(frozen ? '#2a2d33' : '#1f8cff');
      setLed(S.cis[`CR-${n}`].led, G.itsm.cis[`CR-${n}`].effect ? (on ? BAD_C : '#551111') : OK_C);
      setLed(S.cis[`PR-${n}`].led, G.itsm.cis[`PR-${n}`].effect ? (on ? BAD_C : '#551111') : OK_C);
    }
    const sw = G.itsm.cis['SW-1'].effect, ports = S.cis['SW-1'].portsMat;
    if (ports) { ports.color.set(sw ? (on ? '#ffb020' : '#7a5410') : '#3ddc84'); ports.emissive.copy(ports.color); }
    setLed(S.cis['AP-1'].led, G.itsm.cis['AP-1'].effect ? '#ff8a1a' : OK_C);
    const pc = G.itsm.cis['PC-1'].effect, pcMat = S.cis['PC-1'].screenMat;
    pcMat?.color.set(pc ? '#1546c7' : '#2a7fff'); pcMat?.emissive.set(pc ? '#0c2a8a' : '#2a7fff');
  }
  if (G.lanes) for (const n of [1, 2]) {
    const L = G.lanes[n];
    const open = n === 1 ? L.open : !L.miaBreak;
    S.lanes[n].numMat.color.set(open ? '#ffffff' : '#555555');
  }
  // entrance doors open for anyone nearby unless the door is broken
  const stuck = G.env?.doorStuck;
  let near = false;
  for (const c of R.customers) if (Math.abs(c.x + 11.5) < 2.2 && Math.abs(c.z - 12) < 2.4) { near = true; break; }
  if (playerPos && Math.abs(playerPos.x + 11.5) < 2 && Math.abs(playerPos.z - 12) < 2.2) near = true;
  const want = near && !stuck ? 1 : 0;
  door.open += (want - door.open) * Math.min(1, worldDt * 5);
  door.left.position.x = -12.25 - door.open * 1.35;
  door.right.position.x = -10.75 + door.open * 1.35;
  // truck at the dock
  const here = !!G.proc?.truckHere;
  if (here && !truck.visible) { truck.visible = true; S.truckT = 0; }
  if (truck.visible) {
    S.truckT = Math.max(0, Math.min(1, (S.truckT || 0) + worldDt * (here ? 0.35 : -0.5)));
    if (!here && S.truckT <= 0) truck.visible = false;
    const k = 1 - Math.pow(1 - S.truckT, 3);
    truck.position.set(TRUCK.x - (1 - k) * 34, 0, TRUCK.z);
    dockDoor.position.y = 1.4 + k * 2.2;
  }
  if (S.mop) S.mop.visible = G.player?.carry?.type !== 'mop';
  // fade walls that sit between the camera and the player
  for (const w of S.fadeWalls) {
    let fade = false;
    if (w.front) fade = !!playerPos && playerPos.z > 7.2;
    else if (playerPos && playerPos.z < 12.5) {
      tmpV.copy(camPos).sub(w.point);
      fade = tmpV.dot(w.normal) > 0;
    }
    const target = fade ? 0.12 : 1;
    for (const m of w.mats) {
      m.opacity += (target - m.opacity) * Math.min(1, dt * 6);
      m.depthWrite = m.opacity > 0.95;
    }
  }
  // beacon pulse
  if (beacon.visible) {
    const k = (Math.sin(blink * 3) + 1) / 2;
    const ring = beacon.children[0] as BeaconRing;   // buildBeacon: the ring, then the beam
    ring.scale.setScalar(1 + k * 0.25);
    ring.material.opacity = 0.6 + k * 0.4;
  }
}

/** Show the beacon at (x, z), or hide it. */
export function setBeacon(pos: XZ | null): void {
  const b = S.beacon;
  if (!b) return;
  if (!pos) { b.visible = false; return; }
  b.visible = true;
  b.position.set(pos[0], 0, pos[1]);
}
