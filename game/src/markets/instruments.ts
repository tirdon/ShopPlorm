// The commodity indices and PlormEx listings (GDD section 7). Commodities come first: a stock's driver must
// precede it, because the Monte Carlo kernel reads the driver's same-day return.
export type InstKind = 'commodity' | 'stock';

export interface Instrument {
  id: string;
  name: string;
  kind: InstKind;
  unit: string;
  start: number;        // price on career day 1, also the long-run anchor
  decimals: number;
  dailyVol: number;     // fundamental volatility per trading day
  sigma: number;        // market maker's shock per square-root minute
  lambda: number;       // price impact of the agents' mean position
  beta?: number;        // stocks: exposure to the PlormEx market factor
  driver?: { id: string; link: number }; // stocks: fair value follows this commodity
  blurb: string;
}

export const INSTRUMENTS: Instrument[] = [
  { id: 'DAIRY', name: 'Dairy index', kind: 'commodity', unit: '$/cwt', start: 18.4, decimals: 2, dailyVol: 0.016, sigma: 0.0011, lambda: 0.009, blurb: 'Farm-gate milk. Moves milk, yogurt and ice cream costs.' },
  { id: 'COFFEE', name: 'Coffee', kind: 'commodity', unit: '¢/lb', start: 248, decimals: 1, dailyVol: 0.02, sigma: 0.0013, lambda: 0.009, blurb: 'Arabica futures. Moves ground coffee costs.' },
  { id: 'GRAIN', name: 'Grain index', kind: 'commodity', unit: '¢/bu', start: 545, decimals: 0, dailyVol: 0.015, sigma: 0.0011, lambda: 0.009, blurb: 'Wheat and rice. Moves bread, pasta, rice, cereal, snacks and beer.' },
  { id: 'PRODUCE', name: 'Produce index', kind: 'commodity', unit: 'pts', start: 100, decimals: 1, dailyVol: 0.018, sigma: 0.0012, lambda: 0.009, blurb: 'Fresh fruit and vegetables. Moves produce and juice costs.' },
  { id: 'ENERGY', name: 'Power price', kind: 'commodity', unit: '$/MWh', start: 62, decimals: 1, dailyVol: 0.022, sigma: 0.0014, lambda: 0.009, blurb: 'Wholesale electricity. Sets utilities, freight surcharges and frozen-food costs.' },
  { id: 'PLRM', name: 'PlormMart Group', kind: 'stock', unit: '$', start: 42, decimals: 2, dailyVol: 0.009, sigma: 0.0009, lambda: 0.009, beta: 1, blurb: 'Your employer. Moves with how the store trades today.' },
  { id: 'MEAD', name: 'Meadowgold Dairies', kind: 'stock', unit: '$', start: 31.5, decimals: 2, dailyVol: 0.009, sigma: 0.0009, lambda: 0.009, beta: 0.7, driver: { id: 'DAIRY', link: 0.6 }, blurb: 'Dairy producer. Earns more when dairy prices rise.' },
  { id: 'BEAN', name: 'Highland Bean Roasters', kind: 'stock', unit: '$', start: 18.2, decimals: 2, dailyVol: 0.011, sigma: 0.001, lambda: 0.009, beta: 0.8, driver: { id: 'COFFEE', link: -0.5 }, blurb: 'Coffee roaster. Dear beans squeeze its margin.' },
  { id: 'FRSH', name: 'FreshFields Produce', kind: 'stock', unit: '$', start: 12.75, decimals: 2, dailyVol: 0.011, sigma: 0.001, lambda: 0.009, beta: 0.8, driver: { id: 'PRODUCE', link: 0.6 }, blurb: 'Grower and packer. Gains when produce prices rise.' },
  { id: 'SHIP', name: 'QuickShip Logistics', kind: 'stock', unit: '$', start: 56.4, decimals: 2, dailyVol: 0.01, sigma: 0.0009, lambda: 0.009, beta: 1.1, driver: { id: 'ENERGY', link: -0.4 }, blurb: 'Couriers and vans. Fuel costs hurt it.' },
  { id: 'GRID', name: 'GridCo Energy', kind: 'stock', unit: '$', start: 74.1, decimals: 2, dailyVol: 0.009, sigma: 0.0009, lambda: 0.009, beta: 0.6, driver: { id: 'ENERGY', link: 0.7 }, blurb: 'Power generator. Gains when power prices rise.' },
  { id: 'TILL', name: 'TillTech Systems', kind: 'stock', unit: '$', start: 23.6, decimals: 2, dailyVol: 0.013, sigma: 0.0011, lambda: 0.009, beta: 1.3, blurb: 'Makes PlormMart’s tills and card readers.' },
  { id: 'VALU', name: 'ValueVault Stores', kind: 'stock', unit: '$', start: 38.9, decimals: 2, dailyVol: 0.009, sigma: 0.0009, lambda: 0.009, beta: 1, blurb: 'Discount competitor. Wins when PlormMart stumbles.' },
];

export const N_INST = INSTRUMENTS.length;
export const IDX: Record<string, number> = Object.fromEntries(INSTRUMENTS.map((x, i) => [x.id, i]));
export const COMMODITIES = INSTRUMENTS.filter(x => x.kind === 'commodity');
export const STOCKS = INSTRUMENTS.filter(x => x.kind === 'stock');

/** Commodity content of each product's cost: [commodity, weight]. Unlisted products follow no index. */
export const EXPOSURE: Record<string, [string, number][]> = {
  milk: [['DAIRY', 0.6]], yogurt: [['DAIRY', 0.5]], icecream: [['DAIRY', 0.4], ['ENERGY', 0.15]],
  coffee: [['COFFEE', 0.7]],
  bread: [['GRAIN', 0.35]], croissant: [['GRAIN', 0.35]], cereal: [['GRAIN', 0.3]], pasta: [['GRAIN', 0.4]],
  rice: [['GRAIN', 0.4]], cookies: [['GRAIN', 0.25]], popcorn: [['GRAIN', 0.25]], lager: [['GRAIN', 0.2]],
  banana: [['PRODUCE', 0.6]], apple: [['PRODUCE', 0.6]], tomato: [['PRODUCE', 0.6]], avocado: [['PRODUCE', 0.6]],
  juice: [['PRODUCE', 0.4]], chips: [['PRODUCE', 0.2]],
  pizza: [['ENERGY', 0.15], ['GRAIN', 0.15]], dumplings: [['ENERGY', 0.15]], peas: [['ENERGY', 0.15], ['PRODUCE', 0.2]],
};

/** Weighted share of a product's cost that follows commodity c. */
export const weightOf = (sku: string, c: string) => (EXPOSURE[sku] || []).find(([k]) => k === c)?.[1] ?? 0;

export function fmtPrice(inst: Instrument, p: number): string {
  if (inst.unit === '$') return `$${p.toFixed(inst.decimals)}`;
  return p.toFixed(inst.decimals);
}
