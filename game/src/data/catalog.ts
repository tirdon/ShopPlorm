// Static game content: products, equipment, faults, IT incidents, policies, career.
// Everything here is plain data so designers can tune it without touching systems.

export const CUR = '$';
export const TAX = 0.07;
export const AGE_LIMIT = 20;
export const STORE = 'PlormMart';
export const TODAY_BASE = { y: 2026, m: 12, d: 7 }; // Day 1 of the career is Mon 7 Dec 2026

/** Shape keys map to procedural geometries in world/models.ts. */
export type Shape = 'bunch' | 'fruit' | 'oval' | 'bag' | 'box' | 'bottle' | 'can' | 'carton' | 'tall' | 'roll' | 'jug'
  | 'small' | 'tub' | 'flat' | 'loaf' | 'six' | 'wine';
export interface Product {
  id: string; name: string; price: number; color: string; shape: Shape;
  cap: number;        // shelf capacity
  caseQty: number;    // units in a case
  plu?: string;       // produce has a PLU code instead of a barcode
  frozen?: boolean; chilled?: boolean; electronics?: boolean;
  age?: number;       // minimum age to buy
}
export const PRODUCTS: Product[] = [
  { id: 'banana', name: 'Bananas', price: 1.29, color: '#f6d32d', shape: 'bunch', plu: '4011', cap: 10, caseQty: 10 },
  { id: 'apple', name: 'Red Apples', price: 0.89, color: '#d7263d', shape: 'fruit', plu: '4016', cap: 12, caseQty: 12 },
  { id: 'tomato', name: 'Tomatoes', price: 0.59, color: '#ef3e2b', shape: 'fruit', plu: '4664', cap: 12, caseQty: 12 },
  { id: 'avocado', name: 'Avocados', price: 1.49, color: '#3d6b24', shape: 'oval', plu: '4046', cap: 10, caseQty: 10 },
  { id: 'chips', name: 'Plorm Chips', price: 2.49, color: '#ffb000', shape: 'bag', cap: 12, caseQty: 12 },
  { id: 'popcorn', name: 'Butter Popcorn', price: 2.19, color: '#ffd84d', shape: 'bag', cap: 12, caseQty: 12 },
  { id: 'cookies', name: 'Choco Cookies', price: 3.19, color: '#7a4626', shape: 'box', cap: 12, caseQty: 12 },
  { id: 'candy', name: 'Fruit Gummies', price: 1.79, color: '#ff4f8b', shape: 'bag', cap: 12, caseQty: 12 },
  { id: 'water', name: 'Spring Water', price: 0.99, color: '#7cc6f2', shape: 'bottle', cap: 12, caseQty: 12 },
  { id: 'cola', name: 'Cola Classic', price: 1.49, color: '#c1121f', shape: 'can', cap: 12, caseQty: 12 },
  { id: 'juice', name: 'Orange Juice', price: 3.49, color: '#ff8c1a', shape: 'carton', cap: 12, caseQty: 12 },
  { id: 'tea', name: 'Iced Tea', price: 1.89, color: '#c99a2e', shape: 'bottle', cap: 12, caseQty: 12 },
  { id: 'cereal', name: 'Honey Oat Cereal', price: 4.29, color: '#e8b84a', shape: 'tall', cap: 9, caseQty: 9 },
  { id: 'pasta', name: 'Spaghetti', price: 1.99, color: '#2b59c3', shape: 'box', cap: 12, caseQty: 12 },
  { id: 'coffee', name: 'Ground Coffee', price: 7.99, color: '#4b2e2a', shape: 'bag', cap: 9, caseQty: 9 },
  { id: 'rice', name: 'Jasmine Rice', price: 5.49, color: '#f2efe6', shape: 'bag', cap: 9, caseQty: 9 },
  { id: 'towels', name: 'Paper Towels', price: 4.99, color: '#f7f7f7', shape: 'roll', cap: 9, caseQty: 9 },
  { id: 'soap', name: 'Dish Soap', price: 2.79, color: '#18c29c', shape: 'bottle', cap: 12, caseQty: 12 },
  { id: 'detergent', name: 'Laundry Detergent', price: 9.49, color: '#1f7bd8', shape: 'jug', cap: 9, caseQty: 6 },
  { id: 'toothpaste', name: 'Toothpaste', price: 2.29, color: '#36c5f0', shape: 'small', cap: 12, caseQty: 12 },
  { id: 'icecream', name: 'Vanilla Ice Cream', price: 4.99, color: '#fff0c2', shape: 'tub', cap: 12, caseQty: 12, frozen: true },
  { id: 'pizza', name: 'Frozen Pizza', price: 6.49, color: '#e4572e', shape: 'flat', cap: 12, caseQty: 12, frozen: true },
  { id: 'dumplings', name: 'Pork Dumplings', price: 5.29, color: '#f2a65a', shape: 'flat', cap: 12, caseQty: 12, frozen: true },
  { id: 'peas', name: 'Frozen Peas', price: 2.49, color: '#7cb518', shape: 'bag', cap: 12, caseQty: 12, frozen: true },
  { id: 'milk', name: 'Whole Milk', price: 2.59, color: '#ffffff', shape: 'carton', cap: 12, caseQty: 12, chilled: true },
  { id: 'yogurt', name: 'Greek Yogurt', price: 1.39, color: '#b9d8ff', shape: 'tub', cap: 12, caseQty: 12, chilled: true },
  { id: 'bread', name: 'Sourdough Loaf', price: 3.99, color: '#c58a4f', shape: 'loaf', cap: 8, caseQty: 8 },
  { id: 'croissant', name: 'Butter Croissants', price: 4.49, color: '#e3a857', shape: 'loaf', cap: 8, caseQty: 8 },
  { id: 'cable', name: 'USB-C Cable', price: 7.99, color: '#33363d', shape: 'small', cap: 8, caseQty: 8, electronics: true },
  { id: 'earbuds', name: 'Wireless Earbuds', price: 24.99, color: '#eef0f3', shape: 'small', cap: 6, caseQty: 6, electronics: true },
  { id: 'lager', name: 'Plorm Lager 6-pack', price: 8.99, color: '#d9a21b', shape: 'six', cap: 8, caseQty: 8, age: AGE_LIMIT },
  { id: 'wine', name: 'House Red Wine', price: 11.99, color: '#6a0f2b', shape: 'wine', cap: 8, caseQty: 8, age: AGE_LIMIT },
];
export const P: Record<string, Product> = Object.fromEntries(PRODUCTS.map(p => [p.id, p]));

