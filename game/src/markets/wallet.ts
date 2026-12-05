// The player's own money: net pay, PlormEx trades, the ESPP, and the insider-trading rule (GDD section 7.3).
import { G, CAREER } from '../core/state.ts';
import { toast, changed, sfx } from '../core/bus.ts';
import { INSTRUMENTS, IDX } from './instruments.ts';
import { isOpen } from './market.ts';
import { fmt, type Cents } from '../fin/money.ts';

export const SPREAD = 0.001;
export const COMMISSION: Cents = 100;
export const WITHHOLDING = 0.15;
export const ESPP_RATE = 0.1;
export const ESPP_DISCOUNT = 0.15;

export interface Holding { qty: number; cost: Cents }   // cost: total paid, commissions included
export interface Trade {
  id: string; day: number; t: number; ticker: string; side: 'buy' | 'sell' | 'espp'; qty: number; price: number;
  value: Cents; fee: Cents; reversed?: boolean; fine?: Cents;
}
export interface PaySlip { gross: Cents; withholding: Cents; espp: Cents; net: Cents; esppShares: number; esppPrice: number }
export interface Wallet {
  cash: Cents;
  holdings: Record<string, Holding>;
  espp: boolean;
  trades: Trade[];
  worth: { day: number; value: Cents }[];
  violations: number;
  fines: Cents;
  seq: number;
}

export const freshWallet = (): Wallet => ({ cash: 30000, holdings: {}, espp: false, trades: [], worth: [], violations: 0, fines: 0, seq: 0 });

/**
 * The wallet in play: the career's, or for a quick shift a scratch copy that is thrown away (quick shifts never change
 * the career). The demo has none.
 */
export function wallet(): Wallet | null {
  if (G.mode === 'career') return (CAREER.wallet ??= freshWallet());
  if (G.mode === 'quick') return (G.walletQuick ??= structuredClone(CAREER.wallet ?? freshWallet()));
  return null;
}

const px = (ticker: string) => G.mkt.px[IDX[ticker]];
const toCents = (x: number) => Math.round(x * 100);

export function holdingsValue(w = wallet(), prices: number[] = G.mkt?.px ?? INSTRUMENTS.map(x => x.start)): Cents {
  if (!w) return 0;
  return Object.entries(w.holdings).reduce((s, [t, h]) => s + toCents(h.qty * prices[IDX[t]]), 0);
}
export const netWorth = (w = wallet()) => (w ? w.cash + holdingsValue(w) : 0);

/** Quoted prices for a market order, in whole cents: buyers pay the ask, sellers get the bid. These are the prices
 *  the screen shows, so the Buy button's total is exactly what the trade charges. */
export const quote = (ticker: string) => ({ bid: toCents(px(ticker) * (1 - SPREAD)) / 100, ask: toCents(px(ticker) * (1 + SPREAD)) / 100 });

/** Is trading this ticker right now insider dealing? Only once the confidential mail has been sent, until the news is out. */
export function insiderBlocked(ticker: string): boolean {
  const ins = G.mkt?.insider;
  return !!ins && ins.tickers.includes(ticker) && G.t >= ins.from && G.t < ins.until;
}

let complianceHook: (t: Trade) => void = () => {};
export function onCompliance(fn: typeof complianceHook) { complianceHook = fn; }

