// Renderer, lights, sky and the follow camera.
import * as THREE from '../three.js';
import { clamp, lerp } from '../core/util.js';

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 260);
export let renderer = null;
export const hemi = new THREE.HemisphereLight(0xffffff, 0xc9bfae, 1.9);
export const sun = new THREE.DirectionalLight(0xfff3df, 2.3);
const fill = new THREE.DirectionalLight(0xdbe8ff, 0.55);

export const cam = {
  yaw: 0, pitch: 0.95, dist: 21, minDist: 9, maxDist: 34,
  target: new THREE.Vector3(0, 0, 0), want: new THREE.Vector3(0, 0, 0), orbit: false,
};

export function initScene(canvas, quality = 'high') {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'low' ? 1 : 1.75));
  renderer.shadowMap.enabled = quality !== 'low';
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  scene.background = new THREE.Color('#bfe3f2');
  scene.fog = new THREE.Fog('#bfe3f2', 70, 170);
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
  return renderer;
}

export function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 52 : 38;
  camera.updateProjectionMatrix();
}

// sky through the day: morning blue → afternoon → golden hour → dusk
const SKY = [[8.5, '#bfe3f2'], [12, '#a9dcf5'], [15.5, '#b8d8ec'], [16.8, '#f6c99a'], [17.6, '#e29a7a'], [18.2, '#5d6e9a']];
const tmpA = new THREE.Color(), tmpB = new THREE.Color();
export function setTimeOfDay(minutes, lightLevel = 1) {
  const h = minutes / 60;
  let i = SKY.findIndex(([t]) => t > h);
  if (i <= 0) i = i === 0 ? 1 : SKY.length - 1;
  const [t0, c0] = SKY[i - 1], [t1, c1] = SKY[i];
  const k = clamp((h - t0) / (t1 - t0), 0, 1);
  tmpA.set(c0); tmpB.set(c1); tmpA.lerp(tmpB, k);
  scene.background.copy(tmpA);
  scene.fog.color.copy(tmpA);
  // sun sweeps east → west and warms up late in the day
  const a = clamp((h - 8) / 10, 0, 1);
  sun.position.set(lerp(18, -22, a), lerp(30, 17, Math.abs(a - 0.45) * 1.4), 14);
  sun.color.set(h > 16.3 ? '#ffd2a1' : '#fff3df');
  sun.intensity = h > 17.3 ? 1.6 : 2.3;
  hemi.intensity = 1.9 * lightLevel;
  fill.intensity = 0.55 * lightLevel;
}

export function updateCamera(dt, follow) {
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

export function zoom(delta) { cam.dist = clamp(cam.dist * (1 + delta), cam.minDist, cam.maxDist); }
export function rotate(dYaw, dPitch = 0) {
  cam.yaw += dYaw;
  cam.pitch = clamp(cam.pitch + dPitch, 0.55, 1.35);
}

export function render() { if (renderer) renderer.render(scene, camera); }
