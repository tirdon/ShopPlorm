// Picks the engine (WebGPU compute, or the CPU) and keeps the game running if the GPU goes away mid-shift.
import { CpuEngine } from './cpu.ts';
import { WebGpuEngine, isSoftwareAdapter } from './webgpu.ts';
import type { Engine, MarketBatch, MarketResult, McRequest, McResult, DemandRequest, DemandResult } from './model.ts';

export interface ComputeStatus {
  kind: 'webgpu' | 'cpu';
  label: string;
  agents: number;
  paths: number;
  scenarios: number;
  sharedDevice: boolean;   // the 3D view and the simulations share one GPU device
  note: string;            // why the CPU runs, or what the parity check found
  ms: { market: number; mc: number; demand: number };
  marketSteps: number;
}

const cpu = () => new CpuEngine();

export const compute: { engine: Engine; status: ComputeStatus } = {
  engine: cpu(),
  status: {
    kind: 'cpu', label: 'CPU (TypeScript)', agents: 4096, paths: 1024, scenarios: 512,
    sharedDevice: false, note: 'Starting', ms: { market: 0, mc: 0, demand: 0 }, marketSteps: 0,
  },
};

const listeners = new Set<(engine: Engine) => void | Promise<void>>();
/** Called after the engine changes, so state that lives on the old engine (the market) can be moved over. */
export function onEngineChange(fn: (engine: Engine) => void | Promise<void>) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setEngine(engine: Engine, extra: Partial<ComputeStatus>) {
  const old = compute.engine;
  compute.engine = engine;
  Object.assign(compute.status, {
    kind: engine.kind, label: engine.label, agents: engine.agents, paths: engine.paths, scenarios: engine.scenarios,
    sharedDevice: false, ...extra,
  });
  if (old !== engine) old.destroy();
}

async function adapterLabel(adapter: GPUAdapter | null): Promise<string> {
  const info = adapter?.info;
  const parts = [info?.vendor, info?.architecture].filter(Boolean);
  return parts.length ? `WebGPU (${parts.join(' ')})` : 'WebGPU';
}

/**
 * Starts the compute engine. Shares the renderer's device when the 3D view runs on WebGPU; otherwise asks for a
 * compute-only device, which also works where WebGPU cannot draw to a canvas. Falls back to the CPU if neither
 * works or if the GPU's random numbers do not match the CPU's.
 */
export async function startCompute(rendererDevice: GPUDevice | null, prefer: 'auto' | 'cpu' = 'auto', softwareRenderer = false): Promise<ComputeStatus> {
  if (prefer === 'cpu') { setEngine(cpu(), { note: 'Chosen in settings' }); return compute.status; }
  if (typeof navigator === 'undefined' || !navigator.gpu) { setEngine(cpu(), { note: 'This browser has no WebGPU' }); return compute.status; }
  let engine: WebGpuEngine | null = null;
  try {
    let device = rendererDevice, owns = false, label = 'WebGPU (shared with the 3D view)', software = false;
    if (!device) {
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) throw new Error('No GPU adapter');
      software = isSoftwareAdapter(adapter);
      device = await adapter.requestDevice();
      owns = true;
      label = await adapterLabel(adapter);
    } else {
      software = !!softwareRenderer;
    }
    // A software GPU emulates workgroups on the CPU: run the CPU engine's agent count there.
    engine = await WebGpuEngine.create(device, { label: software ? `${label}, software` : label, ownsDevice: owns, agents: software ? 4096 : 65536 });
    const p = await engine.parity(1024);
    if (p.hashMismatch > 0 || p.maxNormalError > 1e-3) {
      throw new Error(`GPU random numbers differ from the CPU's (${p.hashMismatch} of 1024 hashes)`);
    }
    setEngine(engine, { sharedDevice: !owns, note: 'Random-number parity with the CPU: OK' });
    const live = engine;
    engine.device.lost.then(info => {
      if (compute.engine === live) void switchToCpu(`The GPU device was lost (${info.reason || 'unknown'})`);
    });
    for (const fn of listeners) await fn(compute.engine);
  } catch (err) {
    engine?.destroy();
    setEngine(cpu(), { note: `WebGPU compute unavailable: ${(err as Error).message}` });
  }
  return compute.status;
}

export async function switchToCpu(note: string) {
  if (compute.engine.kind === 'cpu') return;
  setEngine(cpu(), { note });
  for (const fn of listeners) await fn(compute.engine);
}

async function guarded<T>(run: (e: Engine) => Promise<T>): Promise<T> {
  const engine = compute.engine;
  try {
    return await run(engine);
  } catch (err) {
    if (engine.kind === 'cpu') throw err;
    await switchToCpu(`GPU job failed: ${(err as Error).message}`);
    return run(compute.engine);
  }
}

export async function marketStep(batch: MarketBatch): Promise<MarketResult> {
  const r = await guarded(e => e.stepMarket(batch));
  compute.status.ms.market = r.ms;
  compute.status.marketSteps += batch.steps;
  return r;
}

export async function monteCarlo(req: McRequest): Promise<McResult> {
  const r = await guarded(e => e.monteCarlo(req));
  compute.status.ms.mc = r.ms;
  return r;
}

export async function demandForecast(req: DemandRequest): Promise<DemandResult> {
  const r = await guarded(e => e.demand(req));
  compute.status.ms.demand = r.ms;
  return r;
}