/** A market order, long only, $1 commission, during market hours. */
export function trade(ticker: string, side: 'buy' | 'sell', qty: number): { ok: boolean; msg: string } {
  const w = wallet();
  if (!w) return { ok: false, msg: 'No wallet in the demo.' };
  if (!isOpen()) return { ok: false, msg: 'PlormEx trades from 09:00 to 17:00.' };
  if (!(qty > 0) || !Number.isInteger(qty)) return { ok: false, msg: 'Enter a whole number of shares.' };
  const inst = INSTRUMENTS[IDX[ticker]];
  if (!inst || inst.kind !== 'stock') return { ok: false, msg: 'Only PlormEx shares can be traded.' };
  const q = quote(ticker);
  const price = side === 'buy' ? q.ask : q.bid;
  const value = toCents(price * qty);
  const h = w.holdings[ticker] ?? { qty: 0, cost: 0 };
  if (side === 'buy' && value + COMMISSION > w.cash) return { ok: false, msg: `That needs ${fmt(value + COMMISSION)}; you have ${fmt(w.cash)}.` };
  if (side === 'sell' && qty > h.qty) return { ok: false, msg: `You hold ${h.qty} ${ticker}.` };
  const tr: Trade = { id: `T-${++w.seq}`, day: G.day, t: G.t, ticker, side, qty, price, value, fee: COMMISSION };
  w.trades.unshift(tr);
  if (insiderBlocked(ticker)) {
    // Compliance catches it at once: the trade is cancelled and a fine is taken.
    const fine = Math.max(10000, Math.round(value * 0.1));
    tr.reversed = true;
    tr.fine = Math.min(fine, w.cash);
    w.cash -= tr.fine;
    w.fines += tr.fine;
    w.violations++;
    G.kpi.insider = (G.kpi.insider ?? 0) + 1;
    complianceHook(tr);
    sfx('error');
    toast(`Compliance reversed your ${ticker} trade: insider dealing. Fined ${fmt(tr.fine)}.`, 'crit');
    changed();
    return { ok: false, msg: `Reversed by Compliance: you had confidential information about ${ticker}. Fine: ${fmt(tr.fine)}.` };
  }
  if (side === 'buy') {
    w.cash -= value + COMMISSION;
    h.qty += qty;
    h.cost += value + COMMISSION;
  } else {
    const costOut = Math.round((h.cost * qty) / h.qty);
    w.cash += value - COMMISSION;
    h.qty -= qty;
    h.cost -= costOut;
  }
  if (h.qty > 0) w.holdings[ticker] = h; else delete w.holdings[ticker];
  sfx('ticker');
  changed();
  return { ok: true, msg: `${side === 'buy' ? 'Bought' : 'Sold'} ${qty} ${ticker} at $${price.toFixed(2)} (${fmt(value)} plus a $1 commission).` };
}

export function setEspp(on: boolean) {
  const w = wallet();
  if (!w) return;
  w.espp = on;
  changed();
}

/** The pay slip for a shift: withholding, the ESPP purchase at a discount to the PLRM close, and net pay. */
export function paySlip(grossDollars: number): PaySlip {
  const w = wallet();
  const gross = toCents(grossDollars);
  const withholding = Math.round(gross * WITHHOLDING);
  const close = G.mkt ? px('PLRM') : INSTRUMENTS[IDX.PLRM].start;
  const esppPrice = close * (1 - ESPP_DISCOUNT);
  let espp = 0, shares = 0;
  if (w?.espp) {
    const budget = Math.round(gross * ESPP_RATE);
    shares = Math.floor(budget / 100 / esppPrice * 1000) / 1000;   // fractional shares, to 0.001
    espp = toCents(shares * esppPrice);
  }
  return { gross, withholding, espp, net: gross - withholding - espp, esppShares: shares, esppPrice };
}

/** Pay day (career only): net pay into the wallet and the ESPP shares into holdings. */
export function payday(slip: PaySlip) {
  const w = G.mode === 'career' ? wallet() : null;
  const { net, espp, esppPrice } = slip;
  const shares = slip.esppShares;
  if (w) {
    w.cash += net;
    if (shares > 0) {
      const h = w.holdings.PLRM ?? { qty: 0, cost: 0 };
      h.qty = Math.round((h.qty + shares) * 1000) / 1000;
      h.cost += espp;
      w.holdings.PLRM = h;
      w.trades.unshift({ id: `T-${++w.seq}`, day: G.day, t: G.t, ticker: 'PLRM', side: 'espp', qty: shares, price: esppPrice, value: espp, fee: 0 });
    }
    w.worth.push({ day: G.day, value: netWorth(w) });
    if (w.worth.length > 60) w.worth.shift();
  }
}

/** Profit or loss on open holdings at today's prices. */
export function unrealised(w = wallet()): Cents {
  if (!w) return 0;
  return Object.entries(w.holdings).reduce((s, [t, h]) => s + toCents(h.qty * px(t)) - h.cost, 0);
}