// ---------------------------------------------------------------- CMMS
export type AssetType = 'freezer' | 'cooler' | 'hvac' | 'door' | 'conveyor' | 'lighting' | 'coffee';
export interface Asset { id: string; name: string; type: AssetType; area: string; skus?: string[] }
export const ASSETS: Asset[] = [
  { id: 'F-01', name: 'Freezer F-01', type: 'freezer', area: 'Frozen aisle', skus: ['icecream', 'pizza'] },
  { id: 'F-02', name: 'Freezer F-02', type: 'freezer', area: 'Frozen aisle', skus: ['dumplings', 'peas'] },
  { id: 'C-01', name: 'Dairy cooler C-01', type: 'cooler', area: 'Dairy', skus: ['milk', 'yogurt'] },
  { id: 'HVAC-1', name: 'Air handler HVAC-1', type: 'hvac', area: 'Backroom' },
  { id: 'DR-1', name: 'Entrance door DR-1', type: 'door', area: 'Entrance' },
  { id: 'CV-1', name: 'Conveyor, Lane 1', type: 'conveyor', area: 'Checkout' },
  { id: 'CV-2', name: 'Conveyor, Lane 2', type: 'conveyor', area: 'Checkout' },
  { id: 'LP-1', name: 'Lighting panel LP-1', type: 'lighting', area: 'Backroom' },
  { id: 'CM-1', name: 'Staff coffee machine', type: 'coffee', area: 'Break room' },
];
export const A: Record<string, Asset> = Object.fromEntries(ASSETS.map(a => [a.id, a]));

