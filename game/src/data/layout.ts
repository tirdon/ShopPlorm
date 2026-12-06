// Store floor plan in metres. +x = east, +z = south (towards the entrance / camera).
// Sales floor: z -5..12. Backroom: x -16..2, z -12..-5. Office: x 2..9. Break room: x 9..16.

export type XZ = [x: number, z: number];
export type XYZ = [x: number, y: number, z: number];

export const BOUNDS = { x0: -16, x1: 16, z0: -12, z1: 12 };
export const NAV = { x0: -26, x1: 26, z0: -16, z1: 26, cell: 0.5 };

export interface Area { id: string; name: string; x0: number; x1: number; z0: number; z1: number; floor: 'tile' | 'concrete' | 'carpet' | 'wood' }
export const AREAS: Area[] = [
  { id: 'floor', name: 'Sales floor', x0: -16, x1: 16, z0: -5, z1: 12, floor: 'tile' },
  { id: 'back', name: 'Backroom', x0: -16, x1: 2, z0: -12, z1: -5, floor: 'concrete' },
  { id: 'office', name: 'Office', x0: 2, x1: 9, z0: -12, z1: -5, floor: 'carpet' },
  { id: 'break', name: 'Break room', x0: 9, x1: 16, z0: -12, z1: -5, floor: 'wood' },
];
export function areaAt(x: number, z: number): string {
  for (const a of AREAS) if (x >= a.x0 && x <= a.x1 && z >= a.z0 && z <= a.z1) return a.id;
  return 'outside';
}

// wall segments; ext = exterior (full height), glass = storefront
export interface Wall { a: XZ; b: XZ; ext?: boolean; glass?: boolean }
export const WALLS: Wall[] = [
  { a: [-16, -12], b: [16, -12], ext: true },
  { a: [16, -12], b: [16, 12], ext: true },
  { a: [-16, -12], b: [-16, -9.6], ext: true },
  { a: [-16, -6.6], b: [-16, 12], ext: true },
  { a: [-16, 12], b: [-13, 12], ext: true, glass: true },
  { a: [-10, 12], b: [16, 12], ext: true, glass: true },
  // interior cut-away walls
  { a: [-16, -5], b: [-4.6, -5] },
  { a: [-2.6, -5], b: [2.9, -5] },
  { a: [4.8, -5], b: [16, -5] },
  { a: [2, -12], b: [2, -9.2] },
  { a: [2, -7.3], b: [2, -5] },
  { a: [9, -12], b: [9, -9.2] },
  { a: [9, -7.3], b: [9, -5] },
];
export const DOCK_DOOR = { x: -16, z0: -9.6, z1: -6.6 };
export const ENTRANCE: { x0: number; x1: number; z: number; inside: XZ; outside: XZ; spawn: XZ; wait: XZ } = { x0: -13, x1: -10, z: 12, inside: [-11.5, 10.6], outside: [-11.5, 14.2], spawn: [-11.5, 24], wait: [-11.5, 13.6] };

const GZ = 0.4; // gondola centre z
export type FixType = 'gondola' | 'produce' | 'freezer' | 'cooler' | 'wallshelf' | 'checkout' | 'servicedesk' | 'pillar'
  | 'promo' | 'rack' | 'ahu' | 'cabinet' | 'panel' | 'mop' | 'baler' | 'dock' | 'timeclock' | 'desk' | 'netrack'
  | 'itshelf' | 'copier' | 'safe' | 'table' | 'coffee' | 'lockers' | 'fridge' | 'ticker';
