// The CPU engine: the WGSL kernels of kernels.ts, line for line, in TypeScript. It runs when WebGPU is missing
// and in the unit tests; with fewer agents, paths and scenarios it costs a few milliseconds per call.
import { rng4, uni, normal, poisson } from './pcg.ts';
import {
  MKT, KIND, STREAM, MAX_INST, DEMAND_BINS,
  type Engine, type MarketInit, type MarketBatch, type MarketResult, type McRequest, type McResult,
  type DemandRequest, type DemandResult,
} from './model.ts';

const SIG_B_INNOV = MKT.SIG_B * Math.sqrt(1 - MKT.RHO * MKT.RHO);
const SENT_IDIO = Math.sqrt(1 - MKT.SENT * MKT.SENT);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Agent kind as placed at the start of a market (noise traders are fixed; the rest may switch later). */
export function initialKind(seed: number, a: number, i: number): number {
  if (uni(rng4(seed, STREAM.INIT_T, a, STREAM.NOISE_I), 0) < MKT.NOISE_SHARE) return KIND.NOISE;
  return uni(rng4(seed, STREAM.INIT_T, a, i), 0) < MKT.W_F ? KIND.FUND : KIND.CHART;
}

export function countNoise(seed: number, agents: number): number {
  let n = 0;
  for (let a = 0; a < agents; a++) if (uni(rng4(seed, STREAM.INIT_T, a, STREAM.NOISE_I), 0) < MKT.NOISE_SHARE) n++;
  return n;
}

const clamp1 = (v: number) => (v < -1 ? -1 : v > 1 ? 1 : v);

/** State of one market on the CPU. Layout matches the GPU buffers. */
export class CpuMarket {
  readonly mkt: Float64Array;       // instruments x 8
  readonly view: Float64Array;      // instruments x agents
  readonly pos: Float64Array;
  readonly kinds: Uint8Array;
  readonly sigma: Float64Array;
  readonly lambda: Float64Array;
  readonly noiseCount: number;

  constructor(readonly agents: number, readonly seed: number, init: MarketInit) {
    const n = init.x0.length;
    this.mkt = new Float64Array(n * 8);
    this.view = new Float64Array(n * agents);
    this.pos = new Float64Array(n * agents);
    this.kinds = new Uint8Array(n * agents);
    this.sigma = Float64Array.from(init.sigma);
    this.lambda = Float64Array.from(init.lambda);
    this.noiseCount = countNoise(seed, agents);
    for (let i = 0; i < n; i++) {
      this.mkt[i * 8] = init.x0[i];
      for (let a = 0; a < agents; a++) {
        const idx = i * agents + a;
        const k = initialKind(seed, a, i);
        const b = MKT.SIG_B * normal(rng4(seed, STREAM.INIT_T, a, i), 1);
        this.kinds[idx] = k;
        this.view[idx] = b;
        this.pos[idx] = k === KIND.FUND ? clamp1(MKT.KF * (init.f0[i] + b - init.x0[i])) : 0;
      }
    }
  }

  get nInst() { return this.sigma.length; }

  /** One minute: every agent updates, then the market maker clears. Writes (x, D, shareC, pull) into out[i*4..]. */
  step(minute: number, input: ArrayLike<number>, inOff: number, out: Float32Array, outOff: number) {
    const N = this.agents, n = this.nInst, seed = this.seed;
    for (let i = 0; i < n; i++) {
      const m = i * 8;
      const x = this.mkt[m], trend = this.mkt[m + 1], pull = this.mkt[m + 4];
      const fair = input[inOff + i * 4], mood = input[inOff + i * 4 + 1];
      const gap = input[inOff + i * 4 + 2], volMult = input[inOff + i * 4 + 3];
      let sF = 0, sC = 0, sN = 0, nC = 0;
      for (let a = 0; a < N; a++) {
        const idx = i * N + a;
        const h = rng4(seed, minute, a, i);
        const b = MKT.RHO * this.view[idx] + SIG_B_INNOV * normal(h, 0);
        let k = this.kinds[idx];
        if (k !== KIND.NOISE) {
          const u = uni(h, 6);
          if (k === KIND.FUND) { if (u < MKT.NU * MKT.W_C * (1 + pull)) k = KIND.CHART; }
          else if (u < MKT.NU * MKT.W_F * (1 - pull)) k = KIND.FUND;
        }
        const want = k === KIND.FUND ? MKT.KF * (fair + b - x)
          : k === KIND.CHART ? MKT.KC * MKT.HORIZON * trend
          : MKT.KN * (MKT.SENT * mood + SENT_IDIO * normal(h, 1));
        const q = this.pos[idx] + MKT.ALPHA * (clamp1(want) - this.pos[idx]);
        this.view[idx] = b; this.pos[idx] = q; this.kinds[idx] = k;
        if (k === KIND.FUND) sF += q;
        else if (k === KIND.CHART) { sC += q; nC++; }
        else sN += q;
      }
      // market maker
      const nFC = Math.max(N - this.noiseCount, 1);
      const nF = Math.max(nFC - nC, 1);
      const d = (sF + sC + sN) / N;
      const z = normal(rng4(seed, minute, STREAM.SHOCK_A, i), 0);
      const r = this.lambda[i] * d + this.sigma[i] * volMult * z + gap;
      const M = this.mkt;
      M[m + 2] = (1 - MKT.ETA) * M[m + 2] + MKT.ETA * MKT.USCALE * (sF / nF) * r;
      M[m + 3] = (1 - MKT.ETA) * M[m + 3] + MKT.ETA * MKT.USCALE * (sC / Math.max(nC, 1)) * r;
      M[m + 1] = (1 - MKT.BM) * trend + MKT.BM * r;
      M[m] = x + r;
      M[m + 4] = Math.tanh(MKT.BETA * (M[m + 3] - M[m + 2]));
      M[m + 5] = d;
      M[m + 6] = nC / nFC;
      out[outOff + i * 4] = M[m];
      out[outOff + i * 4 + 1] = d;
      out[outOff + i * 4 + 2] = M[m + 6];
      out[outOff + i * 4 + 3] = M[m + 4];
    }
  }
}

