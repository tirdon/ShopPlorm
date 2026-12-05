// The books must always balance, and the back-office rules (cash-up, bank reconciliation, the three-way match, the
// day close, the wallet) must post what the GDD says. These tests drive the finance modules on a small store state.
import { beforeEach, describe, expect, test } from 'bun:test';
import { G, R } from '../src/core/state.ts';
import { PRODUCTS, P } from '../src/data/catalog.ts';
import { seed } from '../src/core/rng.ts';
import { INSTRUMENTS, IDX } from '../src/markets/instruments.ts';
import { ACCOUNTS, isPnl } from '../src/fin/coa.ts';
import { newLedger, post, balance, trialBalance, stockIn, stockOut, stockValue, profitAndLoss } from '../src/fin/ledger.ts';
import { initFinance, postSale, postCashUp, drawerContents, closeDay, accountingScore, FLOAT } from '../src/fin/close.ts';
import { reconcile, type StmtLine } from '../src/fin/bank.ts';
import { decide, type Invoice } from '../src/fin/ap.ts';
import { unitCost } from '../src/fin/purchase.ts';
import { trade, paySlip, wallet, setEspp, quote, COMMISSION } from '../src/markets/wallet.ts';

type Any = Record<string, any>;
const g = G as unknown as Any;

/** A quick-shift store at 10:00 with a few of everything, no market feed (supplier costs use the anchor prices). */
function store() {
  seed(42);
  for (const k of Object.keys(g)) delete g[k];
  Object.assign(g, {
    day: 3, mode: 'quick', t: 600, sid: 1,
    inv: Object.fromEntries(PRODUCTS.map(p => [p.id, { shelf: 4, back: 12, backActual: 12 }])),
    drawer: { float: 150, cash: 150 },
    kpi: { insider: 0, phantom: 0 },
    env: { storeTemp: 21, light: 1 },
    player: { carry: null },
    proc: { pos: [], budget: 500, spent: 0 },
    lanes: { 1: { open: false }, 2: { open: true } },
  });
  (R as Any).customers = [];
  initFinance(3, 'quick');
}

const balanced = () => {
  const tb = trialBalance(G.gl);
  return tb.balanced && Object.values(G.gl.bal).reduce((s, v) => s + v, 0) === 0;
};

describe('ledger', () => {
  test('refuses an entry that does not balance', () => {
    const gl = newLedger();
    expect(() => post(gl, 0, 'open', 'bad', { 1000: 100, 3000: -99 })).toThrow();
    expect(gl.entries.length).toBe(0);
  });

  test('balances follow each account’s normal side', () => {
    const gl = newLedger();
    post(gl, 0, 'open', 'opening', { 1010: 50000, 2000: -20000, 3000: -30000 });
    expect(balance(gl, 1010)).toBe(50000);
    expect(balance(gl, 2000)).toBe(20000);
    expect(balance(gl, 3000)).toBe(30000);
    expect(trialBalance(gl).balanced).toBe(true);
  });

  test('stock is valued at moving-average cost', () => {
    const gl = newLedger();
    stockIn(gl, 'cola', 10, 1000);   // 10 at $1.00
    stockIn(gl, 'cola', 10, 2000);   // 10 at $2.00 → average $1.50
    expect(stockOut(gl, 'cola', 4, 999)).toBe(600);
    expect(gl.stock.cola.qty).toBe(16);
    expect(stockValue(gl)).toBe(2400);
  });
});

describe('opening the books', () => {
  beforeEach(store);

  test('the opening entry balances and values stock at contract cost', () => {
    expect(balanced()).toBe(true);
    expect(balance(G.gl, 1000)).toBe(FLOAT);
    const stock = PRODUCTS.reduce((s, p) => s + 16 * unitCost(p.id, 'std'), 0);
    expect(balance(G.gl, 1200)).toBe(stock);
    expect(stockValue(G.gl)).toBe(stock);
  });

  test('a cash sale posts revenue, sales tax and cost of goods', () => {
    const before = balance(G.gl, 1000);
    postSale({ lane: 1, items: ['cola', 'cola'], sub: 2 * P.cola.price, disc: 0, total: 2 * P.cola.price * 1.08, pay: 'cash' });
    expect(balance(G.gl, 1000) - before).toBe(Math.round(2 * P.cola.price * 1.08 * 100));
    expect(balance(G.gl, 4000)).toBe(Math.round(2 * P.cola.price * 100));
    expect(balance(G.gl, 5000)).toBe(2 * unitCost('cola', 'std'));
    expect(balanced()).toBe(true);
  });
});

