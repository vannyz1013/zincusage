// The characters, built from simple shapes. How they move follows their state (see tick), and a state is only set from
// something seen or recorded.
import * as T from './vendor/three.js?v=bd23bdb6fc';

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
// Joins the parts of one thing into as few meshes as possible, because each mesh costs a draw call: plain colours become
// colours per corner on one material. The parts themselves stay, unseen, so a click still finds what was hit.
const joined = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
export function settle(root, skip = []) {
  root.updateWorldMatrix(true, true); const toRoot = new T.Matrix4().copy(root.matrixWorld).invert(), sets = new Map(), plain = new Set([...mats].filter(([k]) => k.endsWith('{}')).map(([, m]) => m));
  (function walk(o) {
    if (skip.includes(o) || !o.visible) return;
    if (o.isMesh && !o.material.transparent && !o.userData.alone) { const m = plain.has(o.material) ? joined : o.material, k = `${m.uuid}${o.castShadow}`; if (!sets.has(k)) sets.set(k, { m, list: [] }); sets.get(k).list.push(o); }
    o.children.forEach(walk);
  })(root);
  for (const { m, list } of sets.values()) {
    if (list.length < 2 && m !== joined) continue;
    const parts = list.map((o) => o.geometry.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(toRoot, o.matrixWorld))), n = parts.reduce((a, g) => a + g.attributes.position.count, 0), all = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), uv: new Float32Array(n * 2) }, color = m === joined ? new Float32Array(n * 3) : null, index = []; let at = 0;
    parts.forEach((g, i) => {
      const c = list[i].material.color, count = g.attributes.position.count;
      for (const k in all) all[k].set(g.attributes[k].array, at * (k === 'uv' ? 2 : 3)); if (color) for (let v = at; v < at + count; v++) c.toArray(color, v * 3);
      if (g.index) for (const v of g.index.array) index.push(v + at); else for (let v = 0; v < count; v++) index.push(v + at); at += count; g.dispose();
    });
    const g = new T.BufferGeometry(); for (const k in all) g.setAttribute(k, new T.BufferAttribute(all[k], k === 'uv' ? 2 : 3)); if (color) g.setAttribute('color', new T.BufferAttribute(color, 3)); g.setIndex(new T.BufferAttribute(new Uint32Array(index), 1));
    const mesh = new T.Mesh(g, m); mesh.castShadow = list[0].castShadow; mesh.receiveShadow = true; mesh.raycast = () => {}; list.forEach((o) => { o.visible = false; }); root.add(mesh);
  }
}
const ball = (r) => new T.SphereGeometry(r, 24, 18);
// A smooth, round-ended strand through some points.
function strand(g, material, r, points) {
  const curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)));
  add(g, new T.TubeGeometry(curve, 14, r, 10), material, 0, 0, 0, { cast: false });
  for (const p of [points[0], points.at(-1)]) add(g, new T.SphereGeometry(r, 12, 8), material, ...p, { cast: false });
}
const SKIN = 0xf6d3b8, INK = 0x3b2f45;