export const PARTS: Record<string, { name: string; cost: number }> = {
  relay: { name: 'Compressor relay', cost: 38 },
  gasket: { name: 'Lid gasket', cost: 22 },
  fanmotor: { name: 'Evaporator fan motor', cost: 64 },
  filter: { name: 'Air filter', cost: 18 },
  fanbelt: { name: 'Blower belt', cost: 26 },
  fuse: { name: '10 A fuse', cost: 3 },
  driver: { name: 'LED driver', cost: 45 },
  descaler: { name: 'Descaler sachet', cost: 6 },
};

export const STEP_TEXT: Record<string, string> = {
  loto: 'Lock out & tag out the power (LOTO)',
  unloto: 'Remove your lock & tag, restore power',
  meter: 'Test the relay with a multimeter',
  swap: 'Fit the replacement part',
  test: 'Run a functional test & log readings',
  defrost: 'Run a manual defrost cycle',
  drain: 'Clear the condensate drain line',
  remove: 'Peel out the torn gasket',
  access: 'Open the access panel',
  tension: 'Set the belt tension',
  barrier: 'Put up a barrier & redirect customers',
  align: 'Realign the motion sensor',
  inspect: 'Find the tripped breaker',
  reset: 'Reset the breaker',
  unplug: 'Unplug the machine',
  rinse: 'Run a rinse cycle',
  clean: 'Brush & vacuum the condenser coils',
  lube: 'Lubricate the door tracks',
  check: 'Inspect & record condition',
};
// Picking one of these is never right; they teach what not to do.
export const BAD_STEPS = [
  'Skip the lockout, it is only a quick job',
  'Hit the panel until it restarts',
  'Spray the unit down with water',
  'Leave it for the next shift',
  'Bypass the fault with a jumper wire',
];
// Steps that must come first if present (safety gates)
export const SAFETY_STEPS = ['loto', 'barrier', 'unplug'];

/** A repair procedure: the right steps in order, and the part it needs if any. */
export interface Procedure { name: string; types: AssetType[]; part: string | null; steps: string[] }
export interface Fault extends Procedure { symptom: string }
export const FAULTS: Record<string, Fault> = {
  relay: { name: 'Compressor relay failure', types: ['freezer', 'cooler'], part: 'relay', steps: ['loto', 'meter', 'swap', 'unloto', 'test'], symptom: 'Compressor silent, cabinet warming fast' },
  icing: { name: 'Evaporator coil iced over', types: ['freezer'], part: null, steps: ['loto', 'defrost', 'drain', 'unloto', 'test'], symptom: 'Thick frost on the coil, weak airflow' },
  gasket: { name: 'Torn lid gasket', types: ['freezer', 'cooler'], part: 'gasket', steps: ['remove', 'swap', 'test'], symptom: 'Warm air leaking at the lid seal' },
  fanmotor: { name: 'Evaporator fan motor seized', types: ['cooler'], part: 'fanmotor', steps: ['loto', 'access', 'swap', 'unloto', 'test'], symptom: 'Fan not spinning, shelves warming' },
  filter: { name: 'Air filter clogged', types: ['hvac'], part: 'filter', steps: ['loto', 'access', 'swap', 'unloto', 'test'], symptom: 'Low airflow, store getting warm' },
  fanbelt: { name: 'Blower belt snapped', types: ['hvac'], part: 'fanbelt', steps: ['loto', 'access', 'swap', 'tension', 'unloto', 'test'], symptom: 'Blower motor runs, no air moves' },
  sensor: { name: 'Motion sensor misaligned', types: ['door'], part: null, steps: ['barrier', 'align', 'test'], symptom: 'Doors stay shut when people approach' },
  doorfuse: { name: 'Door operator fuse blown', types: ['door'], part: 'fuse', steps: ['barrier', 'loto', 'swap', 'unloto', 'test'], symptom: 'Door operator dead, doors closed' },
  beltfuse: { name: 'Belt motor fuse blown', types: ['conveyor'], part: 'fuse', steps: ['loto', 'access', 'swap', 'unloto', 'test'], symptom: 'Belt stopped, items moved by hand' },
  tension: { name: 'Belt slipping', types: ['conveyor'], part: null, steps: ['loto', 'tension', 'unloto', 'test'], symptom: 'Belt squeals and stalls under load' },
  breaker: { name: 'Lighting breaker tripped', types: ['lighting'], part: null, steps: ['inspect', 'reset', 'test'], symptom: 'Half the sales floor lights are out' },
  driver: { name: 'LED driver failure', types: ['lighting'], part: 'driver', steps: ['loto', 'access', 'swap', 'unloto', 'test'], symptom: 'Lights flickering, then dim' },
  descale: { name: 'Scale build-up', types: ['coffee'], part: 'descaler', steps: ['unplug', 'swap', 'rinse', 'test'], symptom: 'Machine beeps "descale", no coffee' },
};

