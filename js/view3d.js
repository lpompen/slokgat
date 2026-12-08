// Slokgat: 3D-weergave van de avondstad met three.js (lokale kopie in js/vendor, geen CDN).
// Wereld: x naar rechts, y naar beneden in beeld (veld 32 x 24 we). Three: X = x - 16, Z = y - 12, Y omhoog.
// De camera kijkt schuin vanaf +Z, volgt het gat en zoomt uit per groeitrap. Het gat is echt: de grond wordt via de
// stencilbuffer in elke gatopening weggelaten, zodat opgeslokte dingen zichtbaar de diepte in zakken.
// Alle geanimeerde lichtjes (ramen, zwaailicht, lont, vlammen) lopen via één gedeelde tijd-uniform: geen extra draw calls.
import * as THREE from './vendor/three.module.js';
import { WERELDEN } from './levels.js';

const B = 32, H = 24;
const RAND = 4;                     // de grondtextuur loopt 4 we buiten het veld door (boulevard)
const PX = 48;                      // pixels per we in de grondtextuur
const HUD_DEEL = 0.12;              // bovenste deel van het canvas voor de HUD
const BEELDHOEK = 45;               // verticale beeldhoek in graden
const KANTEL = 56 * Math.PI / 180;  // camerahoek onder de horizon
const camAfstand = r => 8 + 5.6 * r; // trap 0 (0,6) ≈ 11 we, trap 5 (3,2) ≈ 26 we
const STRAAT = 2.6;                 // breedte van de rasterstraten
const PADSTRAAT = 1.7;              // breedte van de straat onder een rijroute
const SLOK_S = 0.55, SLOK_RUSTIG_S = 0.3, WEG_S = 0.8; // weergaveduur van opslokken en van het eigen gat dat verdwijnt
const SPELER = ['#ff3a10', '#ffc23a'];
const SPELERS = [SPELER, ['#1f7dff', '#8fd4ff'], ['#ffc800', '#fff1a0'], ['#d8e0ff', '#ffffff']]; // gelijk aan KLEUREN in samen.js
const RIVAAL = [['#22ff66', '#c8ff4a'], ['#a24dff', '#ff8cf2'], ['#ff2d8a', '#ffb3d6']];
const HOOGTE = { pion: 0.62, brandkraan: 0.66, auto: 0.5, bus: 0.85, huis: 2.1, bom: 0.75, stekelbal: 0.62, patrouille: 0.62, Tank: 2.2, Robot: 4.9, Hijskraan: 8.5 };

// Sfeer per wijk. WERELDEN (levels.js) levert hemel, straat en accent; de rest vult deze tabel aan.
const THEMA = {
  1: { hemel: '#2a1f3f', straat: '#2a2a31', accent: '#ff8a2a', stoep: '#57524f', gevels: ['#6e4234', '#4f5660', '#7d6447', '#465049', '#5e3f4c'], hoog: [2.4, 5.5], dak: 'plat', extra: 'haven' },
  2: { hemel: '#33203a', straat: '#2e2a2c', accent: '#ff9a3c', stoep: '#5e5048', gevels: ['#7a3a2c', '#8a5a3a', '#6b4a3c', '#9a6a4a', '#5a3a34'], hoog: [2.2, 4.2], dak: 'zadel', extra: 'kerk' },
  3: { hemel: '#2b2230', straat: '#29292c', accent: '#ff7a1a', stoep: '#4e4b4a', gevels: ['#5a5550', '#6a4a3a', '#4a4f55', '#7a6a55', '#55493f'], hoog: [2.0, 4.0], dak: 'zaag', extra: 'fabriek' },
  4: { hemel: '#2c2140', straat: '#2b2b30', accent: '#ffa04a', stoep: '#5c5a55', gevels: ['#d8c8a8', '#b8a080', '#c8b8a0', '#a88a6a', '#e0d0b8'], hoog: [1.6, 2.8], dak: 'zadel', extra: 'bomen' },
};
const AUTO_KLEUR = ['#d92b2b', '#f2b705', '#e8e4da', '#2f7a4a', '#ff7a1a', '#34343a', '#8a3fd1', '#c0c0c8'];
const BUS_KLEUR = ['#f2b705', '#d92b2b', '#ff7a1a', '#2f7a4a'];
const HUIS_KLEUR = ['#c0573a', '#d0924e', '#a8705a', '#e0bc88', '#b07a62', '#8a7c86'];
const BROK_KLEUR = { pion: '#ff6a00', brandkraan: '#d81e1e', bom: '#1c1c22', stekelbal: '#c43a1a', patrouille: '#1d1d22', Tank: '#56623a', Robot: '#9aa1ab', Hijskraan: '#f2b705' };

const wx = x => x - B / 2;
const wz = y => y - H / 2;
const kleur = c => new THREE.Color(c);
const meng = (a, b, t) => kleur(a).lerp(kleur(b), t);
const klem = (v, a, b) => Math.max(a, Math.min(b, v));
const hex = c => '#' + c.getHexString();
const isHex = v => typeof v === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v);
function rnd(zaad) { let s = zaad >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; }
function hoekVerschil(a, b) { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }
function lijnAfstand(x, y, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
  const t = l > 0 ? klem(((x - a.x) * dx + (y - a.y) * dy) / l, 0, 1) : 0;
  return Math.hypot(x - a.x - dx * t, y - a.y - dy * t);
}

// ── Geometrie-hulpjes ──
// Afgeronde doos (halve maten hx, hy, hz, hoekstraal r) met naadloze normalen.
function rondeDoos(hx, hy, hz, r, n = 4) {
  const g = new THREE.BoxGeometry(2 * hx, 2 * hy, 2 * hz, n, n, n);
  const pos = g.attributes.position, nor = g.attributes.normal, p = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
  const ix = Math.max(0, hx - r), iy = Math.max(0, hy - r), iz = Math.max(0, hz - r);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    c.set(klem(p.x, -ix, ix), klem(p.y, -iy, iy), klem(p.z, -iz, iz));
    d.copy(p).sub(c);
    if (d.lengthSq() > 1e-12) { d.normalize(); p.copy(c).addScaledVector(d, r); nor.setXYZ(i, d.x, d.y, d.z); }
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  return g;
}
// Driehoekig prisma (zadeldak): nok langs x, onderkant op -hy, nok op +hy.
function prisma(hx, hy, hz) {
  const A = [-hx, -hy, -hz], Bv = [-hx, -hy, hz], C = [-hx, hy, 0], A2 = [hx, -hy, -hz], B2 = [hx, -hy, hz], C2 = [hx, hy, 0];
  const tri = [Bv, B2, C2, Bv, C2, C, A, C, C2, A, C2, A2, A, A2, B2, A, B2, Bv, A, Bv, C, A2, C2, B2];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri.flat(), 3));
  g.computeVertexNormals();
  return g;
}
const bol = (s = 16, r = 12) => new THREE.SphereGeometry(1, s, r);
const cil = (a = 1, b = 1, s = 16) => new THREE.CylinderGeometry(a, b, 1, s);
const halfBol = (s = 20) => new THREE.SphereGeometry(1, s, 10, 0, Math.PI * 2, 0, Math.PI / 2);

// Eén onderdeel van een samengevoegd model. o: r [rx, ry, rz], s getal of [sx, sy, sz], t = tintbaar per exemplaar,
// e = gloei (1 vast, 2/3 zwaailicht om en om, 4 flakkeren).
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function S(g, k, x = 0, y = 0, z = 0, o = {}) {
  const s = o.s ?? 1, r = o.r || [0, 0, 0];
  _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(r[0], r[1], r[2])), Array.isArray(s) ? _s.set(s[0], s[1], s[2]) : _s.set(s, s, s));
  return { g, k, m: _m.clone(), t: o.t ? 1 : 0, e: o.e || 0 };
}
// Stang van punt a naar punt b (cilinder), voor kabels en vakwerk.
function stang(a, b, r, k) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
  const m = new THREE.Matrix4().compose(new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new THREE.Vector3(r, l, r));
  return { g: cil(1, 1, 6), k, m, t: 0, e: 0 };
}
// Voegt onderdelen samen tot één geometrie met vertexkleuren, tint- en gloeikanaal: één draw call per model.
function samen(stukken, uvVan) {
  const delen = stukken.map(st => ({ g: (st.g.index ? st.g.toNonIndexed() : st.g.clone()).applyMatrix4(st.m), c: kleur(st.k), t: st.t, e: st.e }));
  let n = 0; for (const d of delen) n += d.g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const tint = new Float32Array(n), gl = new Float32Array(n), uv = uvVan ? new Float32Array(n * 2) : null;
  let o = 0;
  for (const d of delen) {
    const p = d.g.attributes.position.array, q = d.g.attributes.normal.array, cnt = d.g.attributes.position.count;
    pos.set(p, o * 3); nor.set(q, o * 3);
    for (let i = 0; i < cnt; i++) {
      const j = o + i;
      col[j * 3] = d.c.r; col[j * 3 + 1] = d.c.g; col[j * 3 + 2] = d.c.b; tint[j] = d.t; gl[j] = d.e;
      if (uv) { const w = uvVan(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], q[i * 3], q[i * 3 + 1], q[i * 3 + 2]); uv[j * 2] = w[0]; uv[j * 2 + 1] = w[1]; }
    }
    o += cnt; d.g.dispose();
  }
  for (const st of stukken) st.g.dispose();
  const uit = new THREE.BufferGeometry();
  uit.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  uit.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  uit.setAttribute('color', new THREE.BufferAttribute(col, 3));
  uit.setAttribute('tint', new THREE.BufferAttribute(tint, 1));
  uit.setAttribute('gloei', new THREE.BufferAttribute(gl, 1));
  if (uv) uit.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  uit.computeBoundingSphere();
  return uit;
}

