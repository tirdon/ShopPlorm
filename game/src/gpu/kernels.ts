// WGSL compute kernels. cpu.ts runs the same algorithms; tests compare the two.
import { PCG_WGSL } from './pcg.ts';
import { MKT, MAX_INST, DEMAND_BINS, STREAM, KIND } from './model.ts';

const f32 = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
const u32 = (v: number) => `${v >>> 0}u`;

const CONSTANTS = `
const FUND: u32 = ${u32(KIND.FUND)};
const CHART: u32 = ${u32(KIND.CHART)};
const NOISE: u32 = ${u32(KIND.NOISE)};
const INIT_T: u32 = ${u32(STREAM.INIT_T)};
const SHOCK_A: u32 = ${u32(STREAM.SHOCK_A)};
const NOISE_I: u32 = ${u32(STREAM.NOISE_I)};
const RHO: f32 = ${f32(MKT.RHO)};
const SIG_B: f32 = ${f32(MKT.SIG_B)};
const SIG_B_INNOV: f32 = ${f32(MKT.SIG_B * Math.sqrt(1 - MKT.RHO * MKT.RHO))};
const KF: f32 = ${f32(MKT.KF)};
const KC: f32 = ${f32(MKT.KC)};
const HORIZON: f32 = ${f32(MKT.HORIZON)};
const KN: f32 = ${f32(MKT.KN)};
const SENT: f32 = ${f32(MKT.SENT)};
const SENT_IDIO: f32 = ${f32(Math.sqrt(1 - MKT.SENT * MKT.SENT))};
const ALPHA: f32 = ${f32(MKT.ALPHA)};
const NU: f32 = ${f32(MKT.NU)};
const W_F: f32 = ${f32(MKT.W_F)};
const W_C: f32 = ${f32(MKT.W_C)};
const NOISE_SHARE: f32 = ${f32(MKT.NOISE_SHARE)};
const ETA: f32 = ${f32(MKT.ETA)};
const BM: f32 = ${f32(MKT.BM)};
const BETA: f32 = ${f32(MKT.BETA)};
const USCALE: f32 = ${f32(MKT.USCALE)};
`;