export const PMS: Record<string, Procedure> = {
  coils: { name: 'Clean condenser coils', types: ['freezer', 'cooler'], part: null, steps: ['loto', 'access', 'clean', 'unloto', 'test'] },
  hvacpm: { name: 'Replace air filter (PM)', types: ['hvac'], part: 'filter', steps: ['loto', 'access', 'swap', 'unloto', 'test'] },
  doorpm: { name: 'Door safety inspection', types: ['door'], part: null, steps: ['barrier', 'check', 'lube', 'test'] },
  convpm: { name: 'Conveyor belt inspection', types: ['conveyor'], part: null, steps: ['loto', 'check', 'tension', 'unloto', 'test'] },
  lightpm: { name: 'Lighting panel thermal check', types: ['lighting'], part: null, steps: ['inspect', 'check', 'test'] },
  coffeepm: { name: 'Descale coffee machine', types: ['coffee'], part: 'descaler', steps: ['unplug', 'swap', 'rinse', 'test'] },
};

// ---------------------------------------------------------------- ITSM
export type CiType = 'pos' | 'printer' | 'reader' | 'switch' | 'ap' | 'pc';
/** A configuration item: a device IT looks after. */
export interface Ci { id: string; name: string; type: CiType; lane?: number }
export const CIS: Ci[] = [
  { id: 'POS-1', name: 'POS terminal, Lane 1', type: 'pos', lane: 1 },
  { id: 'POS-2', name: 'POS terminal, Lane 2', type: 'pos', lane: 2 },
  { id: 'PR-1', name: 'Receipt printer, Lane 1', type: 'printer', lane: 1 },
  { id: 'PR-2', name: 'Receipt printer, Lane 2', type: 'printer', lane: 2 },
  { id: 'CR-1', name: 'Card reader, Lane 1', type: 'reader', lane: 1 },
  { id: 'CR-2', name: 'Card reader, Lane 2', type: 'reader', lane: 2 },
  { id: 'SW-1', name: 'Core network switch', type: 'switch' },
  { id: 'AP-1', name: 'Sales floor Wi-Fi AP', type: 'ap' },
  { id: 'PC-1', name: 'Back office PC', type: 'pc' },
];
export const CI: Record<string, Ci> = Object.fromEntries(CIS.map(c => [c.id, c]));