// ── Eetbare dingen: chunky, herkenbaar, binnen de eigen straal. Voorkant naar +x (voertuigen) of +z (huis). ──
function maakPion() {
  return samen([
    S(rondeDoos(0.21, 0.035, 0.21, 0.03), '#1d1d1f', 0, 0.035, 0),
    S(cil(0.035, 0.18), '#ff5a00', 0, 0.33, 0, { s: [1, 0.56, 1] }),
    S(cil(0.122, 0.142), '#f4f1ea', 0, 0.25, 0, { s: [1, 0.08, 1] }),
    S(cil(0.083, 0.102), '#f4f1ea', 0, 0.41, 0, { s: [1, 0.065, 1] }),
    S(bol(10, 8), '#ff5a00', 0, 0.6, 0, { s: 0.04 }),
  ]);
}
function maakBrandkraan() {
  const s = [
    S(cil(0.21, 0.23), '#8e1212', 0, 0.035, 0, { s: [1, 0.07, 1] }),
    S(cil(0.145, 0.155), '#d81e1e', 0, 0.27, 0, { s: [1, 0.42, 1] }),
    S(cil(0.18, 0.18), '#b51616', 0, 0.47, 0, { s: [1, 0.05, 1] }),
    S(halfBol(), '#d81e1e', 0, 0.49, 0, { s: [0.155, 0.13, 0.155] }),
    S(cil(0.05, 0.06, 6), '#ffc21a', 0, 0.64, 0, { s: [1, 0.07, 1] }),
    S(cil(0.075, 0.075, 12), '#d81e1e', 0, 0.33, 0.17, { r: [Math.PI / 2, 0, 0], s: [1, 0.12, 1] }),
    S(cil(0.065, 0.065, 6), '#ffc21a', 0, 0.33, 0.24, { r: [Math.PI / 2, 0, 0], s: [1, 0.04, 1] }),
  ];
  for (const k of [-1, 1]) {
    s.push(S(cil(0.055, 0.055, 12), '#d81e1e', k * 0.17, 0.35, 0, { r: [0, 0, Math.PI / 2], s: [1, 0.1, 1] }));
    s.push(S(cil(0.05, 0.05, 6), '#ffc21a', k * 0.225, 0.35, 0, { r: [0, 0, Math.PI / 2], s: [1, 0.03, 1] }));
  }
  return samen(s);
}
function wielen(s, xs, z, r, w) {
  for (const x of xs) for (const k of [-1, 1]) {
    s.push(S(cil(r, r, 14), '#141414', x, r, k * z, { r: [Math.PI / 2, 0, 0], s: [1, w, 1] }));
    s.push(S(cil(r * 0.5, r * 0.5, 10), '#9a9aa0', x, r, k * (z + w / 2), { r: [Math.PI / 2, 0, 0], s: [1, 0.01, 1] }));
  }
}
function maakAuto() {
  const s = [
    S(rondeDoos(0.43, 0.11, 0.22, 0.08), '#ffffff', 0, 0.21, 0, { t: 1 }),
    S(rondeDoos(0.23, 0.09, 0.185, 0.07), '#151b26', -0.04, 0.37, 0),
    S(rondeDoos(0.2, 0.025, 0.19, 0.025), '#ffffff', -0.05, 0.46, 0, { t: 1 }),
    S(rondeDoos(0.44, 0.03, 0.225, 0.03), '#222226', 0, 0.12, 0),
  ];
  for (const k of [-1, 1]) {
    s.push(S(rondeDoos(0.02, 0.03, 0.05, 0.015), '#fff1c0', 0.43, 0.23, k * 0.14, { e: 1 }));
    s.push(S(rondeDoos(0.02, 0.025, 0.05, 0.015), '#ff2414', -0.43, 0.24, k * 0.15, { e: 1 }));
  }
  wielen(s, [-0.26, 0.26], 0.2, 0.1, 0.08);
  return samen(s);
}
function maakBus() {
  const s = [
    S(rondeDoos(0.7, 0.27, 0.28, 0.1), '#ffffff', 0, 0.4, 0, { t: 1 }),
    S(rondeDoos(0.655, 0.1, 0.285, 0.05), '#ffd27a', -0.02, 0.5, 0, { e: 1 }),
    S(rondeDoos(0.66, 0.03, 0.25, 0.03), '#d9d6cf', 0, 0.68, 0),
    S(rondeDoos(0.705, 0.025, 0.285, 0.02), '#2a2a2e', 0, 0.3, 0),
    S(rondeDoos(0.02, 0.12, 0.24, 0.03), '#121722', 0.7, 0.5, 0),
    S(rondeDoos(0.02, 0.03, 0.16, 0.02), '#ff9a1a', 0.705, 0.64, 0, { e: 1 }),
    S(rondeDoos(0.71, 0.03, 0.26, 0.02), '#222226', 0, 0.15, 0),
  ];
  for (let i = 0; i < 6; i++) s.push(S(rondeDoos(0.018, 0.105, 0.29, 0.01), '#2a2a2e', -0.6 + i * 0.22, 0.5, 0));
  for (const k of [-1, 1]) {
    s.push(S(rondeDoos(0.02, 0.035, 0.05, 0.015), '#fff1c0', 0.71, 0.24, k * 0.19, { e: 1 }));
    s.push(S(rondeDoos(0.02, 0.035, 0.05, 0.015), '#ff2414', -0.71, 0.26, k * 0.19, { e: 1 }));
  }
  wielen(s, [-0.45, 0.45], 0.26, 0.13, 0.09);
  return samen(s);
}
function maakHuis() {
  const s = [
    S(rondeDoos(0.76, 0.62, 0.62, 0.07), '#ffffff', 0, 0.62, 0, { t: 1 }),
    S(rondeDoos(0.8, 0.05, 0.66, 0.04), '#3b3433', 0, 1.25, 0),
    S(prisma(0.84, 0.36, 0.7), '#8a3a2a', 0, 1.66, 0),
    S(rondeDoos(0.1, 0.22, 0.1, 0.03), '#5a3a30', 0.42, 1.85, -0.2),
    S(rondeDoos(0.14, 0.23, 0.02, 0.03), '#3a261c', 0, 0.23, 0.63),
    S(rondeDoos(0.06, 0.04, 0.03, 0.02), '#ffcf73', 0, 0.55, 0.65, { e: 1 }),
    S(rondeDoos(0.78, 0.04, 0.64, 0.03), '#4a4240', 0, 0.04, 0),
  ];
  const ramen = [[-0.48, 0.42, 1], [0.48, 0.42, 0], [-0.48, 0.92, 0], [0, 0.92, 1], [0.48, 0.92, 1]];
  for (const [x, y, aan] of ramen) {
    s.push(S(rondeDoos(0.14, 0.15, 0.02, 0.03), '#2c2424', x, y, 0.625));
    s.push(S(rondeDoos(0.11, 0.12, 0.02, 0.025), aan ? '#ffc864' : '#141a24', x, y, 0.635, aan ? { e: 1 } : {}));
  }
  for (const [z, y, aan] of [[-0.3, 0.42, 1], [0.3, 0.42, 0], [-0.3, 0.92, 0], [0.3, 0.92, 1]]) for (const k of [-1, 1]) {
    s.push(S(rondeDoos(0.02, 0.12, 0.11, 0.025), aan ? '#ffc864' : '#141a24', k * 0.77, y, z, aan ? { e: 1 } : {}));
  }
  return samen(s);
}
function maakBom() {
  return samen([
    S(bol(20, 14), '#1c1c22', 0, 0.31, 0, { s: 0.3 }),
    S(bol(10, 8), '#55555e', -0.1, 0.42, 0.14, { s: 0.06 }),
    S(cil(0.1, 0.11, 14), '#4a4a52', 0, 0.62, 0, { s: [1, 0.09, 1] }),
    S(new THREE.TorusGeometry(0.11, 0.022, 6, 12, Math.PI * 0.6), '#a07a4a', 0.11, 0.66, 0, { r: [0, 0, Math.PI / 2] }),
    S(bol(8, 6), '#ffd23a', 0.11, 0.785, 0, { s: 0.055, e: 4 }),
    S(bol(8, 6), '#ff6a10', 0.11, 0.785, 0, { s: [0.1, 0.035, 0.035], e: 4 }),
    S(new THREE.TorusGeometry(0.3, 0.028, 6, 28), '#d81e1e', 0, 0.31, 0, { r: [Math.PI / 2, 0, 0] }),
  ]);
}
function maakStekelbal() {
  const s = [S(bol(18, 12), '#33262a', 0, 0, 0, { s: 0.2 })];
  const n = 18;
  for (let i = 0; i < n; i++) {
    const y = 1 - (i + 0.5) / n * 2, rr = Math.sqrt(1 - y * y), a = i * 2.39996;
    const d = new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d);
    const m = new THREE.Matrix4().compose(d.clone().multiplyScalar(0.25), q, new THREE.Vector3(1, 0.16, 1));
    s.push({ g: new THREE.CylinderGeometry(0, 0.055, 1, 8), k: i % 2 ? '#d8401a' : '#b5301a', m, t: 0, e: 0 });
  }
  const g = samen(s);
  g.translate(0, 0.31, 0);
  return g;
}
function maakPatrouille() {
  const s = [
    S(rondeDoos(0.48, 0.12, 0.24, 0.09), '#1d1d22', 0, 0.22, 0),
    S(rondeDoos(0.3, 0.1, 0.245, 0.05), '#f0efe9', 0.02, 0.22, 0),
    S(rondeDoos(0.25, 0.09, 0.2, 0.07), '#151b26', -0.05, 0.39, 0),
    S(rondeDoos(0.22, 0.025, 0.2, 0.025), '#f0efe9', -0.06, 0.48, 0),
    S(rondeDoos(0.05, 0.035, 0.1, 0.02), '#ff2020', -0.06, 0.53, -0.1, { e: 2 }),
    S(rondeDoos(0.05, 0.035, 0.1, 0.02), '#2a6bff', -0.06, 0.53, 0.1, { e: 3 }),
    S(rondeDoos(0.06, 0.02, 0.21, 0.01), '#2a2a2e', -0.06, 0.505, 0),
    S(rondeDoos(0.49, 0.03, 0.245, 0.03), '#ffb000', 0, 0.13, 0),
    S(rondeDoos(0.03, 0.06, 0.2, 0.03), '#2a2a2e', 0.5, 0.18, 0),
  ];
  for (const k of [-1, 1]) {
    s.push(S(rondeDoos(0.02, 0.03, 0.05, 0.015), '#fff1c0', 0.48, 0.25, k * 0.15, { e: 1 }));
    s.push(S(rondeDoos(0.02, 0.025, 0.05, 0.015), '#ff2414', -0.48, 0.26, k * 0.16, { e: 1 }));
  }
  wielen(s, [-0.29, 0.29], 0.22, 0.11, 0.08);
  return samen(s);
}

// ── Bazen: groot, afgerond, met delen die los bewegen (idle-animatie). ──
function maakTank() {
  const olijf = '#56623a', donker = '#3d4528';
  const romp = [
    S(rondeDoos(1.75, 0.36, 1.0, 0.2), olijf, 0, 0.78, 0),
    S(rondeDoos(1.5, 0.12, 0.86, 0.1), '#5f6b40', 0, 1.16, 0),
    S(rondeDoos(0.06, 0.1, 0.8, 0.03), '#ff9a1a', 1.76, 0.86, 0),
    S(rondeDoos(0.06, 0.07, 0.22, 0.03), '#ff3a10', -1.76, 0.98, 0, { e: 4 }),
  ];
  for (const k of [-1, 1]) {
    romp.push(S(rondeDoos(1.95, 0.33, 0.3, 0.3), '#1c1d1a', 0, 0.36, k * 1.1));
    romp.push(S(rondeDoos(1.92, 0.05, 0.38, 0.04), '#46502e', 0, 0.72, k * 1.1));
    romp.push(S(rondeDoos(0.05, 0.07, 0.1, 0.03), '#fff2c0', 1.77, 0.98, k * 0.62, { e: 1 }));
    for (let i = 0; i < 6; i++) romp.push(S(cil(0.23, 0.23, 16), '#3a3b35', -1.4 + i * 0.56, 0.34, k * 1.41, { r: [Math.PI / 2, 0, 0], s: [1, 0.08, 1] }));
  }
  const toren = [
    S(rondeDoos(0.95, 0.28, 0.78, 0.22), olijf, 0, 0.28, 0),
    S(halfBol(24), '#5f6b40', -0.12, 0.5, 0, { s: [0.82, 0.42, 0.66] }),
    S(cil(0.13, 0.15, 14), donker, 1.65, 0.45, 0, { r: [0, 0, Math.PI / 2], s: [1, 2.0, 1] }),
    S(cil(0.2, 0.2, 14), '#2e3420', 2.66, 0.45, 0, { r: [0, 0, Math.PI / 2], s: [1, 0.32, 1] }),
    S(cil(0.26, 0.26, 14), '#4a5530', -0.25, 0.92, 0.28, { s: [1, 0.1, 1] }),
    S(cil(0.02, 0.02, 6), '#222222', -0.65, 1.45, -0.42, { s: [1, 1.2, 1] }),
    S(bol(10, 8), '#ff3020', -0.65, 2.07, -0.42, { s: 0.07, e: 2 }),
    S(rondeDoos(0.3, 0.05, 0.02, 0.02), '#ff9a1a', 0.3, 0.3, 0.79),
    S(rondeDoos(0.3, 0.05, 0.02, 0.02), '#ff9a1a', 0.3, 0.3, -0.79),
  ];
  const groep = new THREE.Group(), r = new THREE.Group(), t = new THREE.Group();
  t.position.set(0, 1.26, 0);
  groep.add(r); r.add(t);
  return { groep, delen: [[r, samen(romp)], [t, samen(toren)]], anim(tijd) { t.rotation.y = 0.65 * Math.sin(tijd * 0.5); r.position.y = 0.012 * Math.sin(tijd * 37); } };
}
function maakRobot() {
  const staal = '#9aa1ab', donker = '#3a3d44', oranje = '#ff7a1a';
  const lijf = [
    S(rondeDoos(0.76, 0.22, 0.42, 0.15), donker, 0, 1.62, 0),
    S(rondeDoos(1.0, 0.85, 0.64, 0.32), staal, 0, 2.66, 0),
    S(rondeDoos(0.68, 0.48, 0.06, 0.12), oranje, 0, 2.8, 0.62),
    S(cil(0.22, 0.22, 20), '#ffd060', 0, 2.82, 0.68, { r: [Math.PI / 2, 0, 0], s: [1, 0.06, 1], e: 4 }),
    S(cil(0.15, 0.19, 12), donker, 0, 3.6, 0, { s: [1, 0.3, 1] }),
  ];
  for (const k of [-1, 1]) {
    lijf.push(S(rondeDoos(0.36, 0.16, 0.55, 0.12), donker, k * 0.56, 0.16, 0.08));
    lijf.push(S(rondeDoos(0.25, 0.62, 0.3, 0.16), '#8b929c', k * 0.56, 0.92, 0));
    lijf.push(S(bol(), oranje, k * 0.56, 0.96, 0.28, { s: 0.14 }));
    lijf.push(S(bol(), donker, k * 1.12, 3.28, 0, { s: 0.36 }));
  }
  const kop = [
    S(rondeDoos(0.55, 0.38, 0.46, 0.2), '#a7aeb8', 0, 0.38, 0),
    S(rondeDoos(0.43, 0.1, 0.05, 0.06), '#ff3a10', 0, 0.44, 0.45, { e: 1 }),
    S(rondeDoos(0.3, 0.03, 0.03, 0.02), donker, 0, 0.2, 0.46),
    S(cil(0.02, 0.02, 6), '#333333', 0.3, 0.92, 0, { s: [1, 0.4, 1] }),
    S(bol(10, 8), '#ff2a1a', 0.3, 1.14, 0, { s: 0.08, e: 2 }),
  ];
  for (const k of [-1, 1]) kop.push(S(cil(0.11, 0.11, 14), donker, k * 0.57, 0.4, 0, { r: [0, 0, Math.PI / 2], s: [1, 0.1, 1] }));
  const arm = [
    S(rondeDoos(0.2, 0.45, 0.22, 0.12), '#8b929c', 0, -0.5, 0),
    S(bol(), oranje, 0, -1.0, 0, { s: 0.16 }),
    S(rondeDoos(0.24, 0.42, 0.26, 0.13), staal, 0, -1.45, 0.05),
    S(rondeDoos(0.3, 0.25, 0.3, 0.14), donker, 0, -2.0, 0.05),
    S(rondeDoos(0.06, 0.16, 0.08, 0.04), donker, 0.17, -2.32, 0.2),
    S(rondeDoos(0.06, 0.16, 0.08, 0.04), donker, -0.17, -2.32, 0.2),
  ];
  const groep = new THREE.Group(), l = new THREE.Group(), k = new THREE.Group(), al = new THREE.Group(), ar = new THREE.Group();
  groep.add(l); l.add(k, al, ar);
  k.position.set(0, 3.66, 0); al.position.set(-1.2, 3.28, 0); ar.position.set(1.2, 3.28, 0);
  const armGeo = samen(arm);
  return {
    groep, delen: [[l, samen(lijf)], [k, samen(kop)], [al, armGeo], [ar, armGeo]],
    anim(t) {
      al.rotation.set(0.4 * Math.sin(t * 1.3), 0, -0.12); ar.rotation.set(-0.4 * Math.sin(t * 1.3), 0, 0.12);
      k.rotation.y = 0.55 * Math.sin(t * 0.55); l.position.y = 0.05 * Math.abs(Math.sin(t * 1.3));
    },
  };
}
function maakHijskraan() {
  const geel = '#f2b705', donkergeel = '#c99400';
  const voet = [
    S(rondeDoos(1.5, 0.3, 1.5, 0.14), '#6b6862', 0, 0.3, 0),
    S(rondeDoos(1.52, 0.06, 1.52, 0.04), '#ff9a1a', 0, 0.5, 0),
  ];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    voet.push(S(rondeDoos(0.42, 0.24, 0.42, 0.08), '#55524d', a * 0.85, 0.84, b * 0.85));
    voet.push(S(rondeDoos(0.06, 3.25, 0.06, 0.03), geel, a * 0.42, 0.6 + 3.25, b * 0.42));
  }
  for (let i = 0; i < 8; i++) {
    const y = 0.8 + i * 0.8;
    for (const k of [-1, 1]) {
      voet.push(S(rondeDoos(0.42, 0.025, 0.025, 0.015), geel, 0, y, k * 0.42));
      voet.push(S(rondeDoos(0.025, 0.025, 0.42, 0.015), geel, k * 0.42, y, 0));
      voet.push(stang([-0.42, y, k * 0.42], [0.42, y + 0.8, k * 0.42], 0.022, donkergeel));
      voet.push(stang([k * 0.42, y, -0.42], [k * 0.42, y + 0.8, 0.42], 0.022, donkergeel));
    }
  }
  const top = [
    S(cil(0.62, 0.62, 18), '#333333', 0, 0.08, 0, { s: [1, 0.16, 1] }),
    S(rondeDoos(0.42, 0.36, 0.36, 0.1), geel, 0.45, -0.15, 0.66),
    S(rondeDoos(0.32, 0.15, 0.02, 0.05), '#ffd98a', 0.48, -0.08, 1.03, { e: 1 }),
    S(rondeDoos(1.25, 0.06, 0.32, 0.04), geel, -1.25, 0.3, 0),
    S(rondeDoos(0.38, 0.4, 0.4, 0.06), '#77736b', -2.1, 0.0, 0),
    S(rondeDoos(0.09, 0.95, 0.09, 0.03), geel, 0, 1.05, 0),
    S(rondeDoos(0.2, 0.08, 0.3, 0.04), '#333333', 3.6, 0.18, 0),
    S(bol(10, 8), '#ff2a1a', 5.3, 0.86, 0, { s: 0.1, e: 2 }),
    S(bol(10, 8), '#ff2a1a', 0, 2.06, 0, { s: 0.1, e: 3 }),
    stang([0, 1.95, 0], [5.3, 0.78, 0], 0.016, '#222222'),
    stang([0, 1.95, 0], [-2.3, 0.36, 0], 0.016, '#222222'),
  ];
  for (const k of [-1, 1]) top.push(S(rondeDoos(2.7, 0.035, 0.035, 0.015), geel, 2.6, 0.25, k * 0.28));
  top.push(S(rondeDoos(2.7, 0.035, 0.035, 0.015), geel, 2.6, 0.75, 0));
  for (let i = 0; i < 10; i++) {
    const x0 = 0.1 + i * 0.52, x1 = x0 + 0.52;
    for (const k of [-1, 1]) top.push(stang([x0, 0.25, k * 0.28], [x1, 0.75, 0], 0.02, donkergeel));
  }
  const haak = [
    stang([0, 0, 0], [0, -3.25, 0], 0.014, '#222222'),
    S(rondeDoos(0.18, 0.22, 0.12, 0.06), '#ff9a1a', 0, -3.4, 0),
    S(new THREE.TorusGeometry(0.13, 0.035, 8, 14, Math.PI * 1.4), '#555555', 0, -3.75, 0, { r: [0, 0, Math.PI * 0.8] }),
    stang([0, -3.6, 0], [-0.7, -4.0, 0], 0.012, '#222222'),
    stang([0, -3.6, 0], [0.7, -4.0, 0], 0.012, '#222222'),
    S(rondeDoos(1.0, 0.09, 0.14, 0.03), '#b03a2e', 0, -4.08, 0),
  ];
  const groep = new THREE.Group(), v = new THREE.Group(), t = new THREE.Group(), h = new THREE.Group();
  groep.add(v); v.add(t); t.add(h);
  t.position.set(0, 7.05, 0); h.position.set(3.6, 0.12, 0);
  return {
    groep, delen: [[v, samen(voet)], [t, samen(top)], [h, samen(haak)]],
    anim(tijd) { t.rotation.y = 0.9 * Math.sin(tijd * 0.22) - 0.5; h.rotation.set(0.07 * Math.sin(tijd * 0.9), 0, 0.11 * Math.sin(tijd * 1.25)); },
  };
}

