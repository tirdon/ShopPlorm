// The checkout's average wait counts every shopper who queued for a till: until a till served them, until they gave
// up, or so far if they are still in line. A lane that serves nobody must not score like a lane with no queue.
import { beforeEach, describe, expect, test } from 'bun:test';
import { G, R, newShift } from '../src/core/state.ts';
import { seed } from '../src/core/rng.ts';
import { initCRM } from '../src/systems/crm.ts';
import { makeShopper, finishCustomer } from '../src/systems/shopper.ts';
import { avgWait, categoryScores } from '../src/systems/review.ts';
import type { Customer } from '../src/world/customers.ts';

/** A shopper in the store; with queuedAt they joined a checkout line then. */
function shopper(queuedAt: number | null = null): Customer {
  const c = makeShopper(G.day) as Customer;
  c.state = queuedAt == null ? 'shop' : 'queue';
  c.queuedAt = queuedAt;
  R.customers.push(c);
  return c;
}
/** A till starts serving c now and records the wait, as pos.ts does. */
function serve(c: Customer): void {
  c.servedAt = G.t;
  G.kpi.waits.push(G.t - (c.queuedAt ?? G.t));
}
const checkoutScore = () => categoryScores().find(c => c.key === 'pos')?.s;

beforeEach(() => {
  seed(7);
  newShift(3, 'quick');
  initCRM();
  R.customers.length = 0;
  G.t = 600;
});

describe('checkout wait', () => {
  test('a shopper who gives up in line counts the time they waited', () => {
    const c = shopper(540);
    finishCustomer(c, 'lost');
    expect(G.kpi.waits).toEqual([60]);
    expect(avgWait()).toBe(60);
  });

  test('a served shopper is counted once, when service starts', () => {
    const paid = shopper(590), cardDown = shopper(592);
    G.t = 595;
    serve(paid);
    serve(cardDown);
    G.t = 600;
    finishCustomer(paid, 'served');
    finishCustomer(cardDown, 'lost');   // could not pay after the till started serving
    expect(G.kpi.waits).toEqual([5, 3]);
    expect(avgWait()).toBe(4);
  });

  test('shoppers still in line count their wait so far, and only once when they leave', () => {
    const waiting = shopper(580);
    shopper();                          // still shopping: not waiting for a till yet
    expect(avgWait()).toBe(20);
    G.t = 610;
    expect(avgWait()).toBe(30);
    finishCustomer(waiting, 'lost');
    expect(G.kpi.waits).toEqual([30]);
    expect(avgWait()).toBe(30);
  });

  test('a shopper who never queued adds no wait', () => {
    finishCustomer(shopper(), 'lost');  // e.g. the door was jammed, or nobody came to the service desk
    expect(G.kpi.waits).toEqual([]);
    expect(avgWait()).toBe(0);
  });

  test('a lane that serves nobody does not get a perfect checkout score', () => {
    expect(checkoutScore()).toBe(100);  // nobody has queued yet: no wait, no errors
    const line = [540, 550, 560, 570, 580].map(t => shopper(t));
    G.t = 640;
    expect(checkoutScore()).toBe(0);    // 80 minutes on average and counting
    for (const c of line) finishCustomer(c, 'lost');
    expect(avgWait()).toBe(80);
    expect(checkoutScore()).toBe(0);
  });
});
