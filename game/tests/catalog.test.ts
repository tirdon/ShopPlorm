// Invariants of the static game data that the systems rely on.
import { describe, expect, test } from 'bun:test';
import { PRODUCTS, P, ASSETS, LEVELS, RETURNABLES, PARTS, SLA, PRIORITY } from '../src/data/catalog.js';
import { seed, rand, randi } from '../src/core/rng.js';

describe('catalog', () => {
  test('product ids are unique and indexed', () => {
    expect(new Set(PRODUCTS.map(p => p.id)).size).toBe(PRODUCTS.length);
    for (const p of PRODUCTS) expect(P[p.id]).toBe(p);
  });

  test('every product has a positive price, case size and shelf capacity', () => {
    for (const p of PRODUCTS) {
      expect(p.price).toBeGreaterThan(0);
      expect(p.caseQty).toBeGreaterThan(0);
      expect(p.cap).toBeGreaterThanOrEqual(p.caseQty);
    }
  });

  test('produce PLU codes are unique four-digit codes', () => {
    const plus = PRODUCTS.filter(p => p.plu).map(p => p.plu);
    expect(plus.length).toBeGreaterThan(0);
    expect(new Set(plus).size).toBe(plus.length);
    for (const c of plus) expect(c).toMatch(/^\d{4}$/);
  });

  test('returnable items and asset SKUs exist', () => {
    for (const id of RETURNABLES) expect(P[id]).toBeDefined();
    for (const a of ASSETS) for (const id of a.skus ?? []) expect(P[id]).toBeDefined();
  });

  test('levels rise in XP and wage', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      expect(LEVELS[i].xp).toBeGreaterThan(LEVELS[i - 1].xp);
      expect(LEVELS[i].wage).toBeGreaterThan(LEVELS[i - 1].wage);
    }
  });

  test('every priority has an SLA, and parts have a cost', () => {
    for (const p of Object.values(PRIORITY)) expect(SLA[p as 1 | 2 | 3 | 4]).toBeGreaterThan(0);
    for (const part of Object.values(PARTS) as { cost: number }[]) expect(part.cost).toBeGreaterThan(0);
  });
});

describe('seeded RNG', () => {
  test('the same seed gives the same sequence', () => {
    seed(1234);
    const a = Array.from({ length: 8 }, () => rand());
    seed(1234);
    const b = Array.from({ length: 8 }, () => rand());
    expect(b).toEqual(a);
  });

  test('values stay in range', () => {
    seed(99);
    for (let i = 0; i < 2000; i++) {
      const u = rand();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      const k = randi(3, 7);
      expect(k).toBeGreaterThanOrEqual(3);
      expect(k).toBeLessThanOrEqual(7);
    }
  });
});
