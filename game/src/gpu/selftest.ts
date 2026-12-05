// Runs every WGSL kernel on the GPU and the same algorithm on the CPU with identical inputs, and reports how
// closely they agree and how long each took. Used by gpu-check.html (bun run dev, then open /gpu-check).
import { WebGpuEngine, isSoftwareAdapter } from './webgpu.ts';
import { CpuMarket, monteCarloCpu, demandCpu } from './cpu.ts';
import { MAX_INST, DEMAND_BINS, type MarketInit } from './model.ts';

export interface CheckRow { name: string; ok: boolean; detail: string }
export interface CheckReport { adapter: string; rows: CheckRow[]; ok: boolean }

const ms = (t: number) => `${t.toFixed(1)} ms`;

export async function runSelfTest(log: (row: CheckRow) => void = () => {}): Promise<CheckReport> {
  const rows: CheckRow[] = [];
  const add = (row: CheckRow) => { rows.push(row); log(row); };
  if (!navigator.gpu) {
    add({ name: 'WebGPU', ok: false, detail: 'navigator.gpu is missing in this browser' });
    return { adapter: 'none', rows, ok: false };
  }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) {
    add({ name: 'WebGPU', ok: false, detail: 'no adapter' });
    return { adapter: 'none', rows, ok: false };
  }
  const name = [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.description].filter(Boolean).join(' ') || 'unknown adapter';
  const device = await adapter.requestDevice();
  const agents = 65536;
  if (isSoftwareAdapter(adapter)) add({ name: 'Adapter', ok: true, detail: 'Software GPU: the game runs 4,096 agents here; this check still uses 65,536' });
  const gpu = await WebGpuEngine.create(device, { label: name, ownsDevice: true, agents });
  try {
    // 1. random numbers
    const p = await gpu.parity(4096);
    add({ name: 'PCG hashes', ok: p.hashMismatch === 0, detail: `${4096 - p.hashMismatch} of 4096 identical` });
    // WGSL allows cos() an absolute error of 2^-11, so f32 normals may differ from the CPU's in the fourth decimal.
    add({ name: 'Normal draws', ok: p.maxNormalError < 3e-3, detail: `largest difference ${p.maxNormalError.toExponential(2)} (f32 precision)` });

    // 2. market_step: same seed, agents and inputs on both engines
    const n = 13;
    const x0 = Array.from({ length: n }, (_, i) => Math.log(15 + 7 * i));
    const init: MarketInit = { seed: 2026, x0, f0: x0, sigma: Array(n).fill(0.001), lambda: Array(n).fill(0.009) };
    await gpu.initMarket(init);
    const cpu = new CpuMarket(agents, 2026, init);
    const steps = 16, batches = 2;
    let worst = 0, worstShare = 0, gpuMs = 0, cpuMs = 0;
    for (let b = 0; b < batches; b++) {
      const input = new Float32Array(steps * n * 4);
      for (let s = 0; s < steps; s++) for (let i = 0; i < n; i++) {
        const news = b === 1 && s >= 4 && i === 2 ? 0.05 : 0;
        input.set([x0[i] + news, Math.sin((b * steps + s) / 9 + i), s === 4 && b === 1 && i === 2 ? 0.02 : 0, 1], (s * n + i) * 4);
      }
      const r = await gpu.stepMarket({ minute0: b * steps, steps, input });
      gpuMs += r.ms;
      const out = new Float32Array(steps * n * 4);
      const t0 = performance.now();
      for (let s = 0; s < steps; s++) cpu.step(b * steps + s, input, s * n * 4, out, s * n * 4);
      cpuMs += performance.now() - t0;
      for (let k = 0; k < steps * n; k++) {
        worst = Math.max(worst, Math.abs(r.history[k * 4] - out[k * 4]));
        worstShare = Math.max(worstShare, Math.abs(r.history[k * 4 + 2] - out[k * 4 + 2]));
      }
    }
    add({ name: 'Market prices', ok: worst < 2e-3, detail: `${agents.toLocaleString()} agents x ${n} instruments, ${steps * batches} minutes: largest log-price gap ${worst.toExponential(2)}` });
    add({ name: 'Strategy mix', ok: worstShare < 0.01, detail: `largest chartist-share gap ${worstShare.toExponential(2)}` });
    add({ name: 'Market speed', ok: true, detail: `GPU ${ms(gpuMs / batches)} per 16-minute batch; CPU ${ms(cpuMs / batches)} for the same agents` });

    // 3. mc_paths
    const inst = new Float32Array(n * 8);
    for (let i = 0; i < n; i++) inst.set(i < 5 ? [0.02, 0.1, 0.03, 0.02, 0, -1, 0, 0] : [0.015, 0.05, -0.02, 0.03, 1, i % 5, 0.4, 0], i * 8);
    const req = { seed: 99, days: 5, inst, sigmaM: 0.01 };
    const g = await gpu.monteCarlo(req);
    const t1 = performance.now();
    const c = monteCarloCpu(req, g.paths);
    const cMs = performance.now() - t1;
    let mcWorst = 0;
    for (let k = 0; k < g.paths * MAX_INST; k++) mcWorst = Math.max(mcWorst, Math.abs(g.returns[k] - c[k]));
    add({ name: 'Monte Carlo paths', ok: mcWorst < 1e-3, detail: `${g.paths.toLocaleString()} paths x 5 days: largest gap ${mcWorst.toExponential(2)}` });
    add({ name: 'Monte Carlo speed', ok: true, detail: `GPU ${ms(g.ms)}; CPU ${ms(cMs)}` });

    // 4. demand_mc
    const nSku = 32, nB = 24;
    const sku = new Float32Array(nSku * 4);
    for (let j = 0; j < nSku; j++) sku.set([0.01 + 0.004 * j, 4 + (j % 9) * 3, j % 7 === 0 ? 1.4 : 1, 0], j * 4);
    const blocks = Float32Array.from({ length: nB }, (_, b) => 15 * (b > 9 && b < 18 ? 1.45 : 0.9));
    const dreq = { seed: 7, sku, blocks, trafficSd: 0.15 };
    const gd = await gpu.demand(dreq);
    const t2 = performance.now();
    const cd = demandCpu(dreq, gd.scenarios);
    const dMs = performance.now() - t2;
    let worstMean = 0, worstOut = 0;
    for (let j = 0; j < nSku; j++) {
      let mg = 0, mc = 0;
      for (let u = 0; u < DEMAND_BINS; u++) { mg += u * gd.hist[j * DEMAND_BINS + u]; mc += u * cd.hist[j * DEMAND_BINS + u]; }
      worstMean = Math.max(worstMean, Math.abs(mg - mc) / Math.max(mc, 1));
      const ng = gd.sellOut[j * (nB + 1) + nB], nc = cd.sellOut[j * (nB + 1) + nB];
      worstOut = Math.max(worstOut, Math.abs(ng - nc) / gd.scenarios);
    }
    add({ name: 'Demand forecast', ok: worstMean < 0.005 && worstOut < 0.005, detail: `${gd.scenarios.toLocaleString()} scenarios x ${nSku} SKUs: mean demand within ${(worstMean * 100).toFixed(3)}%, sell-out odds within ${(worstOut * 100).toFixed(3)} points` });
    add({ name: 'Demand speed', ok: true, detail: `GPU ${ms(gd.ms)}; CPU ${ms(dMs)}` });
  } catch (err) {
    add({ name: 'Error', ok: false, detail: (err as Error).message });
  } finally {
    gpu.destroy();
  }
  return { adapter: name, rows, ok: rows.every(r => r.ok) };
}