/** A fixture: x, z = centre, w along x, d along z. */
export interface Fixture { id: string; type: FixType; x: number; z: number; w: number; d: number; sign?: string; lane?: number }
export const FIX: Fixture[] = [
  { id: 'G1', type: 'gondola', x: -9, z: GZ, w: 1.1, d: 5, sign: 'Snacks' },
  { id: 'G2', type: 'gondola', x: -5, z: GZ, w: 1.1, d: 5, sign: 'Drinks' },
  { id: 'G3', type: 'gondola', x: -1, z: GZ, w: 1.1, d: 5, sign: 'Pantry' },
  { id: 'G4', type: 'gondola', x: 3, z: GZ, w: 1.1, d: 5, sign: 'Home care' },
  { id: 'T1', type: 'produce', x: -14, z: 4.5, w: 1.8, d: 2.4 },
  { id: 'T2', type: 'produce', x: -14, z: 7.6, w: 1.8, d: 2.4, sign: 'Fresh produce' },
  { id: 'F-01', type: 'freezer', x: -14, z: -4.45, w: 2.8, d: 0.9, sign: 'Frozen' },
  { id: 'F-02', type: 'freezer', x: -10.6, z: -4.45, w: 2.8, d: 0.9 },
  { id: 'C-01', type: 'cooler', x: -7, z: -4.5, w: 2.8, d: 0.8, sign: 'Dairy' },
  { id: 'BK', type: 'wallshelf', x: -0.5, z: -4.65, w: 3, d: 0.6, sign: 'Bakery' },
  { id: 'EL', type: 'wallshelf', x: 7, z: -4.65, w: 3, d: 0.6, sign: 'Electronics' },
  { id: 'AL', type: 'cooler', x: 11.5, z: -4.5, w: 2.8, d: 0.8, sign: 'Beer & wine 20+' },
  { id: 'L1', type: 'checkout', x: 1.5, z: 7, w: 0.9, d: 2.8, lane: 1 },
  { id: 'L2', type: 'checkout', x: 6, z: 7, w: 0.9, d: 2.8, lane: 2 },
  { id: 'SD', type: 'servicedesk', x: 12.8, z: 9.2, w: 3.6, d: 0.8 },
  { id: 'PIL', type: 'pillar', x: 9.5, z: 2.5, w: 0.5, d: 0.5 },
  { id: 'PROMO', type: 'promo', x: -6.5, z: 8.6, w: 1.6, d: 1.0 },
  // backroom
  { id: 'R1', type: 'rack', x: -12.25, z: -11.3, w: 3.5, d: 1.1 },
  { id: 'R2', type: 'rack', x: -7.75, z: -11.3, w: 3.5, d: 1.1 },
  { id: 'R3', type: 'rack', x: -3.25, z: -11.3, w: 3.5, d: 1.1 },
  { id: 'HVAC-1', type: 'ahu', x: 0.85, z: -11.05, w: 1.7, d: 1.5 },
  { id: 'PARTS', type: 'cabinet', x: 1.5, z: -6.3, w: 0.6, d: 1.4 },
  { id: 'LP-1', type: 'panel', x: -8, z: -5.25, w: 0.9, d: 0.2 },
  { id: 'MOP', type: 'mop', x: -15.3, z: -5.75, w: 0.9, d: 0.9 },
  { id: 'BALER', type: 'baler', x: -12.2, z: -5.85, w: 1.6, d: 1.1 },
  { id: 'DOCK', type: 'dock', x: -15.5, z: -8.1, w: 0.6, d: 3.0 },
  // office
  { id: 'TC', type: 'timeclock', x: 2.2, z: -6.3, w: 0.2, d: 0.5 },
  { id: 'DESK', type: 'desk', x: 5.5, z: -10.9, w: 2.0, d: 0.9 },
  { id: 'SW-1', type: 'netrack', x: 8.3, z: -11.45, w: 0.9, d: 0.9 },
  { id: 'ITS', type: 'itshelf', x: 8.6, z: -6.3, w: 0.6, d: 1.4 },
  { id: 'COPIER', type: 'copier', x: 2.75, z: -11.35, w: 1.0, d: 0.8 },
  { id: 'SAFE', type: 'safe', x: 7.2, z: -11.55, w: 0.7, d: 0.6 },
  // break room
  { id: 'TABLE', type: 'table', x: 12.5, z: -8.4, w: 1.8, d: 1.1 },
  { id: 'CM-1', type: 'coffee', x: 15.55, z: -10.4, w: 0.7, d: 1.8 },
  { id: 'LOCK', type: 'lockers', x: 11.6, z: -11.65, w: 3.6, d: 0.55 },
  { id: 'FRIDGE', type: 'fridge', x: 15.5, z: -6.0, w: 0.8, d: 0.8 },
  { id: 'TICKER', type: 'ticker', x: 11.6, z: -11.9, w: 2.6, d: 0.08 },   // wall-mounted above the lockers
];
export const FX: Record<string, Fixture> = Object.fromEntries(FIX.map(f => [f.id, f]));

