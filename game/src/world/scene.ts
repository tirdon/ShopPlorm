// Renderer, lights, sky and the follow camera.
import * as THREE from 'three/webgpu';
import { clamp, lerp } from '../core/util.ts';
import { deviceAdapterInfo, isSoftwareInfo } from '../gpu/webgpu.ts';

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 260);
export let renderer: THREE.WebGPURenderer | null = null;
export const hemi = new THREE.HemisphereLight(0xffffff, 0xc9bfae, 1.9);
export const sun = new THREE.DirectionalLight(0xfff3df, 2.3);
const fill = new THREE.DirectionalLight(0xdbe8ff, 0.55);

export const cam = {
  yaw: 0, pitch: 0.95, dist: 21, minDist: 9, maxDist: 34,
  target: new THREE.Vector3(0, 0, 0), want: new THREE.Vector3(0, 0, 0), orbit: false,
};

// Which GPU API is drawing, the adapter's vendor and whether it is a software GPU, and the WebGPU device the compute
// engine shares with the renderer.
export const gpu: { backend: 'none' | 'webgpu' | 'webgl2'; device: GPUDevice | null; adapter: string; software: boolean; fallback: string; compute?: string } = {
  backend: 'none', device: null, adapter: '', software: false, fallback: '',
};
/** Fields three.js's renderer backend has at runtime that its typings leave out. It keeps the device, not the adapter. */
interface BackendView { isWebGPUBackend?: boolean; device?: GPUDevice | null }
const backendOf = (r: THREE.WebGPURenderer): BackendView => r.backend as unknown as BackendView;
// three.js requests its WebGPU adapter with these options (WebGPUBackend.init), so a second request picks the same one.
const ADAPTER_OPTIONS: GPURequestAdapterOptions = { powerPreference: 'high-performance', featureLevel: 'compatibility' };
const sky = new THREE.Color('#bfe3f2');
const fog = new THREE.Fog('#bfe3f2', 70, 170);

// Some drivers, and headless software GPUs, offer WebGPU but cannot present it to a canvas: the device is lost on the
// first frame and nothing draws. Try two frames on a tiny on-page canvas first; if that fails, draw with WebGL2.
export async function webgpuPresents(): Promise<boolean> {
  if (!navigator.gpu) return false;
  let device: GPUDevice | null = null, canvas: HTMLCanvasElement | null = null;
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return false;
    device = await adapter.requestDevice();
    let lost = false;
    device.lost.then(() => { lost = true; });
    canvas = document.createElement('canvas');
    canvas.width = canvas.height = 4;
    canvas.style.cssText = 'position:fixed;left:-8px;top:-8px;width:4px;height:4px;pointer-events:none';
    document.body.append(canvas);
    const ctx = canvas.getContext('webgpu');
    if (!ctx) return false;
    ctx.configure({ device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'opaque' });
    device.pushErrorScope('validation');
    for (let i = 0; i < 2; i++) {
      const enc = device.createCommandEncoder();
      enc.beginRenderPass({ colorAttachments: [{ view: ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }] }).end();
      device.queue.submit([enc.finish()]);
      await new Promise<void>(r => requestAnimationFrame(() => r()));
    }
    const err = await device.popErrorScope();
    await Promise.race([device.lost, new Promise(r => setTimeout(r, 150))]);
    return !lost && !err;
  } catch {
    return false;
  } finally {
    canvas?.remove();
    device?.destroy();
  }
}

export type Quality = 'low' | 'medium' | 'high';
export async function initScene(canvas: HTMLCanvasElement, quality: Quality = 'high', forceWebGL = false): Promise<THREE.WebGPURenderer> {
  const r = new THREE.WebGPURenderer({ canvas, antialias: quality !== 'low', powerPreference: ADAPTER_OPTIONS.powerPreference, forceWebGL });
  renderer = r;
  await r.init();
  const be = backendOf(r);
  gpu.backend = be.isWebGPUBackend ? 'webgpu' : 'webgl2';
  gpu.device = be.isWebGPUBackend ? be.device ?? null : null;
  const info = gpu.device ? await deviceAdapterInfo(gpu.device, ADAPTER_OPTIONS) : null;
  gpu.adapter = be.isWebGPUBackend ? (info?.vendor || 'gpu') : 'webgl2';
  gpu.software = isSoftwareInfo(info);
  r.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 1.75));
  r.shadowMap.enabled = quality !== 'low';
  r.shadowMap.type = THREE.PCFShadowMap;
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.05;

  scene.background = sky;
  scene.fog = fog;
  scene.add(hemi);
  sun.position.set(-14, 30, 16);
  sun.castShadow = quality !== 'low';
  const s = sun.shadow;
  s.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
  s.camera.left = -30; s.camera.right = 30; s.camera.top = 26; s.camera.bottom = -26;
  s.camera.near = 1; s.camera.far = 90;
  s.bias = -0.0004; s.normalBias = 0.03;
  scene.add(sun, sun.target);
  fill.position.set(18, 14, -12);
  scene.add(fill);
  resize();
  return r;
}

export function resize(): void {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 52 : 38;
  camera.updateProjectionMatrix();
}

// sky through the day: morning blue → afternoon → golden hour → dusk
const SKY: [hour: number, color: string][] = [[8.5, '#bfe3f2'], [12, '#a9dcf5'], [15.5, '#b8d8ec'], [16.8, '#f6c99a'], [17.6, '#e29a7a'], [18.2, '#5d6e9a']];
const tmpA = new THREE.Color(), tmpB = new THREE.Color();
export function setTimeOfDay(minutes: number, lightLevel = 1): void {
  const h = minutes / 60;
  let i = SKY.findIndex(([t]) => t > h);
  if (i <= 0) i = i === 0 ? 1 : SKY.length - 1;
  const [t0, c0] = SKY[i - 1], [t1, c1] = SKY[i];
  const k = clamp((h - t0) / (t1 - t0), 0, 1);
  tmpA.set(c0); tmpB.set(c1); tmpA.lerp(tmpB, k);
  sky.copy(tmpA);
  fog.color.copy(tmpA);
  // sun sweeps east → west and warms up late in the day
  const a = clamp((h - 8) / 10, 0, 1);
  sun.position.set(lerp(18, -22, a), lerp(30, 17, Math.abs(a - 0.45) * 1.4), 14);
  sun.color.set(h > 16.3 ? '#ffd2a1' : '#fff3df');
  sun.intensity = h > 17.3 ? 1.6 : 2.3;
  hemi.intensity = 1.9 * lightLevel;
  fill.intensity = 0.55 * lightLevel;
}

export function updateCamera(dt: number, follow?: { x: number; z: number } | null): void {
  if (follow) cam.want.set(follow.x, 0, follow.z);
  const k = 1 - Math.pow(0.0015, dt);
  cam.target.lerp(cam.want, cam.orbit ? 1 : k);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  camera.position.set(
    cam.target.x + Math.sin(cam.yaw) * cam.dist * cp,
    cam.target.y + cam.dist * sp,
    cam.target.z + Math.cos(cam.yaw) * cam.dist * cp,
  );
  camera.lookAt(cam.target.x, cam.target.y + 0.8, cam.target.z);
}

export function zoom(delta: number): void { cam.dist = clamp(cam.dist * (1 + delta), cam.minDist, cam.maxDist); }
export function rotate(dYaw: number, dPitch = 0): void {
  cam.yaw += dYaw;
  cam.pitch = clamp(cam.pitch + dPitch, 0.55, 1.35);
}

export function render(): void { if (renderer) renderer.render(scene, camera); }
