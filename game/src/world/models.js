// Procedural low-poly building blocks: materials, primitives, canvas textures and products. People are in people.js.
import * as THREE from 'three/webgpu';

const matCache = new Map();
export function mat(color, o = {}) {
  const key = `${color}|${JSON.stringify(o)}`;
  if (matCache.has(key)) return matCache.get(key);
  const m = o.basic
    ? new THREE.MeshBasicMaterial({ color, transparent: !!o.transparent, opacity: o.opacity ?? 1, map: o.map || null, side: o.side ?? THREE.FrontSide })
    : new THREE.MeshStandardMaterial({
      color, roughness: o.rough ?? 0.82, metalness: o.metal ?? 0,
      emissive: o.emissive ?? 0x000000, emissiveIntensity: o.ei ?? 1,
      transparent: !!o.transparent, opacity: o.opacity ?? 1, flatShading: !!o.flat,
      map: o.map || null, side: o.side ?? THREE.FrontSide, depthWrite: o.depthWrite ?? true,
    });
  if (!o.unique) matCache.set(key, m);
  return m;
}
export const uniqueMat = (color, o = {}) => mat(color, { ...o, unique: Math.random() });

function shadowed(mesh, cast = true, receive = true) { mesh.castShadow = cast; mesh.receiveShadow = receive; return mesh; }
export function box(w, h, d, color, o = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), o.material || mat(color, o));
  return shadowed(m, o.cast ?? true, o.receive ?? true);
}
export function cyl(rt, rb, h, color, seg = 16, o = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), o.material || mat(color, o));
  return shadowed(m, o.cast ?? true, o.receive ?? true);
}
export function sph(r, color, o = {}) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, o.ws ?? 16, o.hs ?? 12), o.material || mat(color, o));
  return shadowed(m, o.cast ?? true, o.receive ?? false);
}
export function at(obj, x = 0, y = 0, z = 0, ry = 0) { obj.position.set(x, y, z); obj.rotation.y = ry; return obj; }
export function grp(...children) { const g = new THREE.Group(); children.forEach(c => c && g.add(c)); return g; }

// ------------------------------------------------------------- canvas textures
export function canvasTex(w, h, draw, { repeat, aniso = 4 } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export const FONT = '"Archivo", "Segoe UI", system-ui, sans-serif';
export function signTexture(text, { bg = '#ff4b2b', fg = '#ffffff', w = 512, h = 128, weight = 800, size = 0.56, align = 'center', sub } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg;
    g.textAlign = align; g.textBaseline = 'middle';
    let fs = Math.floor(h * size);
    g.font = `${weight} ${fs}px ${FONT}`;
    while (g.measureText(text).width > w * 0.9 && fs > 10) { fs -= 2; g.font = `${weight} ${fs}px ${FONT}`; }
    g.fillText(text, align === 'center' ? w / 2 : w * 0.06, sub ? h * 0.4 : h / 2);
    if (sub) { g.font = `600 ${Math.floor(h * 0.2)}px ${FONT}`; g.globalAlpha = 0.85; g.fillText(sub, align === 'center' ? w / 2 : w * 0.06, h * 0.78); }
  });
}
export function signPlane(text, width, height, o = {}) {
  const tex = signTexture(text, { w: o.w ?? 512, h: o.h ?? Math.round(512 * height / width), ...o });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ map: tex, side: o.double ? THREE.DoubleSide : THREE.FrontSide, toneMapped: false }));
  return m;
}

