// The general ledger: every business event in the store posts a balanced journal entry here.
// Inventory is valued at moving-average cost per SKU, kept alongside the books.
import { ACCOUNTS, ACCT, isCreditNormal, type AcctType } from './coa.ts';
import type { Cents } from './money.ts';

export type Source = 'open' | 'pos' | 'grn' | 'ap' | 'pay' | 'bank' | 'card' | 'cash' | 'stock' | 'hr' | 'util' | 'cap' | 'crm' | 'maint' | 'close';

export interface Entry {
  id: string;
  t: number;               // game minute
  src: Source;
  memo: string;
  lines: Record<number, Cents>; // debit positive, credit negative
}

export interface StockVal { qty: number; val: Cents }

export interface Ledger {
  entries: Entry[];
  bal: Record<number, Cents>;   // debit-positive balance per account
  seq: number;
  stock: Record<string, StockVal>;
  openBal: Record<number, Cents>;
}

export function newLedger(): Ledger {
  const bal: Record<number, Cents> = {};
  for (const a of ACCOUNTS) bal[a.no] = 0;
  return { entries: [], bal, seq: 0, stock: {}, openBal: {} };
}

/** Posts a balanced entry. Throws if it does not balance: that is always a bug in the caller. */
export function post(gl: Ledger, t: number, src: Source, memo: string, lines: Record<number, Cents>): Entry {
  let sum = 0;
  const clean: Record<number, Cents> = {};
  for (const [k, v] of Object.entries(lines)) {
    const no = Number(k);
    if (!ACCT[no]) throw new Error(`Unknown account ${k}`);
    const c = Math.round(v);
    if (c === 0) continue;
    clean[no] = (clean[no] ?? 0) + c;
    sum += c;
  }
  if (sum !== 0) throw new Error(`Entry "${memo}" does not balance (${sum} cents)`);
  gl.seq++;
  const e: Entry = { id: `JE-${String(gl.seq).padStart(4, '0')}`, t, src, memo, lines: clean };
  for (const [k, v] of Object.entries(clean)) gl.bal[Number(k)] += v;
  if (Object.keys(clean).length) gl.entries.push(e);
  return e;
}

/** Balance in the account's normal direction (a positive liability means money owed). */
export function balance(gl: Ledger, no: number): Cents {
  const b = gl.bal[no] ?? 0;
  return isCreditNormal(no) ? -b : b;
}

export function trialBalance(gl: Ledger) {
  const rows = ACCOUNTS.map(a => {
    const b = gl.bal[a.no] ?? 0;
    return { ...a, dr: b > 0 ? b : 0, cr: b < 0 ? -b : 0 };
  }).filter(r => r.dr || r.cr);
  const dr = rows.reduce((s, r) => s + r.dr, 0), cr = rows.reduce((s, r) => s + r.cr, 0);
  return { rows, dr, cr, balanced: dr === cr };
}

const sumType = (gl: Ledger, types: AcctType[], exclude: number[] = []) =>
  ACCOUNTS.filter(a => types.includes(a.type) && !exclude.includes(a.no)).reduce((s, a) => s + (gl.bal[a.no] ?? 0), 0);

/** Profit and loss for the day (opening balances carry no P&L). All values positive when they add to profit. */
export function profitAndLoss(gl: Ledger) {
  const sales = -(gl.bal[4000] ?? 0);
  const returns = gl.bal[4100] ?? 0, coupons = gl.bal[4200] ?? 0;
  const netSales = sales - returns - coupons;
  const cogs = sumType(gl, ['cogs']);
  const gross = netSales - cogs;
  const opex = sumType(gl, ['expense']);
  const other = -sumType(gl, ['other']);   // discounts and cap gains are credits
  const net = gross - opex + other;
  return { sales, returns, coupons, netSales, cogs, gross, grossMargin: netSales ? gross / netSales : 0, opex, other, net };
}

export function balanceSheet(gl: Ledger) {
  const assets = sumType(gl, ['asset']);
  const liabilities = -sumType(gl, ['liability']);
  const equity = -sumType(gl, ['equity']);
  const profit = profitAndLoss(gl).net;
  return { assets, liabilities, equity, profit, balanced: assets === liabilities + equity + profit };
}

// ------------------------------------------------------------------ stock at moving-average cost
export function stockIn(gl: Ledger, sku: string, qty: number, value: Cents) {
  const s = gl.stock[sku] ?? (gl.stock[sku] = { qty: 0, val: 0 });
  s.qty += qty;
  s.val += value;
}

/** Removes qty at the current average cost and returns that cost. Negative book stock is valued at the last cost. */
export function stockOut(gl: Ledger, sku: string, qty: number, fallbackUnit: Cents): Cents {
  const s = gl.stock[sku] ?? (gl.stock[sku] = { qty: 0, val: 0 });
  const unit = s.qty > 0 ? s.val / s.qty : fallbackUnit;
  const cost = Math.round(unit * qty);
  s.qty -= qty;
  s.val = s.qty <= 0 ? 0 : s.val - cost;
  return cost;
}

export const avgCost = (gl: Ledger, sku: string, fallback: Cents): number => {
  const s = gl.stock[sku];
  return s && s.qty > 0 ? s.val / s.qty : fallback;
};

export const stockValue = (gl: Ledger) => Object.values(gl.stock).reduce((s, v) => s + v.val, 0);
