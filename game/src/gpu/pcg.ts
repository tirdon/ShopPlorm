// Counter-based random numbers, computed identically by the WGSL kernels (see kernels.ts) and the CPU engine.
// pcg() is the PCG hash from Jarzynski and Olano, "Hash Functions for GPU Rendering" (JCGT 2020): one 32-bit
// input, one well-mixed 32-bit output. Chaining it over (seed, minute, agent, instrument) gives every agent its
// own stream without storing any generator state, so a GPU thread and a CPU loop draw the same numbers.

export function pcg(v: number): number {
  const state = (Math.imul(v >>> 0, 747796405) + 2891336453) >>> 0;
  const word = Math.imul(((state >>> ((state >>> 28) + 4)) ^ state) >>> 0, 277803737) >>> 0;
  return ((word >>> 22) ^ word) >>> 0;
}

/** Hash of four counters: seed, time step, agent or path, instrument. */
export function rng4(s: number, t: number, a: number, i: number): number {
  let h = pcg(s);
  h = pcg((h + (t >>> 0)) >>> 0);
  h = pcg((h + (a >>> 0)) >>> 0);
  return pcg((h + (i >>> 0)) >>> 0);
}

/** Uniform in [0, 1) from the top 24 bits, exactly representable in f32. */
export const u01 = (h: number): number => (h >>> 8) / 16777216;

/** Uniform number `stream` of the counter hash h. */
export const uni = (h: number, stream: number): number => u01(pcg((h + stream) >>> 0));

/** Standard normal number `stream` of the counter hash h (Box-Muller on two derived uniforms). */
export function normal(h: number, stream: number): number {
  const h1 = pcg((h + 2 * stream) >>> 0);
  const h2 = pcg((h + 2 * stream + 1) >>> 0);
  const u1 = ((h1 >>> 8) + 1) / 16777216; // (0, 1], so log() stays finite
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * (u01(h2) - 0.5)); // angle in [-pi, pi)
}

/** Poisson sample by Knuth's product method, driven by the hash h (same loop as the WGSL kernel). */
export function poisson(lam: number, h: number): number {
  if (lam <= 0) return 0;
  if (lam > 12) return Math.max(0, Math.round(lam + Math.sqrt(lam) * normal(h, 0)));
  const limit = Math.exp(-lam);
  let p = 1;
  for (let k = 0; k < 64; k++) {
    p *= u01(pcg((h + 101 + k) >>> 0));
    if (p <= limit) return k;
  }
  return 64;
}

/** WGSL versions of the functions above. Kept here so both sides of the contract sit side by side. */
export const PCG_WGSL = /* wgsl */ `
fn pcg(v: u32) -> u32 {
  let state = v * 747796405u + 2891336453u;
  let word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
  return (word >> 22u) ^ word;
}
fn rng4(s: u32, t: u32, a: u32, i: u32) -> u32 {
  var h = pcg(s);
  h = pcg(h + t);
  h = pcg(h + a);
  return pcg(h + i);
}
fn u01(h: u32) -> f32 { return f32(h >> 8u) * (1.0 / 16777216.0); }
fn uni(h: u32, stream: u32) -> f32 { return u01(pcg(h + stream)); }
fn gauss(h: u32, stream: u32) -> f32 {
  let h1 = pcg(h + 2u * stream);
  let h2 = pcg(h + 2u * stream + 1u);
  let u1 = (f32(h1 >> 8u) + 1.0) * (1.0 / 16777216.0);
  return sqrt(-2.0 * log(u1)) * cos(6.283185307179586 * (u01(h2) - 0.5));
}
fn poisson(lam: f32, h: u32) -> u32 {
  if (lam <= 0.0) { return 0u; }
  if (lam > 12.0) { return u32(max(0.0, round(lam + sqrt(lam) * gauss(h, 0u)))); }
  let limit = exp(-lam);
  var p = 1.0;
  for (var k = 0u; k < 64u; k++) {
    p = p * u01(pcg(h + 101u + k));
    if (p <= limit) { return k; }
  }
  return 64u;
}
`;
