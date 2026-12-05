// The WebGPU engine: runs kernels.ts on the GPU. One market minute is two dispatches (agents, then the market
// maker), so a batch of k minutes is 2k dispatches in one command buffer and a single small readback.
import { MARKET_WGSL, MC_WGSL, DEMAND_WGSL, PARITY_WGSL } from './kernels.ts';
import { countNoise } from './cpu.ts';
import { rng4, normal } from './pcg.ts';
import {
  MKT, MAX_INST, MAX_STEPS, MAX_SKU, MAX_BLOCKS, DEMAND_BINS,
  type Engine, type MarketInit, type MarketBatch, type MarketResult, type McRequest, type McResult,
  type DemandRequest, type DemandResult,
} from './model.ts';

const SLOT = 256; // bytes between per-minute uniform blocks (minUniformBufferOffsetAlignment)
const PARAMS_BYTES = 32;

async function compile(device: GPUDevice, code: string, label: string): Promise<GPUShaderModule> {
  const module = device.createShaderModule({ code, label });
  const info = await module.getCompilationInfo();
  const errors = info.messages.filter(m => m.type === 'error');
  if (errors.length) throw new Error(`${label}: ${errors.map(e => `${e.lineNum}:${e.linePos} ${e.message}`).join('; ')}`);
  return module;
}

/** Software adapters (SwiftShader, WARP, llvmpipe) emulate the GPU on the CPU, where workgroup barriers are slow. */
export function isSoftwareInfo(info: GPUAdapterInfo | null | undefined): boolean {
  if (!info) return false;
  return !!info.isFallbackAdapter || /swiftshader|warp|llvmpipe|lavapipe/i.test(`${info.architecture} ${info.description} ${info.device}`);
}
export function isSoftwareAdapter(adapter: GPUAdapter | null): boolean {
  if (!adapter) return false;
  const legacy = (adapter as GPUAdapter & { isFallbackAdapter?: boolean }).isFallbackAdapter;   // before GPUAdapterInfo had it
  return !!legacy || isSoftwareInfo(adapter.info);
}

/**
 * The adapter a device runs on. Browsers without GPUDevice.adapterInfo get the answer from a new adapter request with
 * the options the device's adapter was requested with, which picks the same adapter.
 */
export async function deviceAdapterInfo(device: GPUDevice, options?: GPURequestAdapterOptions): Promise<GPUAdapterInfo | null> {
  const own = (device as GPUDevice & { adapterInfo?: GPUAdapterInfo }).adapterInfo;
  if (own) return own;
  try {
    return (await navigator.gpu.requestAdapter(options))?.info ?? null;
  } catch {
    return null;
  }
}

/** Runs fn as one job at a time, so jobs that share a staging buffer never overlap. */
class Queue {
  private tail: Promise<unknown> = Promise.resolve();
  run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => undefined);
    return next;
  }
}

interface MarketGpu {
  nInst: number; groups: number; seed: number; noiseCount: number;
  params: GPUBuffer; cfg: GPUBuffer; mkt: GPUBuffer; agent: GPUBuffer; kinds: GPUBuffer;
  partials: GPUBuffer; history: GPUBuffer; read: GPUBuffer;
  bind: GPUBindGroup;
}

export class WebGpuEngine implements Engine {
  readonly kind = 'webgpu' as const;
  lost = false;
  private marketQ = new Queue();
  private mcQ = new Queue();
  private demandQ = new Queue();
  private market: MarketGpu | null = null;
  private pipes!: { init: GPUComputePipeline; agents: GPUComputePipeline; clear: GPUComputePipeline; layout: GPUBindGroupLayout; mc: GPUComputePipeline; demand: GPUComputePipeline };
  private owned: GPUBuffer[] = [];

  private constructor(
    readonly device: GPUDevice,
    readonly label: string,
    readonly agents: number,
    readonly paths: number,
    readonly scenarios: number,
    private readonly ownsDevice: boolean,
  ) {
    device.lost.then(() => { this.lost = true; });
  }

  static async create(device: GPUDevice, opts: { label: string; ownsDevice: boolean; agents?: number; paths?: number; scenarios?: number }) {
    const e = new WebGpuEngine(device, opts.label, opts.agents ?? 65536, opts.paths ?? 16384, opts.scenarios ?? 8192, opts.ownsDevice);
    await e.build();
    return e;
  }