// one display slot per product. x,z = display centre; face = side customers look at; acc = where shoppers stand
export interface Slot { sku: string; fx: string; x: number; z: number; face: 'n' | 's' | 'e' | 'w'; acc: XZ }
function gondolaSlots(g: string, w1: string, w2: string, e1: string, e2: string): Slot[] {
  const f = FX[g];
  const zA = f.z - 1.25, zB = f.z + 1.25;
  return [
    { sku: w1, fx: g, x: f.x - 0.3, z: zA, face: 'w', acc: [f.x - 1.05, zA] },
    { sku: w2, fx: g, x: f.x - 0.3, z: zB, face: 'w', acc: [f.x - 1.05, zB] },
    { sku: e1, fx: g, x: f.x + 0.3, z: zA, face: 'e', acc: [f.x + 1.05, zA] },
    { sku: e2, fx: g, x: f.x + 0.3, z: zB, face: 'e', acc: [f.x + 1.05, zB] },
  ];
}
const backSlot = (sku: string, fx: string, x: number, accZ = -3.3): Slot => ({ sku, fx, x, z: FX[fx].z, face: 's', acc: [x, accZ] });

export const SLOTS: Slot[] = [
  { sku: 'banana', fx: 'T1', x: -14, z: 3.9, face: 'e', acc: [-12.5, 3.9] },
  { sku: 'apple', fx: 'T1', x: -14, z: 5.1, face: 'e', acc: [-12.5, 5.1] },
  { sku: 'tomato', fx: 'T2', x: -14, z: 7.0, face: 'e', acc: [-12.5, 7.0] },
  { sku: 'avocado', fx: 'T2', x: -14, z: 8.2, face: 'e', acc: [-12.5, 8.2] },
  ...gondolaSlots('G1', 'chips', 'popcorn', 'cookies', 'candy'),
  ...gondolaSlots('G2', 'water', 'cola', 'juice', 'tea'),
  ...gondolaSlots('G3', 'cereal', 'pasta', 'coffee', 'rice'),
  ...gondolaSlots('G4', 'towels', 'soap', 'detergent', 'toothpaste'),
  backSlot('icecream', 'F-01', -14.7), backSlot('pizza', 'F-01', -13.3),
  backSlot('dumplings', 'F-02', -11.3), backSlot('peas', 'F-02', -9.9),
  backSlot('milk', 'C-01', -7.7), backSlot('yogurt', 'C-01', -6.3),
  backSlot('bread', 'BK', -1.25), backSlot('croissant', 'BK', 0.25),
  backSlot('cable', 'EL', 6.25), backSlot('earbuds', 'EL', 7.75),
  backSlot('lager', 'AL', 10.75), backSlot('wine', 'AL', 12.25),
];
export const SLOT: Record<string, Slot> = Object.fromEntries(SLOTS.map(s => [s.sku, s]));