// ── Decor ──
function maakLamp() {
  return samen([
    S(cil(0.09, 0.11, 10), '#2a2a30', 0, 0.1, 0, { s: [1, 0.2, 1] }),
    S(cil(0.045, 0.05, 8), '#2a2a30', 0, 1.05, 0, { s: [1, 1.9, 1] }),
    S(rondeDoos(0.28, 0.025, 0.025, 0.02), '#2a2a30', 0.26, 2.0, 0),
    S(rondeDoos(0.15, 0.055, 0.09, 0.04), '#1e1e22', 0.52, 1.98, 0),
    S(rondeDoos(0.12, 0.012, 0.07, 0.01), '#ffd27a', 0.52, 1.92, 0, { e: 1 }),
  ]);
}
function maakBoom(s, x, y, k) {
  s.push(S(cil(0.08, 0.11, 8), '#3a2a1e', wx(x), 0.45 * k, wz(y), { s: [k, 0.9 * k, k] }));
  s.push(S(bol(9, 7), '#2e5a32', wx(x), 1.15 * k, wz(y), { s: 0.62 * k }));
  s.push(S(bol(9, 7), '#3a6e3a', wx(x + 0.25 * k), 1.5 * k, wz(y + 0.1), { s: 0.45 * k }));
  s.push(S(bol(8, 6), '#468040', wx(x - 0.25 * k), 1.42 * k, wz(y - 0.12), { s: 0.4 * k }));
}
// Gebouwen rond het speelveld. Achter (noord) hoog, opzij middel, voor (zuid, tussen camera en veld) laag.
function maakDecor(welt, th) {
  const r = rnd(welt * 7919 + 13), tussen = (a, b) => a + r() * (b - a);
  const gevel = [], props = [];
  const dakKleur = welt === 2 ? '#4a2a22' : welt === 4 ? '#3a3036' : '#333338';
  const gebouw = (x, y, b, d, h) => {
    gevel.push(S(rondeDoos(b, h / 2, d, 0.08, 2), th.gevels[Math.floor(r() * th.gevels.length)], wx(x), h / 2, wz(y)));
    if (th.dak === 'zadel') props.push(S(prisma(b + 0.08, 0.45 + b * 0.12, d + 0.08), dakKleur, wx(x), h + 0.45 + b * 0.12, wz(y), { r: [0, r() < 0.5 ? 0 : Math.PI / 2, 0] }));
    else if (th.dak === 'zaag') for (let i = -1; i <= 1; i++) props.push(S(prisma(d * 0.95, 0.3, b * 0.31), '#3a3a3e', wx(x + i * b * 0.62), h + 0.3, wz(y), { r: [0, Math.PI / 2, 0] }));
    else {
      props.push(S(rondeDoos(b + 0.05, 0.08, d + 0.05, 0.04), '#2c2b2e', wx(x), h + 0.06, wz(y)));
      if (r() < 0.6) props.push(S(rondeDoos(0.3, 0.2, 0.25, 0.06), '#5a5a60', wx(x + tussen(-0.5, 0.5)), h + 0.3, wz(y + tussen(-0.4, 0.4))));
      if (r() < 0.25) props.push(S(bol(8, 6), '#ff2a1a', wx(x), h + 0.2, wz(y), { s: 0.08, e: 2 }));
    }
  };
  const bomenKans = th.extra === 'bomen' ? 0.45 : 0.12;
  const zones = [
    { x0: -18, x1: 50, y0: -17.5, y1: -4.9, f: 1 },
    { x0: -18, x1: -4.9, y0: -4.9, y1: 28.9, f: 0.75 },
    { x0: 36.9, x1: 50, y0: -4.9, y1: 28.9, f: 0.75 },
    { x0: -18, x1: 50, y0: 28.9, y1: 37, f: 0.35 },
  ];
  for (const z of zones) for (let x = z.x0 + 1.7; x < z.x1 - 1.4; x += 3.4) for (let y = z.y0 + 1.7; y < z.y1 - 1.4; y += 3.4) {
    const px = x + tussen(-0.25, 0.25), py = y + tussen(-0.25, 0.25);
    if (r() < (z.f < 0.5 ? 0.5 : bomenKans)) { maakBoom(props, px, py, tussen(0.9, 1.3)); continue; }
    if (th.extra === 'haven' && z.y1 < 0 && r() < 0.35) {
      const kl = ['#b03a2e', '#c27b1a', '#3d6b3a', '#7a2e5a', '#8a8a8a'];
      const lagen = 1 + Math.floor(r() * 3), rot = r() < 0.5 ? 0 : Math.PI / 2;
      for (let i = 0; i < lagen; i++) props.push(S(rondeDoos(1.3, 0.5, 0.55, 0.05), kl[Math.floor(r() * kl.length)], wx(px), 0.5 + i * 1.0, wz(py), { r: [0, rot, 0] }));
      continue;
    }
    gebouw(px, py, tussen(1.1, 1.5), tussen(1.1, 1.5), tussen(th.hoog[0], th.hoog[1]) * z.f);
  }
  // Bomenrij langs de boulevard en lantaarns ver weg doen de rest.
  for (let x = -2; x <= 34; x += 3.6) { maakBoom(props, x, -4.4, 1); }
  for (let y = 1; y <= 23; y += 3.6) { maakBoom(props, -4.4, y, 1); maakBoom(props, 36.4, y, 1); }
  // Iets eigens per wijk, achter het veld.
  if (th.extra === 'haven') {
    for (const [x, rot] of [[-6, 0.3], [12, -0.2], [30, 0.5]]) {
      const y = -21, hgt = 9;
      for (const a of [-1, 1]) for (const b of [-1, 1]) props.push(S(rondeDoos(0.15, hgt / 2, 0.15, 0.05), '#c0392b', wx(x + a * 1.2), hgt / 2, wz(y + b * 1.2)));
      props.push(S(rondeDoos(1.5, 0.35, 1.5, 0.08), '#e8e4da', wx(x), hgt + 0.3, wz(y)));
      props.push(S(rondeDoos(5.5, 0.25, 0.3, 0.06), '#c0392b', wx(x) + Math.cos(rot) * 2.5, hgt + 0.9, wz(y) - Math.sin(rot) * 2.5, { r: [0, rot, 0] }));
      props.push(S(bol(8, 6), '#ff2a1a', wx(x), hgt + 1.4, wz(y), { s: 0.18, e: 2 }));
    }
  } else if (th.extra === 'kerk') {
    props.push(S(rondeDoos(1.3, 4.5, 1.3, 0.1), '#6b4a3c', wx(14), 4.5, wz(-10)));
    props.push(S(new THREE.CylinderGeometry(0, 1.25, 1, 4), '#2e3a36', wx(14), 10.6, wz(-10), { r: [0, Math.PI / 4, 0], s: [1, 3.2, 1] }));
    props.push(S(cil(0.5, 0.5, 20), '#ffe0a0', wx(14), 7.3, wz(-8.68), { r: [Math.PI / 2, 0, 0], s: [1, 0.04, 1], e: 1 }));
    props.push(S(rondeDoos(2.4, 2.2, 1.6, 0.1), '#6b4a3c', wx(14), 2.2, wz(-13)));
    props.push(S(prisma(2.5, 0.9, 1.7), '#2e3a36', wx(14), 5.3, wz(-13), { r: [0, Math.PI / 2, 0] }));
  } else if (th.extra === 'fabriek') {
    for (const [x, y, hgt] of [[4, -9, 11], [9, -12, 13], [26, -10, 10]]) {
      for (let i = 0; i < 5; i++) props.push(S(cil(0.55 - i * 0.03, 0.58 - i * 0.03, 16), i % 2 ? '#e8e4da' : '#b03a2e', wx(x), (i + 0.5) * hgt / 5, wz(y), { s: [1, hgt / 5, 1] }));
      props.push(S(bol(8, 6), '#ff2a1a', wx(x), hgt + 0.15, wz(y), { s: 0.15, e: 2 }));
    }
    for (const [x, y] of [[17, -9], [20.5, -9]]) {
      props.push(S(cil(1.5, 1.5, 24), '#8a8a90', wx(x), 1.3, wz(y), { s: [1, 2.6, 1] }));
      props.push(S(halfBol(24), '#9a9aa0', wx(x), 2.6, wz(y), { s: [1.5, 0.5, 1.5] }));
    }
  }
  const uvGevel = (x, y, z, nx, ny, nz) => Math.abs(ny) > 0.6 ? [0.01, 0.01] : [(Math.abs(nx) > Math.abs(nz) ? z : x) / 8, y / 7.2];
  return { gevelGeo: samen(gevel, uvGevel), propGeo: samen(props) };
}