const LOOKS = {
  luo: { top: 0xf3ead9, hair: 0x2b2733, style: 'crop', extra: 'badge', glasses: 0xe0b04a },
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
  if (k.style !== 'crop') add(head, ball(0.15), k.hair, -0.14, 0.24, 0.23, { s: [1.3, 0.6, 0.7], r: [0, 0, 0.35] });
  if (k.style !== 'crop') add(head, ball(0.13), k.hair, 0.15, 0.25, 0.22, { s: [1.2, 0.55, 0.7], r: [0, 0, -0.35] });
  if (k.style === 'long') { add(head, new T.CapsuleGeometry(0.27, 0.4, 6, 18), k.hair, 0, -0.22, -0.17, { s: [1.15, 1, 0.6] }); }
  if (k.style === 'bob') for (const s of [-1, 1]) add(head, ball(0.17), k.hair, s * 0.29, -0.1, -0.03, { s: [0.65, 1.25, 1] });
  // A short bob that ends at the jaw, a long fringe swept to one side, and lashes.
  if (k.style === 'crop') {
    add(head, ball(0.345), k.hair, 0, -0.05, -0.1, { s: [1.13, 1, 0.9] });
    for (const s of [-1, 1]) {
      add(head, ball(0.17), k.hair, s * 0.29, -0.1, 0.02, { s: [0.62, 1.3, 1.25] });
      strand(head, k.hair, 0.009, [[s * 0.165, 0.015, 0.34], [s * 0.2, 0.03, 0.332], [s * 0.232, 0.06, 0.315]]);
    }
    for (const [mid, end] of [[[0, 0.3, 0.26], [0.27, 0.15, 0.26]], [[-0.02, 0.255, 0.3], [0.27, 0.08, 0.285]], [[-0.04, 0.21, 0.325], [0.24, 0.045, 0.32]], [[-0.13, 0.22, 0.29], [0.1, 0.1, 0.35]], [[0.1, 0.2, 0.31], [0.335, -0.08, 0.19]]]) strand(head, k.hair, 0.062, [[-0.17, 0.31, 0.16], mid, end]);
    add(head, ball(0.13), k.hair, 0.29, 0.07, 0.1, { s: [0.7, 1, 1] });
    strand(head, k.hair, 0.055, [[-0.17, 0.31, 0.16], [-0.27, 0.19, 0.2], [-0.33, 0.02, 0.15]]);
  }
  const eyes = [-1, 1].map((s) => add(head, ball(0.042), INK, s * 0.125, -0.03, 0.325, { s: [1, 1.3, 0.5], cast: false }));
  for (const s of [-1, 1]) add(head, ball(0.055), 0xf2a99a, s * 0.21, -0.12, 0.275, { s: [1, 0.6, 0.4], cast: false });
  add(head, new T.TorusGeometry(0.04, 0.012, 6, 12, Math.PI), INK, 0, -0.125, 0.33, { r: [0, 0, Math.PI], cast: false });
  if (k.extra === 'badge') add(bodyG, new T.CylinderGeometry(0.06, 0.06, 0.03, 18), mat(0xe6b645, { metalness: 0.4, roughness: 0.4 }), 0.12, 0.66, 0.235, { r: [Math.PI / 2, 0, 0] });
  if (k.extra === 'headphones') { add(head, new T.TorusGeometry(0.385, 0.035, 8, 28, Math.PI), 0xf4f1ea, 0, 0.03, 0); for (const s of [-1, 1]) add(head, new T.CylinderGeometry(0.11, 0.11, 0.08, 18), 0xf4f1ea, s * 0.37, -0.02, 0, { r: [0, 0, Math.PI / 2] }); }
  if (k.extra === 'glasses') for (const s of [-1, 1]) add(head, new T.TorusGeometry(0.085, 0.014, 8, 22), 0x2f4a78, s * 0.125, -0.03, 0.345, { cast: false });
  if (k.glasses) { // thin gold wire, with a bridge and arms
    const gold = mat(k.glasses, { metalness: 0.55, roughness: 0.3 });
    for (const s of [-1, 1]) { add(head, new T.TorusGeometry(0.092, 0.0085, 8, 28), gold, s * 0.125, -0.035, 0.372, { cast: false }); strand(head, gold, 0.007, [[s * 0.215, -0.02, 0.368], [s * 0.29, -0.01, 0.27], [s * 0.335, 0, 0.14]]); }
    add(head, new T.CylinderGeometry(0.008, 0.008, 0.07, 6), gold, 0, -0.02, 0.378, { r: [0, 0, Math.PI / 2], cast: false });
  }
  if (k.extra === 'sun') for (let i = 0; i < 4; i++) add(head, new T.BoxGeometry(0.17, 0.03, 0.03), 0xffc27a, 0.27, 0.22, 0.17, { r: [0, 0.7, i * Math.PI / 4], cast: false });
  if (k.extra === 'clipboard') { const c = new T.Group(); add(c, new T.BoxGeometry(0.24, 0.32, 0.02), 0xb98254); add(c, new T.BoxGeometry(0.19, 0.25, 0.01), 0xfffaf0, 0, -0.01, 0.016); c.position.set(-0.02, -0.17, 0.3); c.rotation.set(-0.5, 0, 0); arms[1].add(c); }
  bodyG.add(head); g.add(bodyG); arms.forEach((a) => settle(a)); settle(head, eyes); settle(bodyG, [head, ...arms]);
  const seed = id.charCodeAt(0) + id.length * 3;
  let blink = 2 + (seed % 5);
  // Eased, so a change of state is a movement and not a jump. Typing: a run or a session in the middle of a turn. A raised
  // hand: it waits for an answer. A tilted head: can't tell. Leaning over the desk: started by hand. Else looking around.
  const pose = { type: 0, raise: 0, tilt: 0, lean: 0 };
  g.userData.tick = (t, dt, state, jump) => {
    const u = t + seed, typing = state === 'work' || state === 'active', k = jump ? 1 : 1 - Math.exp(-dt * 5), to = { type: typing, raise: state === 'wait', tilt: state === 'unsure', lean: state === 'hand' };
    for (const n in pose) pose[n] += (Number(to[n]) - pose[n]) * k;
    const { type, raise, tilt, lean } = pose, rest = 1 - type;
    bodyG.scale.y = 1 + Math.sin(u * (typing ? 3 : 1.6)) * 0.012; bodyG.position.y = raise * Math.abs(Math.sin(u * 2.2)) * 0.035;
    head.rotation.y = type * Math.sin(u * 0.9) * 0.08 + rest * (1 - raise) * Math.sin(u * 0.45) * 0.42 + raise * 0.3;
    head.rotation.x = type * 0.16 + lean * 0.12 + rest * (1 - raise) * Math.sin(u * 0.7) * 0.05 - raise * 0.08; head.rotation.z = tilt * 0.2;
    arms.forEach((a, i) => { a.rotation.x = type * Math.sin(u * 13 + i * 2.4) * 0.16 + rest * Math.sin(u * 0.8 + i) * 0.04 - (i ? 0 : raise * 2.2); a.rotation.z = i ? 0 : -raise * (0.25 + Math.sin(u * 5) * 0.16); });
    blink -= dt; if (blink < 0) blink = 2.5 + ((u * 7) % 3);
    eyes.forEach((e) => { e.scale.y = blink < 0.13 ? 0.15 : 1.3; });
  };
  return g;
}