// checkout lanes: customer side x = cx, cashier side x = sx
export const LANES: Record<number, { cx: number; sx: number; payZ: number; counterX: number }> = {
  1: { cx: 0.45, sx: 2.55, payZ: 7.4, counterX: 1.5 },
  2: { cx: 4.95, sx: 7.05, payZ: 7.4, counterX: 6 },
};
export function queueSpot(lane: number, i: number): XZ {
  const L = LANES[lane];
  return [L.cx, L.payZ - 1.1 - i * 0.95];
}
export const EXIT_VIA: XZ = [-11.5, 10.4];
export const DESK: { cust: XZ; staff: XZ } = { cust: [12.8, 7.85], staff: [12.8, 10.45] };

// player interaction points (where the employee stands)
export const USE: Record<string, XZ> = {
  timeclock: [2.75, -6.3],
  pc: [5.5, -9.75],
  rack1: [-12.25, -10.1], rack2: [-7.75, -10.1], rack3: [-3.25, -10.1],
  dock: [-14.7, -8.1],
  parts: [0.75, -6.3],
  itshelf: [7.85, -6.3],
  mop: [-14.5, -5.9],
  breakTable: [12.5, -7.35],
  safe: [7.2, -10.6],
  ticker: [11.6, -10.55],
  lane1: [LANES[1].sx, LANES[1].payZ],
  lane2eq: [6.0, 9.0],
  desk: DESK.staff,
  'F-01': [-14, -3.3], 'F-02': [-10.6, -3.3], 'C-01': [-7, -3.3],
  'HVAC-1': [0.85, -9.65], 'DR-1': [-11.5, 10.7], 'CV-1': [LANES[1].sx, 6.2], 'CV-2': [6.0, 9.0],
  'LP-1': [-8, -5.95], 'CM-1': [14.75, -10.4],
  'SW-1': [8.3, -10.35], 'AP-1': [9.5, 3.35], 'PC-1': [5.5, -9.75],
  'POS-1': [LANES[1].sx, LANES[1].payZ], 'PR-1': [LANES[1].sx, LANES[1].payZ], 'CR-1': [LANES[1].sx, LANES[1].payZ],
  'POS-2': [6.0, 9.0], 'PR-2': [6.0, 9.0], 'CR-2': [6.0, 9.0],
};
// where a thing physically sits (for pins / beacons), [x, y, z]
export const SPOT: Record<string, XYZ> = {
  'F-01': [-14, 1.2, -4.45], 'F-02': [-10.6, 1.2, -4.45], 'C-01': [-7, 2.2, -4.5],
  'HVAC-1': [0.85, 2.0, -11.05], 'DR-1': [-11.5, 2.6, 12], 'CV-1': [1.5, 1.1, 6.4], 'CV-2': [6, 1.1, 6.4],
  'LP-1': [-8, 1.9, -5.3], 'CM-1': [15.55, 1.6, -10.4],
  'POS-1': [1.75, 1.5, 7.7], 'POS-2': [6.25, 1.5, 7.7], 'PR-1': [1.95, 1.2, 8.15], 'PR-2': [6.45, 1.2, 8.15],
  'CR-1': [1.2, 1.2, 7.5], 'CR-2': [5.7, 1.2, 7.5], 'SW-1': [8.3, 2.2, -11.45], 'AP-1': [9.5, 3.1, 2.5], 'PC-1': [5.5, 1.4, -11.0],
  timeclock: [2.2, 1.9, -6.3], dock: [-15.6, 2.4, -8.1], parts: [1.5, 2.2, -6.3], itshelf: [8.6, 1.9, -6.3],
  desk: [12.8, 1.6, 9.2], lane1: [1.5, 1.8, 7.4], lane2: [6, 1.8, 7.4], mop: [-15.3, 1.4, -5.75], breakTable: [12.5, 1.3, -8.4],
  rack: [-7.75, 2.9, -11.3], pc: [5.5, 1.4, -11.0], safe: [7.2, 1.3, -11.55], ticker: [11.6, 3.05, -11.9],
};
export const PLAYER_START: XZ = [3.8, -7.2];
export const MANAGER_SPOT: XZ = [7.1, -8.6];
export const TRUCK = { x: -19.5, z: -8.1 };