describe('cash-up', () => {
  beforeEach(() => {
    store();
    // three cash sales went through the drawer
    for (let i = 0; i < 3; i++) {
      const total = Math.round(P.bread.price * 1.08 * 100) / 100;
      postSale({ lane: 1, items: ['bread'], sub: P.bread.price, disc: 0, total, pay: 'cash' });
      g.drawer.cash = Math.round((g.drawer.cash + total) * 100) / 100;
    }
  });

  test('the drawer piles add up to the cash in it', () => {
    const piles = drawerContents();
    const sum = Object.entries(piles).reduce((s, [d, n]) => s + Math.round(Number(d) * 100) * n, 0);
    expect(sum).toBe(Math.round(g.drawer.cash * 100));
  });

  test('a right count balances: the float stays, the rest goes to the safe', () => {
    const actual = Math.round(g.drawer.cash * 100);
    const cu = postCashUp(actual);
    expect(cu.overShort).toBe(0);
    expect(cu.deposit).toBe(actual - FLOAT);
    expect(balance(G.gl, 1000)).toBe(FLOAT);
    expect(balance(G.gl, 6400)).toBe(0);
    expect(g.drawer.cash).toBeCloseTo(150, 2);
    expect(balanced()).toBe(true);
    expect(accountingScore().lines.find(l => l.label === 'Cash-up')?.value).toBe('counted right');
  });

  test('a miscount is booked as cash short and costs score', () => {
    const actual = Math.round(g.drawer.cash * 100);
    const cu = postCashUp(actual - 500);
    expect(cu.overShort).toBe(500);
    expect(balance(G.gl, 6400)).toBe(500);
    expect(balanced()).toBe(true);
    expect(accountingScore().lines.find(l => l.label === 'Cash-up')?.ok).toBe(false);
  });
});

describe('bank reconciliation', () => {
  beforeEach(store);

  const line = (kind: StmtLine['kind'], amount: number, correct: StmtLine['correct']): StmtLine => {
    const l: StmtLine = { id: `BL-${G.bank.lines.length + 1}`, t: G.t, desc: kind, amount, kind, correct };
    G.bank.lines.push(l);
    return l;
  };

  test('matching yesterday’s deposit moves it from cash in transit to the bank', () => {
    const transit = balance(G.gl, 1030), bank = balance(G.gl, 1010);
    const r = reconcile(line('deposit', transit, 'match'), 'match');
    expect(r.ok).toBe(true);
    expect(balance(G.gl, 1030)).toBe(0);
    expect(balance(G.gl, 1010)).toBe(bank + transit);
    expect(balanced()).toBe(true);
  });

  test('a bank charge is posted, an unknown debit goes to suspense', () => {
    expect(reconcile(line('fee', -1250, 'post'), 'post').ok).toBe(true);
    expect(balance(G.gl, 6500)).toBe(1250);
    expect(reconcile(line('unknown', -4000, 'flag'), 'flag').ok).toBe(true);
    expect(balance(G.gl, 2900)).toBe(-4000);
    expect(balanced()).toBe(true);
  });

  test('the wrong action posts nothing and is marked wrong', () => {
    const before = G.gl.entries.length;
    const l = line('fee', -1250, 'post');
    expect(reconcile(l, 'match').ok).toBe(false);
    expect(l.ok).toBe(false);
    expect(G.gl.entries.length).toBe(before);
  });
});

describe('three-way match', () => {
  beforeEach(store);

  /** Receives 12 yogurt and 16 bread at the PO price, then the supplier bills `billed` of each. */
  function invoice(billedYogurt: number, issue: Invoice['issue'], correct: Invoice['correct']): Invoice {
    const lines = [
      { sku: 'yogurt', qty: billedYogurt, unit: 76, grnQty: 12, poUnit: 76, poQty: 12 },
      { sku: 'bread', qty: 16, unit: 219, grnQty: 16, poUnit: 219, poQty: 16 },
    ];
    const grir = lines.reduce((s, l) => s + l.grnQty * l.poUnit, 0);
    stockIn(G.gl, 'yogurt', 12, 12 * 76); stockIn(G.gl, 'bread', 16, 16 * 219);
    post(G.gl, G.t, 'grn', 'Receipt PO-1', { 1200: grir, 2010: -grir });
    const total = lines.reduce((s, l) => s + l.qty * l.unit, 0);
    const inv = { id: 'AP-9001', ref: 'PD-1', sup: 'std', po: 'PO-1', lines, freight: 0, total, payable: total, arrived: G.t, ageDays: 0, dueIn: 30, discIn: 10, status: 'inbox', issue, correct } as Invoice;
    G.ap.invoices.push(inv);
    return inv;
  }

  test('an invoice that agrees is approved and clears GR/IR', () => {
    const grirBefore = balance(G.gl, 2010);
    const inv = invoice(12, null, 'approve');
    expect(decide(inv, 'approve').ok).toBe(true);
    expect(inv.status).toBe('approved');
    expect(balance(G.gl, 2010)).toBe(grirBefore);
    expect(balanced()).toBe(true);
  });

  test('billed for more than arrived: short-pay pays only what was received', () => {
    const inv = invoice(15, 'qtyOver', 'shortpay');
    expect(decide(inv, 'shortpay').ok).toBe(true);
    expect(inv.payable).toBe(12 * 76 + 16 * 219);
    expect(balance(G.gl, 5200)).toBe(0);
    expect(G.fin.apCorrect).toBe(1);
    expect(balanced()).toBe(true);
  });

  test('approving an over-billed invoice is counted wrong and the overcharge lands in price variance', () => {
    const inv = invoice(15, 'qtyOver', 'shortpay');
    expect(decide(inv, 'approve').ok).toBe(false);
    expect(G.fin.apWrong.length).toBe(1);
    expect(balanced()).toBe(true);
  });
});