/** market_step: init, agents (one invocation per agent and instrument) and clear (the market maker). */
export const MARKET_WGSL = /* wgsl */ `
${PCG_WGSL}
${CONSTANTS}
struct Params {
  seed: u32, minute0: u32, step: u32, agents: u32,
  groups: u32, noiseCount: u32, nInst: u32, pad: u32,
}
@group(0) @binding(0) var<uniform> P: Params;
// [i] = (sigma, lambda, 0, 0); [nInst + step * nInst + i] = (logFair, sentiment, gap, volMult)
@group(0) @binding(1) var<storage, read> cfg: array<vec4<f32>>;
// [2i] = (logPrice, trend, profitF, profitC); [2i + 1] = (switchingPull, meanPosition, chartistShare, 0)
@group(0) @binding(2) var<storage, read_write> mkt: array<vec4<f32>>;
// [i * agents + a] = (view of fair value relative to the public one, position)
@group(0) @binding(3) var<storage, read_write> agent: array<vec2<f32>>;
@group(0) @binding(4) var<storage, read_write> kinds: array<u32>;
// [i * groups + g] = (sum of fundamentalist positions, chartist positions, noise positions, chartist count)
@group(0) @binding(5) var<storage, read_write> partials: array<vec4<f32>>;
// [step * nInst + i] = (logPrice, meanPosition, chartistShare, switchingPull)
@group(0) @binding(6) var<storage, read_write> history: array<vec4<f32>>;

var<workgroup> red: array<vec4<f32>, ${MKT.WG}>;

fn stepInput(i: u32) -> vec4<f32> { return cfg[P.nInst + P.step * P.nInst + i]; }

@compute @workgroup_size(${MKT.WG})
fn init(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(workgroup_id) wid: vec3<u32>) {
  let a = gid.x;
  let i = wid.y;
  if (a >= P.agents) { return; }
  let h = rng4(P.seed, INIT_T, a, i);
  var k = NOISE;
  if (uni(rng4(P.seed, INIT_T, a, NOISE_I), 0u) >= NOISE_SHARE) { k = select(CHART, FUND, uni(h, 0u) < W_F); }
  let b = SIG_B * gauss(h, 1u);
  var q = 0.0;
  if (k == FUND) { q = clamp(KF * (stepInput(i).x + b - mkt[2u * i].x), -1.0, 1.0); }
  agent[i * P.agents + a] = vec2<f32>(b, q);
  kinds[i * P.agents + a] = k;
}

@compute @workgroup_size(${MKT.WG})
fn agents(@builtin(global_invocation_id) gid: vec3<u32>, @builtin(local_invocation_index) li: u32,
          @builtin(workgroup_id) wid: vec3<u32>) {
  let a = gid.x;
  let i = wid.y;
  var c = vec4<f32>(0.0);
  if (a < P.agents) {
    let idx = i * P.agents + a;
    let st = mkt[2u * i];
    let pull = mkt[2u * i + 1u].x;
    let inp = stepInput(i);
    let h = rng4(P.seed, P.minute0 + P.step, a, i);
    var s = agent[idx];
    var k = kinds[idx];
    s.x = RHO * s.x + SIG_B_INNOV * gauss(h, 0u);
    if (k != NOISE) {
      let u = uni(h, 6u);
      if (k == FUND) {
        if (u < NU * W_C * (1.0 + pull)) { k = CHART; }
      } else if (u < NU * W_F * (1.0 - pull)) {
        k = FUND;
      }
    }
    var want = 0.0;
    if (k == FUND) {
      want = KF * (inp.x + s.x - st.x);
    } else if (k == CHART) {
      want = KC * HORIZON * st.y;
    } else {
      want = KN * (SENT * inp.y + SENT_IDIO * gauss(h, 1u));
    }
    s.y = s.y + ALPHA * (clamp(want, -1.0, 1.0) - s.y);
    agent[idx] = s;
    kinds[idx] = k;
    if (k == FUND) {
      c = vec4<f32>(s.y, 0.0, 0.0, 0.0);
    } else if (k == CHART) {
      c = vec4<f32>(0.0, s.y, 0.0, 1.0);
    } else {
      c = vec4<f32>(0.0, 0.0, s.y, 0.0);
    }
  }
  red[li] = c;
  workgroupBarrier();
  for (var o = ${MKT.WG / 2}u; o > 0u; o = o >> 1u) {
    if (li < o) { red[li] = red[li] + red[li + o]; }
    workgroupBarrier();
  }
  if (li == 0u) { partials[i * P.groups + wid.x] = red[0]; }
}

@compute @workgroup_size(64)
fn clear(@builtin(local_invocation_index) i: u32) {
  if (i >= P.nInst) { return; }
  var sum = vec4<f32>(0.0);
  for (var g = 0u; g < P.groups; g++) { sum = sum + partials[i * P.groups + g]; }
  let n = f32(P.agents);
  let nFC = max(n - f32(P.noiseCount), 1.0);
  let nC = sum.w;
  let nF = max(nFC - nC, 1.0);
  let d = (sum.x + sum.y + sum.z) / n;
  let ip = cfg[i];
  let inp = stepInput(i);
  var st = mkt[2u * i];
  var ex = mkt[2u * i + 1u];
  let z = gauss(rng4(P.seed, P.minute0 + P.step, SHOCK_A, i), 0u);
  let r = ip.y * d + ip.x * inp.w * z + inp.z;
  st.z = (1.0 - ETA) * st.z + ETA * USCALE * (sum.x / nF) * r;
  st.w = (1.0 - ETA) * st.w + ETA * USCALE * (sum.y / max(nC, 1.0)) * r;
  st.y = (1.0 - BM) * st.y + BM * r;
  st.x = st.x + r;
  ex.x = tanh(BETA * (st.w - st.z));
  ex.y = d;
  ex.z = nC / nFC;
  mkt[2u * i] = st;
  mkt[2u * i + 1u] = ex;
  history[P.step * P.nInst + i] = vec4<f32>(st.x, d, ex.z, ex.x);
}
`;

