// The characters, built from simple shapes. Movement is decoration, except `work`: that is only set during a real run.
import * as T from './vendor/three.js?v=495fd3dd37';

const mats = new Map();
export const mat = (color, more = {}) => {
  const k = `${color}${JSON.stringify(more)}`;
  if (!mats.has(k)) mats.set(k, new T.MeshStandardMaterial({ color, roughness: 0.82, ...more }));
  return mats.get(k);
};
export function add(parent, geo, material, x = 0, y = 0, z = 0, more = {}) {
  const m = new T.Mesh(geo, typeof material === 'object' ? material : mat(material));
  m.position.set(x, y, z);
  if (more.r) m.rotation.set(...more.r);
  if (more.s) m.scale.set(...more.s);
  m.castShadow = more.cast !== false; m.receiveShadow = true;
  parent.add(m);
  return m;
}
const ball = (r) => new T.SphereGeometry(r, 24, 18);
const SKIN = 0xf6d3b8, INK = 0x3b2f45;

const LOOKS = {
  luo: { top: 0xf3ead9, hair: 0x3a2b2a, style: 'short', extra: 'badge' },
  nova: { top: 0x8f74d8, hair: 0x4b3568, style: 'long', extra: 'clipboard' },
  claude: { top: 0xd9784f, hair: 0x7a4631, style: 'short', extra: 'sun' },
  codex: { top: 0x3f8f86, hair: 0x2c3440, style: 'short', extra: 'headphones' },
  gemini: { top: 0x4f83dd, hair: 0xb98a4b, style: 'bob', extra: 'glasses' },
};

export function person(id) {
  const k = LOOKS[id], g = new T.Group(), bodyG = new T.Group(), head = new T.Group();
  g.userData.id = id;
  add(bodyG, new T.CapsuleGeometry(0.27, 0.34, 6, 20), k.top, 0, 0.5, 0, { s: [1, 1, 0.85] });
  add(bodyG, new T.CylinderGeometry(0.1, 0.1, 0.12, 14), SKIN, 0, 0.93, 0);
  const arms = [-1, 1].map((s) => {
    const a = new T.Group(); a.position.set(s * 0.28, 0.72, 0.02);
    add(a, new T.CapsuleGeometry(0.075, 0.26, 4, 12), k.top, 0, -0.13, 0.08, { r: [-0.75, 0, 0] });
    add(a, ball(0.08), SKIN, 0, -0.24, 0.24);
    bodyG.add(a); return a;
  });
  head.position.y = 1.28;
  add(head, ball(0.36), SKIN, 0, 0, 0, { s: [1, 0.95, 0.94] });
  add(head, new T.SphereGeometry(0.385, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), k.hair, 0, 0.03, -0.035, { r: [-0.32, 0, 0] });
  add(head, ball(0.15), k.hair, -0.14, 0.24, 0.23, { s: [1.3, 0.6, 0.7], r: [0, 0, 0.35] });
  add(head, ball(0.13), k.hair, 0.15, 0.25, 0.22, { s: [1.2, 0.55, 0.7], r: [0, 0, -0.35] });
  if (k.style === 'long') { add(head, new T.CapsuleGeometry(0.27, 0.4, 6, 18), k.hair, 0, -0.22, -0.17, { s: [1.15, 1, 0.6] }); }
  if (k.style === 'bob') for (const s of [-1, 1]) add(head, ball(0.17), k.hair, s * 0.29, -0.1, -0.03, { s: [0.65, 1.25, 1] });
  const eyes = [-1, 1].map((s) => add(head, ball(0.042), INK, s * 0.125, -0.03, 0.325, { s: [1, 1.3, 0.5], cast: false }));
  for (const s of [-1, 1]) add(head, ball(0.055), 0xf2a99a, s * 0.21, -0.12, 0.275, { s: [1, 0.6, 0.4], cast: false });
  add(head, new T.TorusGeometry(0.04, 0.012, 6, 12, Math.PI), INK, 0, -0.125, 0.33, { r: [0, 0, Math.PI], cast: false });
  if (k.extra === 'badge') add(bodyG, new T.CylinderGeometry(0.06, 0.06, 0.03, 18), mat(0xe6b645, { metalness: 0.4, roughness: 0.4 }), 0.12, 0.66, 0.235, { r: [Math.PI / 2, 0, 0] });
  if (k.extra === 'headphones') { add(head, new T.TorusGeometry(0.385, 0.035, 8, 28, Math.PI), 0xf4f1ea, 0, 0.03, 0); for (const s of [-1, 1]) add(head, new T.CylinderGeometry(0.11, 0.11, 0.08, 18), 0xf4f1ea, s * 0.37, -0.02, 0, { r: [0, 0, Math.PI / 2] }); }
  if (k.extra === 'glasses') for (const s of [-1, 1]) add(head, new T.TorusGeometry(0.085, 0.014, 8, 22), 0x2f4a78, s * 0.125, -0.03, 0.345, { cast: false });
  if (k.extra === 'sun') for (let i = 0; i < 4; i++) add(head, new T.BoxGeometry(0.17, 0.03, 0.03), 0xffc27a, 0.27, 0.22, 0.17, { r: [0, 0.7, i * Math.PI / 4], cast: false });
  if (k.extra === 'clipboard') { const c = new T.Group(); add(c, new T.BoxGeometry(0.24, 0.32, 0.02), 0xb98254); add(c, new T.BoxGeometry(0.19, 0.25, 0.01), 0xfffaf0, 0, -0.01, 0.016); c.position.set(-0.02, -0.17, 0.3); c.rotation.set(-0.5, 0, 0); arms[1].add(c); }
  bodyG.add(head); g.add(bodyG);
  const seed = id.charCodeAt(0) + id.length * 3;
  let blink = 2 + (seed % 5);
  // state: 'work' = a real run is going. 'hand' = tasks marked as started by hand. 'idle' = nothing recorded.
  g.userData.tick = (t, dt, state) => {
    const u = t + seed, busy = state === 'work';
    bodyG.scale.y = 1 + Math.sin(u * (busy ? 3 : 1.6)) * 0.012;
    head.rotation.y = busy ? Math.sin(u * 0.9) * 0.08 : Math.sin(u * 0.45) * 0.42;
    head.rotation.x = busy ? 0.16 : state === 'hand' ? 0.1 + Math.sin(u * 0.5) * 0.05 : Math.sin(u * 0.7) * 0.05;
    arms.forEach((a, i) => { a.rotation.x = busy ? Math.sin(u * 13 + i * 2.4) * 0.16 : Math.sin(u * 0.8 + i) * 0.04; });
    blink -= dt; if (blink < 0) blink = 2.5 + ((u * 7) % 3);
    eyes.forEach((e) => { e.scale.y = blink < 0.13 ? 0.15 : 1.3; });
  };
  return g;
}

