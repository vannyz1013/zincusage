// The dollhouse: two floors, cut open at the front. Drawn at 30 pictures a second while something is going on, 15 while
// everybody rests, and not at all while hidden.
import * as T from './vendor/three.js?v=bd23bdb6fc';
import { person, add, mat, settle } from './people.js?v=bd23bdb6fc';

const W = 12, D = 9, H = 3.1, UP = 5.1;
const box = (w, h, d) => new T.BoxGeometry(w, h, d);
const cyl = (a, b, h, n = 24) => new T.CylinderGeometry(a, b, h, n);
const WOOD = 0xc98f5c, DARK = 0x8a5a3b, CREAM = 0xf7ecdb;

function paint(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
const planks = (tones) => paint(512, 512, (x) => {
  for (let r = 0; r < 8; r++) for (let i = -1; i < 3; i++) {
    const px = i * 220 + (r % 2) * 110, tone = tones[Math.abs(r * 3 + i * 5) % tones.length];
    x.fillStyle = tone; x.fillRect(px, r * 64, 220, 64);
    x.strokeStyle = '#6b412414'; for (let k = 0; k < 5; k++) { x.beginPath(); const y = r * 64 + 9 + k * 12; x.moveTo(px, y); x.bezierCurveTo(px + 70, y + 5, px + 140, y - 5, px + 220, y + 2); x.stroke(); }
    x.strokeStyle = '#6b412455'; x.lineWidth = 2; x.strokeRect(px, r * 64, 220, 64); x.lineWidth = 1;
  }
});

function plant(g, x, z, size = 1, pot = 0xd9825b) {
  const p = new T.Group(); p.position.set(x, 0, z); p.scale.setScalar(size);
  add(p, cyl(0.24, 0.17, 0.36), pot, 0, 0.18, 0); add(p, cyl(0.21, 0.21, 0.02), 0x5b4032, 0, 0.36, 0);
  for (let i = 0; i < 9; i++) { const a = i * 2.4, r = 0.12 + (i % 3) * 0.09; add(p, new T.SphereGeometry(0.19, 12, 8), i % 2 ? 0x6ea35f : 0x4f8a55, Math.cos(a) * r, 0.62 + (i % 4) * 0.16, Math.sin(a) * r, { s: [0.55, 1.35, 0.3], r: [Math.sin(a) * 0.5, a, Math.cos(a) * -0.5] }); }
  g.add(p); return p;
}
function chair(g, x, z, turn = 0, color = 0xe8c9a4) {
  const c = new T.Group(); c.position.set(x, 0, z); c.rotation.y = turn;
  add(c, cyl(0.33, 0.33, 0.1), color, 0, 0.48, 0); add(c, box(0.6, 0.55, 0.09), color, 0, 0.85, -0.3); add(c, cyl(0.045, 0.045, 0.42), DARK, 0, 0.23, 0); add(c, cyl(0.27, 0.3, 0.05), DARK, 0, 0.03, 0);
  g.add(c);
}
// A desk facing the front, its member behind it. `glow` is the screen: it lights up while its member works.
function desk(g, id, x, z, w, wood, glows) {
  const d = new T.Group(); d.position.set(x, 0, z); d.userData.id = id;
  add(d, box(w, 0.1, 0.95), wood, 0, 0.82, 0); add(d, box(w - 0.12, 0.42, 0.06), wood, 0, 0.56, 0.36);
  for (const s of [-1, 1]) add(d, box(0.09, 0.78, 0.82), wood, s * (w / 2 - 0.08), 0.39, 0);
  add(d, box(0.62, 0.03, 0.4), 0xdfe3e8, 0.02, 0.885, 0.02); add(d, box(0.62, 0.42, 0.03), 0xdfe3e8, 0.02, 1.08, 0.25, { r: [0.22, 0, 0] });
  const glow = new T.MeshBasicMaterial({ color: 0x9aa3b5 }); add(d, box(0.55, 0.35, 0.01), glow, 0.02, 1.08, 0.228, { r: [0.22, 0, 0], cast: false });
  const lampOn = new T.MeshStandardMaterial({ color: 0x9d94ad, emissive: 0x000000, roughness: 0.5 });
  add(d, cyl(0.09, 0.09, 0.04), DARK, -w / 2 + 0.25, 0.89, 0.18); add(d, new T.SphereGeometry(0.085, 18, 12), lampOn, -w / 2 + 0.25, 0.98, 0.18);
  add(d, cyl(0.075, 0.06, 0.14), 0xfffaf0, w / 2 - 0.3, 0.94, 0.18); add(d, box(0.3, 0.07, 0.22), 0x7f9fc4, w / 2 - 0.35, 0.9, -0.2, { r: [0, 0.3, 0] }); add(d, box(0.28, 0.06, 0.2), 0xe3a76f, w / 2 - 0.35, 0.965, -0.2, { r: [0, 0.1, 0] });
  g.add(d); chair(g, x, z - 0.85); glows[id] = { glow, lampOn, desk: d, w, papers: null };
}
function sofa(g, x, z, turn, color) {
  const s = new T.Group(); s.position.set(x, 0, z); s.rotation.y = turn;
  add(s, box(2.1, 0.38, 0.85), color, 0, 0.32, 0); add(s, box(2.1, 0.55, 0.24), color, 0, 0.72, -0.36); for (const k of [-1, 1]) { add(s, new T.CapsuleGeometry(0.14, 0.6, 6, 14), color, k * 1.0, 0.56, 0, { r: [Math.PI / 2, 0, 0] }); add(s, box(0.42, 0.36, 0.13), k > 0 ? 0xf2c27b : 0x9fb98f, k * 0.6, 0.68, -0.14, { r: [-0.25, k * -0.2, 0] }); }
  g.add(s);
}
function shelf(g, x, z, h, tones) {
  const s = new T.Group(); s.position.set(x, 0, z); add(s, box(1.5, h, 0.08), DARK, 0, h / 2, -0.17);
  for (const k of [-1, 1]) add(s, box(0.07, h, 0.4), WOOD, k * 0.73, h / 2, 0);
  for (let y = 0.05, r = 0; y < h; y += 0.55, r++) { add(s, box(1.46, 0.06, 0.4), WOOD, 0, y, 0); if (y + 0.45 < h) for (let i = 0; i < 8; i++) if ((i + r * 3) % 7) add(s, box(0.12, 0.3 + ((i * 7 + r) % 4) * 0.035, 0.26), tones[(i + r) % tones.length], -0.58 + i * 0.16, y + 0.2, 0, { cast: false }); }
  g.add(s);
}

function shell(g, floorTex, wall, side) {
  const tex = floorTex.clone(); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(3, 2.25);
  add(g, box(W + 0.5, 0.3, D + 0.5), DARK, 0, -0.17, 0); add(g, new T.PlaneGeometry(W, D), new T.MeshStandardMaterial({ map: tex, roughness: 0.75 }), 0, 0.001, 0, { r: [-Math.PI / 2, 0, 0], cast: false });
  add(g, box(W + 0.25, H, 0.22), wall, 0, H / 2, -D / 2 - 0.11); add(g, box(0.22, H, D), side, -W / 2 - 0.11, H / 2, 0);
  add(g, box(W + 0.4, 0.13, 0.32), WOOD, 0, H + 0.06, -D / 2 - 0.1); add(g, box(0.32, 0.13, D + 0.1), WOOD, -W / 2 - 0.1, H + 0.06, 0);
  add(g, box(W, 0.16, 0.05), WOOD, 0, 0.08, -D / 2 + 0.03, { cast: false }); add(g, box(0.05, 0.16, D), WOOD, -W / 2 + 0.03, 0.08, 0, { cast: false });
}
function windowOn(g, x, w, panes) {
  add(g, box(w + 0.24, 1.6, 0.1), WOOD, x, 1.85, -D / 2 + 0.03); add(g, box(w, 1.36, 0.04), panes, x, 1.85, -D / 2 + 0.075, { cast: false });
  add(g, box(0.06, 1.36, 0.06), WOOD, x, 1.85, -D / 2 + 0.1); add(g, box(w, 0.06, 0.06), WOOD, x, 1.95, -D / 2 + 0.1); add(g, box(w + 0.4, 0.07, 0.3), WOOD, x, 1.05, -D / 2 + 0.16);
}
function hang(g, x, y, z, bulbs) { add(g, cyl(0.012, 0.012, H - y + 0.1, 6), DARK, x, (H + y) / 2, z, { cast: false }); add(g, new T.ConeGeometry(0.3, 0.26, 24, 1, true), mat(0xf2c98c, { side: 2 }), x, y, z, { cast: false }); add(g, new T.SphereGeometry(0.1, 16, 12), bulbs, x, y - 0.08, z, { cast: false }); }

const LIFT = { x: -4.95, z: -3.65 };
function lift(g) {
  const e = new T.Group(); e.position.set(LIFT.x, 0, LIFT.z); e.userData.id = 'lift';
  for (const [x, z] of [[-0.75, -0.7], [0.75, -0.7], [-0.75, 0.7], [0.75, 0.7]]) add(e, box(0.1, H, 0.1), DARK, x, H / 2, z);
  add(e, box(1.6, 0.12, 1.5), DARK, 0, H - 0.05, 0); add(e, box(1.5, H, 0.02), mat(0xbcd8dc, { transparent: true, opacity: 0.18 }), 0, H / 2, 0.7, { cast: false });
  add(e, box(0.16, 0.26, 0.05), 0xe9dcc6, 0.93, 1.1, 0.72); add(e, new T.SphereGeometry(0.035, 10, 8), 0xe6b645, 0.93, 1.13, 0.755, { cast: false }); g.add(e);
}

export function createScene(canvas, { onPick, onFrame, still }) {
  // low-power: on a laptop with two graphics chips this asks for the small one.
  const r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.toneMapping = T.ACESFilmicToneMapping; r.toneMappingExposure = 1.12;
  const scene = new T.Scene(), cam = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
  const sun = new T.DirectionalLight(0xffe2b8, 2.6); sun.position.set(7, 14, 9); sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 40 }); sun.target.position.set(0, 2, 0);
  const sky = new T.HemisphereLight(0xfff4e2, 0xc09a78, 1.5); scene.add(sun, sun.target, sky);

  const bulbs = new T.MeshStandardMaterial({ color: 0xfff0cf, emissive: 0xffc56e, emissiveIntensity: 0.3 }), panes = new T.MeshStandardMaterial({ color: 0xbfe0ee, emissive: 0x9fd0e8, emissiveIntensity: 0.35, roughness: 0.3 });
  const wood = planks(['#d9a878', '#d3a070', '#deb184', '#cf9a69']), pale = planks(['#e3c39a', '#dcb98d', '#e8cba6', '#d8b385']);
  const down = new T.Group(), up = new T.Group(); up.position.y = UP; scene.add(down, up);
  const glows = {}, people = {}, spots = {};
  const place = (g, id, x, z, turn = 0) => { const p = person(id); p.position.set(x, 0.14, z); p.rotation.y = turn; g.add(p); people[id] = p; spots[id] = { g, x, y: 2.12, z }; };

  // Ground floor: the studio.
  shell(down, wood, CREAM, 0xdfe5d2); lift(down);
  desk(down, 'claude', -1.75, -0.7, 1.9, WOOD, glows); place(down, 'claude', -1.75, -1.5);
  desk(down, 'codex', 1.15, -0.7, 1.9, WOOD, glows); place(down, 'codex', 1.15, -1.5);
  desk(down, 'gemini', 4.15, -0.7, 1.9, 0xb67d50, glows); place(down, 'gemini', 4.15, -1.5);
  const wallTex = paint(768, 320, () => {}), wall = new T.Group(); wall.userData.id = 'wall';
  add(wall, box(4.5, 1.95, 0.1), WOOD, -0.55, 1.95, -D / 2 + 0.05); add(wall, new T.PlaneGeometry(4.25, 1.72), new T.MeshStandardMaterial({ map: wallTex, roughness: 0.95 }), -0.55, 1.95, -D / 2 + 0.11, { cast: false }); down.add(wall); spots.wall = { g: down, x: -0.55, y: 3.05, z: -D / 2 };
  shelf(down, 5.05, -4.1, 2.4, [0x7f9fc4, 0xe3a76f, 0x9fb98f, 0xc9787d, 0x8f74d8]); windowOn(down, 3.05, 1.5, panes);
  add(down, cyl(1.75, 1.75, 0.03, 40), 0xb9a3dc, 1.3, 0.02, 2.6, { cast: false }); add(down, cyl(1.45, 1.45, 0.035, 40), 0xe9dff5, 1.3, 0.022, 2.6, { cast: false });
  sofa(down, -0.75, 2.7, Math.PI / 2, 0xd98d73); add(down, cyl(0.03, 0.03, 1.7, 10), DARK, -0.7, 0.85, 4.05); add(down, cyl(0.18, 0.22, 0.05), DARK, -0.7, 0.03, 4.05); add(down, cyl(0.17, 0.27, 0.32), bulbs, -0.7, 1.75, 4.05, { cast: false }); add(down, new T.SphereGeometry(0.42, 20, 14), 0x8fa9c9, 3.5, 0.28, 3, { s: [1, 0.66, 1] }); add(down, cyl(0.5, 0.5, 0.07), WOOD, 1.7, 0.42, 2.7); add(down, cyl(0.06, 0.2, 0.4), DARK, 1.7, 0.2, 2.7); add(down, cyl(0.07, 0.06, 0.12), 0xfffaf0, 1.85, 0.51, 2.6);
  const kitchen = new T.Group(); kitchen.position.set(-5.45, 0, 1.2); add(kitchen, box(0.9, 0.9, 3), 0x9db59a, 0, 0.45, 0); add(kitchen, box(1, 0.09, 3.1), 0xf1e2cb, 0.02, 0.94, 0); add(kitchen, box(0.45, 0.5, 0.4), 0x5a4a57, -0.1, 1.23, -0.9); add(kitchen, cyl(0.07, 0.07, 0.1), 0xfffaf0, 0.12, 1.05, -0.9);
  for (const z of [-0.75, 0, 0.75]) add(kitchen, box(0.02, 0.05, 0.3), 0xe6b645, 0.46, 0.72, z); add(kitchen, box(0.35, 0.07, 2.4), WOOD, -0.35, 1.95, 0.1); for (let i = 0; i < 6; i++) add(kitchen, cyl(0.08, 0.07, 0.16), [0xf2c27b, 0xe9f0ea, 0xd98d73][i % 3], -0.33, 2.07, -0.85 + i * 0.36); add(kitchen, cyl(0.24, 0.24, 0.16), 0xd8b07a, 0.05, 1.07, 0.75); down.add(kitchen);
  plant(down, -5.3, 3.7, 1.25); plant(down, 5.35, 0.9, 1.1, 0x8fa9c9); plant(down, 5.4, 4, 0.9); plant(down, -3.3, -3.95, 0.95, 0xf1e2cb);

  // Upstairs: Luo, Nova and the meeting room.
  shell(up, pale, 0xf3e4d6, 0xe3dcee); lift(up);
  desk(up, 'luo', -1.6, -1.9, 2.5, 0x9a6440, glows); place(up, 'luo', -1.6, -2.75); windowOn(up, -1.6, 2.7, panes);
  add(up, box(3.4, 0.03, 2.5), 0xc98a8a, -1.6, 0.017, -1.75, { cast: false }); add(up, box(3.1, 0.032, 2.2), 0xf3dccb, -1.6, 0.019, -1.75, { cast: false });
  desk(up, 'nova', -3.3, 2, 2, WOOD, glows); place(up, 'nova', -3.3, 1.2); shelf(up, 0.75, -4.1, 1.9, [0xe3a76f, 0x8f74d8, 0x9fb98f]);
  const glass = mat(0xcfe6ea, { transparent: true, opacity: 0.22, roughness: 0.1 }); add(up, box(0.05, 2.3, 5.2), glass, 1.75, 1.15, -1.85, { cast: false }); for (const z of [-4.4, -1.85, 0.75]) add(up, box(0.09, 2.35, 0.09), WOOD, 1.75, 1.17, z); add(up, box(0.1, 0.09, 5.2), WOOD, 1.75, 2.35, -1.85);
  const meet = new T.Group(); meet.position.set(3.95, 0, -1.3); meet.userData.id = 'meet'; add(meet, cyl(1.25, 1.25, 0.1, 40), WOOD, 0, 0.8, 0); add(meet, cyl(0.12, 0.42, 0.76), DARK, 0, 0.38, 0); add(meet, box(0.3, 0.02, 0.4), 0xfffaf0, 0.4, 0.865, 0.3, { r: [0, 0.5, 0] }); add(meet, box(0.3, 0.02, 0.4), 0xfffaf0, -0.5, 0.865, -0.2, { r: [0, -0.8, 0] }); up.add(meet); spots.meet = { g: up, x: 3.95, y: 1.4, z: -1.3 };
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 + 0.3; chair(up, 3.95 + Math.sin(a) * 1.7, -1.3 + Math.cos(a) * 1.7, a + Math.PI, [0xb9a3dc, 0xe8c9a4, 0x9fc0b0][i % 3]); }
  add(up, box(2.6, 1.3, 0.08), WOOD, 4, 1.9, -D / 2 + 0.05); const boardTex = paint(640, 296, () => {}); add(up, new T.PlaneGeometry(2.42, 1.12), new T.MeshStandardMaterial({ map: boardTex, roughness: 0.9 }), 4, 1.9, -D / 2 + 0.1, { cast: false }).userData.id = 'meet'; hang(up, 3.95, 2.35, -1.3, bulbs);
  sofa(up, 3.4, 3.2, Math.PI, 0x8fa9c9); plant(up, 5.35, 3.5, 1.2); plant(up, -5.3, 3.8, 1.05, 0xb9a3dc); plant(up, 1.1, 1.7, 0.9, 0xf1e2cb); plant(up, -5.35, -1.6, 0.8);

  const cab = new T.Group(); cab.position.set(LIFT.x, 0, LIFT.z); add(cab, box(1.32, 0.08, 1.2), WOOD, 0, 0.06, 0); add(cab, box(1.32, 2.3, 0.05), 0xe9c9a0, 0, 1.2, -0.58); add(cab, box(1.32, 0.08, 1.2), WOOD, 0, 2.36, 0); add(cab, new T.SphereGeometry(0.08, 14, 10), bulbs, 0, 2.26, 0, { cast: false }); scene.add(cab);

  settle(down, [people.claude, people.codex, people.gemini]); settle(up, [people.luo, people.nova]); settle(cab);
  sun.shadow.autoUpdate = false; // see draw()
  const lamps = [[0.8, 2.3, 1.9, down], [-1.6, 2.2, 0.2, down], [4, 2.2, -1.2, up], [-2.4, 2.3, 0, up]].map(([x, y, z, g]) => { const l = new T.PointLight(0xffbf72, 0, 9, 1.7); l.position.set(x, y, z); g.add(l); return l; });

  // The meeting room's board: the next confirmed meeting, or that there is none.
  function drawBoard({ title, line }) {
    const c = boardTex.image, x = c.getContext('2d'); x.fillStyle = '#fffdf8'; x.fillRect(0, 0, c.width, c.height); x.textAlign = 'center'; x.fillStyle = '#4b3568'; x.font = '600 42px "Segoe UI", "Microsoft YaHei", sans-serif';
    const t = [...title]; x.fillText(t.length > 26 ? `${t.slice(0, 25).join('')}…` : title, c.width / 2, 140, c.width - 50); x.fillStyle = '#6b6078'; x.font = '500 30px "Segoe UI", sans-serif'; x.fillText(line, c.width / 2, 196, c.width - 50); boardTex.needsUpdate = true;
  }
  // One sheet per open task on the books on its member's desk, eight at most.
  function drawPapers(all) {
    for (const id in glows) {
      const g = glows[id]; if (g.papers) { g.desk.remove(g.papers); g.papers.traverse((o) => o.geometry && o.geometry.dispose()); g.papers = null; }
      const list = (all[id] || []).slice(0, 8); if (!list.length) continue; g.papers = new T.Group(); g.desk.add(g.papers);
      list.forEach((c, i) => add(g.papers, box(0.3, 0.024, 0.24), new T.Color(c).getHex(), g.w / 2 - 0.35, 1.01 + i * 0.028, -0.2, { r: [0, ((i * 37) % 9 - 4) * 0.05, 0], cast: false })); settle(g.papers);
    }
  }
  // A sheet that goes from one desk to another: only after a task really changed hands in the records.
  const flying = [];
  function pass(from, to, color) {
    if (still || !awake || !glows[from] || !glows[to] || from === to || flying.length > 5) return;
    const at = (id) => glows[id].desk.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 1, 0)), m = add(scene, box(0.34, 0.02, 0.44), new T.Color(color).getHex(), 0, 0, 0); m.userData.alone = true; flying.push({ m, a: at(from), b: at(to), t: -0.35 * flying.length }); m.visible = false;
  }
  function fly(dt) {
    for (let i = flying.length; i--;) { const f = flying[i]; f.t += dt / 1.7; if (f.t < 0) continue; if (f.t >= 1) { scene.remove(f.m); f.m.geometry.dispose(); flying.splice(i, 1); continue; } const e = f.t * f.t * (3 - 2 * f.t); f.m.visible = true; f.m.position.lerpVectors(f.a, f.b, e); f.m.position.y += Math.sin(e * Math.PI) * 1.3; f.m.rotation.set(Math.sin(f.t * 9) * 0.25, e * Math.PI * 2, 0); }
  }

  // The board on the wall shows the real tasks, one note each, in the colour of their state.
  let pinned = [];
  function drawWall(notes) {
    pinned = notes.slice(0, 21).map((n) => n.id);
    const c = wallTex.image, x = c.getContext('2d'); x.fillStyle = '#d8b07e'; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = '#b98a5626'; for (let i = 0; i < 700; i++) x.fillRect((i * 97) % c.width, (i * 53) % c.height, 3, 3);
    if (!notes.length) { x.fillStyle = '#5b3d28'; x.font = '600 34px "Segoe UI", sans-serif'; x.textAlign = 'center'; x.fillText('No open tasks', c.width / 2, c.height / 2 + 10); }
    notes.slice(0, 21).forEach((n, i) => {
      const px = 22 + (i % 7) * 105, py = 18 + Math.floor(i / 7) * 98; x.save(); x.translate(px + 46, py + 42); x.rotate(((i * 37) % 9 - 4) * 0.012); x.fillStyle = n.color; x.fillRect(-46, -40, 92, 82);
      x.fillStyle = '#3b2f45'; x.font = '600 15px "Segoe UI", "Microsoft YaHei", sans-serif'; x.textAlign = 'left'; const t = [...n.text]; for (let k = 0; k < 3; k++) x.fillText(t.slice(k * 10, k * 10 + 10).join(''), -40, -14 + k * 19, 82); x.fillStyle = '#c2476a'; x.beginPath(); x.arc(0, -36, 5, 0, 7); x.fill(); x.restore();
    });
    wallTex.needsUpdate = true;
  }

  const view = { az: 0.72, el: 0.5, zoom: 1, x: 0, y: 1.3, z: 0 }, goal = { ...view };
  let floor = 'down', cabY = 0, states = {}, wide = 1, tall = 1, frame = 0, last = 0, clock = 0, awake = false, dirty = true;
  const HOME = { down: { az: 0.6, el: 0.52, zoom: 1, x: 0, y: 1.1, z: 0 }, up: { az: 0.6, el: 0.52, zoom: 1, x: 0, y: UP + 1.1, z: 0 }, all: { az: 0.6, el: 0.3, zoom: 0.72, x: 0, y: 3.9, z: 0 } };
  const poke = () => { dirty = true; if (still && awake) requestAnimationFrame(() => draw(performance.now(), true)); };
  function size() {
    wide = canvas.clientWidth || 1; tall = canvas.clientHeight || 1; r.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75)); r.setSize(wide, tall, false); poke();
  }
  function aim() {
    // Wide enough for the whole house in either direction, whatever the shape of the screen.
    const half = Math.max(5.6, 8.1 / (wide / tall)) / view.zoom; cam.top = half; cam.bottom = -half; cam.right = half * wide / tall; cam.left = -cam.right; cam.updateProjectionMatrix();
    cam.position.set(view.x + Math.sin(view.az) * Math.cos(view.el) * 30, view.y + Math.sin(view.el) * 30, view.z + Math.cos(view.az) * Math.cos(view.el) * 30); cam.lookAt(view.x, view.y, view.z); cam.updateMatrixWorld();
  }
  const v = new T.Vector3();
  function where(id) {
    const s = spots[id]; if (!s || !s.g.visible) return null;
    v.set(s.x, s.y + s.g.position.y, s.z).project(cam);
    return { x: (v.x + 1) / 2 * wide, y: (1 - v.y) / 2 * tall };
  }
  const LAMP = { work: 0x2fae72, active: 0x2fae72, wait: 0xe0507a, hand: 0xd9962c, open: 0x3c8fd9 };
  function draw(now, once) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now; clock += dt; fly(dt);
    const k = still || once ? 1 : 1 - Math.exp(-dt * 6); for (const n in view) view[n] += (goal[n] - view[n]) * k;
    const to = floor === 'up' ? UP : floor === 'down' ? 0 : cabY; cabY += (to - cabY) * (still ? 1 : 1 - Math.exp(-dt * 3)); cab.position.y = cabY; cab.visible = floor === 'all' || Math.abs(cabY - to) < 2.2;
    for (const id in people) if (glows[id]) { const s = states[id], w = s === 'work' || s === 'active', c = LAMP[s], g = glows[id]; people[id].userData.tick(clock, dt, s, still); g.glow.color.setHex(w ? 0xbff5d8 : s === 'wait' ? 0xffd3df : s === 'open' ? 0xcfe5f9 : 0x8d95a6); g.lampOn.color.setHex(c || 0x9d94ad); g.lampOn.emissive.setHex(c || 0x000000); g.lampOn.emissiveIntensity = w || s === 'wait' ? 0.9 + Math.sin(clock * 4) * 0.4 : 0.4; }
    // Shadows are half the work, and with everybody at a desk a third of the pictures is enough for them.
    if (dirty || once || drawn++ % 3 === 0) sun.shadow.needsUpdate = true;
    aim(); r.render(scene, cam); onFrame(where); dirty = false;
  }
  let drawn = 0;
  const lively = () => dirty || flying.length || hands.size || Math.abs(cabY - (floor === 'up' ? UP : floor === 'down' ? 0 : cabY)) > 0.01 || Object.keys(view).some((n) => Math.abs(goal[n] - view[n]) > 0.002) || Object.values(states).some((s) => s === 'work' || s === 'active' || s === 'wait');
  function loop(now) { if (!awake) return; frame = requestAnimationFrame(loop); if (now - last >= (lively() ? 32 : 65)) draw(now); }
  const wake = (on) => { on = on && !document.hidden; if (on === awake) return; awake = on; cancelAnimationFrame(frame); if (on) { last = performance.now(); if (still) poke(); else frame = requestAnimationFrame(loop); } };

  // One finger or the mouse turns the house, two fingers zoom and move it, the right button or Shift moves it.
  const hands = new Map(); let moved = 0, pinch = null;
  const slide = (dx, dy) => { const s = (cam.top - cam.bottom) / tall, a = view.az; goal.x -= Math.cos(a) * dx * s; goal.z += Math.sin(a) * dx * s; goal.y += dy * s; const c = (n, m, b) => Math.max(b - m, Math.min(b + m, n)); goal.x = c(goal.x, 6, 0); goal.z = c(goal.z, 5, 0); goal.y = c(goal.y, 3.5, HOME[floor].y); };
  const zoomBy = (f) => { goal.zoom = Math.max(0.5, Math.min(3.2, goal.zoom * f)); poke(); };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); hands.set(e.pointerId, [e.clientX, e.clientY]); if (hands.size === 1) moved = 0; else moved = 99; pinch = null; });
  canvas.addEventListener('pointermove', (e) => {
    const h = hands.get(e.pointerId); if (!h) return; const dx = e.clientX - h[0], dy = e.clientY - h[1]; h[0] = e.clientX; h[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    if (hands.size === 2) { const [a, b] = [...hands.values()], gap = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomBy(gap / pinch); pinch = gap; slide(dx / 2, dy / 2); } else if (e.shiftKey || e.buttons & 2) slide(dx, dy); else if (moved > 6) { goal.az = Math.max(0.12, Math.min(1.35, goal.az - dx * 0.006)); goal.el = Math.max(0.2, Math.min(1.1, goal.el + dy * 0.005)); } poke();
  });
  const lift_ = (e) => { if (!hands.delete(e.pointerId)) return; pinch = null; if (e.type === 'pointerup' && !hands.size && moved < 7) pick(e); };
  canvas.addEventListener('pointerup', lift_); canvas.addEventListener('pointercancel', lift_); canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
  const ray = new T.Raycaster();
  function pick(e) {
    const b = canvas.getBoundingClientRect(); aim(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), cam);
    for (const h of ray.intersectObjects([down, up].filter((g) => g.visible), true)) { let o = h.object; while (o && !o.userData.id) o = o.parent; if (o) return onPick(o.userData.id, o === wall && h.uv && h.object.material.map ? pinned[Math.floor((h.uv.x * 768 - 15) / 105) + 7 * Math.floor(((1 - h.uv.y) * 320 - 18) / 98)] : undefined); if (!h.object.material.transparent) return onPick(null); }
    onPick(null);
  }
  document.addEventListener('visibilitychange', () => wake(wanted)); let wanted = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); wake(false); onPick('lost'); });
  new ResizeObserver(size).observe(canvas); size(); drawWall([]);

  const api = {
    floor(f) { floor = f; down.visible = f !== 'up'; up.visible = f !== 'down'; Object.assign(goal, HOME[f]); poke(); },
    focus(id) { const s = spots[id]; if (!s) return; goal.x = s.x; goal.z = s.z; goal.y = s.g.position.y + 0.9; goal.zoom = Math.max(goal.zoom, 1.5); poke(); },
    home() { Object.assign(goal, HOME[floor]); poke(); }, zoomBy,
    states(s) { states = s; poke(); }, wall(n) { drawWall(n); poke(); }, board(b) { drawBoard(b); poke(); }, papers(p) { drawPapers(p); poke(); }, pass,
    night(on) { sun.intensity = on ? 0.35 : 2.6; sun.color.setHex(on ? 0x9fb4ff : 0xffe2b8); sky.intensity = on ? 0.55 : 1.5; sky.color.setHex(on ? 0x8c93d8 : 0xfff4e2); lamps.forEach((l) => { l.intensity = on ? 15 : 0; }); bulbs.emissiveIntensity = on ? 2.4 : 0.3; panes.color.setHex(on ? 0x27305c : 0xbfe0ee); panes.emissive.setHex(on ? 0x1b2452 : 0x9fd0e8); poke(); },
    show(on) { wanted = on; wake(on); },
    floorOf: (id) => (spots[id] ? (spots[id].g === up ? 'up' : 'down') : null),
    frames: () => r.info.render.frame,
  };
  api.floor('down'); Object.assign(view, goal);
  return api;
}
