// The CPU engine is the reference implementation of the WGSL kernels; these tests pin down its behaviour.
// tests/gpu-check (in the browser) compares the WebGPU engine against it.
import { describe, expect, test } from 'bun:test';
import { pcg, rng4, u01, normal, poisson } from '../src/gpu/pcg.ts';
import { CpuMarket, CpuEngine, monteCarloCpu, demandCpu, countNoise } from '../src/gpu/cpu.ts';
import { MKT, MAX_INST, DEMAND_BINS } from '../src/gpu/model.ts';

function pcgRef(v: number): number {
  const M = 0xffffffffn;
  const state = (BigInt(v >>> 0) * 747796405n + 2891336453n) & M;
  const word = (((state >> ((state >> 28n) + 4n)) ^ state) * 277803737n) & M;
  return Number((word >> 22n) ^ word);
}

function moments(xs: ArrayLike<number>) {
  let s = 0, s2 = 0;
  for (let i = 0; i < xs.length; i++) { s += xs[i]; s2 += xs[i] * xs[i]; }
  const mean = s / xs.length;
  return { mean, sd: Math.sqrt(s2 / xs.length - mean * mean) };
}

// Normal CDF (Zelen and Severo 26.2.17, error below 1e-7).
function phi(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - p : p;
}

describe('PCG hash', () => {
  test('matches a BigInt reference implementation', () => {
    const inputs = [0, 1, 2, 0x7fffffff, 0x80000000, 0xffffffff, 123456789];
    for (let i = 0; i < 5000; i++) inputs.push(pcgRef(i * 2654435761));
    for (const v of inputs) expect(pcg(v)).toBe(pcgRef(v));
  });

  test('uniforms and normals have the right moments', () => {
    const n = 200_000;
    const u = new Float64Array(n), z = new Float64Array(n);
    for (let i = 0; i < n; i++) { const h = rng4(7, i, 3, 1); u[i] = u01(h); z[i] = normal(h, 0); }
    const mu = moments(u), mz = moments(z);
    expect(mu.mean).toBeCloseTo(0.5, 2);
    expect(mu.sd).toBeCloseTo(Math.sqrt(1 / 12), 2);
    expect(mz.mean).toBeCloseTo(0, 2);
    expect(mz.sd).toBeCloseTo(1, 2);
    expect(Math.max(...u)).toBeLessThan(1);
  });

  test('neighbouring counters are uncorrelated', () => {
    const n = 100_000;
    let c = 0;
    for (let i = 0; i < n; i++) c += normal(rng4(1, i, 0, 0), 0) * normal(rng4(1, i + 1, 0, 0), 0);
    expect(Math.abs(c / n)).toBeLessThan(0.02);
  });

  test('Poisson samples have mean and variance lambda', () => {
    for (const lam of [0.3, 3, 20]) {
      const xs = Array.from({ length: 40_000 }, (_, i) => poisson(lam, rng4(9, i, 0, 0)));
      const m = moments(xs);
      expect(Math.abs(m.mean - lam) / lam).toBeLessThan(0.03);
      expect(Math.abs(m.sd * m.sd - lam) / lam).toBeLessThan(0.06);
    }
  });
});

// A small market: three instruments with fair value at the starting price.
const X0 = [Math.log(100), Math.log(50), Math.log(20)];
function runMarket(opts: { agents?: number; minutes: number; seed?: number; batch?: number; fair?: (i: number, t: number) => number; gap?: (i: number, t: number) => number }) {
  const n = 3, N = opts.agents ?? 2048, seed = opts.seed ?? 42;
  const x0 = X0;
  const fair = opts.fair ?? ((i: number) => x0[i]);
  const m = new CpuMarket(N, seed, { seed, x0, f0: x0, sigma: [0.001, 0.001, 0.001], lambda: [0.009, 0.009, 0.009] });
  const out = new Float32Array(opts.minutes * n * 4);
  const batch = opts.batch ?? 1;
  for (let t0 = 0; t0 < opts.minutes; t0 += batch) {
    const k = Math.min(batch, opts.minutes - t0);
    const input = new Float32Array(k * n * 4);
    for (let s = 0; s < k; s++) for (let i = 0; i < n; i++) input.set([fair(i, t0 + s), 0, opts.gap?.(i, t0 + s) ?? 0, 1], (s * n + i) * 4);
    for (let s = 0; s < k; s++) m.step(t0 + s, input, s * n * 4, out, (t0 + s) * n * 4);
  }
  const px = (t: number, i: number) => out[(t * n + i) * 4];
  return { out, px, x0, n };
}