describe('day close', () => {
  beforeEach(store);

  test('closing zeroes every P&L account into retained earnings and still balances', () => {
    postSale({ lane: 2, items: ['milk', 'apple'], sub: P.milk.price + P.apple.price, disc: 0, total: Math.round((P.milk.price + P.apple.price) * 1.08 * 100) / 100, pay: 'card' });
    g.inv.milk.shelf -= 1; g.inv.apple.shelf -= 1;     // what physically left the store
    const report = closeDay(true, 8, 14);
    expect(report).not.toBeNull();
    for (const a of ACCOUNTS) if (isPnl(a.no)) expect(G.gl.bal[a.no] ?? 0).toBe(0);
    expect(balance(G.gl, 3100)).toBe(report!.pnl.net);
    expect(balance(G.gl, 1200)).toBe(stockValue(G.gl));
    expect(report!.shrinkUnits).toBe(0);
    expect(balanced()).toBe(true);
    expect(Math.abs(profitAndLoss(G.gl).net)).toBe(0);
  });

  test('stock missing from the shelves at the count is shrink', () => {
    g.inv.chips.shelf -= 2;                            // two bags walked out
    const report = closeDay(true, 8, 14)!;
    expect(report.shrinkUnits).toBe(2);
    expect(report.shrink).toBe(2 * unitCost('chips', 'std'));
    expect(balanced()).toBe(true);
  });
});

describe('wallet', () => {
  beforeEach(() => {
    store();
    g.mkt = { px: INSTRUMENTS.map(x => x.start), prevClose: INSTRUMENTS.map(x => x.start), status: 'open', insider: null, seed: 7 };
  });

  test('buying and selling pay the spread and a $1 commission each way', () => {
    const w = wallet()!;
    const cash0 = w.cash;
    expect(trade('BEAN', 'buy', 2).ok).toBe(true);
    expect(w.holdings.BEAN.qty).toBe(2);
    expect(trade('BEAN', 'sell', 2).ok).toBe(true);
    const roundTrip = cash0 - w.cash;
    expect(roundTrip).toBeGreaterThanOrEqual(2 * COMMISSION);
    expect(roundTrip).toBeLessThan(2 * COMMISSION + Math.round(2 * INSTRUMENTS[IDX.BEAN].start * 100 * 0.0025));
  });

  test('a trade charges exactly the quote on screen, in whole cents', () => {
    const w = wallet()!;
    w.cash = 5_000_000;
    for (const p of [42.0437, 18.2251, 74.105, 3.3333]) {
      g.mkt.px[IDX.BEAN] = p;
      const q = quote('BEAN');
      expect(Math.round(q.ask * 100) / 100).toBe(q.ask);
      expect(Math.round(q.bid * 100) / 100).toBe(q.bid);
      for (const n of [1, 7, 333]) {
        const before = w.cash;
        expect(trade('BEAN', 'buy', n).ok).toBe(true);
        expect(before - w.cash).toBe(Math.round(q.ask * n * 100) + COMMISSION);
        const mid = w.cash;
        expect(trade('BEAN', 'sell', n).ok).toBe(true);
        expect(w.cash - mid).toBe(Math.round(q.bid * n * 100) - COMMISSION);
      }
    }
  });

  test('no trading outside market hours, no short selling', () => {
    expect(trade('BEAN', 'sell', 1).ok).toBe(false);
    g.mkt.status = 'closed';
    expect(trade('BEAN', 'buy', 1).ok).toBe(false);
  });

  test('trading on confidential news is reversed and fined', () => {
    g.mkt.insider = { tickers: ['FRSH'], from: 590, until: 700, label: 'FreshFields deal' };
    const w = wallet()!;
    const cash0 = w.cash;
    const r = trade('FRSH', 'buy', 1);
    expect(r.ok).toBe(false);
    expect(w.holdings.FRSH).toBeUndefined();
    expect(w.violations).toBe(1);
    expect(cash0 - w.cash).toBe(Math.min(10000, cash0));
    expect(g.kpi.insider).toBe(1);
  });

  test('pay slip: 15% withholding, and the ESPP buys PLRM 15% below the close', () => {
    expect(paySlip(100)).toMatchObject({ gross: 10000, withholding: 1500, espp: 0, net: 8500 });
    setEspp(true);
    const s = paySlip(100);
    expect(s.esppPrice).toBeCloseTo(INSTRUMENTS[IDX.PLRM].start * 0.85, 6);
    expect(s.espp).toBeLessThanOrEqual(1000);
    expect(s.espp).toBeGreaterThan(1000 - s.esppPrice * 100 * 0.002);
    expect(s.net).toBe(10000 - 1500 - s.espp);
  });
});