  private buffer(size: number, usage: number, label: string): GPUBuffer {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage, label });
    this.owned.push(b);
    return b;
  }

  private async build() {
    const d = this.device;
    d.pushErrorScope('validation');
    let pipes: typeof this.pipes;
    try {
      pipes = await this.buildPipelines();
    } finally {
      const err = await d.popErrorScope();
      if (err) throw new Error(err.message);
    }
    this.pipes = pipes;
  }

  private async buildPipelines() {
    const d = this.device;
    const [market, mc, demand] = await Promise.all([
      compile(d, MARKET_WGSL, 'market_step'), compile(d, MC_WGSL, 'mc_paths'), compile(d, DEMAND_WGSL, 'demand_mc'),
    ]);
    const S = GPUShaderStage.COMPUTE;
    const layout = d.createBindGroupLayout({
      label: 'market',
      entries: [
        { binding: 0, visibility: S, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: PARAMS_BYTES } },
        { binding: 1, visibility: S, buffer: { type: 'read-only-storage' } },
        ...[2, 3, 4, 5, 6].map(binding => ({ binding, visibility: S, buffer: { type: 'storage' as const } })),
      ],
    });
    const pl = d.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipe = (module: GPUShaderModule, entryPoint: string, layoutOrAuto: GPUPipelineLayout | 'auto') =>
      d.createComputePipelineAsync({ layout: layoutOrAuto, compute: { module, entryPoint }, label: entryPoint });
    const [init, agents, clear, mcPipe, demandPipe] = await Promise.all([
      pipe(market, 'init', pl), pipe(market, 'agents', pl), pipe(market, 'clear', pl),
      pipe(mc, 'paths', 'auto'), pipe(demand, 'demand', 'auto'),
    ]);
    return { init, agents, clear, layout, mc: mcPipe, demand: demandPipe };
  }

  /** Hashes and normals from the GPU, compared with pcg.ts. Returns the number of mismatches. */
  async parity(n = 1024): Promise<{ hashMismatch: number; maxNormalError: number }> {
    const d = this.device, U = GPUBufferUsage;
    const module = await compile(d, PARITY_WGSL, 'parity');
    const pipe = await d.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'parity' } });
    const h = d.createBuffer({ size: n * 4, usage: U.STORAGE | U.COPY_SRC });
    const z = d.createBuffer({ size: n * 4, usage: U.STORAGE | U.COPY_SRC });
    const read = d.createBuffer({ size: n * 8, usage: U.MAP_READ | U.COPY_DST });
    const bind = d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: h } }, { binding: 1, resource: { buffer: z } }] });
    const enc = d.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe); pass.setBindGroup(0, bind); pass.dispatchWorkgroups(Math.ceil(n / 64));
    pass.end();
    enc.copyBufferToBuffer(h, 0, read, 0, n * 4);
    enc.copyBufferToBuffer(z, 0, read, n * 4, n * 4);
    d.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const data = read.getMappedRange();
    const gh = new Uint32Array(data, 0, n), gz = new Float32Array(data, n * 4, n);
    let hashMismatch = 0, maxNormalError = 0;
    for (let i = 0; i < n; i++) {
      const want = rng4(12345, i, Math.imul(i, 7919) >>> 0, 3);
      if (gh[i] !== want) hashMismatch++;
      maxNormalError = Math.max(maxNormalError, Math.abs(gz[i] - normal(want, 0)));
    }
    read.unmap();
    h.destroy(); z.destroy(); read.destroy();
    return { hashMismatch, maxNormalError };
  }

  // ------------------------------------------------------------------ market_step
  async initMarket(init: MarketInit): Promise<void> {
    return this.marketQ.run(async () => {
      const d = this.device, U = GPUBufferUsage, n = init.x0.length;
      if (n > MAX_INST) throw new Error(`at most ${MAX_INST} instruments`);
      const groups = Math.ceil(this.agents / MKT.WG);
      if (!this.market) {
        const params = this.buffer(SLOT * MAX_STEPS, U.UNIFORM | U.COPY_DST, 'market params');
        const cfg = this.buffer((MAX_INST + MAX_STEPS * MAX_INST) * 16, U.STORAGE | U.COPY_DST, 'market cfg');
        const mkt = this.buffer(MAX_INST * 32, U.STORAGE | U.COPY_DST | U.COPY_SRC, 'market state');
        const agent = this.buffer(MAX_INST * this.agents * 8, U.STORAGE, 'agents');
        const kinds = this.buffer(MAX_INST * this.agents * 4, U.STORAGE, 'agent kinds');
        const partials = this.buffer(MAX_INST * groups * 16, U.STORAGE, 'partials');
        const history = this.buffer(MAX_STEPS * MAX_INST * 16, U.STORAGE | U.COPY_SRC, 'history');
        const read = this.buffer(MAX_STEPS * MAX_INST * 16 + MAX_INST * 32, U.MAP_READ | U.COPY_DST, 'market readback');
        const bind = d.createBindGroup({
          layout: this.pipes.layout,
          entries: [
            { binding: 0, resource: { buffer: params, size: PARAMS_BYTES } },
            ...[cfg, mkt, agent, kinds, partials, history].map((buffer, k) => ({ binding: k + 1, resource: { buffer } })),
          ],
        });
        this.market = { nInst: n, groups, seed: 0, noiseCount: 0, params, cfg, mkt, agent, kinds, partials, history, read, bind };
      }
      const m = this.market;
      m.nInst = n; m.seed = init.seed >>> 0; m.noiseCount = countNoise(m.seed, this.agents);
      const cfg = new Float32Array((n + n) * 4);
      for (let i = 0; i < n; i++) {
        cfg.set([init.sigma[i], init.lambda[i], 0, 0], i * 4);
        cfg.set([init.f0[i], 0, 0, 1], (n + i) * 4);
      }
      d.queue.writeBuffer(m.cfg, 0, cfg);
      const st = new Float32Array(n * 8);
      for (let i = 0; i < n; i++) st[i * 8] = init.x0[i];
      d.queue.writeBuffer(m.mkt, 0, st);
      d.queue.writeBuffer(m.params, 0, this.paramsFor(0, 0));
      const enc = d.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(this.pipes.init);
      pass.setBindGroup(0, m.bind, [0]);
      pass.dispatchWorkgroups(m.groups, n);
      pass.end();
      d.queue.submit([enc.finish()]);
      await d.queue.onSubmittedWorkDone();
    });
  }

  private paramsFor(minute0: number, step: number): Uint32Array {
    const m = this.market!;
    return Uint32Array.of(m.seed, minute0 >>> 0, step, this.agents, m.groups, m.noiseCount, m.nInst, 0);
  }

  async stepMarket(batch: MarketBatch): Promise<MarketResult> {
    return this.marketQ.run(async () => {
      const t0 = performance.now();
      const m = this.market;
      if (!m) throw new Error('initMarket first');
      const d = this.device, n = m.nInst, k = batch.steps;
      if (k < 1 || k > MAX_STEPS) throw new Error(`1 to ${MAX_STEPS} steps per batch`);
      const params = new Uint32Array((SLOT / 4) * k);
      for (let s = 0; s < k; s++) params.set(this.paramsFor(batch.minute0, s), (SLOT / 4) * s);
      d.queue.writeBuffer(m.params, 0, params);
      d.queue.writeBuffer(m.cfg, n * 16, batch.input, 0, k * n * 4);
      const enc = d.createCommandEncoder();
      const pass = enc.beginComputePass();
      for (let s = 0; s < k; s++) {
        pass.setBindGroup(0, m.bind, [s * SLOT]);
        pass.setPipeline(this.pipes.agents);
        pass.dispatchWorkgroups(m.groups, n);
        pass.setPipeline(this.pipes.clear);
        pass.dispatchWorkgroups(1);
      }
      pass.end();
      const histBytes = MAX_STEPS * MAX_INST * 16;
      enc.copyBufferToBuffer(m.history, 0, m.read, 0, k * n * 16);
      enc.copyBufferToBuffer(m.mkt, 0, m.read, histBytes, n * 32);
      d.queue.submit([enc.finish()]);
      await m.read.mapAsync(GPUMapMode.READ);
      const all = new Float32Array(m.read.getMappedRange());
      const history = all.slice(0, k * n * 4);
      const state = all.slice(histBytes / 4, histBytes / 4 + n * 8);
      m.read.unmap();
      return { history, state, ms: performance.now() - t0 };
    });
  }

  // ------------------------------------------------------------------ mc_paths
  private mcBuf: { params: GPUBuffer; inst: GPUBuffer; out: GPUBuffer; read: GPUBuffer; bind: GPUBindGroup } | null = null;

  async monteCarlo(req: McRequest): Promise<McResult> {
    return this.mcQ.run(async () => {
      const t0 = performance.now();
      const d = this.device, U = GPUBufferUsage;
      const paths = Math.min(req.paths ?? this.paths, this.paths);
      const n = req.inst.length / 8;
      if (!this.mcBuf) {
        const params = this.buffer(32, U.UNIFORM | U.COPY_DST, 'mc params');
        const inst = this.buffer(MAX_INST * 32, U.STORAGE | U.COPY_DST, 'mc instruments');
        const out = this.buffer(this.paths * MAX_INST * 4, U.STORAGE | U.COPY_SRC, 'mc paths');
        const read = this.buffer(this.paths * MAX_INST * 4, U.MAP_READ | U.COPY_DST, 'mc readback');
        const bind = d.createBindGroup({
          layout: this.pipes.mc.getBindGroupLayout(0),
          entries: [{ binding: 0, resource: { buffer: params } }, { binding: 1, resource: { buffer: inst } }, { binding: 2, resource: { buffer: out } }],
        });
        this.mcBuf = { params, inst, out, read, bind };
      }
      const b = this.mcBuf;
      const p = new ArrayBuffer(32);
      new Uint32Array(p, 0, 4).set([req.seed >>> 0, paths, req.days, n]);
      new Float32Array(p, 16, 1)[0] = req.sigmaM;
      d.queue.writeBuffer(b.params, 0, p);
      d.queue.writeBuffer(b.inst, 0, req.inst);
      const enc = d.createCommandEncoder();
      const pass = enc.beginComputePass();
      pass.setPipeline(this.pipes.mc); pass.setBindGroup(0, b.bind); pass.dispatchWorkgroups(Math.ceil(paths / 64));
      pass.end();
      enc.copyBufferToBuffer(b.out, 0, b.read, 0, paths * MAX_INST * 4);
      d.queue.submit([enc.finish()]);
      await b.read.mapAsync(GPUMapMode.READ, 0, paths * MAX_INST * 4);
      const returns = new Float32Array(b.read.getMappedRange(0, paths * MAX_INST * 4)).slice();
      b.read.unmap();
      return { returns, paths, ms: performance.now() - t0 };
    });
  }

  // ------------------------------------------------------------------ demand_mc
  private dmBuf: { params: GPUBuffer; sku: GPUBuffer; blocks: GPUBuffer; hist: GPUBuffer; read: GPUBuffer; bind: GPUBindGroup } | null = null;

  async demand(req: DemandRequest): Promise<DemandResult> {
    return this.demandQ.run(async () => {
      const t0 = performance.now();
      const d = this.device, U = GPUBufferUsage;
      const scenarios = Math.min(req.scenarios ?? this.scenarios, this.scenarios);
      const nSku = req.sku.length / 4, nB = req.blocks.length;
      if (nSku > MAX_SKU || nB > MAX_BLOCKS || nB < 1) throw new Error('demand request out of range');
      const histLen = MAX_SKU * DEMAND_BINS + MAX_SKU * (MAX_BLOCKS + 1);
      if (!this.dmBuf) {
        const params = this.buffer(32, U.UNIFORM | U.COPY_DST, 'demand params');
        const sku = this.buffer(MAX_SKU * 16, U.STORAGE | U.COPY_DST, 'demand skus');
        const blocks = this.buffer(MAX_BLOCKS * 4, U.STORAGE | U.COPY_DST, 'demand blocks');
        const hist = this.buffer(histLen * 4, U.STORAGE | U.COPY_SRC | U.COPY_DST, 'demand histograms');
        const read = this.buffer(histLen * 4, U.MAP_READ | U.COPY_DST, 'demand readback');
        const bind = d.createBindGroup({
          layout: this.pipes.demand.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: params } }, { binding: 1, resource: { buffer: sku } },
            { binding: 2, resource: { buffer: blocks } }, { binding: 3, resource: { buffer: hist } },
          ],
        });
        this.dmBuf = { params, sku, blocks, hist, read, bind };
      }
      const b = this.dmBuf;
      const p = new ArrayBuffer(32);
      new Uint32Array(p, 0, 4).set([req.seed >>> 0, scenarios, nSku, nB]);
      new Float32Array(p, 16, 1)[0] = req.trafficSd;
      d.queue.writeBuffer(b.params, 0, p);
      d.queue.writeBuffer(b.sku, 0, req.sku);
      d.queue.writeBuffer(b.blocks, 0, req.blocks);
      const used = nSku * DEMAND_BINS + nSku * (nB + 1);
      const enc = d.createCommandEncoder();
      enc.clearBuffer(b.hist, 0, Math.ceil(used / 4) * 16);
      const pass = enc.beginComputePass();
      pass.setPipeline(this.pipes.demand); pass.setBindGroup(0, b.bind); pass.dispatchWorkgroups(Math.ceil(scenarios / 64));
      pass.end();
      enc.copyBufferToBuffer(b.hist, 0, b.read, 0, Math.ceil(used / 4) * 16);
      d.queue.submit([enc.finish()]);
      await b.read.mapAsync(GPUMapMode.READ, 0, Math.ceil(used / 4) * 16);
      const all = new Uint32Array(b.read.getMappedRange(0, Math.ceil(used / 4) * 16));
      const hist = all.slice(0, nSku * DEMAND_BINS);
      const sellOut = all.slice(nSku * DEMAND_BINS, used);
      b.read.unmap();
      return { hist, sellOut, scenarios, nBlocks: nB, ms: performance.now() - t0 };
    });
  }

  destroy() {
    for (const b of this.owned) b.destroy();
    this.owned = [];
    this.market = null; this.mcBuf = null; this.dmBuf = null;
    if (this.ownsDevice) this.device.destroy();
  }
}