describe('market model (CPU engine)', () => {
  test('about 15% of agents are noise traders', () => {
    expect(countNoise(1, 65536) / 65536).toBeCloseTo(MKT.NOISE_SHARE, 2);
  });

  test('prices stay near fair value over a trading day', () => {
    const { px, x0 } = runMarket({ minutes: 480 });
    for (let i = 0; i < 3; i++) {
      let worst = 0;
      for (let t = 0; t < 480; t++) worst = Math.max(worst, Math.abs(px(t, i) - x0[i]));
      expect(worst).toBeLessThan(0.05);
    }
  });

  test('news that moves fair value moves the price within the hour', () => {
    const { px, x0 } = runMarket({ minutes: 180, fair: (i, t) => X0[i] + (t >= 30 ? 0.06 : 0) });
    for (let i = 0; i < 3; i++) {
      expect(px(29, i) - x0[i]).toBeLessThan(0.02);
      const avg = (a: number, b: number) => { let s = 0; for (let t = a; t < b; t++) s += px(t, i); return s / (b - a); };
      expect(avg(120, 180) - x0[i]).toBeGreaterThan(0.045);
      expect(avg(120, 180) - x0[i]).toBeLessThan(0.075);
    }
  });

  test('a gap moves the price at once', () => {
    const { px } = runMarket({ minutes: 40, fair: (i, t) => X0[i] + (t >= 20 ? 0.04 : 0), gap: (_i, t) => (t === 20 ? 0.02 : 0) });
    for (let i = 0; i < 3; i++) expect(px(20, i) - px(19, i)).toBeGreaterThan(0.015);
  });

  test('the strategy mix moves but stays bounded', () => {
    const { out, n } = runMarket({ minutes: 480 });
    for (let t = 60; t < 480; t++) for (let i = 0; i < n; i++) {
      const share = out[(t * n + i) * 4 + 2];
      expect(share).toBeGreaterThan(0.1);
      expect(share).toBeLessThan(0.75);
    }
  });

  test('a seed replays exactly, however the minutes are batched', () => {
    const a = runMarket({ minutes: 64, batch: 1 }).out;
    const b = runMarket({ minutes: 64, batch: 16 }).out;
    expect(Array.from(b)).toEqual(Array.from(a));
    const c = runMarket({ minutes: 64, seed: 43 }).out;
    expect(Array.from(c)).not.toEqual(Array.from(a));
  });

  test('the engine interface steps the market', async () => {
    const e = new CpuEngine(1024);
    const x0 = [Math.log(10)];
    await e.initMarket({ seed: 5, x0, f0: x0, sigma: [0.001], lambda: [0.009] });
    const r = await e.stepMarket({ minute0: 0, steps: 4, input: Float32Array.from([x0[0], 0, 0, 1, x0[0], 0, 0, 1, x0[0], 0, 0, 1, x0[0], 0, 0, 1]) });
    expect(r.history.length).toBe(16);
    expect(r.state.length).toBe(8);
    expect(Math.abs(r.history[12] - x0[0])).toBeLessThan(0.01);
  });
});

describe('Monte Carlo (CPU engine)', () => {
  const inst = (rows: number[][]) => Float32Array.from(rows.flat());

  test('a price cap matches the lognormal closed form', () => {
    const sigma = 0.03, days = 4, paths = 40_000;
    const R = monteCarloCpu({ seed: 3, days, sigmaM: 0, inst: inst([[sigma, 0, 0, 0, 0, -1, 0, 0]]) }, paths);
    const s = sigma * Math.sqrt(days), K = 1.02;
    let sum = 0;
    for (let p = 0; p < paths; p++) sum += Math.max(0, Math.exp(R[p * MAX_INST]) - K);
    const d1 = (Math.log(1 / K) + s * s) / s;
    const exact = Math.exp(s * s / 2) * phi(d1) - K * phi(d1 - s);
    expect(Math.abs(sum / paths - exact) / exact).toBeLessThan(0.04);
  });

  test('jumps fatten the tails and drivers carry over', () => {
    const paths = 20_000;
    const R = monteCarloCpu({
      seed: 8, days: 1, sigmaM: 0.01,
      inst: inst([[0.02, 0.2, 0.05, 0.02, 0, -1, 0, 0], [0.01, 0, 0, 0, 1, 0, -0.5, 0]]),
    }, paths);
    const a = Array.from({ length: paths }, (_, p) => R[p * MAX_INST]);
    const b = Array.from({ length: paths }, (_, p) => R[p * MAX_INST + 1]);
    const ma = moments(a), mb = moments(b);
    expect(ma.mean).toBeCloseTo(0.2 * 0.05, 2);
    let cov = 0;
    for (let p = 0; p < paths; p++) cov += (a[p] - ma.mean) * (b[p] - mb.mean);
    expect(cov / paths / (ma.sd * mb.sd)).toBeLessThan(-0.6);
  });
});

describe('demand forecast (CPU engine)', () => {
  test('mean demand matches the rates, and less stock sells out sooner', () => {
    const blocks = Float32Array.from({ length: 16 }, () => 15);
    const rate = 0.05; // units per minute: 12 expected over 240 minutes
    const sku = Float32Array.from([rate, 30, 1, 0, rate, 8, 1, 0, rate, 8, 2, 0]);
    const { hist, sellOut } = demandCpu({ seed: 4, sku, blocks, trafficSd: 0 }, 4000);
    const mean = (j: number) => { let s = 0, c = 0; for (let u = 0; u < DEMAND_BINS; u++) { s += u * hist[j * DEMAND_BINS + u]; c += hist[j * DEMAND_BINS + u]; } return s / c; };
    expect(Math.abs(mean(0) - 12) / 12).toBeLessThan(0.03);
    expect(Math.abs(mean(2) - 24) / 24).toBeLessThan(0.03);
    const never = (j: number) => sellOut[j * 17 + 16] / 4000;
    expect(never(0)).toBeGreaterThan(0.99);
    expect(never(1)).toBeLessThan(never(0));
    expect(never(2)).toBeLessThan(never(1));
  });

  test('traffic uncertainty widens the spread', () => {
    const blocks = Float32Array.from({ length: 16 }, () => 15);
    const sku = Float32Array.from([0.1, 99, 1, 0]);
    const sd = (trafficSd: number) => {
      const { hist } = demandCpu({ seed: 4, sku, blocks, trafficSd }, 4000);
      const xs: number[] = [];
      hist.forEach((c, u) => { for (let k = 0; k < c; k++) xs.push(u); });
      return moments(xs).sd;
    };
    expect(sd(0.3)).toBeGreaterThan(sd(0) * 1.5);
  });
});