export const IT_ACTIONS: Record<string, string> = {
  restart: 'Force restart (hold power 10 s)',
  reimage: 'Re-image the device from scratch',
  screen: 'Replace the touch screen',
  queue: 'Clear the print queue',
  paper: 'Load a new paper roll',
  jam: 'Open the cover and clear the jam',
  driver: 'Reinstall the printer driver',
  pair: 'Re-pair the reader with the terminal',
  swapReader: 'Swap in a spare card reader',
  powerCycle: 'Power-cycle the network switch',
  cable: 'Replace the uplink patch cable',
  rebootAP: 'Reboot the access point from its PoE port',
  isp: 'Call the internet provider',
  rollback: 'Roll back last night’s update',
  vendor: 'Escalate to vendor support (about 60 min)',
};

export const SUPPLIES: Record<string, { name: string }> = {
  paper: { name: 'Receipt paper roll' },
  cable: { name: 'Cat6 patch cable' },
  reader: { name: 'Spare card reader' },
};

// impact / urgency: H, M, L. fix = the one correct action.
export type ImpactLevel = 'H' | 'M' | 'L';
export interface IncidentDef {
  type: CiType; title: string; desc: string; impact: ImpactLevel; urgency: ImpactLevel;
  fix: string; options: string[];
  supply?: string;    // the IT supply the fix uses up
  effect: string;     // what breaks in the store while it is open
  signs: string; remote?: boolean; kb: string;
}
export const INCIDENTS: Record<string, IncidentDef> = {
  posFreeze: { type: 'pos', title: '{ci} frozen mid-sale', desc: 'The {lane} terminal froze with a spinning cursor. The other lane is still trading.', impact: 'M', urgency: 'H', fix: 'restart', options: ['restart', 'reimage', 'screen', 'queue'], effect: 'laneDown', signs: 'Screen: spinning cursor · Touch: no response · Power LED: green', remote: true, kb: 'KB-101' },
  paperOut: { type: 'printer', title: '{ci}: receipts not printing', desc: 'Red light blinking on the {lane} receipt printer. Customers are leaving without receipts.', impact: 'L', urgency: 'H', fix: 'paper', supply: 'paper', options: ['paper', 'jam', 'driver', 'restart'], effect: 'noReceipt', signs: 'Status LED: red, blinking · Paper window: empty', kb: 'KB-102' },
  paperJam: { type: 'printer', title: '{ci}: grinding, paper stuck', desc: 'The {lane} receipt printer grinds and stops halfway through a receipt.', impact: 'L', urgency: 'H', fix: 'jam', options: ['jam', 'paper', 'driver', 'reimage'], effect: 'noReceipt', signs: 'Status LED: amber · Paper window: crumpled paper', kb: 'KB-103' },
  readerPair: { type: 'reader', title: '{ci} shows “Not paired”', desc: 'Card payments fail at {lane}. Cash still works there.', impact: 'M', urgency: 'H', fix: 'pair', options: ['pair', 'swapReader', 'powerCycle', 'reimage'], effect: 'noCard', signs: 'Reader screen: “Not paired” · Bluetooth LED: blinking blue', kb: 'KB-104' },
  readerDead: { type: 'reader', title: '{ci} cracked and dead', desc: 'The {lane} card reader was dropped. Screen cracked, no power.', impact: 'M', urgency: 'H', fix: 'swapReader', supply: 'reader', options: ['swapReader', 'pair', 'restart', 'driver'], effect: 'noCard', signs: 'Reader screen: cracked · Power LED: off', kb: 'KB-105' },
  switchDown: { type: 'switch', title: 'Card payments offline store-wide', desc: 'Both lanes show “Host unreachable” for card and QR payments. Handhelds have no network.', impact: 'H', urgency: 'H', fix: 'powerCycle', options: ['powerCycle', 'pair', 'reimage', 'rebootAP'], effect: 'network', signs: 'Switch: every port LED amber · Fans: running', kb: 'KB-201' },
  uplink: { type: 'switch', title: 'Payments timing out at both lanes', desc: 'Card payments time out at both lanes now and then. Most go through on a retry.', impact: 'H', urgency: 'M', fix: 'cable', supply: 'cable', options: ['cable', 'powerCycle', 'pair', 'isp'], effect: 'slowPay', signs: 'Uplink port LED: flickering · Cable jacket: crushed under the rack', kb: 'KB-202' },
  apDown: { type: 'ap', title: 'Handhelds offline on the sales floor', desc: 'Staff handhelds cannot join Wi-Fi. The wired lanes are fine.', impact: 'M', urgency: 'M', fix: 'rebootAP', options: ['rebootAP', 'powerCycle', 'pair', 'reimage'], effect: 'wifi', signs: 'AP LED: solid orange · Connected clients: 0', kb: 'KB-203' },
  pcBsod: { type: 'pc', title: 'Office PC blue-screens after update', desc: 'The back office PC crashes on boot since last night’s update. Not customer-facing.', impact: 'L', urgency: 'L', fix: 'rollback', options: ['rollback', 'reimage', 'restart', 'driver'], effect: 'pc', signs: 'Screen: STOP 0x0000007E · Last change: display driver update', remote: true, kb: 'KB-301' },
};

