// Market news: what can happen on a trading day, and the director's plan for today.
import { G } from '../core/state.ts';
import { scheduleNews, type NewsItem } from './market.ts';
import { rand, randi, pick, chance, sample } from '../core/rng.ts';

type Template = Omit<NewsItem, 'id' | 'at'>;

export const NEWS: Record<string, Template> = {
  frost: { inst: 'COFFEE', move: 0.07, gap: 0.4, vol: 2.2, head: 'Frost hits coffee regions', body: 'Overnight frost damaged arabica crops. Roasters expect higher bean costs for weeks.' },
  coffeeGlut: { inst: 'COFFEE', move: -0.05, gap: 0.4, vol: 1.8, head: 'Record coffee harvest forecast', body: 'Growers report bumper yields; analysts expect cheaper beans.' },
  milkGlut: { inst: 'DAIRY', move: -0.05, gap: 0.4, vol: 1.8, head: 'Milk surplus as cooperatives overproduce', body: 'Farm-gate milk prices slide on oversupply.' },
  feedCost: { inst: 'DAIRY', move: 0.05, gap: 0.4, vol: 1.8, head: 'Feed costs push dairy prices up', body: 'Dearer animal feed is passing through to milk prices.' },
  heatwave: { inst: 'ENERGY', move: 0.06, gap: 0.5, vol: 2.0, head: 'Heatwave: power demand spikes', body: 'Air conditioning is straining the grid. Shoppers are buying ice cream, water and cola.', demand: { icecream: 1.6, water: 1.5, cola: 1.35, juice: 1.2 } },
  fuel: { inst: 'ENERGY', move: 0.05, gap: 0.5, vol: 1.8, head: 'Fuel prices climb', body: 'Higher fuel costs lift power prices and courier surcharges.' },
  windy: { inst: 'ENERGY', move: -0.05, gap: 0.5, vol: 1.6, head: 'Windy week lowers power prices', body: 'Strong wind generation pushes wholesale power down.' },
  harvest: { inst: 'GRAIN', move: -0.04, gap: 0.4, vol: 1.6, head: 'Grain harvest beats forecasts', body: 'A big wheat harvest eases bread and pasta input costs.' },
  drought: { inst: 'GRAIN', move: 0.06, gap: 0.4, vol: 2.0, head: 'Drought cuts grain estimates', body: 'Dry weather in growing regions trims the wheat crop.' },
  shipping: { inst: 'PRODUCE', move: 0.07, gap: 0.5, vol: 2.0, head: 'Port strike delays fruit shipments', body: 'Banana and avocado imports are stuck at the port.' },
  greenhouse: { inst: 'PRODUCE', move: -0.04, gap: 0.4, vol: 1.6, head: 'Greenhouse tomatoes flood the market', body: 'Mild weather brings early crops and lower produce prices.' },
  patch: { inst: 'TILL', move: 0.045, gap: 0.6, vol: 2.0, head: 'TillTech ships faster card readers', body: 'Retailers praise the new firmware.' },
  outage: { inst: 'TILL', move: -0.06, gap: 0.6, vol: 2.2, head: 'TillTech outage hits retailers', body: 'A payments bug took tills offline at several chains this morning.' },
  priceWar: { inst: 'VALU', move: -0.04, gap: 0.6, vol: 1.8, head: 'ValueVault starts a price war', body: 'Deep discounts at ValueVault squeeze margins across grocery.', also: [['PLRM', -0.015]] },
  meadBeat: { inst: 'MEAD', move: 0.05, gap: 0.7, vol: 2.0, head: 'Meadowgold profits beat forecasts', body: 'Strong cheese exports lift the dairy group.' },
  shipWin: { inst: 'SHIP', move: 0.04, gap: 0.7, vol: 1.8, head: 'QuickShip wins a national contract', body: 'The courier will deliver for a big online grocer.' },
  gridFine: { inst: 'GRID', move: -0.045, gap: 0.7, vol: 1.8, head: 'Regulator fines GridCo', body: 'GridCo must pay customers back after billing errors.' },
};

let seq = 0;
const make = (key: string, at: number, over: Partial<NewsItem> = {}): NewsItem => ({ id: `N-${++seq}`, at, ...NEWS[key], ...over });

/** Plans today's market news. Day 2 of a career always has the coffee spike the back-office tutorial uses. */
export function planMarketDay(day: number, mode: string) {
  if (mode === 'demo') {
    scheduleNews(make('heatwave', 600));
    return;
  }
  const d = mode === 'quick' ? 3 : day;
  if (mode === 'career' && d === 2) {
    scheduleNews(make('frost', 11 * 60 - 2, { move: 0.06, gap: 0.8, head: 'Frost hits coffee regions: coffee up 6%' }));
    return;
  }
  const count = Math.min(3, 1 + Math.floor(d / 3));
  const keys: string[] = sample(Object.keys(NEWS), count);
  keys.forEach((k: string, i: number) => scheduleNews(make(k, randi(9 * 60 + 30 + i * 140, 9 * 60 + 130 + i * 140))));
  // the store's own trading update, priced by the finance module's signal at release time
  scheduleNews(make('priceWar', 16 * 60 + 30, { inst: 'PLRM', move: 0, gap: 0.7, vol: 1.6, also: [], head: 'PlormMart trading update', body: 'Store #001 reports today’s sales, service and availability.', id: 'N-results' }));
  if (d >= 3 && chance(mode === 'quick' ? 0.5 : 0.3)) planInsider();
  void rand; void pick;
}

/** A confidential tip that must not be traded on until it is announced. */
function planInsider() {
  const from = randi(10 * 60, 12 * 60 + 30);
  const until = 15 * 60;
  const tip = chance(0.5)
    ? { tickers: ['FRSH', 'PLRM'], label: 'PlormMart is buying FreshFields Produce', news: make('meadBeat', until, { inst: 'FRSH', move: 0.12, gap: 0.85, vol: 2.4, also: [['PLRM', -0.02]], head: 'PlormMart agrees to buy FreshFields', body: 'PlormMart Group will pay a 15% premium for the produce grower.' }) }
    : { tickers: ['TILL'], label: 'TillTech is about to lose the PlormMart contract', news: make('outage', until, { inst: 'TILL', move: -0.09, gap: 0.85, vol: 2.4, head: 'PlormMart drops TillTech as till supplier', body: 'The chain will switch payment systems next year.' }) };
  tip.news.confidential = true;
  scheduleNews(tip.news);
  G.mkt.insider = { tickers: tip.tickers, from, until, label: tip.label };
}
