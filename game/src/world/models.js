// Procedural low-poly building blocks: materials, primitives, canvas textures, products and people.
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

// ------------------------------------------------------------- people
const PERSON_GEO = {
  leg: new THREE.BoxGeometry(0.15, 0.5, 0.17).translate(0, -0.25, 0),
  shoe: new THREE.BoxGeometry(0.16, 0.08, 0.24),
  torso: new THREE.CapsuleGeometry(0.2, 0.3, 4, 10),
  arm: new THREE.CapsuleGeometry(0.058, 0.36, 3, 8).translate(0, -0.2, 0),
  hand: new THREE.SphereGeometry(0.06, 8, 6),
  head: new THREE.SphereGeometry(0.165, 16, 12),
  hair: new THREE.SphereGeometry(0.175, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  eye: new THREE.SphereGeometry(0.022, 6, 4),
  collar: new THREE.BoxGeometry(0.2, 0.06, 0.2),
  badge: new THREE.BoxGeometry(0.09, 0.06, 0.02),
  cap: new THREE.CylinderGeometry(0.18, 0.18, 0.08, 16),
  brim: new THREE.BoxGeometry(0.2, 0.02, 0.14),
};
export function makePerson({ shirt = '#3b6fd9', pants = '#2d3436', skin = '#e0ac69', hair = '#2d1b0e', vest = null, scale = 1, badge = false, cap = null } = {}) {
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const mk = (geo, color, o) => shadowed(new THREE.Mesh(geo, mat(color, o)), true, false);
  const legL = mk(PERSON_GEO.leg, pants); legL.position.set(-0.095, 0.55, 0);
  const legR = mk(PERSON_GEO.leg, pants); legR.position.set(0.095, 0.55, 0);
  const shoeL = mk(PERSON_GEO.shoe, '#22252b'); shoeL.position.set(0, -0.5, 0.03); legL.add(shoeL);
  const shoeR = mk(PERSON_GEO.shoe, '#22252b'); shoeR.position.set(0, -0.5, 0.03); legR.add(shoeR);
  const torso = mk(PERSON_GEO.torso, vest || shirt); torso.position.y = 0.97; torso.scale.set(1, 1, 0.72);
  const armL = mk(PERSON_GEO.arm, shirt); armL.position.set(-0.27, 1.2, 0);
  const armR = mk(PERSON_GEO.arm, shirt); armR.position.set(0.27, 1.2, 0);
  const handL = mk(PERSON_GEO.hand, skin); handL.position.y = -0.45; armL.add(handL);
  const handR = mk(PERSON_GEO.hand, skin); handR.position.y = -0.45; armR.add(handR);
  const head = mk(PERSON_GEO.head, skin); head.position.y = 1.47;
  const hairM = mk(PERSON_GEO.hair, hair); hairM.position.y = 0.02; hairM.rotation.x = -0.25; head.add(hairM);
  const eyeL = mk(PERSON_GEO.eye, '#1a1a1a'); eyeL.position.set(-0.06, 0.02, 0.15); head.add(eyeL);
  const eyeR = mk(PERSON_GEO.eye, '#1a1a1a'); eyeR.position.set(0.06, 0.02, 0.15); head.add(eyeR);
  body.add(legL, legR, torso, armL, armR, head);
  if (vest) {
    const collar = mk(PERSON_GEO.collar, shirt); collar.position.y = 1.29; body.add(collar);
  }
  if (badge) {
    const b = mk(PERSON_GEO.badge, '#ffd60a'); b.position.set(0.1, 1.1, 0.16); body.add(b);
  }
  if (cap) {
    const c = mk(PERSON_GEO.cap, cap); c.position.y = 0.11; head.add(c);
    const br = mk(PERSON_GEO.brim, cap); br.position.set(0, 0.08, 0.14); head.add(br);
  }
  g.scale.setScalar(scale);
  g.userData.rig = { body, legL, legR, armL, armR, head, phase: Math.random() * 6 };
  return g;
}

export function animatePerson(p, moving, dt, speed = 1) {
  const r = p.userData.rig;
  if (!r) return;
  if (moving) {
    r.phase += dt * 7.5 * speed;
    const s = Math.sin(r.phase);
    r.legL.rotation.x = s * 0.55; r.legR.rotation.x = -s * 0.55;
    if (!r.holding) { r.armL.rotation.x = -s * 0.45; r.armR.rotation.x = s * 0.45; }
    r.body.position.y = Math.abs(Math.cos(r.phase)) * 0.035;
  } else {
    r.phase += dt * 1.6;
    r.legL.rotation.x *= 0.8; r.legR.rotation.x *= 0.8;
    if (!r.holding) { r.armL.rotation.x *= 0.8; r.armR.rotation.x *= 0.8; }
    r.body.position.y = Math.sin(r.phase) * 0.008;
  }
  if (r.holding) { r.armL.rotation.x = -1.2; r.armR.rotation.x = -1.2; }
}

// a floating icon sprite for moods / alerts
const spriteCache = new Map();
export function bubbleTexture(glyph, bg, fg = '#ffffff') {
  const key = glyph + bg + fg;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const t = canvasTex(128, 128, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.beginPath(); g.arc(66, 62, 50, 0, Math.PI * 2); g.fill();
    g.fillStyle = bg;
    g.beginPath(); g.arc(64, 58, 50, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(52, 100); g.lineTo(64, 124); g.lineTo(76, 100); g.fill();
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 64px ${FONT}`;
    g.fillText(glyph, 64, 62);
  });
  spriteCache.set(key, t);
  return t;
}