export interface KbArticle { id: string; title: string; body: string; fix: string }
export const KB: KbArticle[] = [
  { id: 'KB-101', title: 'POS terminal frozen (spinning cursor)', body: 'Hold the power button for 10 seconds to force a restart; the open basket is recovered from the journal. Do not re-image: it takes the lane down for hours.', fix: 'restart' },
  { id: 'KB-102', title: 'Receipt printer: red blinking light', body: 'Red blinking means paper out. Take a roll from IT supplies in the office, open the cover, drop the roll in with paper feeding from below, close until it clicks.', fix: 'paper' },
  { id: 'KB-103', title: 'Receipt printer: grinding, amber light', body: 'Amber plus grinding is a jam. Open the cover, pull the crumpled paper straight out, close the cover. No new roll needed.', fix: 'jam' },
  { id: 'KB-104', title: 'Card reader says “Not paired”', body: 'The reader lost its Bluetooth bond. On the POS, open Settings → Peripherals → Pair reader, then press the reader’s pair key.', fix: 'pair' },
  { id: 'KB-105', title: 'Card reader with no power or cracked screen', body: 'A physically damaged reader cannot be repaired in store. Take the spare from IT supplies and swap it in; send the broken one back.', fix: 'swapReader' },
  { id: 'KB-201', title: 'All payments “Host unreachable”', body: 'If every port LED on the core switch is amber, the switch has hung. Power-cycle it at the rack in the office: off, count to 10, on. Payments return in about a minute.', fix: 'powerCycle' },
  { id: 'KB-202', title: 'Payments time out intermittently', body: 'A flickering uplink port means a damaged cable. Replace the uplink patch cable with a new Cat6 from IT supplies. The provider is rarely the cause.', fix: 'cable' },
  { id: 'KB-203', title: 'Handhelds cannot join Wi-Fi', body: 'An AP with a solid orange LED has lost its controller. Reboot it by toggling its PoE port; it is the white disc on the pillar in the sales floor.', fix: 'rebootAP' },
  { id: 'KB-301', title: 'PC blue screen after an update', body: 'Roll back the last update from the recovery menu. Re-imaging works too but takes the PC away for the rest of the day.', fix: 'rollback' },
];

// ITIL priority matrix: impact x urgency
export const PRIORITY: Record<string, number> = { HH: 1, HM: 2, HL: 3, MH: 2, MM: 3, ML: 4, LH: 3, LM: 4, LL: 4 };
export const SLA: Record<number, number> = { 1: 40, 2: 75, 3: 150, 4: 300 }; // game minutes to resolve

