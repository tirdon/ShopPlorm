// What people wear: the look generator's promises (data/looks.js).
import { describe, expect, test } from 'bun:test';
import { shopperLook, lookRng, STAFF_LOOKS, PLAYER_LOOK } from '../src/data/looks.js';
import { seed, rand } from '../src/core/rng.js';

const STAFF_COLOURS = ['#ff4b2b', '#d7f22a'];   // the tomato vest and hi-vis yellow
const AGES = [14, 16, 17, 18, 30, 45, 64, 65, 70, 78];
const looks = AGES.flatMap(age => Array.from({ length: 300 }, (_, i) => ({ age, look: shopperLook(age, i * 7919 + age) })));
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const apart = (a: string, b: string) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
const isHex = (c: unknown) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

describe('shopper looks', () => {
  test('the same shopper always looks the same', () => {
    expect(shopperLook(40, 1234)).toEqual(shopperLook(40, 1234));
    expect(shopperLook(40, 1234)).not.toEqual(shopperLook(40, 1235));
  });

  test('dressing a shopper never draws from the gameplay dice', () => {
    seed(99);
    const plain = [rand(), rand(), rand()];
    seed(99);
    const mixed = [rand(), (shopperLook(30, 5), rand()), (shopperLook(70, 6), rand())];
    expect(mixed).toEqual(plain);
  });

  test('every colour a person is built from is a hex colour', () => {
    for (const { look } of looks) {
      for (const k of ['skin', 'hair', 'shirt', 'jacket', 'pants', 'shoes', 'hatColor', 'bagColor']) expect(isHex((look as Record<string, unknown>)[k])).toBe(true);
    }
  });

  test('shoppers never wear the staff colours', () => {
    for (const { look } of looks) {
      for (const c of [look.shirt, look.jacket, look.pants, look.hatColor, look.bagColor]) expect(STAFF_COLOURS).not.toContain(c.toLowerCase());
    }
  });

  test('hair stands out from the skin, so nobody reads as bald by mistake', () => {
    for (const { look } of looks) expect(apart(look.hair, look.skin)).toBeGreaterThanOrEqual(80);
  });

  test('hats only sit on hair they fit over', () => {
    for (const { look } of looks) if (look.hat) expect(['curly', 'bun']).not.toContain(look.hairStyle);
  });

  test('age shapes the look', () => {
    for (const { age, look } of looks) {
      const teen = age < 18, senior = age >= 65;
      if (teen) {
        expect(look.facial).toBeNull();
        expect(look.bottom).not.toBe('skirt');
        expect(['tee', 'hoodie', 'long']).toContain(look.top);
        expect(look.scale).toBeGreaterThanOrEqual(0.86);
        expect(look.scale).toBeLessThan(0.96);
      }
      if (!senior) expect(look.stoop).toBe(0);
      if (look.hat === 'sunhat') expect(senior).toBe(true);
      expect(look.bottom === 'dress').toBe(look.top === 'dress');
      if (look.hairStyle === 'long') expect(look.facial).toBeNull();
    }
  });

  test('the generator spreads its values over [0, 1)', () => {
    const r = lookRng(7);
    const xs = Array.from({ length: 4000 }, r);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.03);
  });
});

describe('staff and player looks', () => {
  test('every coworker has a name, a job and the colours their outfit needs', () => {
    for (const s of Object.values(STAFF_LOOKS)) {
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.role.length).toBeGreaterThan(0);
      for (const c of [s.skin, s.hair, s.shirt, s.pants, s.shoes]) expect(isHex(c)).toBe(true);
      if (s.top === 'jacket') expect(isHex((s as { jacket?: string }).jacket)).toBe(true);
    }
  });

  test('you and Mia wear the store uniform', () => {
    expect(PLAYER_LOOK.vest).toBe('#ff4b2b');
    expect(STAFF_LOOKS.mia.vest).toBe('#ff4b2b');
    expect(PLAYER_LOOK.badge).toBe(true);
  });
});