/** mc_paths: one invocation per scenario path; daily jump-diffusion with a market factor and commodity drivers. */
export const MC_WGSL = /* wgsl */ `
${PCG_WGSL}
struct McParams { seed: u32, paths: u32, days: u32, nInst: u32, sigmaM: f32, p0: f32, p1: f32, p2: f32 }
@group(0) @binding(0) var<uniform> Q: McParams;
// [2i] = (dailySigma, jumpChance, jumpMean, jumpSd); [2i + 1] = (marketBeta, driverIndex or -1, driverLink, dailyDrift)
@group(0) @binding(1) var<storage, read> inst: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> outR: array<f32>;

@compute @workgroup_size(64)
fn paths(@builtin(global_invocation_id) gid: vec3<u32>) {
  let p = gid.x;
  if (p >= Q.paths) { return; }
  var total: array<f32, ${MAX_INST}>;
  var today: array<f32, ${MAX_INST}>;
  for (var d = 0u; d < Q.days; d++) {
    let mf = gauss(rng4(Q.seed, d, p, ${u32(STREAM.FACTOR_I)}), 0u);
    for (var i = 0u; i < Q.nInst; i++) {
      let a = inst[2u * i];
      let b = inst[2u * i + 1u];
      let h = rng4(Q.seed, d, p, i);
      var e = a.x * gauss(h, 0u);
      if (uni(h, 4u) < a.y) { e = e + a.z + a.w * gauss(h, 1u); }
      e = e + b.x * Q.sigmaM * mf;
      if (b.y >= 0.0) { e = e + b.z * today[u32(b.y)]; }
      today[i] = e;
      total[i] = total[i] + e + b.w;
    }
  }
  for (var i = 0u; i < ${MAX_INST}u; i++) { outR[p * ${MAX_INST}u + i] = total[i]; }
}
`;

/** demand_mc: one invocation per scenario; Poisson demand per SKU and 15-minute block, with shared traffic. */
export const DEMAND_WGSL = /* wgsl */ `
${PCG_WGSL}
struct DParams { seed: u32, scenarios: u32, nSku: u32, nBlocks: u32, trafficSd: f32, p0: f32, p1: f32, p2: f32 }
@group(0) @binding(0) var<uniform> D: DParams;
@group(0) @binding(1) var<storage, read> sku: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> blocks: array<f32>;
// [j * ${DEMAND_BINS} + units] demand histogram, then [nSku * ${DEMAND_BINS} + j * (nBlocks + 1) + block] sell-out block
@group(0) @binding(3) var<storage, read_write> hist: array<atomic<u32>>;

@compute @workgroup_size(64)
fn demand(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.x;
  if (s >= D.scenarios) { return; }
  let sd = D.trafficSd;
  let traffic = exp(sd * gauss(rng4(D.seed, ${u32(STREAM.TRAFFIC_T)}, s, 255u), 0u) - 0.5 * sd * sd);
  for (var j = 0u; j < D.nSku; j++) {
    let k = sku[j];
    var cum = 0u;
    var gone = D.nBlocks;
    for (var b = 0u; b < D.nBlocks; b++) {
      cum = cum + poisson(k.x * k.z * traffic * blocks[b], rng4(D.seed, b, s, j));
      if (gone == D.nBlocks && f32(cum) > k.y) { gone = b; }
    }
    atomicAdd(&hist[j * ${DEMAND_BINS}u + min(cum, ${DEMAND_BINS - 1}u)], 1u);
    atomicAdd(&hist[D.nSku * ${DEMAND_BINS}u + j * (D.nBlocks + 1u) + gone], 1u);
  }
}
`;

/** Writes hashes and normals for a parity check against pcg.ts. */
export const PARITY_WGSL = /* wgsl */ `
${PCG_WGSL}
@group(0) @binding(0) var<storage, read_write> outH: array<u32>;
@group(0) @binding(1) var<storage, read_write> outZ: array<f32>;
@compute @workgroup_size(64)
fn parity(@builtin(global_invocation_id) gid: vec3<u32>) {
  let n = arrayLength(&outH);
  if (gid.x >= n) { return; }
  let h = rng4(12345u, gid.x, gid.x * 7919u, 3u);
  outH[gid.x] = h;
  outZ[gid.x] = gauss(h, 0u);
}
`;
