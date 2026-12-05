// Keyboard, mouse and touch: walking, the camera, clicking things in the store, and shortcuts.
import * as THREE from 'three/webgpu';
import { G, R } from '../core/state.js';
import { emit } from '../core/bus.js';
import { camera, rotate, zoom } from '../world/scene.js';
import { S } from '../world/store.js';
import { setInput, walkTo } from '../world/player.js';
import { walkable } from '../world/nav.js';
import { modalKey, cancelAction } from './dom.js';
import { interact, freeSpot } from './interact.js';
import { closeOS } from './os.js';
import { icon } from './icons.js';

const keys = new Set();
const MOVE = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
const joy = { x: 0, z: 0, id: null };
const ptrs = new Map();
let pinch = null;
let canvas = null;
let hoverT = 0;

const playing = () => G.phase === 'shift' && G.mode !== 'demo';
const typing = t => t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

export function initInput(cv) {
  canvas = cv;
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', e => keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.sign(e.deltaY) * 0.08); }, { passive: false });
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  // mouse clicks should not leave HUD buttons focused (Space would press them again)
  document.addEventListener('click', e => {
    const b = e.target.closest?.('#hud button, #pins button, #toasts button, #touch button, #prompt');
    if (b && e.detail > 0) b.blur();
  });
  initTouch();
}

function onKeyDown(e) {
  const k = e.key.toLowerCase();
  if (R.modalOpen) { if (modalKey(e)) e.preventDefault(); return; }
  if (!playing()) return;
  if (typing(e.target)) { if (k === 'escape') e.target.blur(); return; }
  if (k === 'tab') {
    if (R.osOpen && document.activeElement?.closest?.('#os')) return; // normal focus navigation inside PlormOS
    e.preventDefault();
    emit('os:toggle');
    return;
  }
  if (k === 'escape') { e.preventDefault(); if (R.osOpen) closeOS(); else emit('menu'); return; }
  if (MOVE[k]) { e.preventDefault(); keys.add(k); if (R.osOpen) closeOS(); return; }
  if (R.osOpen) return;
  const onButton = e.target.closest?.('button, a, [role="button"]');
  if ((k === 'e' || k === ' ' || k === 'enter') && !onButton) { e.preventDefault(); if (!e.repeat) interact(); return; }
  if (k === 'p') { emit('speed', G.paused ? G.speed || 1 : 0); return; }
  if (k === 'f') { emit('speed', G.speed === 2 && !G.paused ? 1 : 2); return; }
  if (k === 'q' || k === 'r') { keys.add(k); return; }
  if (k === '=' || k === '+') zoom(-0.1);
  if (k === '-' || k === '_') zoom(0.1);
}

export function updateInput(dt) {
  let x = joy.x, z = joy.z;
  for (const k of keys) { const m = MOVE[k]; if (m) { x += m[0]; z += m[1]; } }
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  const blocked = !playing() || R.modalOpen || R.osOpen || G.paused || G.hr?.onBreak;
  if (blocked) setInput(0, 0);
  else {
    setInput(x, z);
    if ((x || z) && R.action) { cancelAction(); }
  }
  if (keys.has('q')) rotate(-1.8 * dt);
  if (keys.has('r')) rotate(1.8 * dt);
}

// ------------------------------------------------------------------ mouse / touch on the 3D view
function onDown(e) {
  canvas.setPointerCapture?.(e.pointerId);
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, t: performance.now(), moved: 0 });
  if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
}
function onMove(e) {
  const p = ptrs.get(e.pointerId);
  if (!p) { hover(e); return; }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  p.moved += Math.abs(dx) + Math.abs(dy);
  if (ptrs.size === 2 && pinch != null) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoom((pinch - d) / 260);
    pinch = d;
    return;
  }
  if (p.moved > 6 || p.button === 2) rotate(-dx * 0.006, dy * 0.004);
}
function onUp(e) {
  const p = ptrs.get(e.pointerId);
  ptrs.delete(e.pointerId);
  if (ptrs.size < 2) pinch = null;
  if (!p) return;
  if (p.moved <= 6 && p.button === 0 && performance.now() - p.t < 650) click(e.clientX, e.clientY);
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const hitP = new THREE.Vector3();
function pick(cx, cy) {
  const r = canvas.getBoundingClientRect();
  ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  for (const h of ray.intersectObjects(S.pickables, true)) {
    let o = h.object;
    while (o && !o.userData.use) o = o.parent;
    if (o && o.visible) return o.userData.use;
  }
  return null;
}
function click(cx, cy) {
  if (!playing() || G.hr?.onBreak || R.modalOpen) return;
  if (R.osOpen) { closeOS(); return; }
  const use = pick(cx, cy);
  if (use) { emit('goto', use); return; }
  if (ray.ray.intersectPlane(ground, hitP)) {
    let tx = hitP.x, tz = hitP.z;
    if (!walkable(tx, tz)) { const f = freeSpot(tx, tz, 4); if (!f) return; [tx, tz] = f; }
    if (R.action) cancelAction();
    walkTo(tx, tz);
  }
}
function hover(e) {
  if (e.pointerType !== 'mouse') return;
  const now = performance.now();
  if (now - hoverT < 90) return;
  hoverT = now;
  canvas.style.cursor = playing() && !R.modalOpen && pick(e.clientX, e.clientY) ? 'pointer' : '';
}

// ------------------------------------------------------------------ touch controls
function initTouch() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (coarse) document.body.classList.add('touch');
  const el = document.getElementById('touch');
  el.innerHTML = `<div class="joy" id="joy" aria-label="Walk"><div class="joy-knob"></div></div>
    <div class="touch-btns"><button type="button" class="tbtn use" id="t-use">${icon('hand')}<span>Use</span></button>
    <button type="button" class="tbtn os" id="t-os">${icon('grip')}<span>PlormOS</span></button></div>`;
  el.hidden = false;
  const pad = document.getElementById('joy'), knob = pad.firstElementChild;
  const R0 = 46;
  const set = e => {
    const r = pad.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const d = Math.hypot(dx, dy);
    if (d > R0) { dx = (dx / d) * R0; dy = (dy / d) * R0; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    joy.x = dx / R0; joy.z = dy / R0;
    if (Math.hypot(joy.x, joy.z) < 0.18) { joy.x = 0; joy.z = 0; }
  };
  const reset = () => { joy.id = null; joy.x = 0; joy.z = 0; knob.style.transform = ''; };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); joy.id = e.pointerId; pad.setPointerCapture?.(e.pointerId); if (R.osOpen) closeOS(); set(e); });
  pad.addEventListener('pointermove', e => { if (e.pointerId === joy.id) set(e); });
  pad.addEventListener('pointerup', reset);
  pad.addEventListener('pointercancel', reset);
  document.getElementById('t-use').addEventListener('click', () => interact());
  document.getElementById('t-os').addEventListener('click', () => emit('os:toggle'));
}