export interface Employee { id: string; name: string; role: string; dept: string }
export const STAFF: Employee[] = [
  { id: 'E-1001', name: 'Dana Reyes', role: 'Store manager', dept: 'Management' },
  { id: 'E-1187', name: 'Mia Santos', role: 'Cashier, Lane 2', dept: 'Front end' },
  { id: 'E-1042', name: 'Mia Chen', role: 'Baker', dept: 'Bakery' },
  { id: 'E-1203', name: 'Leo Park', role: 'Stock associate', dept: 'Grocery' },
  { id: 'E-1209', name: 'Leo Parker', role: 'Security officer', dept: 'Loss prevention' },
  { id: 'E-1155', name: 'Priya Nair', role: 'Pharmacy technician', dept: 'Health' },
  { id: 'E-1310', name: 'Sam Okafor', role: 'Facilities lead', dept: 'Facilities' },
  { id: 'E-1312', name: 'Sam O’Connor', role: 'Night cashier', dept: 'Front end' },
];
// Password reset requests: who, what system, true impact/urgency, effect
export interface PwReset { who: string; system: string; impact: ImpactLevel; urgency: ImpactLevel; effect: string | null; note: string }
export const PW_RESETS: PwReset[] = [
  { who: 'E-1187', system: 'POS-2', impact: 'M', urgency: 'H', effect: 'miaLock', note: 'Lane 2 cannot trade until she can log in.' },
  { who: 'E-1203', system: 'the handheld app', impact: 'L', urgency: 'M', effect: null, note: 'He can still restock from paper lists.' },
  { who: 'E-1155', system: 'the pharmacy PC', impact: 'L', urgency: 'H', effect: null, note: 'Prescriptions are queuing up at the counter.' },
];

// Root cause options for Problem records, per CI type
export const RCA: Record<string, [text: string, right: boolean][]> = {
  pos: [['Memory leak in POS app 4.2: deploy vendor patch 4.2.1', true], ['Cashiers press keys too fast', false], ['Wi-Fi interference near the lanes', false]],
  printer: [['No low-paper warning: enable the near-end sensor and keep two rolls per lane', true], ['Printer brand is unreliable: ban it', false], ['Receipts are too long', false]],
  reader: [['Reader firmware 2.7 drops pairing: update to 2.8', true], ['Customers tap cards too hard', false], ['Card networks are down', false]],
  switch: [['Switch overheats in a closed rack: fit a rack fan', true], ['Too many customers on Wi-Fi', false], ['The internet provider throttles us', false]],
  ap: [['AP runs on a failing PoE injector: move it to a switch PoE port', true], ['The pillar blocks the signal', false], ['Handheld batteries are old', false]],
  pc: [['Updates install untested drivers: move PC to the deferred update ring', true], ['The PC is too old', false], ['Someone downloads games', false]],
};

// ---------------------------------------------------------------- CRM
export const RETURNABLES = ['earbuds', 'cable', 'detergent', 'coffee', 'icecream', 'milk', 'lager', 'towels', 'cereal', 'wine'];
export const RETURN_REASONS = {
  defective: ['Left earbud will not charge', 'It stopped working after a day', 'It was already broken in the box', 'Smelled sour when I opened it', 'It was half melted at home'],
  fine: ['Changed my mind', 'Bought the wrong one', 'Got one as a gift already', 'Too expensive in hindsight'],
};
export const POLICY = [
  'Alcohol is never returned.',
  'Over 30 days since purchase: no return.',
  'Frozen or chilled food: refund only if spoiled at purchase, within 2 days, with a receipt.',
  'Opened electronics: refund only if defective.',
  'No receipt: unopened items get store credit; opened items are declined.',
  'Everything else with a receipt: refund to the original payment.',
  'Price disputes: if the shelf tag matches the item bought, honor the lower shelf price as a refund.',
];