export function tileTexture(base, grout, n = 4, { noise = 0.03, size = 256 } = {}) {
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = grout; g.fillRect(0, 0, w, h);
    const s = w / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const c = new THREE.Color(base);
      c.offsetHSL(0, 0, (Math.random() - 0.5) * noise);
      g.fillStyle = `#${c.getHexString()}`;
      g.fillRect(i * s + 1.5, j * s + 1.5, s - 3, s - 3);
    }
  }, { repeat: [1, 1] });
}
export function speckleTexture(base, dots, { size = 256, count = 900, r = 1.2 } = {}) {
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    for (let i = 0; i < count; i++) {
      g.fillStyle = dots[i % dots.length];
      g.globalAlpha = 0.25 + Math.random() * 0.35;
      g.beginPath(); g.arc(Math.random() * w, Math.random() * h, Math.random() * r + 0.4, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }, { repeat: [1, 1] });
}
export function plankTexture(base, line, { size = 256, rows = 6 } = {}) {
  return canvasTex(size, size, (g, w, h) => {
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const c = new THREE.Color(base); c.offsetHSL(0, 0, (Math.random() - 0.5) * 0.06);
      g.fillStyle = `#${c.getHexString()}`; g.fillRect(0, r * rh, w, rh);
      g.fillStyle = line; g.fillRect(0, r * rh, w, 2);
      const off = (r % 2) * w / 2 + Math.random() * 40;
      g.fillRect(off % w, r * rh, 2, rh);
    }
  }, { repeat: [1, 1] });
}
export function stripeTexture(a, b, n = 8) {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    g.fillStyle = b;
    for (let i = 0; i < n; i++) g.fillRect(0, (i * h) / n, w, h / n / 2);
  }, { repeat: [1, 6] });
}

// ------------------------------------------------------------- products
function bottleGeo(r, h) {
  const pts = [[0, 0], [r, 0], [r, h * 0.62], [r * 0.45, h * 0.8], [r * 0.38, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(pts, 10);
  g.translate(0, -h / 2, 0);
  return g;
}
const PGEO = {};
export function productGeo(shape) {
  if (PGEO[shape]) return PGEO[shape];
  let g;
  switch (shape) {
    case 'fruit': g = new THREE.SphereGeometry(0.075, 10, 8); break;
    case 'oval': g = new THREE.SphereGeometry(0.068, 10, 8); g.scale(1, 1.35, 1); break;
    case 'bunch': g = new THREE.TorusGeometry(0.1, 0.03, 6, 10, Math.PI * 0.75); g.rotateZ(Math.PI * 0.12); break;
    case 'bag': g = new THREE.CapsuleGeometry(0.075, 0.12, 2, 8); g.scale(1.25, 1, 0.55); break;
    case 'box': g = new THREE.BoxGeometry(0.18, 0.24, 0.07); break;
    case 'tall': g = new THREE.BoxGeometry(0.2, 0.3, 0.07); break;
    case 'can': g = new THREE.CylinderGeometry(0.036, 0.036, 0.12, 12); break;
    case 'bottle': g = bottleGeo(0.04, 0.27); break;
    case 'wine': g = bottleGeo(0.038, 0.31); break;
    case 'carton': g = new THREE.BoxGeometry(0.09, 0.22, 0.09); break;
    case 'jug': g = new THREE.BoxGeometry(0.17, 0.25, 0.1); break;
    case 'roll': g = new THREE.CylinderGeometry(0.065, 0.065, 0.24, 14); break;
    case 'tub': g = new THREE.CylinderGeometry(0.07, 0.058, 0.095, 14); break;
    case 'flat': g = new THREE.BoxGeometry(0.27, 0.045, 0.27); break;
    case 'loaf': g = new THREE.CapsuleGeometry(0.06, 0.14, 3, 8); g.rotateZ(Math.PI / 2); break;
    case 'small': g = new THREE.BoxGeometry(0.1, 0.15, 0.045); break;
    case 'six': g = new THREE.BoxGeometry(0.21, 0.16, 0.14); break;
    default: g = new THREE.BoxGeometry(0.15, 0.2, 0.08);
  }
  g.computeBoundingBox();
  PGEO[shape] = g;
  return g;
}
export const productHeight = shape => { const b = productGeo(shape).boundingBox; return b.max.y - b.min.y; };