// 鱼小安: a little fish that swims through the air. 大馒头: a big steamed bun that hops.
export function mascot(id) {
  const g = new T.Group(), b = new T.Group(); g.userData.id = id; g.add(b);
  if (id === 'yu') {
    add(b, ball(0.24), 0x6fc2d6, 0, 0, 0, { s: [0.72, 0.9, 1.15] });
    add(b, ball(0.17), 0xe9f7f6, 0, -0.07, 0.07, { s: [0.85, 0.8, 1.1] });
    const tail = new T.Group(); tail.position.z = -0.26;
    for (const s of [-1, 1]) add(tail, new T.ConeGeometry(0.11, 0.24, 14), 0xf59f7c, 0, s * 0.08, -0.08, { r: [Math.PI / 2 + s * 0.55, 0, 0], s: [0.45, 1, 1] });
    b.add(tail); add(b, new T.ConeGeometry(0.09, 0.2, 12), 0xf59f7c, 0, 0.23, -0.04, { r: [-0.4, 0, 0], s: [0.4, 1, 1] });
    const fins = [-1, 1].map((s) => add(b, ball(0.09), 0xf59f7c, s * 0.18, -0.05, 0.02, { s: [0.9, 0.3, 0.6] }));
    for (const s of [-1, 1]) { add(b, ball(0.045), INK, s * 0.105, 0.05, 0.215, { cast: false }); add(b, ball(0.015), 0xffffff, s * 0.1, 0.07, 0.253, { cast: false }); }
    g.userData.tick = (t) => { b.position.y = 0.62 + Math.sin(t * 1.7) * 0.07; tail.rotation.y = Math.sin(t * 6) * 0.45; fins.forEach((f, i) => { f.rotation.z = Math.sin(t * 5) * (i ? 0.4 : -0.4); }); };
  } else {
    add(b, ball(0.36), 0xfff6e6, 0, 0.25, 0, { s: [1.12, 0.8, 1.05] });
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(b, ball(0.05), 0xf3e3c8, Math.cos(a) * 0.09, 0.52, Math.sin(a) * 0.09, { s: [1, 0.55, 1], cast: false }); }
    const eyes = [-1, 1].map((s) => add(b, ball(0.038), INK, s * 0.12, 0.29, 0.355, { cast: false }));
    for (const s of [-1, 1]) add(b, ball(0.05), 0xf6b3a4, s * 0.21, 0.21, 0.325, { s: [1, 0.6, 0.4], cast: false });
    for (const s of [-1, 1]) add(b, ball(0.08), 0xf3e3c8, s * 0.17, 0.03, 0.12, { s: [1, 0.6, 1.3] });
    g.userData.tick = (t, dt, walking) => { const h = walking ? Math.abs(Math.sin(t * 5)) : 0; b.position.y = h * 0.13; b.scale.set(1 + (1 - h) * 0.05, 0.94 + h * 0.08 + Math.sin(t * 1.5) * 0.015, 1 + (1 - h) * 0.05); eyes.forEach((e) => { e.scale.y = walking ? 1.2 : 0.35; }); };
  }
  return g;
}
