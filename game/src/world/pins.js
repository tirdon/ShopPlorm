// Screen-space tags pinned to world positions; important ones cling to the screen edge when off-screen.
import * as THREE from 'three/webgpu';
import { camera } from './scene.js';
import { emit } from '../core/bus.js';
import { esc } from '../core/util.js';
import { icon } from '../ui/icons.js';

const els = new Map();
const v = new THREE.Vector3();
let root = null;

export function initPins(el) {
  root = el;
  root.addEventListener('click', e => {
    const b = e.target.closest('.pin');
    if (b) { e.stopPropagation(); emit('goto', b.dataset.go); }
  });
}

export function updatePins(list) {
  if (!root) return;
  const W = root.clientWidth || window.innerWidth, H = root.clientHeight || window.innerHeight;
  const topSafe = W < 720 ? 120 : 96;
  const seen = new Set();
  for (const p of list) {
    seen.add(p.id);
    let el = els.get(p.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      root.appendChild(el);
      els.set(p.id, el);
    }
    const sig = `${p.kind}|${p.icon}|${p.text}`;
    if (el.dataset.sig !== sig) {
      el.dataset.sig = sig;
      el.className = `pin pin-${p.kind}`;
      el.innerHTML = `${icon(p.icon || 'dot')}<span>${esc(p.text)}</span>`;
      el.setAttribute('aria-label', p.text);
    }
    el.dataset.go = p.go || p.id;
    v.set(p.pos[0], p.pos[1], p.pos[2]).project(camera);
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const behind = v.z > 1;
    const m = 40;
    const off = behind || x < m || x > W - m || y < topSafe || y > H - 70;
    if (off) {
      if (!p.edge) { el.style.display = 'none'; continue; }
      if (behind) { x = W - x; y = H - y; }
      const cx = W / 2, cy = H / 2 + 20;
      const dx = x - cx || 0.001, dy = y - cy || 0.001;
      const s = Math.min((W / 2 - m - 50) / Math.abs(dx), (H / 2 - 70) / Math.abs(dy));
      x = cx + dx * Math.min(1, s); y = cy + dy * Math.min(1, s);
      el.classList.add('edge');
    } else el.classList.remove('edge');
    el.style.display = '';
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
  }
  for (const [id, el] of els) if (!seen.has(id)) { el.remove(); els.delete(id); }
}

export function clearPins() { for (const el of els.values()) el.remove(); els.clear(); }
void esc;