function canvasTex(b, h, teken) {
  const c = document.createElement('canvas'); c.width = b; c.height = h;
  teken(c.getContext('2d'), b, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const grijs = v => { const n = Math.round(klem(v, 0, 1) * 255); return `rgb(${n},${n},${n})`; };

// Straten: gevonden uit de rijen geparkeerde auto's (die staan op de rijbaan), aangevuld met een standaardraster
// waar dat geen huizen raakt. Huizen, pionnen en brandkranen staan zo op de stoep.
function kiesStraten(objecten) {
  const vast = objecten.filter(o => !o.pad);
  const kost = (as, c) => {
    let k = 0;
    for (const o of vast) {
      const d = Math.abs((as === 'x' ? o.x : o.y) - c);
      if (o.soort === 'auto' || o.soort === 'bus' || o.soort === 'patrouille') { if (d < STRAAT / 2) k -= 1 - d / STRAAT; }
      else if (d < STRAAT / 2 + o.straal) k += o.soort === 'huis' || o.soort === 'baas' ? 3 : 0.6;
    }
    return k;
  };
  const kies = (as, max, basis) => {
    const lengte = as === 'x' ? B : H, kandidaten = [];
    for (let c = 3; c <= lengte - 3; c += 0.25) kandidaten.push([c, kost(as, c)]);
    const gekozen = [];
    for (const [c, k] of [...kandidaten].sort((a, b) => a[1] - b[1])) {
      if (k > -2.5 || gekozen.length >= max) break;
      if (gekozen.every(g => Math.abs(g - c) >= 6)) gekozen.push(c);
    }
    for (const b of basis) {
      if (gekozen.some(g => Math.abs(g - b) < 5)) continue;
      let best = null, bk = Infinity;
      for (const [c, k] of kandidaten) if (Math.abs(c - b) <= 2 && k + Math.abs(c - b) * 0.1 < bk && gekozen.every(g => Math.abs(g - c) >= 6)) { bk = k + Math.abs(c - b) * 0.1; best = c; }
      if (best != null && bk <= 1) gekozen.push(best);
    }
    return gekozen.sort((a, b) => a - b);
  };
  return { xs: kies('x', 3, [8, 16, 24]), ys: kies('y', 2, [8, 16]) };
}

function tekenGrond(objecten, straten, th) {
  const W = (B + 2 * RAND) * PX, Hp = (H + 2 * RAND) * PX;
  const kc = document.createElement('canvas'); kc.width = W; kc.height = Hp;
  const rc = document.createElement('canvas'); rc.width = W / 4; rc.height = Hp / 4;
  const g = kc.getContext('2d'), r = rc.getContext('2d');
  r.scale(0.25, 0.25);
  const P = v => (v + RAND) * PX, L = v => v * PX;
  const rr = rnd(97 + objecten.length * 31 + Math.round(straten.xs[0] * 10));
  const asfalt = th.straat, stoep = th.stoep, rand = hex(meng(stoep, '#d8d0c0', 0.35));
  const beide = (fn) => { fn(g, 0); fn(r, 1); };
  // Asfalt overal, stoep (blokken) binnen het veld.
  g.fillStyle = asfalt; g.fillRect(0, 0, W, Hp); r.fillStyle = grijs(0.36); r.fillRect(0, 0, W, Hp);
  g.fillStyle = rand; g.fillRect(P(-0.14), P(-0.14), L(B + 0.28), L(H + 0.28)); r.fillStyle = grijs(0.6); r.fillRect(P(-0.14), P(-0.14), L(B + 0.28), L(H + 0.28));
  g.fillStyle = stoep; g.fillRect(P(0), P(0), L(B), L(H)); r.fillStyle = grijs(0.82); r.fillRect(P(0), P(0), L(B), L(H));
  // Bestrating per wijk: haven tegels, oude stad klinkers, industrie betonplaten, villapark gazons.
  const tegels = (m, n) => {
    g.globalAlpha = 0.2; g.fillStyle = '#000000';
    for (let x = 0; x <= B; x += m) g.fillRect(P(x) - 1, P(0), 2, L(H));
    for (let y = 0; y <= H; y += m) g.fillRect(P(0), P(y) - 1, L(B), 2);
    for (let i = 0; i < n; i++) { g.fillStyle = rr() < 0.5 ? '#000000' : '#ffffff'; g.globalAlpha = 0.03 + rr() * 0.06; g.fillRect(P(Math.floor(rr() * B / m) * m), P(Math.floor(rr() * H / m) * m), L(m), L(m)); }
    g.globalAlpha = 1;
  };
  if (th.extra === 'kerk') {
    const bw = 0.3, bh = 0.15;
    for (let y = 0, j = 0; y < H; y += bh, j++) for (let x = (j % 2) * bw / 2 - bw; x < B; x += bw) {
      g.fillStyle = hex(meng(stoep, rr() < 0.5 ? '#8a4a32' : '#3a2a24', 0.15 + rr() * 0.25));
      g.fillRect(P(x) + 1, P(y) + 1, L(bw) - 2, L(bh) - 2);
    }
  } else if (th.extra === 'fabriek') {
    tegels(2, 120);
    g.globalAlpha = 0.35; g.fillStyle = '#0c0a08';
    for (let i = 0; i < 26; i++) { g.beginPath(); g.ellipse(P(rr() * B), P(rr() * H), L(0.3 + rr() * 0.7), L(0.2 + rr() * 0.4), rr() * 3, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
  } else tegels(0.6, 900);
  // Wegen: eerst de stoepranden (breder), dan het asfalt erover.
  const padden = objecten.filter(o => Array.isArray(o.pad) && o.pad.length >= 2);
  const wegen = (ctx, breedte, kleurStr) => {
    ctx.fillStyle = kleurStr; ctx.strokeStyle = kleurStr;
    for (const x of straten.xs) ctx.fillRect(P(x - breedte / 2), 0, L(breedte), Hp);
    for (const y of straten.ys) ctx.fillRect(0, P(y - breedte / 2), W, L(breedte));
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.lineWidth = L(breedte - STRAAT + PADSTRAAT);
    for (const o of padden) { ctx.beginPath(); o.pad.forEach((p, i) => (i ? ctx.lineTo(P(p.x), P(p.y)) : ctx.moveTo(P(p.x), P(p.y)))); ctx.closePath(); ctx.stroke(); }
  };
  wegen(g, STRAAT + 0.3, rand); wegen(r, STRAAT + 0.3, grijs(0.6));
  wegen(g, STRAAT, asfalt); wegen(r, STRAAT, grijs(0.36));
  // Villapark: gazons midden in de blokken, met een stoep langs de straat.
  if (th.extra === 'bomen') {
    const xs = [0, ...straten.xs, B], ys = [0, ...straten.ys, H], m = STRAAT / 2 + 0.9;
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
      const x0 = xs[i] + (i ? m : 0.9), x1 = xs[i + 1] - (i < xs.length - 2 ? m : 0.9), y0 = ys[j] + (j ? m : 0.9), y1 = ys[j + 1] - (j < ys.length - 2 ? m : 0.9);
      if (x1 - x0 < 1 || y1 - y0 < 1) continue;
      g.fillStyle = '#25381f'; g.fillRect(P(x0), P(y0), L(x1 - x0), L(y1 - y0));
      for (let k = 0; k < 500; k++) { g.fillStyle = rr() < 0.5 ? '#2f4a26' : '#1c2c18'; g.fillRect(P(x0 + rr() * (x1 - x0)), P(y0 + rr() * (y1 - y0)), 3, 3); }
      g.strokeStyle = '#3c5a2e'; g.lineWidth = L(0.18); g.strokeRect(P(x0), P(y0), L(x1 - x0), L(y1 - y0));
      r.fillStyle = grijs(0.95); r.fillRect(P(x0), P(y0), L(x1 - x0), L(y1 - y0));
    }
  }
  // Industrie: geel-zwarte schrikstrepen langs de stoeprand.
  if (th.extra === 'fabriek') {
    g.save(); g.globalAlpha = 0.75;
    const streep = (x, y, b, h) => { g.save(); g.beginPath(); g.rect(P(x), P(y), L(b), L(h)); g.clip(); g.fillStyle = '#e0a800'; g.fillRect(P(x), P(y), L(b), L(h)); g.fillStyle = '#1a1a1a'; for (let t = -40; t < 40 + (b + h) * 2; t += 0.5) { g.beginPath(); g.moveTo(P(x + t), P(y)); g.lineTo(P(x + t + 0.25), P(y)); g.lineTo(P(x + t + 0.25 - h - b), P(y + h + b)); g.lineTo(P(x + t - h - b), P(y + h + b)); g.fill(); } g.restore(); };
    for (const x of straten.xs) for (const k of [-1, 1]) streep(x + k * (STRAAT / 2 + 0.15) - 0.1, 0, 0.2, H);
    g.restore();
  }
  // Korrel in het asfalt.
  for (let i = 0; i < 9000; i++) { g.fillStyle = rr() < 0.5 ? '#000000' : '#ffffff'; g.globalAlpha = 0.04 + rr() * 0.05; const s = 1 + rr() * 3; g.fillRect(rr() * W, rr() * Hp, s, s); }
  g.globalAlpha = 1;
  // Plassen op de rijbaan: donkerder en spiegelglad.
  const plas = (x, y, b, h) => beide((ctx, ruw) => {
    ctx.save(); ctx.translate(P(x), P(y)); ctx.scale(L(b), L(h)); ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.restore();
    if (ruw) { ctx.fillStyle = grijs(0.04); ctx.fill(); } else { ctx.globalAlpha = 0.45; ctx.fillStyle = '#0a0a10'; ctx.fill(); ctx.globalAlpha = 1; }
  });
  for (const x of straten.xs) for (let i = 0; i < 4; i++) plas(x + (rr() - 0.5) * 1.6, rr() * H, 0.3 + rr() * 0.5, 0.6 + rr() * 1.2);
  for (const y of straten.ys) for (let i = 0; i < 4; i++) plas(rr() * B, y + (rr() - 0.5) * 1.6, 0.6 + rr() * 1.2, 0.3 + rr() * 0.4);
  // Middenstreep, kruispunten leeg, zebrapaden en putdeksels.
  const lijn = '#e6dcc0';
  g.fillStyle = lijn; g.globalAlpha = 0.8;
  for (const x of straten.xs) for (let y = -RAND; y < H + RAND; y += 1.4) g.fillRect(P(x - 0.05), P(y), L(0.1), L(0.8));
  for (const y of straten.ys) for (let x = -RAND; x < B + RAND; x += 1.4) g.fillRect(P(x), P(y - 0.05), L(0.8), L(0.1));
  g.globalAlpha = 1;
  g.fillStyle = asfalt;
  for (const x of straten.xs) for (const y of straten.ys) g.fillRect(P(x - STRAAT / 2), P(y - STRAAT / 2), L(STRAAT), L(STRAAT));
  g.fillStyle = lijn; g.globalAlpha = 0.85;
  for (const x of straten.xs) for (const y of straten.ys) for (const k of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const o = -STRAAT / 2 + 0.12 + i * 0.4;
      g.fillRect(P(x + o), P(y + k * (STRAAT / 2 + 0.25) - (k < 0 ? 0.9 : 0)), L(0.22), L(0.9));
      g.fillRect(P(x + k * (STRAAT / 2 + 0.25) - (k < 0 ? 0.9 : 0)), P(y + o), L(0.9), L(0.22));
    }
  }
  // Boulevard rond het veld: onderbroken streep.
  g.globalAlpha = 0.6;
  for (let x = -RAND; x < B + RAND; x += 1.4) { g.fillRect(P(x), P(-2.1), L(0.8), L(0.1)); g.fillRect(P(x), P(H + 2), L(0.8), L(0.1)); }
  for (let y = -RAND; y < H + RAND; y += 1.4) { g.fillRect(P(-2.1), P(y), L(0.1), L(0.8)); g.fillRect(P(B + 2), P(y), L(0.1), L(0.8)); }
  g.globalAlpha = 1;
  for (const x of straten.xs) for (let i = 0; i < 2; i++) {
    const y = 3 + rr() * (H - 6);
    g.fillStyle = '#1a1a1e'; g.beginPath(); g.arc(P(x + 0.7), P(y), L(0.28), 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#4a4a50'; g.lineWidth = L(0.05); g.stroke();
  }
  const kaart = new THREE.CanvasTexture(kc); kaart.colorSpace = THREE.SRGBColorSpace;
  const ruw = new THREE.CanvasTexture(rc);
  return { kaart, ruw };
}

function lampPlekken(objecten, rivalen, start, straten) {
  const uit = [];
  const vrij = (x, y) => {
    if (start && Math.hypot(x - start.x, y - start.y) < 1.6) return false;
    for (const o of objecten) {
      if (Array.isArray(o.pad) && o.pad.length >= 2) { for (let i = 0; i < o.pad.length; i++) if (lijnAfstand(x, y, o.pad[i], o.pad[(i + 1) % o.pad.length]) < 1.2) return false; }
      else if (Math.hypot(x - o.x, y - o.y) < o.straal + 0.45) return false;
    }
    for (const r of rivalen) if (Math.hypot(x - r.x, y - r.y) < r.straal + 0.5) return false;
    return true;
  };
  const af = STRAAT / 2 + 0.32;
  for (const sx of straten.xs) for (let y = 2, i = 0; y <= 22; y += 4, i++) {
    if (straten.ys.some(sy => Math.abs(sy - y) < 2.2)) continue;
    const k = i % 2 ? 1 : -1, x = sx + k * af;
    if (vrij(x, y)) uit.push({ x, y, yaw: k > 0 ? Math.PI : 0, binnen: true });
  }
  for (const sy of straten.ys) for (let x = 2, i = 0; x <= 30; x += 4, i++) {
    if (straten.xs.some(sx => Math.abs(sx - x) < 2.2)) continue;
    const k = i % 2 ? 1 : -1, y = sy + k * af;
    if (vrij(x, y)) uit.push({ x, y, yaw: k * Math.PI / 2, binnen: true });
  }
  for (let x = 2; x <= 30; x += 5) {
    if (straten.xs.some(sx => Math.abs(sx - x) < STRAAT / 2 + 0.5)) continue;
    uit.push({ x, y: -0.45, yaw: Math.PI / 2, binnen: false }, { x, y: H + 0.45, yaw: -Math.PI / 2, binnen: false });
  }
  for (let y = 2; y <= 22; y += 5) {
    if (straten.ys.some(sy => Math.abs(sy - y) < STRAAT / 2 + 0.5)) continue;
    uit.push({ x: -0.45, y, yaw: Math.PI, binnen: false }, { x: B + 0.45, y, yaw: 0, binnen: false });
  }
  return uit;
}

// GLSL: periodieke waardenruis voor de vlammenrand en de gloed.
const RUIS = `
uniform float uTijd; uniform vec3 uA; uniform vec3 uB; uniform float uSterkte;
varying vec2 vUv;
float hs(vec2 p, float per) { p.x = mod(p.x, per); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ruis(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hs(i, per), hs(i + vec2(1.0, 0.0), per), f.x), mix(hs(i + vec2(0.0, 1.0), per), hs(i + vec2(1.0, 1.0), per), f.x), f.y);
}`;
const UV_VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const VLAM_FRAG = RUIS + `
void main() {
  float y = vUv.y;
  float n = ruis(vec2(vUv.x * 30.0, y * 2.2 - uTijd * 2.6), 30.0) * 0.62 + ruis(vec2(vUv.x * 64.0, y * 4.6 - uTijd * 4.2), 64.0) * 0.38;
  float tong = n * 1.2 - y * 1.15 + 0.08;
  float a = smoothstep(0.0, 0.2, tong) * (1.0 - smoothstep(0.82, 1.0, y));
  vec3 c = mix(uA, uB, clamp(tong * 1.7, 0.0, 1.0));
  gl_FragColor = vec4(c * uSterkte, a);
  #include <colorspace_fragment>
}`;
const GLOED_FRAG = RUIS + `
uniform float uR; uniform float uBuiten;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float d = length(q) * uBuiten - uR;
  if (d < 0.0) discard;
  float breed = uBuiten - uR;
  float n = ruis(vec2((atan(q.y, q.x) / 6.2831853 + 0.5) * 40.0, uTijd * 1.8), 40.0);
  float g = exp(-d / (breed * 0.3)) * (0.65 + 0.7 * n) * (1.0 - smoothstep(breed * 0.7, breed, d));
  vec3 c = mix(uA, uB, clamp(g * 1.4 - 0.25, 0.0, 1.0));
  gl_FragColor = vec4(c * uSterkte, clamp(g, 0.0, 1.0));
  #include <colorspace_fragment>
}`;

export function maakWereld(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, stencil: true, powerPreference: 'high-performance' });
    if (!renderer.getContext()) throw new Error('geen WebGL');
  } catch { return null; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // Zuinige stand op aanraakschermen (iPad 9): pixelRatio hoogstens 1,5; bij aanhoudend trage beelden schaduw uit en 1,0.
  const aanraak = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || navigator.maxTouchPoints > 0;
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const pmrem = new THREE.PMREMGenerator(renderer);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#000000', 30, 80);
  const camera = new THREE.PerspectiveCamera(BEELDHOEK, 4 / 3, 0.3, 160);
  const hemi = new THREE.HemisphereLight('#6070a0', '#2a1c14', 1.0); scene.add(hemi);
  const zon = new THREE.DirectionalLight('#a8b0ff', 1.6);
  const zonRichting = new THREE.Vector3(-0.55, 0.75, 0.42).normalize(); // van linksvoor: gevels naar de camera krijgen licht, schaduw valt naar achteren
  zon.castShadow = true;
  zon.shadow.mapSize.set(1024, 1024);
  zon.shadow.bias = -0.0006; zon.shadow.normalBias = 0.03;
  scene.add(zon, zon.target);

  const geoms = [], mats = [], texs = [];
  const geo = g => { geoms.push(g); return g; };
  const mat = m => { mats.push(m); return m; };
  const tex = t => { texs.push(t); return t; };
  const tijdU = { value: 0 };
  // Stencil: 1 = gatopening. Grond en grondlichtjes tekenen daar niet, zodat elk gat diepte krijgt.
  const nietInGat = { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp };

  // Eén materiaal voor alle modellen: vertexkleur, tint per exemplaar alleen op de tintbare delen, gloei met knipperen.
  const objMat = mat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1 }));
  objMat.onBeforeCompile = sh => {
    sh.uniforms.uTijd = tijdU;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nattribute float gloei;\nvarying float vGloei;')
      .replace('#include <color_vertex>', `vColor = vec3(1.0);
        #ifdef USE_COLOR
          vColor *= color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vColor *= mix(vec3(1.0), instanceColor, tint);
        #endif
        vGloei = gloei;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTijd;\nvarying float vGloei;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (vGloei > 0.5) {
          float k = 1.0;
          if (vGloei > 3.5) k = 0.55 + 0.45 * sin(uTijd * 31.0) * sin(uTijd * 17.0);
          else if (vGloei > 2.5) k = 0.08 + step(0.0, -sin(uTijd * 8.0));
          else if (vGloei > 1.5) k = 0.08 + step(0.0, sin(uTijd * 8.0));
          totalEmissiveRadiance += vColor * k * 2.2;
        }`);
  };
  objMat.customProgramCacheKey = () => 'slokgat-obj';

  // ── Grond: veld met straten (textuur per level), donkere vlakte erbuiten, stoeprand om het veld ──
  const grondMat = mat(new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, ...nietInGat }));
  const grond = new THREE.Mesh(geo(new THREE.PlaneGeometry(B + 2 * RAND, H + 2 * RAND).rotateX(-Math.PI / 2)), grondMat);
  grond.receiveShadow = true; grond.renderOrder = -5; scene.add(grond);
  const vlakteMat = mat(new THREE.MeshStandardMaterial({ roughness: 0.9, ...nietInGat }));
  const vlakte = new THREE.Mesh(geo(new THREE.PlaneGeometry(220, 220).rotateX(-Math.PI / 2)), vlakteMat);
  vlakte.position.y = -0.02; vlakte.receiveShadow = true; vlakte.renderOrder = -5; scene.add(vlakte);
  let grondTex = null;

  // ── Gebouwen rondom (per wijk opnieuw) ──
  const gevelTex = tex(canvasTex(256, 256, (g, b) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, b, b);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { g.fillStyle = '#151a24'; g.fillRect(i * 32 + 9, j * 32 + 9, 14, 15); }
  }));
  gevelTex.wrapS = gevelTex.wrapT = THREE.RepeatWrapping; gevelTex.anisotropy = aniso;
  let lichtTex = null;
  const gevelMat = mat(new THREE.MeshStandardMaterial({ vertexColors: true, map: gevelTex, emissive: '#ffffff', emissiveIntensity: 1.5, roughness: 0.85 }));
  const decorMeshes = [];

  // ── Gaten: masker (stencil), put met gloeiende wand, gloeiende lip, gloed op de grond en vlammenrand ──
  const maskerMat = mat(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp, stencilFail: THREE.ReplaceStencilOp, stencilZFail: THREE.ReplaceStencilOp }));
  const maskerGeo = geo(new THREE.CircleGeometry(1, 56).rotateX(-Math.PI / 2));
  const putGeo = geo(new THREE.LatheGeometry([new THREE.Vector2(1, 0), new THREE.Vector2(1, -1), new THREE.Vector2(0.001, -1)], 56));
  const putTex = tex(canvasTex(4, 128, (g, b, h) => {
    g.fillStyle = '#000000'; g.fillRect(0, 0, b, h);
    const gr = g.createLinearGradient(0, h, 0, h - 22); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.35, '#6a3a20'); gr.addColorStop(1, '#000000');
    g.fillStyle = gr; g.fillRect(0, h - 22, b, 22);
  }));
  const lipGeo = geo(new THREE.TorusGeometry(1, 0.085, 10, 64).rotateX(Math.PI / 2));
  const vierkant = geo(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2));
  const vlamGeo = geo(new THREE.CylinderGeometry(1, 1, 1, 64, 1, true));
  function maakGat(kA, kB) {
    const groep = new THREE.Group();
    const masker = new THREE.Mesh(maskerGeo, maskerMat); masker.renderOrder = -10; masker.position.y = 0.003;
    const putMat = mat(new THREE.MeshBasicMaterial({ map: putTex, color: kleur(kA), side: THREE.DoubleSide, fog: false }));
    const put = new THREE.Mesh(putGeo, putMat);
    const lipMat = mat(new THREE.MeshStandardMaterial({ color: '#1b1412', roughness: 0.4, metalness: 0.2, emissive: kA, emissiveIntensity: 1.2 }));
    const lip = new THREE.Mesh(lipGeo, lipMat); lip.castShadow = true;
    const uni = () => ({ uTijd: tijdU, uA: { value: kleur(kA) }, uB: { value: kleur(kB) }, uSterkte: { value: 1 } });
    const gloedMat = mat(new THREE.ShaderMaterial({ uniforms: { ...uni(), uR: { value: 1 }, uBuiten: { value: 2 } }, vertexShader: UV_VERT, fragmentShader: GLOED_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const gloed = new THREE.Mesh(vierkant, gloedMat); gloed.position.y = 0.015;
    const vlamMat = mat(new THREE.ShaderMaterial({ uniforms: uni(), vertexShader: UV_VERT, fragmentShader: VLAM_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    const vlam = new THREE.Mesh(vlamGeo, vlamMat);
    groep.add(masker, put, lip, gloed, vlam);
    scene.add(groep);
    return {
      groep, x: 0, y: 0, R: 0, flare: 0,
      zet(x, y, R, sterkte, rustig) {
        this.x = x; this.y = y; this.R = R;
        groep.visible = R > 0.01;
        if (!groep.visible) return;
        groep.position.set(wx(x), 0, wz(y));
        masker.scale.set(R, 1, R);
        put.scale.set(R, 1.4 + 2 * R, R);
        lip.scale.setScalar(R + 0.02);
        const buiten = R + 0.45 + 0.3 * R;
        gloed.scale.set(buiten, 1, buiten);
        gloedMat.uniforms.uR.value = R; gloedMat.uniforms.uBuiten.value = buiten;
        const hv = 0.22 + 0.17 * R;
        vlam.scale.set(R + 0.03, hv, R + 0.03); vlam.position.y = hv / 2;
        gloedMat.uniforms.uSterkte.value = sterkte; vlamMat.uniforms.uSterkte.value = sterkte * (rustig ? 0.8 : 1);
        lipMat.emissiveIntensity = 0.9 + 0.8 * (sterkte - 1);
      },
    };
  }
  // Eén gat per spelerkleur (samen spelen); kleur 0 is het gewone spelergat.
  const spelerGaten = SPELERS.map(k => maakGat(...k));
  let spelerGat = spelerGaten[0];
  const rivaalGaten = RIVAAL.map(k => maakGat(...k));

  // ── Modellen (eenmalig) ──
  const modelGeo = {};
  const modelVan = soort => modelGeo[soort] || (modelGeo[soort] = geo(({ pion: maakPion, brandkraan: maakBrandkraan, auto: maakAuto, bus: maakBus, huis: maakHuis, bom: maakBom, stekelbal: maakStekelbal, patrouille: maakPatrouille }[soort] || maakPion)()));
  const lampGeo = geo(maakLamp());
  const decalGeo = geo(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
  const zachtRond = (kern, buiten) => tex(canvasTex(128, 128, (g, b) => {
    const gr = g.createRadialGradient(b / 2, b / 2, 0, b / 2, b / 2, b / 2);
    gr.addColorStop(0, kern); gr.addColorStop(0.4, kern.replace(/[\d.]+\)$/, '0.35)')); gr.addColorStop(1, buiten); g.fillStyle = gr; g.fillRect(0, 0, b, b);
  }));
  const gloedTex = zachtRond('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
  const ringTex = tex(canvasTex(128, 128, (g, b) => {
    g.strokeStyle = '#ffffff'; g.lineWidth = 10; g.shadowColor = '#ffffff'; g.shadowBlur = 14;
    g.beginPath(); g.arc(b / 2, b / 2, b / 2 - 16, 0, Math.PI * 2); g.stroke();
    g.setLineDash([10, 9]); g.lineWidth = 4; g.beginPath(); g.arc(b / 2, b / 2, b / 2 - 30, 0, Math.PI * 2); g.stroke();
  }));
  const decalMat = mat(new THREE.MeshBasicMaterial({ map: gloedTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...nietInGat }));
  const waarschuwMat = mat(new THREE.MeshBasicMaterial({ map: ringTex, color: '#ff2a14', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...nietInGat }));
  const lampPuntMat = mat(new THREE.PointsMaterial({ map: gloedTex, color: '#ffbe6a', size: 1.5, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));

  // ── Deeltjes: brokjes, stof/rook en een flits ──
  const BROK_N = 110, ROOK_N = 64;
  const brokken = new THREE.InstancedMesh(geo(samen([S(rondeDoos(0.5, 0.5, 0.5, 0.15, 2), '#ffffff', 0, 0, 0, { t: 1 })])), objMat, BROK_N);
  const rookMat = mat(new THREE.MeshStandardMaterial({ roughness: 1, transparent: true, opacity: 0.78, depthWrite: false }));
  const rook = new THREE.InstancedMesh(geo(new THREE.IcosahedronGeometry(1, 1)), rookMat, ROOK_N);
  const nulM = new THREE.Matrix4().makeScale(0, 0, 0), wit = kleur('#ffffff');
  for (const [m, n] of [[brokken, BROK_N], [rook, ROOK_N]]) { for (let i = 0; i < n; i++) { m.setMatrixAt(i, nulM); m.setColorAt(i, wit); } m.frustumCulled = false; scene.add(m); }
  brokken.castShadow = true;
  const deeltjes = { brok: Array.from({ length: BROK_N }, () => ({ t: 0, duur: 1 })), rook: Array.from({ length: ROOK_N }, () => ({ t: 0, duur: 1 })), bi: 0, ri: 0 };
  const flits = new THREE.Sprite(mat(new THREE.SpriteMaterial({ map: gloedTex, color: '#ffc070', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
  flits.visible = false; scene.add(flits);
  let flitsT0 = -9;

  // ── Thema per wijk ──
  let themaWelt = 0, th = THEMA[1], envRT = null;
  const envScene = new THREE.Scene();
  const envGeo = geo(new THREE.SphereGeometry(50, 32, 16));
  envScene.add(new THREE.Mesh(envGeo, mat(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false }))));
  function zetThema(welt) {
    themaWelt = welt;
    const w = (Array.isArray(WERELDEN) && WERELDEN[welt - 1]) || {};
    th = { ...(THEMA[welt] || THEMA[1]) };
    for (const k of ['hemel', 'straat', 'accent']) if (isHex(w[k])) th[k] = w[k];
    // Avond: de hemelkleur van de wijk wordt de nevel; donker genoeg gehouden voor de lantaarns.
    const nevel = meng(th.hemel, '#0c0a16', 0.45);
    scene.background = nevel; scene.fog.color.copy(nevel);
    hemi.color.copy(meng(th.hemel, '#5a6cb0', 0.6)); hemi.groundColor.set('#2a1c14');
    zon.color.copy(meng('#a8b0ff', th.accent, 0.18));
    vlakteMat.color.copy(meng(th.stoep, '#000000', 0.45));
    // Omgevingslicht: donkere zenit, warme gloed in het noorden (die spiegelt in het natte asfalt).
    const zenit = meng(th.hemel, '#0a0e22', 0.5), horizon = meng(th.hemel, th.accent, 0.35), lob = meng(th.accent, '#ff7050', 0.4).multiplyScalar(1.6), onder = kleur('#0b0a0e');
    const p = envGeo.attributes.position, c = new THREE.Color(), d = new THREE.Vector3(), lobRicht = new THREE.Vector3(0, 0.75, -1).normalize(), kl = [];
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i).normalize();
      if (d.y >= 0) c.copy(horizon).lerp(zenit, Math.pow(d.y, 0.5)); else c.copy(horizon).multiplyScalar(0.4).lerp(onder, Math.min(1, -d.y * 4));
      const f = Math.pow(Math.max(0, d.dot(lobRicht)), 5); c.r += lob.r * f; c.g += lob.g * f; c.b += lob.b * f;
      kl.push(c.r, c.g, c.b);
    }
    envGeo.setAttribute('color', new THREE.Float32BufferAttribute(kl, 3));
    if (envRT) envRT.dispose();
    envRT = pmrem.fromScene(envScene, 0.03);
    scene.environment = envRT.texture;
    // Verlichte ramen: per wijk een eigen patroon.
    if (lichtTex) lichtTex.dispose();
    const r = rnd(welt * 131 + 7);
    lichtTex = canvasTex(256, 256, (g, b) => {
      g.fillStyle = '#000000'; g.fillRect(0, 0, b, b);
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (r() < 0.42) { g.fillStyle = ['#ffcf7a', '#ffb860', '#ffe2a8', '#ff9a4a'][Math.floor(r() * 4)]; g.fillRect(i * 32 + 9, j * 32 + 9, 14, 15); }
    });
    lichtTex.wrapS = lichtTex.wrapT = THREE.RepeatWrapping; lichtTex.anisotropy = aniso;
    gevelMat.emissiveMap = lichtTex; gevelMat.needsUpdate = true;
    for (const m of decorMeshes) { scene.remove(m); m.geometry.dispose(); }
    decorMeshes.length = 0;
    const { gevelGeo, propGeo } = maakDecor(welt, th);
    const gm = new THREE.Mesh(gevelGeo, gevelMat), pm = new THREE.Mesh(propGeo, objMat);
    for (const m of [gm, pm]) { m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); decorMeshes.push(m); }
    bouwGrond(rondeObjecten);
    if (!rondeSleutel) ruimRondeOp(); // menulantaarns horen bij de oude straten
  }
  let rondeObjecten = [], straten = kiesStraten([]);
  function bouwGrond(objecten) {
    straten = kiesStraten(objecten);
    if (grondTex) { grondTex.kaart.dispose(); grondTex.ruw.dispose(); }
    grondTex = tekenGrond(objecten, straten, th);
    grondTex.kaart.anisotropy = aniso; grondTex.ruw.anisotropy = aniso;
    grondMat.map = grondTex.kaart; grondMat.roughnessMap = grondTex.ruw; grondMat.needsUpdate = true;
  }

  // ── Camera: volgt het gat zacht, zoomt uit per trap, blijft bij het veld ──
  const richting = new THREE.Vector3(0, Math.sin(KANTEL), Math.cos(KANTEL));
  let camX = B / 2, camY = H / 2, camD = camAfstand(0.6), schokT = -9, schokA = 0;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3();
  function zetCamera(x, y, d) {
    camera.position.set(wx(x), 0, wz(y)).addScaledVector(richting, d);
    camera.lookAt(wx(x), 0, wz(y)); camera.updateMatrixWorld();
  }
  function grondPunt(nx, ny) {
    _a.set(nx, ny, 0.5).unproject(camera).sub(camera.position).normalize();
    const t = _a.y < -1e-4 ? -camera.position.y / _a.y : 200;
    return _b.copy(camera.position).addScaledVector(_a, t);
  }
  // Begrenst het kijkpunt zodat het beeld niet ver buiten het veld komt (een strookje stad mag).
  function begrensKijk(x, y, d) {
    zetCamera(B / 2, H / 2, d);
    const l = grondPunt(-1, 0).x - wx(B / 2), rr = grondPunt(1, 0).x - wx(B / 2);
    const v = grondPunt(0, -1).z - wz(H / 2), a = grondPunt(0, 1).z - wz(H / 2);
    const x0 = -3 - l, x1 = B + 3 - rr, y0 = -6 - a, y1 = H + 3.5 - v;
    return [x0 <= x1 ? klem(x, x0, x1) : B / 2, y0 <= y1 ? klem(y, y0, y1) : H / 2];
  }
  let schaduwHalf = 0;
  function zetZon(x, y, d) {
    const half = Math.ceil(d * 0.95 / 2) * 2 + 4;
    if (half !== schaduwHalf) { schaduwHalf = half; Object.assign(zon.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far: 90 }); zon.shadow.camera.updateProjectionMatrix(); }
    const stap = half * 2 / 1024, sx = Math.round(wx(x) / stap) * stap, sz = Math.round(wz(y) / stap) * stap;
    zon.target.position.set(sx, 0, sz); zon.position.set(sx, 0, sz).addScaledVector(zonRichting, 40);
  }

  // ── Ronde ──
  let rondeSleutel = '', vorigeTick = -1, vorigeTrap = 0;
  let soortMeshes = [], lampen = [], lampMesh = null, lampPunten = null, decals = null, waarschuw = null, baas = null;
  const pos = new Map();      // sleutel -> {px, py, cx, cy, yaw}
  const status = new Map();   // id -> laatst geziene status
  const slok = new Map();     // id -> {t0, gat}
  const rivaalWeg = new Map(); // rivaal-id -> t0
  const visR = new Map();     // gat-sleutel -> zichtbare straal
  let spelerWeg = null, popT = -9;
  const opruim = [];
  const objById = new Map(), rivById = new Map();

  function ruimRondeOp() {
    for (const m of opruim) { scene.remove(m); if (m.isInstancedMesh) m.dispose(); if (m.isPoints) m.geometry.dispose(); }
    opruim.length = 0;
    if (baas) { scene.remove(baas.groep); for (const [, g] of baas.delen) g.dispose(); baas = null; }
    soortMeshes = []; lampen = []; lampMesh = lampPunten = decals = waarschuw = null;
    pos.clear(); status.clear(); slok.clear(); rivaalWeg.clear(); visR.clear(); spelerWeg = null;
  }
  function plaatsStatisch(o) {
    const h = (o.id * 2.39996) % 1;
    if (o.soort === 'huis') return (h - 0.5) * 0.3;
    if (o.soort === 'auto' || o.soort === 'bus' || o.soort === 'patrouille') {
      const flip = h < 0.5 ? 0 : Math.PI;
      if (straten.xs.some(x => Math.abs(o.x - x) < STRAAT / 2 + 0.3)) return Math.PI / 2 + flip;
      if (straten.ys.some(y => Math.abs(o.y - y) < STRAAT / 2 + 0.3)) return flip;
      return (h < 0.25 || h > 0.75 ? 0 : Math.PI / 2) + flip;
    }
    if (o.soort === 'baas') return o.naam === 'Tank' ? -0.45 : 0;
    return h * Math.PI * 2;
  }
  function bouwRonde(staat) {
    ruimRondeOp();
    const obj = staat.objecten || [], riv = staat.rivalen || [];
    rondeObjecten = obj;
    bouwGrond(obj);
    // Wat net (anim > 0) is opgeslokt, telt nog als open: dan speelt de slokanimatie ook als de eerste tick al at.
    const vers = d => (d.status !== 'open' && d.anim > 0 ? 'open' : d.status);
    for (const o of obj) { pos.set('o' + o.id, { px: o.x, py: o.y, cx: o.x, cy: o.y, yaw: plaatsStatisch(o) }); status.set(o.id, vers(o)); }
    for (const r of riv) { pos.set('r' + r.id, { px: r.x, py: r.y, cx: r.x, cy: r.y }); status.set('r' + r.id, vers(r)); visR.set('r' + r.id, r.straal); }
    pos.set('g', { px: staat.gat.x, py: staat.gat.y, cx: staat.gat.x, cy: staat.gat.y });
    visR.set('g', staat.gat.straal);
    vorigeTick = staat.tick; vorigeTrap = staat.gat.trap;
    camX = staat.gat.x; camY = staat.gat.y; camD = camAfstand(staat.gat.straal);
    // Eén InstancedMesh per soort.
    const perSoort = new Map();
    for (const o of obj) if (o.soort !== 'baas') { if (!perSoort.has(o.soort)) perSoort.set(o.soort, []); perSoort.get(o.soort).push(o.id); }
    for (const [soort, ids] of perSoort) {
      const m = new THREE.InstancedMesh(modelVan(soort), objMat, ids.length);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      const pal = soort === 'auto' ? AUTO_KLEUR : soort === 'bus' ? BUS_KLEUR : soort === 'huis' ? HUIS_KLEUR : null;
      if (pal) ids.forEach((id, i) => m.setColorAt(i, kleur(pal[(id * 7 + 3) % pal.length])));
      scene.add(m); opruim.push(m); soortMeshes.push({ soort, m, ids, pal });
    }
    const b = obj.find(o => o.soort === 'baas');
    if (b) {
      baas = (b.naam === 'Robot' ? maakRobot : b.naam === 'Hijskraan' ? maakHijskraan : maakTank)();
      baas.id = b.id; baas.naam = b.naam === 'Robot' || b.naam === 'Hijskraan' ? b.naam : 'Tank';
      for (const [ouder, g] of baas.delen) { const m = new THREE.Mesh(g, objMat); m.castShadow = true; m.receiveShadow = true; ouder.add(m); }
      scene.add(baas.groep);
    }
    bouwLampen(obj, riv, staat.gat);
    // Waarschuwingsring onder gevaar en baas.
    const gevaarlijk = obj.filter(o => o.gevaar || o.soort === 'baas');
    waarschuw = new THREE.InstancedMesh(decalGeo, waarschuwMat, Math.max(1, gevaarlijk.length));
    waarschuw.userData.ids = gevaarlijk.map(o => o.id);
    for (let i = 0; i < waarschuw.count; i++) waarschuw.setMatrixAt(i, nulM);
    waarschuw.frustumCulled = false; waarschuw.renderOrder = 1; scene.add(waarschuw); opruim.push(waarschuw);
  }
  // Lantaarns, hun lichtplas en de spiegeling in het natte asfalt.
  function bouwLampen(obj, riv, start) {
    lampen = lampPlekken(obj, riv, start, straten);
    const n = lampen.length;
    lampMesh = new THREE.InstancedMesh(lampGeo, objMat, n); lampMesh.castShadow = true;
    decals = new THREE.InstancedMesh(decalGeo, decalMat, n * 2);
    const pp = new Float32Array(n * 3);
    lampen.forEach((l, i) => {
      l.kx = l.x + Math.cos(l.yaw) * 0.52; l.ky = l.y - Math.sin(l.yaw) * 0.52; l.weg = false; l.val = null;
      lampMesh.setMatrixAt(i, _m.compose(_v.set(wx(l.x), 0, wz(l.y)), _q.setFromAxisAngle(_s.set(0, 1, 0), l.yaw), _s.set(1, 1, 1)));
      zetDecals(i, l);
      pp[i * 3] = wx(l.kx); pp[i * 3 + 1] = 1.86; pp[i * 3 + 2] = wz(l.ky);
    });
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3));
    lampPunten = new THREE.Points(pg, lampPuntMat); lampPunten.frustumCulled = false;
    const warm = kleur('#ffb060');
    for (let i = 0; i < n; i++) { decals.setColorAt(i * 2, warm.clone().multiplyScalar(0.3)); decals.setColorAt(i * 2 + 1, warm.clone().multiplyScalar(0.24)); }
    for (const m of [lampMesh, decals, lampPunten]) { m.frustumCulled = false; scene.add(m); opruim.push(m); }
    decals.renderOrder = 1;
  }
  function zetDecals(i, l, schaal = 1) {
    if (!l || l.weg) { decals.setMatrixAt(i * 2, nulM); decals.setMatrixAt(i * 2 + 1, nulM); return; }
    decals.setMatrixAt(i * 2, _m.compose(_v.set(wx(l.kx), 0.02, wz(l.ky)), _q.identity(), _s.set(3.6 * schaal, 1, 3.6 * schaal)));
    decals.setMatrixAt(i * 2 + 1, _m.compose(_v.set(wx(l.kx), 0.021, wz(l.ky) + 1.5), _q.identity(), _s.set(0.8 * schaal, 1, 3.4 * schaal)));
  }

  // ── Deeltjes ──
  function brok(x, h, y, vx, vh, vy, k, s, duur) {
    const d = deeltjes.brok[deeltjes.bi = (deeltjes.bi + 1) % BROK_N];
    Object.assign(d, { t: duur, duur, x, h, y, vx, vh, vy, s, rx: Math.random() * 6, ry: Math.random() * 6, w: 4 + Math.random() * 8 });
    brokken.setColorAt(deeltjes.bi, k); brokken.instanceColor.needsUpdate = true;
  }
  function wolk(x, h, y, vh, k, s0, s1, duur) {
    const d = deeltjes.rook[deeltjes.ri = (deeltjes.ri + 1) % ROOK_N];
    Object.assign(d, { t: duur, duur, x, h, y, vh, s0, s1, vx: (Math.random() - 0.5) * 0.4, vy: (Math.random() - 0.5) * 0.4 });
    rook.setColorAt(deeltjes.ri, k); rook.instanceColor.needsUpdate = true;
  }
  function spatSlok(x, y, straal, kleuren, hx, hy, rustig) {
    const n = Math.min(16, 4 + Math.round(straal * 9)) >> (rustig ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, sp = 0.6 + Math.random() * 1.4;
      brok(x + Math.cos(a) * straal * 0.5, 0.1 + Math.random() * straal * 0.6, y + Math.sin(a) * straal * 0.5,
        (hx - x) * 1.6 + Math.cos(a) * sp, 2.2 + Math.random() * 2.6, (hy - y) * 1.6 + Math.sin(a) * sp,
        kleur(kleuren[i % kleuren.length]), (0.05 + Math.random() * 0.07) * (0.7 + straal), 0.9);
    }
    const m = (3 + Math.round(straal * 3)) >> (rustig ? 1 : 0);
    for (let i = 0; i < m; i++) {
      const a = Math.random() * Math.PI * 2;
      wolk(x + Math.cos(a) * straal * 0.8, 0.1, y + Math.sin(a) * straal * 0.8, 0.6, kleur('#9a8c7a'), 0.08 * (1 + straal), 0.24 * (1 + straal), 0.6);
    }
  }
  function knal(x, y, rustig, nu) {
    flitsT0 = nu; flits.position.set(wx(x), 0.7, wz(y));
    for (let i = 0; i < (rustig ? 5 : 11); i++) {
      const a = Math.random() * Math.PI * 2, r0 = Math.random() * 0.4;
      wolk(x + Math.cos(a) * r0, 0.3 + Math.random() * 0.4, y + Math.sin(a) * r0, 0.9 + Math.random() * 0.8, kleur(i % 3 ? '#2c2826' : '#4a403a'), 0.3, 0.9 + Math.random() * 0.4, 1.1);
    }
    for (let i = 0; i < (rustig ? 5 : 10); i++) {
      const a = Math.random() * Math.PI * 2, sp = 1.5 + Math.random() * 2.5;
      brok(x, 0.4, y, Math.cos(a) * sp, 3 + Math.random() * 3, Math.sin(a) * sp, kleur(i % 2 ? '#1c1c22' : '#ff6a10'), 0.07 + Math.random() * 0.06, 0.9);
    }
    if (!rustig) { schokT = nu; schokA = 0.28; }
  }
  function werkDeeltjes(dt) {
    let i = 0;
    for (const d of deeltjes.brok) {
      if (d.t > 0) {
        d.t -= dt; d.vh -= 11 * dt; d.x += d.vx * dt; d.h += d.vh * dt; d.y += d.vy * dt; d.rx += d.w * dt; d.ry += d.w * 0.7 * dt;
        const s = d.t > 0 ? d.s * Math.min(1, d.t / d.duur * 3) : 0;
        brokken.setMatrixAt(i, _m.compose(_v.set(wx(d.x), d.h, wz(d.y)), _q.setFromEuler(_e.set(d.rx, d.ry, 0)), _s.set(s, s, s)));
      } else if (d.t > -1) { d.t = -2; brokken.setMatrixAt(i, nulM); }
      i++;
    }
    i = 0;
    for (const d of deeltjes.rook) {
      if (d.t > 0) {
        d.t -= dt; d.h += d.vh * dt; d.x += d.vx * dt; d.y += d.vy * dt;
        const p = 1 - Math.max(0, d.t) / d.duur, s = d.t > 0 ? (d.s0 + (d.s1 - d.s0) * Math.sqrt(p)) * (1 - p * p) : 0;
        rook.setMatrixAt(i, _m.compose(_v.set(wx(d.x), d.h, wz(d.y)), _q.identity(), _s.set(s, s * 0.8, s)));
      } else if (d.t > -1) { d.t = -2; rook.setMatrixAt(i, nulM); }
      i++;
    }
    brokken.instanceMatrix.needsUpdate = true; rook.instanceMatrix.needsUpdate = true;
  }

  // ── Zuinige stand en afmeting ──
  let vorigeTijd = performance.now() / 1000, traag = 0, zuinig = false, afmeting = '', animTijd = 0;
  function zuinigeStand(dt) {
    if (zuinig || dt <= 0) return;
    traag = dt > 0.04 ? traag + dt : Math.max(0, traag - dt * 0.5); // onder ~25 beelden/s, ook bij een 30 Hz-spaarstand niet
    if (traag > 3) {
      zuinig = true; renderer.shadowMap.enabled = false;
      for (const m of mats) m.needsUpdate = true;
      afmeting = '';
    }
  }
  function pasAfmetingAan() {
    const b = canvas.clientWidth || canvas.width || 1024, h = canvas.clientHeight || canvas.height || 768;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const ratio = zuinig ? 1 : Math.min(dpr, aanraak ? 1.5 : 2);
    const sleutel = `${b}x${h}@${ratio}`;
    if (sleutel === afmeting) return;
    afmeting = sleutel;
    renderer.setPixelRatio(ratio);
    renderer.setSize(b, h, false);
    camera.aspect = b / h; camera.clearViewOffset();
    // Het gat staat midden in de ruimte onder de HUD (NDC-midden daarvan is -HUD_DEEL).
    camera.setViewOffset(b, h, 0, -HUD_DEEL * h / 2, b, h);
  }

  // ── Per beeld ──
  const _t = new THREE.Quaternion(), _y = new THREE.Quaternion(), _as = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  function plaats(m, i, x, y, h, yaw, kantel, kx, ky, schaal) {
    _y.setFromAxisAngle(Y, yaw);
    if (kantel) { const l = Math.hypot(kx, ky) || 1; _t.setFromAxisAngle(_as.set(ky / l, 0, -kx / l), kantel); _y.premultiply(_t); }
    m.setMatrixAt(i, _m.compose(_v.set(wx(x), h, wz(y)), _y, _s.set(schaal, schaal, schaal)));
  }

  function toon(staat, opties) {
    const rustig = !!(opties && opties.rustig);
    const nu = performance.now() / 1000, dt = klem(nu - vorigeTijd, 0, 0.1); vorigeTijd = nu;
    zuinigeStand(dt);
    pasAfmetingAan();
    const welt = (staat && staat.welt) || themaWelt || 1;
    if (welt !== themaWelt) zetThema(welt);
    if (!rustig) animTijd += dt;
    tijdU.value = animTijd;

    if (!staat) {
      // Menu: rustige blik over de stad, zonder gaten en dingen.
      for (const g of [...spelerGaten, ...rivaalGaten]) g.groep.visible = false;
      for (const s of soortMeshes) s.m.visible = false;
      if (baas) baas.groep.visible = false;
      if (waarschuw) waarschuw.visible = false;
      // Nog geen ronde: alleen lantaarns, zodat de straat niet leeg oogt.
      if (!lampMesh) bouwLampen([], [], null);
      const x = B / 2 + (rustig ? 0 : 5 * Math.sin(nu * 0.05)), d = 17;
      zetZon(x, 2, d); zetCamera(x, 2, d);
      renderer.render(scene, camera); return;
    }
    for (const s of soortMeshes) s.m.visible = true;
    if (baas) baas.groep.visible = true;
    if (waarschuw) waarschuw.visible = true;

    objById.clear(); rivById.clear();
    for (const o of staat.objecten || []) objById.set(o.id, o);
    for (const r of [...(staat.rivalen || [])].sort((a, b) => a.id - b.id)) rivById.set(r.id, r);
    const sleutel = `${staat.levelId}|${objById.size}|${rivById.size}`;
    if (sleutel !== rondeSleutel || staat.tick < vorigeTick) { rondeSleutel = sleutel; bouwRonde(staat); }
    else if (staat.tick !== vorigeTick) {
      vorigeTick = staat.tick;
      const schuif = (k, x, y) => { const p = pos.get(k); if (p) { p.px = p.cx; p.py = p.cy; p.cx = x; p.cy = y; } };
      schuif('g', staat.gat.x, staat.gat.y);
      for (const r of rivById.values()) schuif('r' + r.id, r.x, r.y);
      for (const a of staat.anderen || []) schuif('a' + a.id, a.x, a.y);
      for (const o of objById.values()) if (o.pad) schuif('o' + o.id, o.x, o.y);
    }
    const spelen = staat.status === 'spelen';
    const alpha = spelen ? klem(opties && typeof opties.alpha === 'number' ? opties.alpha : 1, 0, 1) : 1;
    const ip = k => { const p = pos.get(k); return p ? [p.px + (p.cx - p.px) * alpha, p.py + (p.cy - p.py) * alpha] : [0, 0]; };
    const zacht = (k, doel, tau) => { const v = visR.get(k) ?? doel; const n = v + (doel - v) * (1 - Math.exp(-dt / tau)); visR.set(k, n); return n; };

    // Gaten: speler, medespelers (samen spelen) en rivalen.
    const ik = (opties && opties.ik) || 0;
    if (spelerGat !== spelerGaten[ik]) { spelerGat.groep.visible = false; spelerGat = spelerGaten[ik]; }
    const anderen = staat.anderen || [];
    const R = staat.gat.straal;
    if (R > (visR.get('gDoel') ?? R) + 1e-9) popT = nu;
    visR.set('gDoel', R);
    let [gx, gy] = ip('g');
    let gR = zacht('g', R, 0.14);
    if (!rustig && nu - popT < 0.35) gR *= 1 + 0.14 * Math.sin(Math.PI * (nu - popT) / 0.35);
    if (staat.status === 'opgeslokt') {
      if (!spelerWeg) {
        let best = null, bd = Infinity;
        for (const r of [...rivById.values(), ...anderen]) if (r.status === 'open' || r.terug === 0) { const d = Math.hypot(r.x - gx, r.y - gy); if (d < bd) { bd = d; best = r; } }
        spelerWeg = { t0: nu, x: best ? best.x : gx, y: best ? best.y : gy, id: best ? best.id : null };
        if (!rustig) { schokT = nu; schokA = 0.35; }
        spatSlok(gx, gy, R, SPELER, best ? best.x : gx, best ? best.y : gy, rustig);
      }
      const p = klem((nu - spelerWeg.t0) / (rustig ? WEG_S / 2 : WEG_S), 0, 1), e = p * p;
      gx += (spelerWeg.x - gx) * e; gy += (spelerWeg.y - gy) * e; gR *= 1 - p;
    } else spelerWeg = null;
    spelerGat.flare = Math.max(0, spelerGat.flare - dt * 3);
    spelerGat.zet(gx, gy, gR, 1 + 0.7 * spelerGat.flare, rustig);
    const gaten = [{ k: 'g', x: gx, y: gy, R: gR, open: staat.status !== 'opgeslokt', gat: spelerGat }];
    for (let i = 0; i < spelerGaten.length; i++) {
      const a = anderen.find(q => q.id === i);
      if (!a) { if (i !== ik) spelerGaten[i].groep.visible = false; continue; }
      const k = 'a' + i;
      if (!pos.has(k)) pos.set(k, { px: a.x, py: a.y, cx: a.x, cy: a.y });
      const [x, y] = ip(k), weg = a.terug > 0;
      // Weg: krimpt snel naar niets; terug: verschijnt op de startplek (geen glijden vanaf de oude plek).
      if (weg) visR.set(k, (visR.get(k) ?? a.straal) * Math.exp(-dt / 0.08));
      const rr = weg ? visR.get(k) : zacht(k, a.straal, 0.14);
      const gat = spelerGaten[i];
      gat.flare = Math.max(0, gat.flare - dt * 3);
      gat.zet(x, y, rr, 1 + 0.6 * gat.flare, rustig);
      gaten.push({ k, x, y, R: rr, open: !weg, gat });
    }
    const dichtste = (x, y) => { let b = gaten[0], bd = Infinity; for (const g of gaten) { const d = Math.hypot(g.x - x, g.y - y); if (g.open && d < bd) { bd = d; b = g; } } return b; };
    let ri = 0;
    for (const r of rivById.values()) {
      const gat = rivaalGaten[ri++ % rivaalGaten.length], k = 'r' + r.id;
      let [x, y] = ip(k), rr = zacht(k, r.straal, 0.14);
      if (r.status !== 'open') {
        if (status.get(k) === 'open') {
          const doel = dichtste(x, y);
          rivaalWeg.set(r.id, { t0: nu, k: doel.k }); doel.gat.flare = 1;
          spatSlok(x, y, r.straal, RIVAAL[(ri - 1) % RIVAAL.length], doel.x, doel.y, rustig); if (!rustig) { schokT = nu; schokA = 0.15; }
        }
        const w = rivaalWeg.get(r.id), doel = (w && gaten.find(q => q.k === w.k)) || gaten[0];
        const p = w == null ? 1 : klem((nu - w.t0) / (rustig ? SLOK_RUSTIG_S : SLOK_S), 0, 1);
        x += (doel.x - x) * p * p; y += (doel.y - y) * p * p; rr *= 1 - p;
      }
      status.set(k, r.status);
      gat.flare = Math.max(0, gat.flare - dt * 3);
      gat.zet(x, y, rr, 1 + 0.6 * gat.flare, rustig);
      gaten.push({ k, x, y, R: rr, open: r.status === 'open', gat });
    }
    for (let i = ri; i < rivaalGaten.length; i++) rivaalGaten[i].groep.visible = false;

    // Dingen: open (wiebelen aan de rand), opgeslokt (kantelen, schudden, wegzakken), daarna weg.
    const slokDuur = rustig ? SLOK_RUSTIG_S : SLOK_S;
    const nieuwOp = o => {
      // Wie slokte het op? Het gat waar het het diepst in ligt.
      let best = gaten[0], bs = Infinity;
      for (const g of gaten) { const s = Math.hypot(o.x - g.x, o.y - g.y) - g.R; if (s < bs) { bs = s; best = g; } }
      slok.set(o.id, { t0: nu, k: best.k });
      const gekn = o.gevaar && vorigeTrap < (o.minTrap ?? 0) && best.k === 'g';
      if (gekn) knal(o.x, o.y, rustig, nu);
      else {
        best.gat.flare = 1;
        const kl = soortMeshes.find(s => s.soort === o.soort);
        const tint = kl && kl.pal ? kl.pal[(o.id * 7 + 3) % kl.pal.length] : null;
        spatSlok(o.x, o.y, o.straal, [tint || BROK_KLEUR[o.soort] || BROK_KLEUR[baas && baas.naam] || '#777777', '#6a6460', '#3a3a3e'], best.x, best.y, rustig);
        if (!rustig && o.straal >= 0.7) { schokT = nu; schokA = Math.max(schokA * 0.5, 0.06 * o.straal); }
      }
    };
    const objectStand = (o) => {
      const p = pos.get('o' + o.id);
      let [x, y] = ip('o' + o.id);
      if (o.pad && p) {
        const dx = p.cx - p.px, dy = p.cy - p.py;
        if (dx * dx + dy * dy > 1e-8) p.yaw += hoekVerschil(p.yaw, Math.atan2(-dy, dx)) * (1 - Math.exp(-dt / 0.08));
      }
      let yaw = p ? p.yaw : 0, h = 0, kantel = 0, kx = 0, ky = 0, schaal = 1;
      if (o.soort === 'stekelbal') { yaw += animTijd * 1.5; h = rustig ? 0 : 0.03 * Math.abs(Math.sin(animTijd * 4 + o.id)); }
      if (o.status === 'open') {
        let f = 0;
        for (const g of gaten) {
          if (!g.open || g.R < 0.05) continue;
          const d = Math.hypot(o.x - g.x, o.y - g.y), over = g.R + o.straal - d;
          if (over > 0 && d > 1e-3) { const ff = klem(over / (2 * o.straal), 0, 1); if (ff > f) { f = ff; kx = g.x - x; ky = g.y - y; } }
        }
        if (f > 0) { kantel = f * 0.5 + (rustig ? 0 : 0.05 * Math.sin(nu * 32 + o.id) * f); h -= f * 0.08; }
        return { x, y, h, yaw, kantel, kx, ky, schaal, zicht: true };
      }
      const s = slok.get(o.id);
      if (!s) return { zicht: false };
      const p2 = (nu - s.t0) / slokDuur;
      if (p2 >= 1) return { zicht: false };
      const g = gaten.find(q => q.k === s.k) || gaten[0];
      const e = p2 * p2 * (3 - 2 * p2);
      kx = g.x - x; ky = g.y - y;
      x += kx * e * 0.85; y += ky * e * 0.85;
      if (!rustig) { x += Math.sin(nu * 53 + o.id) * 0.05 * (1 - p2); y += Math.cos(nu * 47 + o.id) * 0.05 * (1 - p2); }
      kantel = Math.min(1.4, p2 * 2.4);
      const hoog = HOOGTE[o.soort === 'baas' ? (baas && baas.naam) : o.soort] || 1;
      h -= Math.pow(p2, 1.5) * (hoog * 1.3 + 0.6);
      schaal = 1 - 0.45 * p2;
      return { x, y, h, yaw, kantel, kx, ky, schaal, zicht: true };
    };
    for (const o of objById.values()) {
      const vorig = status.get(o.id);
      if (vorig === 'open' && o.status !== 'open') nieuwOp(o);
      status.set(o.id, o.status);
    }
    vorigeTrap = staat.gat.trap;
    for (const sm of soortMeshes) {
      sm.ids.forEach((id, i) => {
        const o = objById.get(id);
        const st = o ? objectStand(o) : { zicht: false };
        if (!st.zicht) sm.m.setMatrixAt(i, nulM);
        else plaats(sm.m, i, st.x, st.y, st.h, st.yaw, st.kantel, st.kx, st.ky, st.schaal);
      });
      sm.m.instanceMatrix.needsUpdate = true;
    }
    if (baas) {
      const o = objById.get(baas.id);
      const st = o ? objectStand(o) : { zicht: false };
      baas.groep.visible = st.zicht;
      if (st.zicht) {
        _y.setFromAxisAngle(Y, st.yaw);
        if (st.kantel) { const l = Math.hypot(st.kx, st.ky) || 1; _t.setFromAxisAngle(_as.set(st.ky / l, 0, -st.kx / l), st.kantel * 0.6); _y.premultiply(_t); }
        baas.groep.position.set(wx(st.x), st.h, wz(st.y)); baas.groep.quaternion.copy(_y); baas.groep.scale.setScalar(st.schaal);
        baas.anim(animTijd);
        if (!rustig && baas.naam === 'Tank' && o.status === 'open' && Math.floor(animTijd * 1.6) !== baas.puf) {
          baas.puf = Math.floor(animTijd * 1.6);
          const c = Math.cos(st.yaw), s = Math.sin(st.yaw);
          wolk(st.x - c * 1.9, 1.0, st.y + s * 1.9, 0.6, kleur('#3a3634'), 0.15, 0.45, 1.0);
        }
      }
    }
    // Waarschuwingsring: gevaar dat je nog niet aankunt, en de baas zolang hij niet past.
    if (waarschuw) {
      waarschuw.userData.ids.forEach((id, i) => {
        const o = objById.get(id);
        const aan = o && o.status === 'open' && (o.soort === 'baas' ? o.straal >= R : staat.gat.trap < (o.minTrap ?? 0));
        if (!aan) { waarschuw.setMatrixAt(i, nulM); return; }
        const [x, y] = ip('o' + id), s = (o.straal + 0.35) * 2 * (rustig ? 1 : 1 + 0.08 * Math.sin(animTijd * 6));
        waarschuw.setMatrixAt(i, _m.compose(_v.set(wx(x), 0.025, wz(y)), _q.setFromAxisAngle(Y, animTijd * 0.8), _s.set(s, 1, s)));
      });
      waarschuw.instanceMatrix.needsUpdate = true;
    }
    // Lantaarns: een gat dat eronder komt, trekt ze om en slokt ze mee (alleen weergave).
    if (lampMesh) {
      let lampVeranderd = false;
      lampen.forEach((l, i) => {
        if (!l.binnen || l.weg) return;
        if (!l.val) for (const g of gaten) if (g.open && Math.hypot(l.x - g.x, l.y - g.y) < g.R + 0.05) { l.val = { t0: nu, k: g.k }; break; }
        if (!l.val) return;
        const g = gaten.find(q => q.k === l.val.k) || gaten[0];
        const p = (nu - l.val.t0) / slokDuur;
        lampVeranderd = true;
        if (p >= 1) { l.weg = true; lampMesh.setMatrixAt(i, nulM); zetDecals(i, null); lampPunten.geometry.attributes.position.setY(i, -60); return; }
        const kx = g.x - l.x, ky = g.y - l.y, e = p * p;
        plaats(lampMesh, i, l.x + kx * e * 0.8, l.y + ky * e * 0.8, -e * 3, l.yaw, Math.min(1.5, p * 2.2), kx, ky, 1);
        zetDecals(i, l, 1 - p);
        lampPunten.geometry.attributes.position.setY(i, 1.86 - e * 4);
      });
      if (lampVeranderd) { lampMesh.instanceMatrix.needsUpdate = true; decals.instanceMatrix.needsUpdate = true; lampPunten.geometry.attributes.position.needsUpdate = true; }
    }
    // Deeltjes en flits.
    werkDeeltjes(dt);
    const fp = (nu - flitsT0) / 0.3;
    flits.visible = fp >= 0 && fp < 1;
    if (flits.visible) { const s = 0.8 + 4.2 * Math.sqrt(fp); flits.scale.set(s, s, 1); flits.material.opacity = (1 - fp) * (rustig ? 0.5 : 1); }

    // Camera.
    const doelD = camAfstand(staat.gat.straal);
    camD += (doelD - camD) * (1 - Math.exp(-dt / 0.6));
    const k = 1 - Math.exp(-dt / 0.22);
    camX += (gx - camX) * k; camY += (gy - camY) * k;
    const [cx, cy] = begrensKijk(camX, camY, camD);
    zetZon(cx, cy, camD);
    zetCamera(cx, cy, camD);
    const sp = nu - schokT;
    if (!rustig && sp < 0.4) { const a = schokA * (1 - sp / 0.4); camera.position.x += Math.sin(nu * 71) * a; camera.position.y += Math.sin(nu * 53) * a * 0.6; camera.position.z += Math.cos(nu * 61) * a; }
    renderer.render(scene, camera);
  }

  return {
    toon,
    // Diagnose (geen onderdeel van het contract): draw calls, driehoeken, pixelRatio, zuinige stand, camera.
    info: () => ({ calls: renderer.info.render.calls, driehoeken: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio(), zuinig,
      cameraHoogte: +camera.position.y.toFixed(2), cameraAfstand: +camD.toFixed(2), kantelGraden: KANTEL * 180 / Math.PI, beeldhoek: BEELDHOEK }),
    verwijder() {
      ruimRondeOp();
      for (const m of decorMeshes) m.geometry.dispose();
      for (const g of geoms) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of texs) t.dispose();
      if (lichtTex) lichtTex.dispose();
      if (grondTex) { grondTex.kaart.dispose(); grondTex.ruw.dispose(); }
      brokken.dispose(); rook.dispose();
      if (envRT) envRT.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