// ---------------------------------------------------------------- HR
export interface Level { title: string; xp: number; wage: number; perk: string | null; perkText: string }
export const LEVELS: Level[] = [
  { title: 'Trainee', xp: 0, wage: 14, perk: null, perkText: 'Learn the ropes.' },
  { title: 'Store Associate', xp: 500, wage: 15.5, perk: 'shoes', perkText: 'Comfy shoes: walk 12% faster.' },
  { title: 'Senior Associate', xp: 1200, wage: 17, perk: 'remote', perkText: 'Remote fixes: restart a POS or roll back the PC from PlormOS.' },
  { title: 'Shift Supervisor', xp: 2200, wage: 19, perk: 'reorder', perkText: 'Auto-reorder: low stock raises standard POs by itself.' },
  { title: 'Assistant Manager', xp: 3500, wage: 22, perk: 'tools', perkText: 'Pro toolkit: repair steps 30% faster.' },
  { title: 'Store Manager', xp: 5000, wage: 26, perk: 'leo', perkText: 'Leo restocks the emptiest shelf every hour.' },
];

export interface Course { id: string; title: string; xp: number; qs: { q: string; a: string[]; ok: number }[] }
export const COURSES: Course[] = [
  {
    id: 'loto', title: 'Lockout / tagout basics', xp: 60, qs: [
      { q: 'Before you open a freezer’s access panel you must…', a: ['Lock out and tag out its power', 'Ask a customer to watch it', 'Restart the POS'], ok: 0 },
      { q: 'Who removes a lockout lock?', a: ['Anyone nearby', 'The person who put it on', 'Whoever has a spare key'], ok: 1 },
      { q: 'The last step of any repair is…', a: ['Close the work order unread', 'A functional test, logged in the CMMS', 'A coffee break'], ok: 1 },
    ],
  },
  {
    id: 'itil', title: 'Incident priority (ITIL)', xp: 60, qs: [
      { q: 'Card payments are down at both lanes. Priority?', a: ['P1', 'P3', 'P4'], ok: 0 },
      { q: 'Priority is worked out from…', a: ['Impact × urgency', 'Who shouts loudest', 'How old the ticket is'], ok: 0 },
      { q: 'One office PC is slow and nothing customer-facing is hit. Priority?', a: ['P1', 'P2', 'P4'], ok: 2 },
    ],
  },
  {
    id: 'age', title: 'Age-restricted sales', xp: 60, qs: [
      { q: 'Minimum age for alcohol at PlormMart is…', a: ['18', String(AGE_LIMIT), '25'], ok: 1 },
      { q: 'The ID has expired but the customer is clearly 40. You…', a: ['Sell anyway', 'Refuse the restricted item', 'Ask another customer'], ok: 1 },
      { q: 'You compare the date of birth with…', a: ['Today’s date', 'The receipt date', 'The ID’s issue date'], ok: 0 },
    ],
  },
  {
    id: 'returns', title: 'Returns policy', xp: 60, qs: [
      { q: 'Unopened item, no receipt, 10 days old. You give…', a: ['A cash refund', 'Store credit', 'Nothing'], ok: 1 },
      { q: 'Opened earbuds that work fine, 5 days, with receipt. You…', a: ['Refund', 'Give store credit', 'Decline the return'], ok: 2 },
      { q: 'Alcohol returns are…', a: ['Refunded with a receipt', 'Never accepted', 'Store credit only'], ok: 1 },
    ],
  },
];

export const FIRST_NAMES = ['Ava', 'Noah', 'Kai', 'Lena', 'Omar', 'Yui', 'Tariq', 'Nina', 'Ben', 'Sofia', 'Arun', 'Mai', 'Lucas', 'Zara', 'Ivan', 'Grace', 'Malik', 'Elif', 'Theo', 'Hana', 'Diego', 'Ruth', 'Pim', 'Joel'];
export const LAST_NAMES = ['Kim', 'Okoro', 'Silva', 'Novak', 'Hughes', 'Tanaka', 'Haddad', 'Larsen', 'Moreau', 'Boateng', 'Wong', 'Rossi', 'Iyer', 'Kowalski', 'Nguyen', 'Duarte', 'Sato', 'Fischer'];