/** mc_paths on the CPU. */
export function monteCarloCpu(req: McRequest, paths: number): Float32Array {
  const n = req.inst.length / 8;
  const out = new Float32Array(paths * MAX_INST);
  const today = new Float64Array(MAX_INST);
  const I = req.inst;
  for (let p = 0; p < paths; p++) {
    const total = new Float64Array(MAX_INST);
    for (let d = 0; d < req.days; d++) {
      const mf = normal(rng4(req.seed, d, p, STREAM.FACTOR_I), 0);
      for (let i = 0; i < n; i++) {
        const o = i * 8;
        const h = rng4(req.seed, d, p, i);
        let e = I[o] * normal(h, 0);
        if (uni(h, 4) < I[o + 1]) e += I[o + 2] + I[o + 3] * normal(h, 1);
        e += I[o + 4] * req.sigmaM * mf;
        if (I[o + 5] >= 0) e += I[o + 6] * today[I[o + 5]];
        today[i] = e;
        total[i] += e + I[o + 7];
      }
    }
    for (let i = 0; i < MAX_INST; i++) out[p * MAX_INST + i] = total[i];
  }
  return out;
}

/** demand_mc on the CPU. */
export function demandCpu(req: DemandRequest, scenarios: number): { hist: Uint32Array; sellOut: Uint32Array } {
  const nSku = req.sku.length / 4, nB = req.blocks.length;
  const hist = new Uint32Array(nSku * DEMAND_BINS);
  const sellOut = new Uint32Array(nSku * (nB + 1));
  const sd = req.trafficSd;
  for (let s = 0; s < scenarios; s++) {
    const traffic = Math.exp(sd * normal(rng4(req.seed, STREAM.TRAFFIC_T, s, 255), 0) - 0.5 * sd * sd);
    for (let j = 0; j < nSku; j++) {
      const rate = req.sku[j * 4], stock = req.sku[j * 4 + 1], mult = req.sku[j * 4 + 2];
      let cum = 0, gone = nB;
      for (let b = 0; b < nB; b++) {
        cum += poisson(rate * mult * traffic * req.blocks[b], rng4(req.seed, b, s, j));
        if (gone === nB && cum > stock) gone = b;
      }
      hist[j * DEMAND_BINS + Math.min(cum, DEMAND_BINS - 1)]++;
      sellOut[j * (nB + 1) + gone]++;
    }
  }
  return { hist, sellOut };
}

export class CpuEngine implements Engine {
  readonly kind = 'cpu' as const;
  readonly label = 'CPU (TypeScript)';
  private market: CpuMarket | null = null;

  constructor(readonly agents = 4096, readonly paths = 1024, readonly scenarios = 512) {}

  async initMarket(init: MarketInit): Promise<void> {
    this.market = new CpuMarket(this.agents, init.seed >>> 0, init);
  }

  async stepMarket(batch: MarketBatch): Promise<MarketResult> {
    const t0 = now();
    const m = this.market;
    if (!m) throw new Error('initMarket first');
    const n = m.nInst;
    const history = new Float32Array(batch.steps * n * 4);
    for (let s = 0; s < batch.steps; s++) m.step(batch.minute0 + s, batch.input, s * n * 4, history, s * n * 4);
    return { history, state: Float32Array.from(m.mkt), ms: now() - t0 };
  }

  async monteCarlo(req: McRequest): Promise<McResult> {
    const t0 = now();
    const paths = req.paths ?? this.paths;
    return { returns: monteCarloCpu(req, paths), paths, ms: now() - t0 };
  }

  async demand(req: DemandRequest): Promise<DemandResult> {
    const t0 = now();
    const scenarios = req.scenarios ?? this.scenarios;
    const r = demandCpu(req, scenarios);
    return { ...r, scenarios, nBlocks: req.blocks.length, ms: now() - t0 };
  }

  destroy() { this.market = null; }
}
