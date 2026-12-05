// The contract between the market, risk and demand simulations and the two engines that run them
// (WebGPU compute shaders, or plain TypeScript on the CPU). Both engines read these constants.

/** Agent-based market model (see GDD section 9). Positions are in units of an agent's risk budget, so |q| <= 1. */
export const MKT = {
  WG: 256,              // agents per workgroup (one partial sum per workgroup and instrument)
  RHO: 0.995,           // persistence of an agent's private view of fair value, per minute
  SIG_B: 0.03,          // spread of those views around the public fair value (log units)
  KF: 10,               // fundamentalists: position per unit of log mispricing
  KC: 5,                // chartists: position per unit of extrapolated trend
  HORIZON: 30,          // chartists extrapolate the trend this many minutes ahead
  KN: 0.5,              // noise traders: position scale
  SENT: 0.6,            // share of the noise traders' mood that is the shared sentiment
  ALPHA: 0.3,           // share of the gap to its target an agent closes each minute
  NU: 0.02,             // chance per minute that a fundamentalist or chartist reconsiders its strategy
  W_F: 0.65,            // neutral mix of strategies among the agents that can switch
  W_C: 0.35,
  NOISE_SHARE: 0.15,    // noise traders never switch
  ETA: 0.05,            // memory of each strategy's recent profit, per minute
  BM: 0.1,              // trend estimate: exponential average of returns, per minute
  BETA: 2,              // how strongly agents chase the better strategy
  USCALE: 30000,        // brings per-minute profits to order one
} as const;

export const MAX_INST = 16;     // instruments per market (13 used)
export const MAX_STEPS = 16;    // minutes per market batch
export const MAX_SKU = 32;
export const MAX_BLOCKS = 40;   // 15-minute demand blocks to closing
export const DEMAND_BINS = 256; // demand histogram bins per SKU (units 0..255)

/** Reserved counter values, so streams never collide. */
export const STREAM = {
  INIT_T: 0xfffffff0,   // minute counter used while placing agents
  SHOCK_A: 0xffffffff,  // agent id of the market maker's shared shock
  NOISE_I: 255,         // instrument slot of an agent's noise-trader coin
  FACTOR_I: 255,        // instrument slot of the Monte Carlo market factor
  TRAFFIC_T: 0xd0000000, // time counter of a demand scenario's traffic draw
} as const;

export const KIND = { FUND: 0, CHART: 1, NOISE: 2 } as const;

export interface MarketInit {
  seed: number;
  x0: ArrayLike<number>;      // log price per instrument
  f0: ArrayLike<number>;      // log fair value per instrument
  sigma: ArrayLike<number>;   // market maker's shock, per square-root minute
  lambda: ArrayLike<number>;  // price impact of the mean position, per minute
}

/** One batch of consecutive game minutes. `input` holds steps x instruments x (logFair, sentiment, gap, volMult). */
export interface MarketBatch {
  minute0: number;
  steps: number;
  input: Float32Array;
}

/** history: steps x instruments x (logPrice, meanPosition, chartistShare, switchingPull).
 *  state: instruments x 8 = (logPrice, trend, profitF, profitC, switchingPull, meanPosition, chartistShare, 0). */
export interface MarketResult {
  history: Float32Array;
  state: Float32Array;
  ms: number;
}

/** inst: instruments x 8 = (dailySigma, jumpChance, jumpMean, jumpSd, marketBeta, driverIndex or -1, driverLink, dailyDrift).
 *  A driver must come before the instrument it drives. */
export interface McRequest {
  seed: number;
  days: number;
  inst: Float32Array;
  sigmaM: number;
  paths?: number;
}
/** returns: paths x 16, the cumulative log return of each instrument over the horizon. */
export interface McResult {
  returns: Float32Array;
  paths: number;
  ms: number;
}

/** sku: SKUs x 4 = (units per rush-weighted minute, units available, demand multiplier, 0).
 *  blocks: rush-weighted minutes of each block from now to closing. */
export interface DemandRequest {
  seed: number;
  sku: Float32Array;
  blocks: Float32Array;
  trafficSd: number;
  scenarios?: number;
}
/** hist: SKUs x 256 counts of total demand; sellOut: SKUs x (blocks + 1) counts of the block the SKU sold out in
 *  (the last bin counts scenarios where it never did). */
export interface DemandResult {
  hist: Uint32Array;
  sellOut: Uint32Array;
  scenarios: number;
  nBlocks: number;
  ms: number;
}

export interface Engine {
  readonly kind: 'webgpu' | 'cpu';
  readonly label: string;
  readonly agents: number;
  readonly paths: number;
  readonly scenarios: number;
  initMarket(init: MarketInit): Promise<void>;
  stepMarket(batch: MarketBatch): Promise<MarketResult>;
  monteCarlo(req: McRequest): Promise<McResult>;
  demand(req: DemandRequest): Promise<DemandResult>;
  destroy(): void;
}
