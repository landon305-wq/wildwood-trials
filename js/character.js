import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWeaponMesh, WEAPONS, buildShieldMesh, shieldHand } from './weapons.js';
import { clamp, lerp } from './noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1), _Y = new THREE.Vector3(0, 1, 0), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const PI = Math.PI;
const _eGrip = new THREE.Euler(Math.PI / 2, 0, 0);

export const SKIN_TONES = ['#f1c9a5', '#e0ac7e', '#c68a5a', '#a86b3d', '#7d4a26', '#55331a'];
export const HAIR_COLORS = ['#1b1410', '#3b2414', '#6b4423', '#a8763e', '#d9b46a', '#8c2f1a', '#c9c3b8', '#2b2b33'];
export const OUTFIT_COLORS = ['#2f5d3a', '#24476b', '#7a2e2a', '#5b4a2f', '#3c3c44', '#6b5a8a', '#2e6b66', '#8a6a1f', '#4a2f2a', '#1f2a24'];

export function randomLook(r = Math.random) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const body = r() < 0.5 ? 'f' : 'm', seed = r();
  return { skin: pick(SKIN_TONES), hair: pick(HAIR_COLORS), shirt: pick(OUTFIT_COLORS), pants: pick(['#3b3326', '#2a2e33', '#4a3b2a', '#30362b', '#232323']), style: body === 'f' ? pick(['long', 'ponytail', 'braid', 'bun', 'bob', 'curly', 'locs', 'short']) : pick(['short', 'buzz', 'curly', 'locs', 'mohawk', 'long', 'ponytail', 'short']), sleeves: r() < 0.6, body, seed,
    beard: body === 'f' ? 'none' : pick(['none', 'none', 'stubble', 'stubble', 'mustache', 'goatee', 'beard', 'beard']) };
}

const BONES = [
  ['root', null, [0, 0, 0]], ['hips', 'root', [0, 0.98, 0]], ['spine', 'hips', [0, 0.12, 0]], ['chest', 'spine', [0, 0.22, 0]],
  ['neck', 'chest', [0, 0.24, 0]], ['head', 'neck', [0, 0.1, 0]],
  ['shL', 'chest', [0.2, 0.17, 0]], ['elL', 'shL', [0, -0.29, 0]], ['haL', 'elL', [0, -0.26, 0]],
  ['shR', 'chest', [-0.2, 0.17, 0]], ['elR', 'shR', [0, -0.29, 0]], ['haR', 'elR', [0, -0.26, 0]],
  ['thL', 'hips', [0.1, -0.05, 0]], ['knL', 'thL', [0, -0.43, 0]], ['ftL', 'knL', [0, -0.43, 0]],
  ['thR', 'hips', [-0.1, -0.05, 0]], ['knR', 'thR', [0, -0.43, 0]], ['ftR', 'knR', [0, -0.43, 0]],
];


// ---------- smooth skinned body: lofted cross-sections with blended joint weights (no rigid capsules) ----------
const BI = {}; BONES.forEach(([n], i) => BI[n] = i);
const sstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
// weight between an upper and lower bone around joint height yj
const joint = (yj, top, bot, w = 0.05) => (y) => { const t = sstep(yj + w, yj - w, y); return t <= 0 ? [[top, 1]] : t >= 1 ? [[bot, 1]] : [[top, 1 - t], [bot, t]]; };
// rings: [y, rx, rz, cz] listed top to bottom; wf(x, y) -> [[bone, w], ...]; deform(x, y, z, a) -> [dx, dz]
function loft(cx, rings, wf, seg = 24, deform = null) {
  const pos = [], uv = [], si = [], sw = [], idx = [];
  rings.forEach(([y, rx, rz, cz = 0], i) => {
    for (let j = 0; j < seg; j++) {
      const a = j / seg * PI * 2; let x = cx + rx * Math.sin(a), z = cz + rz * Math.cos(a);
      let yy = y;
      if (deform) { const d = deform(x, y, z, a); x += d[0]; z += d[1]; if (d[2]) yy += d[2]; }
      pos.push(x, yy, z); uv.push(j / seg, i / (rings.length - 1));
      const w = wf(x, y); si.push(BI[w[0][0]], w[1] ? BI[w[1][0]] : 0, 0, 0); sw.push(w[0][1], w[1] ? w[1][1] : 0, 0, 0);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) {
    const a = i * seg + j, b = i * seg + (j + 1) % seg, c = (i + 1) * seg + j, d = (i + 1) * seg + (j + 1) % seg;
    idx.push(a, c, d, a, d, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  g.userData.preSkinned = true;
  return g;
}
// anatomical body parts; F = 0 broad build .. 1 slim/curvy build
function bodyLofts(L, F, E, colors) {
  const { shirt, pants, skin, boot } = colors, out = [];
  const gauss = (x, y, x0, y0, sx, sy) => Math.exp(-((x - x0) ** 2) / sx - ((y - y0) ** 2) / sy);
  const torsoW = (x, y) => y > 1.21 ? joint(1.33, 'chest', 'spine', 0.07)(y) : joint(1.1, 'spine', 'hips', 0.05)(y);
  const TORSO = [
    [1.59, 0.05, 0.048, -0.004], [1.565, 0.085, 0.064, -0.006], [1.535, 0.128 - 0.01 * F, 0.084, -0.006], [1.5, 0.18 - 0.016 * F, 0.104, -0.003], [1.46, 0.2 - 0.024 * F, 0.116, 0],
    [1.43, 0.198 - 0.032 * F, 0.121, 0.002], [1.4, 0.192 - 0.036 * F, 0.124, 0.004], [1.36, 0.186 - 0.034 * F, 0.125, 0.006], [1.32, 0.176 - 0.03 * F, 0.124, 0.008], [1.28, 0.165 - 0.03 * F, 0.12, 0.007], [1.24, 0.154 - 0.03 * F, 0.114, 0.005],
    [1.2, 0.147 - 0.03 * F, 0.108, 0.003], [1.15, 0.142 - 0.028 * F, 0.104, 0], [1.11, 0.145 - 0.016 * F, 0.104, 0], [1.08, 0.15 - 0.006 * F, 0.106, 0], [1.02, 0.155 + 0.004 * F, 0.108, 0], [0.99, 0.15, 0.104, 0],
  ];
  const prof = (y) => { for (let i = 1; i < TORSO.length; i++) if (y >= TORSO[i][0]) { const A = TORSO[i - 1], B = TORSO[i], t = (y - B[0]) / (A[0] - B[0]); return [B[1] + (A[1] - B[1]) * t, B[2] + (A[2] - B[2]) * t, (B[3] || 0) + ((A[3] || 0) - (B[3] || 0)) * t]; } return TORSO[TORSO.length - 1].slice(1); };
  const bustAndPecs = (x, y, a) => {
    const b = F * 0.05 * (gauss(x, y, 0.072, 1.345, 0.0026, 0.0032) + gauss(x, y, -0.072, 1.345, 0.0026, 0.0032));
    const pec = (1 - F) * 0.016 * (gauss(x, y, 0.07, 1.39, 0.004, 0.003) + gauss(x, y, -0.07, 1.39, 0.004, 0.003));
    return (b + pec) * Math.sqrt(Math.max(0, Math.cos(a)));
  };
  const chestShape = (x, y, z, a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    // folds where the tunic gathers above the belt
    const fold = 0.0032 * Math.sin(y * 150 + a * 1.7) * gauss(0, y, 0, 1.15, 1, 0.003);
    // scooped neckline at the front: the top edge sits on the chest so the collarbones show
    const fr = Math.pow(Math.max(0, ca), 3.2), k = fr * sstep(1.465, 1.5, y);
    if (k > 0) {
      const yN = y + ((1.472 + (y - 1.465) * 0.12) - y) * k, P = prof(yN);
      const tx = P[0] * sa, tz = P[2] + P[1] * ca + bustAndPecs(tx, yN, a);
      const lip = 0.006 * k; // the hem stands slightly proud of the skin
      return [(tx - x) * k + lip * sa, (tz - z) * k + lip * ca, yN - y];
    }
    if (z <= 0) return [fold * sa, -0.012 * gauss(Math.abs(x), y, 0.08, 1.4, 0.004, 0.006) + fold * ca]; // shoulder blades
    return [fold * sa, bustAndPecs(x, y, a) + fold * ca];
  };
  out.push([loft(0, TORSO, torsoW, 36, chestShape), 'spine', shirt, [0, 0, 0]]);
  // skin of the upper chest and collarbones, visible above the neckline
  const clav = (x, y, z, a) => {
    const ca = Math.cos(a); if (ca <= 0) return [0, 0];
    const ax = Math.abs(x), ly = 1.507 + (ax - 0.015) * 0.17, onBone = sstep(0.01, 0.03, ax) * sstep(0.17, 0.13, ax);
    // collarbones (S-curved), the notch and breastbone, the top of the chest muscles, a soft hollow under each collarbone
    const lyS = ly + 0.004 * Math.sin(sstep(0.02, 0.15, ax) * Math.PI * 2);
    let bump = 0.014 * Math.exp(-((y - lyS) ** 2) / 0.00005) * onBone - 0.007 * gauss(x, y, 0, 1.515, 0.00025, 0.0004);
    bump += 0.0025 * Math.exp(-(x * x) / 0.00008) * sstep(1.51, 1.48, y);                                   // breastbone
    bump -= 0.004 * gauss(ax, y, 0.075, 1.49, 0.0012, 0.00012);                                             // hollow under the collarbone
    bump += (1 - F) * 0.005 * gauss(ax, y, 0.065, 1.455, 0.0016, 0.0006) - 0.0015 * Math.exp(-(x * x) / 0.00004) * sstep(1.5, 1.46, y); // upper chest muscle, centre line
    return [0, bump * ca + bustAndPecs(x, y, a) * 0.96];
  };
  const sk = (y, s = 0.985) => { const P = prof(y); return [y, P[0] * s, P[1] * s, P[2]]; };
  out.push([loft(0, [[1.6, 0.046, 0.046, -0.002], [1.575, 0.07, 0.058, -0.004], [1.56, 0.084, 0.063, -0.005], sk(1.545, 0.965), sk(1.53, 0.965), sk(1.515, 0.965), sk(1.5, 0.965), sk(1.485, 0.962), sk(1.47, 0.95), sk(1.455, 0.94), sk(1.44, 0.93)], torsoW, 44, clav), 'chest', skin, [0, 0, 0]]);
  // pelvis (trousers), lower edge follows the thighs
  const pelvisW = (x, y) => { const k = sstep(0.95, 0.83, y) * sstep(0.02, 0.09, Math.abs(x)) * 0.65; return k > 0 ? [['hips', 1 - k], [x > 0 ? 'thL' : 'thR', k]] : [['hips', 1]]; };
  out.push([loft(0, [
    [1.075, 0.158 + 0.01 * F, 0.112], [1.0, 0.166 + 0.022 * F, 0.117], [0.94, 0.17 + 0.026 * F, 0.12, -0.006], [0.88, 0.156 + 0.02 * F, 0.107, -0.01],
    [0.84, 0.11, 0.085, -0.005], [0.815, 0.05, 0.05], [0.805, 0.008, 0.008],
  ], pelvisW, 28, (x, y, z) => [0, z < 0 ? -0.022 * gauss(Math.abs(x), y, 0.075, 0.9, 0.003, 0.004) : 0]), 'hips', pants, [0, 0, 0]]);
  // legs: thigh, knee, calf (trousers) and boots
  for (const [s, cx] of [['L', 0.1], ['R', -0.1]]) {
    const th = 'th' + s, kn = 'kn' + s, ft = 'ft' + s;
    const legW = (x, y) => { if (y > 0.86) { const k = sstep(0.86, 0.98, y) * 0.45; return [[th, 1 - k], ['hips', k]]; } return joint(0.5, th, kn, 0.05)(y); };
    out.push([loft(cx, [
      [0.98, 0.084 + 0.01 * F, 0.09], [0.88, 0.089 + 0.012 * F, 0.093], [0.76, 0.081 + 0.006 * F, 0.085, 0.004], [0.64, 0.068, 0.073, 0.002],
      [0.55, 0.058, 0.061], [0.49, 0.055, 0.059, 0.005], [0.42, 0.056, 0.06, -0.006], [0.36, 0.061 - 0.004 * F, 0.067, -0.012],
      [0.3, 0.056, 0.06, -0.008], [0.25, 0.048, 0.05], [0.22, 0.045, 0.047],
    ], legW, 22), th, pants, [0, 0, 0]]);
    out.push([loft(cx, [
      [0.315, 0.066, 0.07, -0.006], [0.295, 0.064, 0.068, -0.006], [0.2, 0.055, 0.059, -0.002], [0.13, 0.05, 0.056, 0.005], [0.095, 0.05, 0.058, 0.01], [0.075, 0.04, 0.046, 0.008],
    ], (x, y) => joint(0.085, kn, ft, 0.012)(y), 20), kn, boot, [0, 0, 0]]);
  }
  // arms: deltoid, biceps, elbow, forearm, wrist in one piece so the elbow bends smoothly
  for (const [s, cx] of [['L', 0.2], ['R', -0.2]]) {
    const sh = 'sh' + s, el = 'el' + s;
    const armW = (x, y) => { if (y > 1.44) { const k = sstep(1.44, 1.54, y) * 0.5; return [[sh, 1 - k], ['chest', k]]; } return joint(1.2, sh, el, 0.045)(y); };
    const armRings = [
      [1.532, 0.006, 0.006], [1.525, 0.032, 0.034], [1.51, 0.052 - 0.005 * F, 0.056], [1.485, 0.063 - 0.007 * F, 0.064], [1.45, 0.062 - 0.009 * F, 0.06], [1.41, 0.055 - 0.008 * F, 0.053],
      [1.35, 0.052 - 0.008 * F, 0.054, 0.006], [1.27, 0.045 - 0.006 * F, 0.046], [1.21, 0.041 - 0.004 * F, 0.042],
      [1.19, 0.042 - 0.004 * F, 0.043], [1.13, 0.046 - 0.007 * F, 0.044, 0.002], [1.06, 0.04 - 0.006 * F, 0.037], [1.0, 0.033 - 0.004 * F, 0.031], [0.96, 0.03 - 0.003 * F, 0.028],
    ];
    const out_ = Math.sign(cx), g1 = (y, y0, s) => Math.exp(-((y - y0) ** 2) / s);
    const armShape = (x, y, z, a) => {
      const sa = Math.sin(a), ca = Math.cos(a);
      let dr = 0.012 * (1 - 0.4 * F) * g1(y, 1.485, 0.0009) * Math.max(0, sa * out_ * 0.7 + 0.45); // deltoid
      dr += 0.01 * (1 - 0.5 * F) * g1(y, 1.34, 0.0018) * Math.max(0, ca) ** 2; // biceps
      dr += 0.008 * (1 - 0.4 * F) * g1(y, 1.395, 0.0028) * Math.max(0, -ca) ** 2; // triceps
      dr += 0.0065 * g1(y, 1.135, 0.0016) * Math.max(0, ca * 0.6 + sa * out_ * 0.6); // forearm
      dr += 0.005 * g1(y, 1.205, 0.0004) * Math.max(0, -ca) ** 3; // point of the elbow
      return [dr * sa, dr * ca];
    };
    out.push([loft(cx, armRings.flatMap((r, i) => i < armRings.length - 1 ? [r, [(r[0] + armRings[i + 1][0]) / 2, (r[1] + armRings[i + 1][1]) / 2, (r[2] + armRings[i + 1][2]) / 2, ((r[3] || 0) + (armRings[i + 1][3] || 0)) / 2]] : [r]), armW, 22, armShape), sh, L.sleeves ? shirt : skin, [0, 0, 0]]);
    if (!L.sleeves) out.push([loft(cx, [[1.54, 0.008, 0.008], [1.532, 0.038, 0.04], [1.515, 0.06 - 0.005 * F, 0.064], [1.485, 0.07 - 0.007 * F, 0.071], [1.45, 0.068 - 0.009 * F, 0.066], [1.4, 0.062 - 0.008 * F, 0.062], [1.37, 0.06 - 0.008 * F, 0.06], [1.365, 0.03, 0.03]], armW, 22, armShape), sh, shirt, [0, 0, 0]]);
  }
  // neck: tendons from behind the ears to the collarbones, Adam's apple, windpipe, muscles at the nape
  const NW = E.neckW;
  const neckShape = (x, y, z, a) => {
    const ca = Math.cos(a), sa = Math.sin(a), ax = Math.abs(x);
    let dr = 0;
    if (ca > 0) {
      const lx = (0.012 + (y - 1.53) * 0.25) * NW;
      dr += 0.0065 * Math.exp(-((ax - lx) ** 2) / 0.00011) * ca;                        // tendons (sternocleidomastoid)
      dr += (1 - F) * 0.0075 * G2(x, y - 1.618, 0.00011, 0.00018) * ca;                 // Adam's apple
      dr += 0.0022 * G2(x, y - 1.575, 0.0002, 0.0015) * ca;                             // windpipe
      dr -= 0.005 * G2(x, y - 1.528, 0.00012, 0.00008) * ca;                            // notch above the breastbone
      dr -= 0.0025 * G2(ax - 0.03, y - 1.58, 0.00006, 0.0012) * ca;                     // hollow beside the tendons
    } else {
      dr += 0.003 * G2(ax - 0.018, y - 1.6, 0.00008, 0.003) * -ca;                      // muscles at the back of the neck
      dr -= 0.002 * G2(x, y - 1.6, 0.00004, 0.003) * -ca;                               // spine groove
    }
    return [sa * dr, ca * dr];
  };
  out.push([loft(0, [
    [1.69, 0.047 * NW, 0.05 * NW, 0.004], [1.665, 0.05 * NW, 0.053 * NW, 0.003], [1.64, 0.052 * NW, 0.055 * NW, 0.001], [1.615, 0.053 * NW - 0.003 * F, 0.057 * NW, -0.001],
    [1.59, 0.055 * NW - 0.004 * F, 0.058 * NW, -0.003], [1.565, 0.057 * NW - 0.005 * F, 0.06 * NW, -0.004], [1.545, 0.06 * NW, 0.061 * NW, -0.006], [1.53, 0.064 * NW, 0.062 * NW, -0.008], [1.515, 0.072 * NW, 0.064 * NW, -0.01],
  ], (x, y) => joint(1.63, 'head', 'neck', 0.03)(y), 32, neckShape), 'neck', skin, [0, 0, 0]]);
  return out;
}

// ---------- procedural surface textures (cloth weave, skin, hair strands, leather, fur) ----------
const TEX = {};
function valueNoise(S, L, rnd) {
  const g = new Float32Array(L * L); for (let i = 0; i < L * L; i++) g[i] = rnd();
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const fx = x / S * L, fy = y / S * L, i = Math.floor(fx), j = Math.floor(fy), tx = fx - i, ty = fy - j;
    const a = g[(j % L) * L + i % L], b = g[(j % L) * L + (i + 1) % L], c = g[((j + 1) % L) * L + i % L], d = g[((j + 1) % L) * L + (i + 1) % L];
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    out[y * S + x] = (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  }
  return out;
}
export function surfaceTex(kind) {
  if (TEX[kind]) return TEX[kind];
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S), d = img.data, rnd = Math.random;
  const n1 = valueNoise(S, 16, rnd), n2 = valueNoise(S, 64, rnd);
  const strands = new Float32Array(S); for (let i = 0; i < S; i++) strands[i] = 0.6 + rnd() * 0.4;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const k = y * S + x; let v;
    if (kind === 'cloth') {
      const cx = Math.floor(x / 4), cy = Math.floor(y / 4), tx = x % 4, ty = y % 4, warp = (cx + cy) % 2 === 0;
      v = warp ? (ty === 0 ? 0.78 : 0.97 - (tx === 0 ? 0.06 : 0)) : (tx === 0 ? 0.78 : 0.97 - (ty === 0 ? 0.06 : 0));
      v *= 0.9 + n1[k] * 0.12; v -= rnd() * 0.05;
    } else if (kind === 'skin') {
      v = 0.9 + n1[k] * 0.06 + n2[k] * 0.04 - (rnd() < 0.015 ? 0.06 : 0);
    } else if (kind === 'hair') {
      v = strands[x] * (0.9 + 0.1 * Math.sin(y * 0.06 + x * 0.3)) * (0.92 + n1[k] * 0.08);
    } else if (kind === 'leather') {
      v = 0.8 + n1[k] * 0.12 + n2[k] * 0.08 - (Math.abs(n2[k] - 0.5) < 0.015 ? 0.15 : 0);
    } else {
      v = 0.62 + 0.38 * strands[(x + Math.floor(y / 10) * 37) % S] * (0.85 + n1[k] * 0.15);
    }
    v = Math.max(0, Math.min(1, v)) * 255; d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v; d[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
  t.repeat.set(...({ cloth: [6, 6], skin: [3, 3], hair: [5, 1], leather: [3, 3], fur: [6, 3] }[kind]));
  return (TEX[kind] = t);
}
// Character materials follow common real-time character-art practice:
//  - cloth & fur: soft "sheen" for velvety fabric/fur response
//  - skin: warm light bleed approximating subsurface scattering, slight sheen
//  - hair: anisotropic highlights; leather: light clearcoat
//  - all: a fresnel rim light so silhouettes read against the background (TF2-style)
function texturedMat(kind, extra = {}) {
  const t = surfaceTex(kind);
  const base = {
    cloth: { roughness: 0.9, bumpScale: 1.6, sheen: 0.8, sheenRoughness: 0.65, sheenColor: new THREE.Color(0xd8d8d8) },
    skin: { roughness: 0.5, bumpScale: 0.5, sheen: 0.25, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffb69a), specularIntensity: 0.6 },
    hair: { roughness: 0.42, bumpScale: 2.2, anisotropy: 0.75, sheen: 0.35, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xcfc0a0) },
    leather: { roughness: 0.45, bumpScale: 1.2, clearcoat: 0.35, clearcoatRoughness: 0.45 },
    fur: { roughness: 0.92, bumpScale: 2.4, sheen: 0.9, sheenRoughness: 0.75, sheenColor: new THREE.Color(0xb8a890) },
  }[kind];
  return addRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, map: t, bumpMap: t, ...base, ...extra }), kind === 'skin');
}
function addRim(m, skin) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
      float fr = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
      outgoingLight += diffuseColor.rgb * fr * 0.32 + vec3(0.05, 0.06, 0.08) * fr;
      ${skin ? 'outgoingLight += diffuseColor.rgb * vec3(0.30, 0.07, 0.035) * (0.25 + 0.6 * fr);' : ''}
    }
    #include <opaque_fragment>`);
  };
  return m;
}


// ---------- realistic head: a sculpted head mesh, a painted face texture and textured eyeballs ----------
const FACE_COL = '#fefefe', EYE_COL = '#fdfdfd';
export const EYE_COLORS = ['#5a3a1e', '#3d2614', '#6b4a24', '#4f5a2a', '#3f6a6a', '#46607e', '#6c6e70', '#2a1a10'];
function hash01(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 100000) / 100000; }
function seeded(seed) { let s = Math.floor(seed * 2147483646) + 1; return () => (s = s * 16807 % 2147483647) / 2147483647; }
const HEAD_DROP = 0.035;
const HC = [0, 1.75, 0.005], HR = [0.083, 0.119, 0.104]; // head centre and radii
const G2 = (dx, dy, sx, sy) => Math.exp(-(dx * dx) / sx - (dy * dy) / sy);
// every tribute gets their own face: proportions are drawn from a seed stored in their look
export function faceParams(L, F) {
  const seed = L.seed ?? hash01([L.skin, L.hair, L.shirt, L.pants, L.style, L.body, L.sleeves].join('|'));
  const R = seeded(seed), r = (a, b) => a + (b - a) * R();
  return {
    seed, F,
    wid: r(0.94, 1.06), len: r(0.93, 1.08),
    jawW: r(0.82, 1.18) + (F < 0.5 ? 0.08 : -0.06), jawDef: r(0.5, 1.25) * (F < 0.5 ? 1.15 : 0.7),
    ex: r(0.0295, 0.0345), eyeR: r(0.0114, 0.0128),
    brow: r(-0.003, 0.003), browS: r(0.6, 1.4),
    noseL: r(0.86, 1.18), noseW: r(0.78, 1.32), noseH: r(0.75, 1.3),
    lipF: r(0.7, 1.4) + F * 0.12, mw: r(0.88, 1.12), my: r(-0.0025, 0.0025),
    chin: r(0.6, 1.4), cheek: r(0.4, 1.5), earS: r(0.86, 1.14),
    neckW: r(0.98, 1.08) * (F < 0.5 ? 1.05 : 0.93),
  };
}
// adjustments a player made in Customize override the seeded values
function faceParamsFor(L, F) { const E = faceParams(L, F); if (L.face) for (const k in L.face) if (k in E && typeof L.face[k] === 'number') E[k] = L.face[k]; return E; }
export function buildOf(L) { return L && L.body ? (L.body === 'f' ? 1 : 0) : (['long', 'ponytail', 'braid'].includes(L && L.style) ? 1 : 0); }
// a lit head-and-shoulders render of a tribute, used for the sky portraits and the Customize preview
let FACE_RT = null;
export function renderFace(look, renderer, S = 256, bg = 0x0b1830, close = false) {
  const rt = FACE_RT && FACE_RT.width === S ? FACE_RT : (FACE_RT = new THREE.WebGLRenderTarget(S, S)); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const sc = new THREE.Scene(); sc.background = new THREE.Color(bg);
  const h = new Humanoid(look || {}); h.update(0.016, { speed: 0, grounded: true, pitch: 0 }); sc.add(h.obj);
  sc.add(new THREE.HemisphereLight(0xfff4ea, 0x4a3a32, 1.3)); const dl = new THREE.DirectionalLight(0xfff0e0, 3.0); dl.position.set(0.9, 2.4, 1.6); sc.add(dl);
  const fl = new THREE.DirectionalLight(0xffe8d8, 0.9); fl.position.set(-1.2, 1.8, 1.4); sc.add(fl); const rl = new THREE.DirectionalLight(0xbcd0ff, 1.8); rl.position.set(-0.8, 2.2, -1.2); sc.add(rl);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 10);
  if (close) { cam.position.set(0.14, 1.72, 0.62); cam.lookAt(0, 1.675, 0); } else { cam.position.set(0.17, 1.69, 0.98); cam.lookAt(0, 1.61, 0); }
  const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(prev);
  const px = new Uint8Array(S * S * 4); renderer.readRenderTargetPixels(rt, 0, 0, S, S, px);
  const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), img = x.createImageData(S, S);
  for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
  x.putImageData(img, 0, 0); h.mesh.geometry.dispose();
  return c;
}
function headGeometry(E) {
  const F = E.F;
  const g = new THREE.SphereGeometry(1, 84, 68), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * HR[0] * E.wid, y = p.getY(i) * HR[1], z = p.getZ(i) * HR[2];
    if (y < 0) y *= E.len;
    if (y < -0.07) y = -0.07 + (y + 0.07) * 0.86; // rounder chin
    // jaw: holds its width down to the angle of the jaw, then tapers to the chin
    if (y < -0.01) {
      const k1 = sstep(-0.01, -0.072, y), k2 = sstep(-0.072, -0.12, y);
      const n1 = 0.08 + 0.07 * F + 0.1 * (1 - E.jawW), n2 = 0.25 + 0.04 * F - 0.07 * (E.jawW - 1);
      x *= 1 - n1 * k1 - n2 * k2;
      if (z < 0) z *= 1 - 0.35 * sstep(-0.01, -0.125, y);
    }
    if (y > 0.02 && z < 0) z *= 1.04;
    let ax = Math.abs(x);
    // angle of the jaw and the jawline: a ridge from below the ear to the chin, tucked in underneath
    { const jl = -0.074 - 0.036 * sstep(-0.005, 0.07, z); // jawline height along its length
      const edge = Math.exp(-((y - jl) ** 2) / 0.00005) * sstep(0.03, 0.05, ax) * sstep(-0.03, 0.0, z);
      const angle = G2(y + 0.074, z - 0.0, 0.00025, 0.0008) * sstep(0.04, 0.06, ax);
      const under = sstep(jl, jl - 0.016, y) * sstep(-0.03, 0.0, z) * (1 - sstep(0.05, 0.08, z));
      x += Math.sign(x) * (0.0035 * edge + 0.006 * angle) * E.jawDef - x * 0.07 * under * E.jawDef;
      ax = Math.abs(x); }
    const front = sstep(0.0, 0.06, z);
    let dz = -0.006 * Math.exp(-(x * x) / 0.003) * front;
    dz += 0.0065 * (1 - 0.5 * F) * E.browS * G2(ax - 0.028, y - 0.031 - E.brow, 0.0011, 0.00008);       // brow ridge
    dz -= 0.011 * G2(ax - E.ex, y - 0.011, 0.00026, 0.00015);                                            // eye sockets
    const yn = 0.012 + (y - 0.012) / E.noseL, nw = E.noseW * E.noseW;                                     // nose: length, width, height
    const nh = (0.004 + 0.014 * sstep(0.012, -0.028, yn)) * sstep(0.03, 0.012, yn) * (1 - sstep(-0.031, -0.04, yn)) * E.noseH;
    dz += nh * Math.exp(-(x * x) / ((0.00005 + 0.00012 * sstep(0.005, -0.03, yn)) * nw));
    dz += 0.0055 * E.noseH * G2(x, yn + 0.029, 0.00013 * nw, 0.00008);                                    // nose tip
    dz += 0.006 * G2(ax - 0.012 * E.noseW, yn + 0.033, 0.00004, 0.00004);                                 // nostril wings
    dz -= 0.0035 * G2(x, yn + 0.043, 0.00025, 0.00002);                                                   // under the nose
    const ym = y - E.my, mw = E.mw * E.mw;
    dz -= 0.008 * G2(0, ym + 0.062, 1, 0.002) * Math.exp(-(x * x) / 0.006);                             // mouth sits back from the nose
    dz += (0.004 + 0.0015 * F) * E.lipF * G2(x, ym + 0.0495, 0.00045 * mw, 0.000035) * (1 + 0.25 * G2(ax - 0.007, 0, 0.00003, 1)); // upper lip
    dz += (0.0045 + 0.0015 * F) * E.lipF * G2(x, ym + 0.0625, 0.00038 * mw, 0.00005);                     // lower lip
    dz -= 0.003 * G2(ax - 0.025 * E.mw, ym + 0.0565, 0.00004, 0.00004);                                   // mouth corners
    dz -= 0.002 * G2(x, ym + 0.074, 0.0003, 0.00003);                                                     // under the lower lip
    dz += (0.011 - 0.002 * F) * E.chin * G2(x, y + 0.1 * E.len, 0.0006, 0.0003);                    // chin
    dz += 0.0055 * E.cheek * G2(ax - 0.052, y + 0.004, 0.0004, 0.00025);                                 // cheekbones
    dz -= 0.003 * (1 - F) * E.cheek * G2(ax - 0.05, y + 0.047, 0.0004, 0.0004);                          // cheek hollows
    z += dz * front;
    if (ax > 0.07 && y > 0) x -= 0.004 * Math.sign(x) * G2(0, y - 0.03, 1, 0.0008) * front;              // temples
    p.setXYZ(i, HC[0] + x, HC[1] + y, HC[2] + z);
    const u = 0.5 + x / 0.21, v = 0.5 + y / 0.26;
    uv.setXY(i, z > -0.03 ? Math.min(0.985, Math.max(0.015, u)) : (x > 0 ? 0.985 : 0.015), Math.min(0.99, Math.max(0.01, v)));
  }
  g.computeVertexNormals();
  return g;
}
const FACE_CACHE = new Map();
function faceTexture(L, F, E) {
  const key = [L.skin, L.hair, L.eyeColor, L.beard, F, E.seed, E.ex, E.eyeR, E.brow, E.noseL, E.noseW, E.mw, E.my].join('|'); if (FACE_CACHE.has(key)) return FACE_CACHE.get(key);
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const R = seeded((E.seed * 7.31) % 1 || 0.5);
  const P = (fx, fy) => [(0.5 + fx / 0.21) * S, (0.5 - fy / 0.26) * S], PX = S / 0.21, PY = S / 0.26;
  const skin = new THREE.Color(L.skin), hair = new THREE.Color(L.hair);
  const rgba = (col, a) => `rgba(${Math.round(col.r * 255)},${Math.round(col.g * 255)},${Math.round(col.b * 255)},${a})`;
  const lum = skin.r * 0.3 + skin.g * 0.59 + skin.b * 0.11;
  x.fillStyle = skin.getStyle(); x.fillRect(0, 0, S, S);
  const blob = (fx, fy, r, col) => { const [px, py] = P(fx, fy), g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); };
  // uneven tone: warmth in the cheeks, nose and ears, shade around the eyes, a lighter forehead
  for (let i = 0; i < 1800; i++) { const t = R() < 0.5 ? skin.clone().multiplyScalar(0.9 + R() * 0.06) : skin.clone().lerp(new THREE.Color(1, 0.9, 0.85), 0.1); x.fillStyle = rgba(t, 0.05); x.beginPath(); x.arc(R() * S, R() * S, 2 + R() * 9, 0, 7); x.fill(); }
  for (const s of [-1, 1]) { blob(s * 0.052, -0.022, 62, 'rgba(190,70,60,0.16)'); blob(s * E.ex, -0.004, 34, 'rgba(70,35,45,0.2)'); blob(s * E.ex, 0.022, 40, 'rgba(50,30,25,0.16)'); blob(s * 0.012, 0.002, 18, 'rgba(60,40,40,0.12)'); }
  blob(0, -0.028, 30, 'rgba(200,80,70,0.16)'); blob(0, 0.06, 90, 'rgba(255,240,225,0.07)'); blob(0, -0.1, 50, 'rgba(160,80,70,0.08)');
  // stubble on some of the broad builds
  if (L.beard ? (L.beard === 'stubble' || L.beard === 'beard' || L.beard === 'goatee') : (F < 0.5 && R() < 0.55)) for (let i = 0; i < 5200; i++) { const fx = (R() - 0.5) * 0.17, fy = -0.03 - R() * 0.1; if (Math.abs(fx) < 0.03 && fy > -0.078 && fy < -0.045) continue; if (Math.hypot(fx / 0.085, (fy + 0.05) / 0.08) > 1.1) continue; const [px, py] = P(fx, fy); x.fillStyle = rgba(skin.clone().multiplyScalar(0.55).lerp(hair, 0.35), 0.08 + R() * 0.1); x.fillRect(px, py, 1.2, 1.2); }
  // facial hair, painted hair by hair with soft edges (mustache, goatee, full beard)
  if (L.beard === 'mustache' || L.beard === 'goatee' || L.beard === 'beard') {
    const bcol = hair.clone().multiplyScalar(0.85), sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lips = (fx, fy) => sm(0.03, 0.022, Math.abs(fx) / E.mw) * sm(-0.041 - E.my, -0.046 - E.my, fy) * sm(-0.075 - E.my, -0.069 - E.my, fy);
    const must = (fx, fy) => sm(0.036, 0.026, Math.abs(fx)) * sm(-0.037 - E.my, -0.042 - E.my, fy) * sm(-0.056 - E.my, -0.05 - E.my, fy);
    const chin = (fx, fy) => sm(0.033, 0.021, Math.abs(fx)) * sm(-0.068, -0.078, fy);
    const full = (fx, fy) => { const ax = Math.abs(fx), top = -0.028 + (ax - 0.03) * 0.45; return Math.max(sm(top + 0.008, top - 0.008, fy) * sm(0.1, 0.085, ax), sm(0.06, 0.068, ax) * sm(0.028, 0.018, fy) * sm(-0.06, -0.04, fy)); };
    const mask = L.beard === 'mustache' ? must : L.beard === 'goatee' ? (fx, fy) => Math.max(must(fx, fy), chin(fx, fy)) * (1 - lips(fx, fy)) : (fx, fy) => Math.max(full(fx, fy), must(fx, fy)) * (1 - lips(fx, fy));
    const n = L.beard === 'beard' ? 16000 : 6000;
    for (let i = 0; i < n; i++) {
      const fx = (R() - 0.5) * 0.2, fy = 0.03 - R() * 0.15, m = mask(fx, fy); if (m <= 0.02 || R() > m) continue;
      const [px, py] = P(fx, fy), len = (L.beard === 'beard' ? 5 : 3.5) * (0.6 + R() * 0.7), lean = fx * 30;
      x.strokeStyle = rgba(bcol.clone().multiplyScalar(0.75 + R() * 0.45), 0.55 + R() * 0.4); x.lineWidth = 0.8 + R() * 0.9;
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + lean * 0.12 + (R() - 0.5) * 1.5, py + len); x.stroke();
    }
  }
  // freckles and moles
  if (R() < 0.4) for (let i = 0; i < 260; i++) { const fx = (R() - 0.5) * 0.15, fy = (R() - 0.6) * 0.07; const [px, py] = P(fx, fy); x.fillStyle = `rgba(110,60,35,${0.15 + R() * 0.3})`; x.beginPath(); x.arc(px, py, 0.8 + R() * 2.2, 0, 7); x.fill(); }
  for (let i = 0; i < 3; i++) { const [px, py] = P((R() - 0.5) * 0.16, (R() - 0.6) * 0.16); x.fillStyle = 'rgba(70,40,25,0.55)'; x.beginPath(); x.arc(px, py, 1.5 + R() * 1.5, 0, 7); x.fill(); }
  // pores
  for (let i = 0; i < 9000; i++) { x.fillStyle = R() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)'; x.fillRect(R() * S, R() * S, 1, 1); }
  // eyelids: lash line, crease, inner corners
  for (const s of [-1, 1]) {
    const [ex, ey] = P(s * E.ex, 0.011), rx = 0.0148 * (E.eyeR / 0.0122) * PX, ry = 0.0078 * (E.eyeR / 0.0122) * PY;
    x.strokeStyle = 'rgba(70,40,35,0.35)'; x.lineWidth = 3; x.beginPath(); x.ellipse(ex, ey - 4, rx * 1.05, ry * 1.5, 0, Math.PI * 1.08, Math.PI * 1.92); x.stroke(); // crease
    x.strokeStyle = 'rgba(18,12,10,0.9)'; x.lineWidth = 3.2; x.beginPath(); x.ellipse(ex, ey, rx, ry, 0, Math.PI * 1.02, Math.PI * 1.98); x.stroke(); // upper lashes
    for (let k = 0; k < 22; k++) { const a = Math.PI * (1.12 + 0.76 * k / 21), lx = ex + Math.cos(a) * rx, ly = ey + Math.sin(a) * ry; x.strokeStyle = 'rgba(15,10,8,0.6)'; x.lineWidth = 1; x.beginPath(); x.moveTo(lx, ly); x.lineTo(lx + Math.cos(a) * 4 + s * 2 * (k / 21 - 0.3), ly + Math.sin(a) * 5); x.stroke(); }
    x.strokeStyle = 'rgba(40,25,22,0.22)'; x.lineWidth = 1.2; x.beginPath(); x.ellipse(ex, ey, rx * 0.9, ry * 0.85, 0, Math.PI * 0.15, Math.PI * 0.85); x.stroke(); // lower lid
    const [cx2, cy2] = P(s * (E.ex - 0.0145), 0.01); x.fillStyle = 'rgba(200,110,110,0.6)'; x.beginPath(); x.ellipse(cx2, cy2, 3, 2.4, 0, 0, 7); x.fill();
  }
  // eyebrows: individual hairs following the arch
  const browCol = hair.clone().multiplyScalar(0.85);
  for (const s of [-1, 1]) for (let i = 0; i < 230; i++) {
    const t = R(), bx = s * (0.013 + (E.ex - 0.032) + 0.047 * t), by = 0.033 + E.brow + (0.009 + 0.003 * F) * Math.sin(Math.min(1, t * 1.25) * Math.PI * 0.85) - 0.005 * t + (R() - 0.5) * (0.005 - 0.003 * t - 0.0012 * F);
    const [px, py] = P(bx, by), ang = 0.25 + t * 1.15, len = 5 + R() * 6;
    x.strokeStyle = rgba(browCol, 0.45 + R() * 0.4); x.lineWidth = 0.9 + R() * 0.8 - F * 0.3;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + s * Math.sin(ang) * len, py - Math.cos(ang) * len * 0.6); x.stroke();
  }
  // lips
  const lipC = skin.clone().lerp(new THREE.Color(lum > 0.5 ? '#b86a66' : '#a2645a'), 0.3 + 0.12 * F);
  const Pl = (fx, fy) => P(fx * E.mw, fy + E.my);
  const L0 = Pl(-0.0255, -0.0560), L1 = Pl(0.0255, -0.0560);
  x.fillStyle = rgba(lipC, 0.9); x.beginPath(); x.moveTo(...L0);
  x.bezierCurveTo(...Pl(-0.018, -0.0505), ...Pl(-0.01, -0.0450), ...Pl(-0.004, -0.0465)); x.quadraticCurveTo(...Pl(0, -0.0490), ...Pl(0.004, -0.0465));
  x.bezierCurveTo(...Pl(0.01, -0.0450), ...Pl(0.018, -0.0505), ...L1); x.quadraticCurveTo(...Pl(0, -0.0570), ...L0); x.fill();
  x.fillStyle = rgba(lipC.clone().multiplyScalar(1.05), 0.88); x.beginPath(); x.moveTo(...L0); x.quadraticCurveTo(...Pl(0, -0.0573), ...L1);
  x.bezierCurveTo(...Pl(0.016, -0.0665), ...Pl(0.006, -0.0700), ...Pl(0, -0.0700)); x.bezierCurveTo(...Pl(-0.006, -0.0700), ...Pl(-0.016, -0.0665), ...L0); x.fill();
  blob(0, -0.0635 + E.my, 10, 'rgba(255,230,220,0.18)');
  x.strokeStyle = 'rgba(60,22,22,0.75)'; x.lineWidth = 1.8; x.beginPath(); x.moveTo(...L0); x.quadraticCurveTo(...Pl(-0.01, -0.0550), ...Pl(0, -0.0567)); x.quadraticCurveTo(...Pl(0.01, -0.0550), ...L1); x.stroke();
  // nostrils
  for (const s of [-1, 1]) { const [nx, ny] = P(s * 0.0095 * E.noseW, 0.012 - 0.0485 * E.noseL); x.fillStyle = 'rgba(50,22,18,0.45)'; x.beginPath(); x.ellipse(nx, ny, 3.6, 1.8, s * 0.35, 0, 7); x.fill(); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  FACE_CACHE.set(key, tex); return tex;
}
let PORE_TEX = null;
function poreTex() {
  if (PORE_TEX) return PORE_TEX;
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) { x.fillStyle = Math.random() < 0.6 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.12)'; x.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random(), 1 + Math.random()); }
  PORE_TEX = new THREE.CanvasTexture(c); return PORE_TEX;
}
const EYE_CACHE = new Map();
function eyeTexture(col) {
  if (EYE_CACHE.has(col)) return EYE_CACHE.get(col);
  const W = 256, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#efe9e2'; x.fillRect(0, 0, W, H);
  const cx = 64, cy = 64, r = 23;
  const vg = x.createRadialGradient(cx, cy, r, cx, cy, 70); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(190,120,120,0.35)'); x.fillStyle = vg; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 14; i++) { x.strokeStyle = 'rgba(180,60,60,0.25)'; x.lineWidth = 0.6; x.beginPath(); const a = Math.random() * 6.28; x.moveTo(cx + Math.cos(a) * 60, cy + Math.sin(a) * 50); x.lineTo(cx + Math.cos(a + 0.2) * 32, cy + Math.sin(a + 0.2) * 30); x.stroke(); }
  const ic = new THREE.Color(col);
  const g = x.createRadialGradient(cx, cy, 5, cx, cy, r); g.addColorStop(0, ic.clone().multiplyScalar(0.55).getStyle()); g.addColorStop(0.45, ic.clone().lerp(new THREE.Color('#c8a050'), 0.25).getStyle()); g.addColorStop(0.85, ic.getStyle()); g.addColorStop(1, ic.clone().multiplyScalar(0.35).getStyle());
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
  for (let i = 0; i < 90; i++) { const a = Math.random() * 6.28; x.strokeStyle = Math.random() < 0.5 ? 'rgba(0,0,0,0.25)' : 'rgba(255,230,180,0.18)'; x.lineWidth = 0.8; x.beginPath(); x.moveTo(cx + Math.cos(a) * 8, cy + Math.sin(a) * 8); x.lineTo(cx + Math.cos(a) * r * 0.95, cy + Math.sin(a) * r * 0.95); x.stroke(); }
  x.strokeStyle = 'rgba(10,10,10,0.6)'; x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.stroke();
  x.fillStyle = '#050505'; x.beginPath(); x.arc(cx, cy, 8.5, 0, 7); x.fill();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; EYE_CACHE.set(col, tex); return tex;
}


// ---------- hair: strand textures, a scalp shell with a ragged hairline, cards, sheets, tubes, curls ----------
export const HAIR_STYLES = ['short', 'buzz', 'bob', 'long', 'ponytail', 'bun', 'braid', 'curly', 'locs', 'mohawk'];
export const BEARD_STYLES = ['none', 'stubble', 'mustache', 'goatee', 'beard'];
const HAIRCARD_COL = '#fcfbfa';
let HAIR_TEX = null, CARD_TEX = null;
// opaque hair: thousands of fine, slightly wavy strands, darker at the roots, with clumping and highlights
function hairStrandTex() {
  if (HAIR_TEX) return HAIR_TEX;
  const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), R = seeded(0.4242);
  x.fillStyle = 'rgb(120,120,120)'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 4200; i++) {
    const x0 = R() * W, wav = (R() - 0.5) * 18, len = H * (0.5 + R() * 0.6), y0 = -R() * H * 0.3, b = 70 + R() * 170, w = 0.6 + R() * 1.3;
    x.strokeStyle = `rgba(${b},${b},${b},${0.35 + R() * 0.5})`; x.lineWidth = w;
    for (const dx of [0, -W, W]) { x.beginPath(); x.moveTo(x0 + dx, y0); x.bezierCurveTo(x0 + dx + wav, y0 + len * 0.33, x0 + dx - wav, y0 + len * 0.66, x0 + dx + wav * 0.5, y0 + len); x.stroke(); }
  }
  // clumps: soft vertical light/dark bands
  for (let i = 0; i < 40; i++) { const cx = R() * W, cw = 6 + R() * 18, g = x.createLinearGradient(cx - cw, 0, cx + cw, 0), a = R() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.14)'; g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, a); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(cx - cw, 0, cw * 2, H); }
  // darker roots at the top
  const rg = x.createLinearGradient(0, 0, 0, H * 0.35); rg.addColorStop(0, 'rgba(0,0,0,0.35)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
  HAIR_TEX = new THREE.CanvasTexture(c); HAIR_TEX.wrapS = HAIR_TEX.wrapT = THREE.RepeatWrapping; HAIR_TEX.repeat.set(3, 1); HAIR_TEX.anisotropy = 8;
  return HAIR_TEX;
}
// hair cards: a lock of strands, solid at the root, splitting into separate tapering tips (alpha-tested)
function hairCardTex() {
  if (CARD_TEX) return CARD_TEX;
  const W = 128, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), R = seeded(0.1717);
  x.clearRect(0, 0, W, H);
  const root = x.createLinearGradient(0, 0, 0, H * 0.25); root.addColorStop(0, 'rgba(110,110,110,1)'); root.addColorStop(1, 'rgba(110,110,110,0)'); x.fillStyle = root; x.fillRect(W * 0.12, 0, W * 0.76, H * 0.25);
  for (let i = 0; i < 70; i++) {
    const x0 = W * (0.15 + R() * 0.7), x1 = W * (R() * 1.0), len = H * (0.55 + R() * 0.45), b = 80 + R() * 160;
    const g = x.createLinearGradient(0, 0, 0, len); g.addColorStop(0, `rgba(${b},${b},${b},1)`); g.addColorStop(0.75, `rgba(${b},${b},${b},0.9)`); g.addColorStop(1, `rgba(${b},${b},${b},0)`);
    x.strokeStyle = g; x.lineWidth = 1.5 + R() * 3; x.lineCap = 'round';
    x.beginPath(); x.moveTo(x0, 0); x.bezierCurveTo(x0 + (R() - 0.5) * 20, len * 0.4, x1 + (R() - 0.5) * 20, len * 0.75, x1, len); x.stroke();
  }
  CARD_TEX = new THREE.CanvasTexture(c); CARD_TEX.anisotropy = 8;
  return CARD_TEX;
}
function setColor(g, col) { const n = g.attributes.position.count, c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { c[i * 3] = col.r; c[i * 3 + 1] = col.g; c[i * 3 + 2] = col.b; } g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
// give a geometry built in absolute coordinates its own head → chest skin weights (for hair that reaches the back)
function preskin(g, y0 = 1.64, y1 = 1.54) {
  const p = g.attributes.position, n = p.count, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const k = sstep(y0, y1, p.getY(i)); si[i * 4] = BI.head; si[i * 4 + 1] = BI.chest; sw[i * 4] = 1 - k; sw[i * 4 + 1] = k; }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); g.userData.preSkinned = true;
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
// the scalp shell: a cap whose lower edge breaks into strand points, with grooves following the strands
function scalpCap(theta = 0.52, jag = 0.06, grooves = 0.012, seed = 0.3) {
  const g = new THREE.SphereGeometry(1, 48, 18, 0, PI * 2, 0, PI * theta), p = g.attributes.position, R = seeded(seed), cols = [];
  for (let j = 0; j <= 48; j++) cols.push(R());
  for (let i = 0; i < p.count; i++) {
    const col = i % 49, row = Math.floor(i / 49), last = row >= 17, x = p.getX(i), y = p.getY(i), z = p.getZ(i), ph = Math.atan2(z, x);
    let s = 1 + grooves * Math.sin(ph * 26 + y * 6) * Math.min(1, row / 4);
    let dy = 0; if (last) dy = -jag * (0.3 + 0.7 * cols[col % 48]) * (col % 2 ? 0.6 : 1); else if (row === 16) dy = -jag * 0.25 * cols[col % 48];
    p.setXYZ(i, x * s, y * s + dy, z * s);
  }
  g.computeVertexNormals(); return g;
}
// a bent, tapering lock of hair (card) hanging from its root at the origin
function hairCard(w, len, bend = 0.02, curl = 0) {
  const g = new THREE.PlaneGeometry(w, len, 2, 10), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const t = (len / 2 - p.getY(i)) / len, x = p.getX(i) * (1 - t * 0.45); p.setXYZ(i, x + Math.sin(t * PI * 2) * curl, -t * len, bend * t * t + Math.abs(x) * 0.25); }
  g.computeVertexNormals(); return g;
}
// an open sheet of hair following the back and sides of the head down to the shoulders
function hairSheet(rings, a0, a1, seg = 28) {
  const pos = [], uv = [], idx = [];
  rings.forEach(([y, rx, rz, cz], i) => { for (let j = 0; j <= seg; j++) { const a = a0 + (a1 - a0) * j / seg, jag = i === rings.length - 1 ? -0.025 * ((j * 7919) % 5) / 4 : 0; pos.push(Math.sin(a) * rx, y + jag, cz + Math.cos(a) * rz); uv.push(j / seg * 2, 1 - i / (rings.length - 1)); } });
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// a tapering tube along a curve (ponytails, locs)
function hairTube(points, r0, r1, radial = 8) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), segs = 16;
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false), p = g.attributes.position, fr = curve.computeFrenetFrames(segs, false);
  for (let i = 0; i <= segs; i++) { const t = i / segs, c = curve.getPointAt(t), r = r0 + (r1 - r0) * t; for (let j = 0; j <= radial; j++) { const k = i * (radial + 1) + j; const v = new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)).sub(c).multiplyScalar(r); p.setXYZ(k, c.x + v.x, c.y + v.y, c.z + v.z); } }
  g.computeVertexNormals(); return g;
}
function hairParts(L, F, E) {
  const out = [], H = L.hair, w = E.wid, st = L.style || 'short', R = seeded((E.seed * 3.7) % 1 || 0.6);
  const S = (r, a = 12, b = 10) => new THREE.SphereGeometry(r, a, b);
  const capAt = (geo, sc = [0.82, 1.08, 1.04], y = 1.766, z = -0.012) => out.push([geo, 'head', H, [0, y, z], [-0.42, 0, 0], [0.124 * sc[0] * w, 0.124 * sc[1], 0.124 * sc[2]]]);
  const card = (geo, pos, rot) => out.push([geo, 'head', HAIRCARD_COL, pos, rot]);
  const fringe = (n, len, spread, sweep) => { for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5), x = t * spread * w; card(hairCard(0.045, len * (0.8 + R() * 0.4), 0.012), [x, 1.818 - Math.abs(t) * 0.012, 0.086 - Math.abs(t) * 0.03], [-0.35, t * 0.5, sweep + t * 0.3]); } };
  const sideLocks = (len) => { for (const s of [-1, 1]) for (let k = 0; k < 2; k++) card(hairCard(0.05, len, 0.02, 0.006), [s * (0.078 + k * 0.01) * w, 1.79, 0.03 - k * 0.03], [-0.08, s * 0.25, s * 0.06]); };
  const sheet = (bottom, a = 2.2, flare = 1.25) => { const rx = 0.094 * w, rz = 0.112; const rings = [[1.8, rx, rz, -0.012], [1.74, rx * 1.03, rz * 1.02, -0.02], [1.68, rx * 1.05, rz * 0.98, -0.035]]; for (let y = 1.62; y >= bottom - 1e-6; y -= 0.05) { const t = (1.62 - y) / Math.max(0.01, 1.62 - bottom); rings.push([y, rx * (1.05 + (flare - 1) * t), rz * (0.95 - 0.25 * t), -0.04 - 0.07 * t]); } out.push([preskin(hairSheet(rings, PI - a, PI + a)), 'head', H, [0, 0, 0]]); };
  if (st === 'buzz') capAt(scalpCap(0.5, 0.008, 0.004), [0.8, 1.04, 1.0], 1.758, -0.008);
  else if (st === 'mohawk') {
    capAt(scalpCap(0.5, 0.006, 0.003), [0.79, 1.03, 0.99], 1.757, -0.008);
    for (let i = 0; i < 10; i++) { const a = -0.9 + i * 0.25, y = 1.756 + Math.cos(a) * 0.118, z = Math.sin(a) * 0.112, h = 0.07 + 0.03 * Math.sin(i * 1.3); const c = new THREE.ConeGeometry(0.022, h, 6); c.translate(0, h / 2, 0); out.push([c, 'head', H, [0, y, z], [a, 0, 0]]); }
  } else if (st === 'curly') {
    capAt(scalpCap(0.56, 0.02, 0.02), [0.9, 1.12, 1.1], 1.77, -0.014);
    for (let i = 0; i < 95; i++) { const th = Math.acos(1 - R() * 1.15), ph = R() * PI * 2, x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph); if (z > 0.35 && y < 0.55) continue; out.push([S(0.026 + R() * 0.016, 9, 7), 'head', H, [x * 0.112 * w, 1.778 + y * 0.13, -0.012 + z * 0.122]]); }
  } else {
    // most styles start from a full cap with a ragged hairline
    const pulled = st === 'ponytail' || st === 'bun' || st === 'braid';
    capAt(scalpCap(0.53, pulled ? 0.02 : 0.05, 0.014, (E.seed * 1.9) % 1));
    if (st === 'bob') { sheet(1.665, 2.35, 1.12); }
    if (st === 'long') { sheet(1.47, 2.25, 1.35); sideLocks(0.2); }
    if (st === 'ponytail') { out.push([new THREE.TorusGeometry(0.03, 0.009, 6, 14), 'head', '#2a1d16', [0, 1.79, -0.112], [0.5, 0, 0]]); out.push([preskin(hairTube([[0, 1.79, -0.115], [0, 1.77, -0.17], [0, 1.69, -0.19], [0.01, 1.6, -0.17], [0.02, 1.53, -0.15]], 0.038, 0.012, 10)), 'head', H, [0, 0, 0]]); }
    if (st === 'bun') { out.push([S(0.055, 16, 12), 'head', H, [0, 1.83, -0.105]]); out.push([new THREE.TorusGeometry(0.045, 0.014, 8, 18), 'head', H, [0, 1.83, -0.105], [0.7, 0, 0]]); for (const s of [-1, 1]) card(hairCard(0.03, 0.08, 0.01, 0.004), [s * 0.07 * w, 1.8, 0.07], [-0.1, s * 0.3, s * 0.1]); }
    if (st === 'braid') { out.push([new THREE.TorusGeometry(0.028, 0.009, 6, 14), 'head', '#2a1d16', [0, 1.73, -0.12], [0.2, 0, 0]]); for (let i = 0; i < 9; i++) { const y = 1.71 - i * 0.03, z = -0.125 - i * 0.004; out.push([S(0.024 - i * 0.0012, 10, 8), i < 3 ? 'head' : 'chest', H, [((i % 2) - 0.5) * 0.014, y, z], [0, 0, (i % 2 ? 0.5 : -0.5)], [1, 1.35, 0.85]]); } }
    if (st === 'locs') { for (let i = 0; i < 20; i++) { const a = PI * (0.25 + 1.5 * i / 19), x0 = Math.sin(a) * 0.09 * w, z0 = -0.01 + Math.cos(a) * 0.1, len = 0.18 + R() * 0.12, sx = Math.sign(x0) * 0.02; out.push([preskin(hairTube([[x0, 1.8, z0], [x0 * 1.15 + sx, 1.72, z0 * 1.12 - 0.01], [x0 * 1.25 + sx, 1.8 - len * 0.6, z0 * 1.2 - 0.03], [x0 * 1.3 + sx, 1.8 - len, z0 * 1.2 - 0.04]], 0.012, 0.009, 6)), 'head', H, [0, 0, 0]]); } }
  }
  return out;
}
// facial hair grown on the actual face: triangles of the head mesh in the beard area, lifted off the skin
function beardGeo(E, kind) {
  const src = headGeometry(E).toNonIndexed(), p = src.attributes.position, nrm = src.attributes.normal, pos = [], uv = [];
  const inArea = (x, y, z) => {
    const lips = Math.abs(x) < 0.027 && y > -0.072 - E.my && y < -0.043 - E.my;
    const must = Math.abs(x) < 0.033 && y > -0.054 - E.my && y < -0.039 - E.my && z > 0.04;
    const chin = Math.abs(x) < 0.03 && y < -0.07 && z > 0.01;
    if (kind === 'mustache') return must && !(y < -0.049 - E.my);
    if (kind === 'goatee') return (chin || must) && !lips;
    if (kind === 'beard') return ((y < -0.03 && z > -0.03) || (Math.abs(x) > 0.058 && y < 0.02 && y > -0.07 && z > -0.035 && z < 0.045)) && !lips;
    return false;
  };
  const th = kind === 'beard' ? 0.007 : 0.0045;
  for (let i = 0; i < p.count; i += 3) {
    let cx = 0, cy = 0, cz = 0; for (let k = 0; k < 3; k++) { cx += p.getX(i + k) / 3 - HC[0] / 3; cy += p.getY(i + k) / 3 - HC[1] / 3; cz += p.getZ(i + k) / 3 - HC[2] / 3; }
    if (!inArea(cx, cy, cz)) continue;
    for (let k = 0; k < 3; k++) { const j = i + k; pos.push(p.getX(j) + nrm.getX(j) * th, p.getY(j) + nrm.getY(j) * th, p.getZ(j) + nrm.getZ(j) * th); uv.push(p.getX(j) * 9, p.getY(j) * 9); }
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex([...Array(pos.length / 3).keys()]); g.computeVertexNormals();
  return g;
}

// opts.mats: {name: material}, opts.cat(color) -> name. Parts are sorted and grouped by material (one draw call each).
function buildSkinned(boneDefs, parts, opts = {}) {
  const index = {}; boneDefs.forEach(([n], i) => index[n] = i);
  const geos = [], col = new THREE.Color(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (const [geo, bone, color, pos, rot, scl] of parts) {
    e.set(...(rot || [0, 0, 0])); q.setFromEuler(e);
    m.compose(V(...pos), q, V(...(scl || [1, 1, 1])));
    geo.applyMatrix4(m);
    const n = geo.attributes.position.count, c = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    col.set(color);
    geo.computeBoundingBox(); const y0 = geo.boundingBox.min.y, yh = Math.max(1e-3, geo.boundingBox.max.y - y0), py = geo.attributes.position;
    for (let i = 0; i < n; i++) {
      const k = (py.getY(i) - y0) / yh, ao = color === FACE_COL ? 0.97 + 0.03 * Math.min(1, k * 1.6) : 0.78 + 0.22 * Math.min(1, k * 1.6); // faces are shaded by light, not baked darkening
      c[i * 3] = col.r * ao; c[i * 3 + 1] = col.g * ao; c[i * 3 + 2] = col.b * ao; si[i * 4] = index[bone]; sw[i * 4] = 1;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    if (!geo.userData.preSkinned) {
      geo.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    }
    geos.push(geo);
  }
  const cats = opts.mats ? Object.keys(opts.mats) : null;
  const tagged = geos.map((g, i) => ({ g, c: cats ? Math.max(0, cats.indexOf(opts.cat(parts[i][2]))) : 0 }));
  if (cats) tagged.sort((a, b) => a.c - b.c);
  const geo = mergeGeometries(tagged.map(t => t.g), !!cats);
  if (cats) {
    const groups = [];
    geo.groups.forEach((gr, i) => { const c = tagged[i].c, last = groups[groups.length - 1]; if (last && last.materialIndex === c && last.start + last.count === gr.start) last.count += gr.count; else groups.push({ start: gr.start, count: gr.count, materialIndex: c }); });
    geo.clearGroups(); groups.forEach(g => geo.addGroup(g.start, g.count, g.materialIndex));
  }
  const bones = {}, list = [];
  for (const [n, p, pos] of boneDefs) { const b = new THREE.Bone(); b.name = n; b.position.set(...pos); if (p) bones[p].add(b); bones[n] = b; list.push(b); }
  const mat = cats ? cats.map(k => opts.mats[k]) : (opts.mat || new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 }));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.add(bones.root); bones.root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  mesh.castShadow = true; mesh.receiveShadow = true;
  geo.computeBoundingSphere(); geo.boundingSphere.radius += 1.2;
  return { mesh, bones, mat };
}

const TRAIL_ANIMS = new Set(['slash', 'heavy', 'overhead', 'slashSide', 'heavySide', 'slashUp', 'thrust', 'thrustHigh', 'lungeStab', 'stabDown']);
// keyframe helper: keys = [[t, value], ...]
function kf(p, keys) {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (p <= keys[i][0]) { const [t0, a] = keys[i - 1], [t1, b] = keys[i]; let t = (p - t0) / (t1 - t0); t = t * t * (3 - 2 * t); return a + (b - a) * t; }
  }
  return keys[keys.length - 1][1];
}

export class Humanoid {
  constructor(look) {
    const L = { skin: '#c68a5a', hair: '#3b2414', shirt: '#2f5d3a', pants: '#3b3326', boot: '#2a1d13', belt: '#17110c', eye: '#141414', ...look };
    const skinDark = new THREE.Color(L.skin).multiplyScalar(0.85).getStyle();
    const sleeve = L.sleeves ? L.shirt : L.skin;
    const shirtDark = new THREE.Color(L.shirt).multiplyScalar(0.68).getStyle(), pantsDark = new THREE.Color(L.pants).multiplyScalar(0.75).getStyle();
    const lip = new THREE.Color(L.skin).lerp(new THREE.Color('#8a3a34'), 0.45).getStyle(), sole = '#120d08';
    const S = (r, w = 16, h = 12, ...a) => new THREE.SphereGeometry(r, w, h, ...a);
    const C = (r, l, rs = 14) => new THREE.CapsuleGeometry(r, l, 6, rs);
    const Cy = (a, b, h, s = 16) => new THREE.CylinderGeometry(a, b, h, s);
    const F = (look && look.body) ? (look.body === 'f' ? 1 : 0) : (['long', 'ponytail', 'braid'].includes(L.style) ? 1 : 0);
    const E = faceParamsFor(L, F), ER = E.eyeR, EX = E.ex;
    const parts = [
      ...bodyLofts(L, F, E, { shirt: L.shirt, pants: L.pants, skin: L.skin, boot: L.boot }),
      [Cy(0.172 + 0.02 * F, 0.17 + 0.02 * F, 0.055, 28), 'hips', L.belt, [0, 1.045, 0], null, [1, 1, 0.72]],
      [S(0.025, 8, 6), 'hips', '#a88a3c', [0, 1.04, 0.135]],
      [C(0.005, 0.12, 6), 'spine', shirtDark, [0, 1.16, 0.106]],
      [headGeometry(E), 'head', FACE_COL, [0, 0, 0]],
      // eyeballs sit in the sockets, with upper and lower lids over them
      [S(ER, 24, 16), 'head', EYE_COL, [EX, 1.761, 0.076]], [S(ER, 24, 16), 'head', EYE_COL, [-EX, 1.761, 0.076]],
      [S(ER + 0.0011, 20, 8, 0, PI * 2, 0, PI * 0.42), 'head', L.skin, [EX, 1.7615, 0.076], [0.12, 0, 0]], [S(ER + 0.0011, 20, 8, 0, PI * 2, 0, PI * 0.42), 'head', L.skin, [-EX, 1.7615, 0.076], [0.12, 0, 0]],
      [S(ER + 0.0006, 20, 6, 0, PI * 2, PI * 0.74, PI * 0.26), 'head', L.skin, [EX, 1.761, 0.076], [-0.12, 0, 0]], [S(ER + 0.0006, 20, 6, 0, PI * 2, PI * 0.74, PI * 0.26), 'head', L.skin, [-EX, 1.761, 0.076], [-0.12, 0, 0]],
      // ears: outer rim and a recessed bowl
      [new THREE.TorusGeometry(0.019 * E.earS, 0.0055, 8, 20), 'head', L.skin, [0.082 * E.wid, 1.752, -0.008], [0, PI / 2 - 0.25, 0], [1, 1.45, 1]], [new THREE.TorusGeometry(0.019 * E.earS, 0.0055, 8, 20), 'head', L.skin, [-0.082 * E.wid, 1.752, -0.008], [0, -PI / 2 + 0.25, 0], [1, 1.45, 1]],
      [S(0.016 * E.earS, 12, 10), 'head', skinDark, [0.079 * E.wid, 1.75, -0.008], null, [0.45, 1.3, 0.9]], [S(0.016 * E.earS, 12, 10), 'head', skinDark, [-0.079 * E.wid, 1.75, -0.008], null, [0.45, 1.3, 0.9]],
      [S(0.009 * E.earS, 10, 8), 'head', L.skin, [0.082 * E.wid, 1.752 - 0.024 * E.earS, -0.006], null, [0.6, 1.1, 1]], [S(0.009 * E.earS, 10, 8), 'head', L.skin, [-0.082 * E.wid, 1.752 - 0.024 * E.earS, -0.006], null, [0.6, 1.1, 1]],
    ];
    // hair
    parts.push(...hairParts(L, F, E));
    // arms
    for (const [s, x] of [['L', 0.2], ['R', -0.2]]) {
      parts.push([Cy(0.04 - 0.004 * F, 0.036 - 0.004 * F, 0.07, 16), 'el' + s, '#3a2a1c', [x, 1.0, 0], null, [1, 1, 0.95]]);
      parts.push([S(0.048 - 0.004 * F, 14, 12), 'ha' + s, L.skin, [x, 0.905, 0.005], null, [0.62, 1.15, 0.95]]);
      parts.push([C(0.014, 0.03, 6), 'ha' + s, L.skin, [x + (x > 0 ? -0.03 : 0.03), 0.92, 0.03], [0.5, 0, 0]]);
      for (let f = 0; f < 4; f++) {
        const fl = f === 0 || f === 3 ? 0.85 : 1, zz = -0.019 + f * 0.0135, sx = x > 0 ? 1 : -1;
        parts.push([C(0.0098, 0.026 * fl, 6), 'ha' + s, L.skin, [x + sx * 0.003, 0.858, zz]]);
        parts.push([C(0.0088, 0.02 * fl, 6), 'ha' + s, L.skin, [x - sx * 0.002, 0.83 + (1 - fl) * 0.01, zz], [0, 0, -sx * 0.5]]);
      }
    }
    // legs
    if (!F) parts.push([C(0.012, 0.5, 6), 'chest', '#3a2a1c', [0, 1.3, 0.13], [0.12, 0, 0.72], [1, 1, 0.6]]);
    parts.push([S(0.055, 10, 8), 'hips', '#3a2a1c', [-0.14, 0.97, 0.1], null, [1, 0.85, 0.55]]);
    for (const [s, x] of [['L', 0.1], ['R', -0.1]]) {
      parts.push([C(0.062, 0.14), 'ft' + s, L.boot, [x, 0.065, 0.045], [PI / 2, 0, 0], [1, 1, 0.8]]);
      parts.push([S(0.02, 8, 6), 'ft' + s, '#3a2a1c', [x, 0.11, 0.1]]);
      parts.push([C(0.066, 0.15), 'ft' + s, sole, [x, 0.028, 0.045], [PI / 2, 0, 0], [1.05, 1, 0.4]]);
      parts.push([new THREE.TorusGeometry(0.067, 0.009, 6, 20), 'kn' + s, sole, [x, 0.3, -0.006], [PI / 2, 0, 0], [1, 1.04, 1]]);
    }
    const catOf = {}; for (const c of [L.skin, skinDark, lip]) catOf[c] = 'skin'; catOf[L.hair] = 'hair'; catOf[FACE_COL] = 'face'; catOf[HAIRCARD_COL] = 'hairCard';
    for (const c of [L.boot, L.belt, '#3a2a1c', '#a88a3c', sole]) catOf[c] = 'leather'; catOf[EYE_COL] = 'eye';
    const hairMat = texturedMat('hair', { map: hairStrandTex(), bumpMap: hairStrandTex(), bumpScale: 1.6, side: THREE.DoubleSide, roughness: 0.5 });
    const cardMat = addRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, color: new THREE.Color(L.hair), map: hairCardTex(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.4, sheenColor: new THREE.Color(0xcfc0a0) }), false);
    const mats = { cloth: texturedMat('cloth'), skin: texturedMat('skin'), hair: hairMat, hairCard: cardMat, leather: texturedMat('leather'), eye: new THREE.MeshPhysicalMaterial({ vertexColors: true, map: eyeTexture(L.eyeColor || EYE_COLORS[Math.floor(hash01(L.skin + L.hair + (L.shirt || '')) * EYE_COLORS.length)]), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }),
      face: addRim(new THREE.MeshPhysicalMaterial({ vertexColors: true, map: faceTexture(L, F, E), bumpMap: poreTex(), bumpScale: 0.35, roughness: 0.55, sheen: 0.3, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xffb69a), specularIntensity: 0.55 }), true) };
    // the head sits a little lower on the neck (shorter, more natural neck)
    for (const pt of parts) if (pt[1] === 'head') pt[3] = [pt[3][0], pt[3][1] - HEAD_DROP, pt[3][2]];
    const { mesh, bones, mat } = buildSkinned(BONES, parts, { mats, cat: (c) => catOf[c] || 'cloth' });
    this.mesh = mesh; this.b = bones; this.mats = mat;
    this.obj = new THREE.Group(); this.obj.add(mesh);
    this.gripR = new THREE.Group(); this.gripR.position.set(0, -0.05, 0.01); this.gripR.rotation.x = PI / 2; bones.haR.add(this.gripR);
    this.gripL = new THREE.Group(); this.gripL.position.set(0, -0.05, 0.01); bones.haL.add(this.gripL);
    // nocked arrow (bows)
    this.nock = buildWeaponMesh('arrowProj'); this.nock.visible = false; this.obj.add(this.nock);
    this.quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.06, 0.5, 12), new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.9 }));
    this.quiver.position.set(-0.1, 0.05, -0.17); this.quiver.rotation.z = 0.35; this.quiver.visible = false; bones.chest.add(this.quiver);
    this.phase = 0; this.t = Math.random() * 20; this.weapon = null; this.flash = 0; this.idle = 0;
    this.cur = {}; for (const n in bones) this.cur[n] = [0, 0, 0];
    // soft contact shadow so tributes feel grounded
    this.blob = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), new THREE.MeshBasicMaterial({ alphaMap: blobTex(), transparent: true, depthWrite: false, color: 0x000000, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.blob.rotation.x = -Math.PI / 2; this.blob.position.y = 0.03; this.blob.renderOrder = 1; this.obj.add(this.blob);
  }
  setCamo(on) {
    if (this.camoOn === on) return; this.camoOn = on;
    for (const m of this.mats) if (m.color) m.color.set(on ? 0x8a7a58 : 0xffffff);
  }
  setArmor(body, helmet, shield = '') {
    if (this.shieldKey !== shield) {
      this.shieldKey = shield;
      if (this.shield) { this.shield.parent.remove(this.shield); this.shield = null; }
      if (shield) { this.shield = buildShieldMesh(shield); this.shield.traverse(o => { if (o.isMesh) o.castShadow = true; }); this.obj.add(this.shield); this.shieldK = 0; }
    }
    if (this.armorKey === `${body}|${helmet}`) return;
    this.armorKey = `${body}|${helmet}`;
    if (this.vest) { this.vest.parent.remove(this.vest); this.vest = null; }
    if (this.helm) { this.helm.parent.remove(this.helm); this.helm = null; }
    if (body) {
      const scale = body === 'scale';
      const mat = new THREE.MeshStandardMaterial(scale ? { color: 0x8a9096, metalness: 0.75, roughness: 0.4 } : { color: 0x6b4426, roughness: 0.8 });
      const g = new THREE.Group();
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.176, 0.26, 6, 18), mat); torso.scale.set(1.2, 1, 0.86); torso.position.y = -0.02; g.add(torso);
      for (const s of [1, -1]) { const pad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), mat); pad.position.set(s * 0.2, 0.16, 0); pad.rotation.z = -s * 0.5; g.add(pad); }
      if (scale) for (let r = 0; r < 4; r++) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.008, 6, 24), mat); band.scale.set(1.04, 0.86, 1); band.rotation.x = Math.PI / 2; band.position.y = -0.14 + r * 0.08; g.add(band); }
      g.position.set(0, 0.05, 0); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      this.b.chest.add(g); this.vest = g;
    }
    if (helmet) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x80868c, metalness: 0.8, roughness: 0.35 });
      const g = new THREE.Group();
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.132, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat); dome.scale.set(0.98, 1.08, 1.08); g.add(dome);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.015), mat); nose.position.set(0, -0.04, 0.135); g.add(nose);
      g.position.set(0, 0.1, -0.005); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      this.b.head.add(g); this.helm = g;
    }
  }
  setWeapon(type) {
    if (this.weaponType === type) return;
    this.weaponType = type;
    if (this.weapon) { this.weapon.parent.remove(this.weapon); this.weapon = null; }
    if (!type || type === 'fists') { this.quiver.visible = false; return; }
    const w = WEAPONS[type];
    this.weapon = buildWeaponMesh(type);
    { const bb = new THREE.Box3().setFromObject(this.weapon); this.tipY = bb.max.y; this.trailOK = w.kind === 'melee' && bb.max.y > 0.25; }
    (w.leftHand ? this.gripL : this.gripR).add(this.weapon);
    this.quiver.visible = !!(w.ammo === 'arrow');
  }
  // the shield rides on the left forearm; when blocking it swings up in front of the chest; with a two-hander or a bow it hangs on the back
  placeShield(dt, s, a, p) {
    const S = this.shield, back = !shieldHand(this.weaponType || 'fists') || s.swim || s.climb || s.sleep;
    if (back) { S.position.set(0, 1.28, -0.26); S.rotation.set(0.12, Math.PI, 0); return; }
    this.obj.updateMatrixWorld(true);
    const e = this.b.elL.getWorldPosition(_v1), h = this.b.haL.getWorldPosition(_v2); this.obj.worldToLocal(e); this.obj.worldToLocal(h);
    const guard = s.block || a === 'bash' ? 1 : 0; this.shieldK += (guard - this.shieldK) * Math.min(1, dt * 16);
    const k = this.shieldK, push = a === 'bash' ? kf(p, [[0, 0], [0.32, -0.05], [0.45, 0.3], [0.7, 0.25], [1, 0]]) : 0;
    const mx = e.x + (h.x - e.x) * 0.5 + 0.075, my = e.y + (h.y - e.y) * 0.5, mz = e.z + (h.z - e.z) * 0.5;
    S.position.set(lerp(mx, 0.1, k), lerp(my, 1.3, k), lerp(mz, 0.36, k) + push);
    S.rotation.set(lerp(0.15, -0.08, k), lerp(1.25, 0.12, k), lerp(0.0, 0.05, k));
  }
  // a faint motion trail behind the blade: only during the strike, fading through the follow-through
  updateTrail(a, p, s) {
    const N = 14, on = !!(a && this.weapon && this.trailOK && TRAIL_ANIMS.has(a) && p > 0.34 && p < 0.7 && !s.dead);
    if (!this.trail) {
      if (!on) return;
      const g = new THREE.BufferGeometry(), pos = new Float32Array(N * 2 * 3), al = new Float32Array(N * 2), idx = [];
      for (let i = 0; i < N - 1; i++) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aA', new THREE.BufferAttribute(al, 1)); g.setIndex(idx);
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.85,0.88,0.92) * vA, vA); }' });
      this.trail = new THREE.Mesh(g, m); this.trail.frustumCulled = false; this.trail.matrixAutoUpdate = false; this.obj.add(this.trail); this.trailPts = [];
    }
    const P = this.trailPts;
    if (on) { this.obj.updateMatrixWorld(true); P.unshift([this.weapon.localToWorld(new THREE.Vector3(0, this.tipY * 0.5, 0)), this.weapon.localToWorld(new THREE.Vector3(0, this.tipY, 0))]); if (P.length > N) P.length = N; }
    else if (P.length) P.splice(-Math.min(P.length, 3), 3);
    this.trail.visible = P.length > 2;
    if (!this.trail.visible) return;
    this.trail.matrix.copy(this.obj.matrixWorld).invert(); // positions are kept in world space
    const pa = this.trail.geometry.attributes.position, aa = this.trail.geometry.attributes.aA;
    for (let i = 0; i < N; i++) { const q = P[Math.min(i, P.length - 1)], f = i < P.length ? (1 - i / P.length) : 0;
      pa.setXYZ(i * 2, q[0].x, q[0].y, q[0].z); pa.setXYZ(i * 2 + 1, q[1].x, q[1].y, q[1].z); aa.setX(i * 2, 0); aa.setX(i * 2 + 1, f * f * 0.42); }
    pa.needsUpdate = true; aa.needsUpdate = true;
  }
  hurt() { this.flash = 1; }
  // s: {speed, grounded, crouch, sprint, swim, action, actionT, block, draw, aiming, pitch, dead, deadT, limp, channel}
  update(dt, s) {
    this.t += dt;
    const b = this.b, T = {}; for (const n in b) T[n] = [0, 0, 0];
    const sp = s.speed || 0, amp = clamp(sp / 6, 0, 1.15);
    this.phase += dt * (sp > 0.15 ? 2.4 + sp * 1.25 : 0);
    const ph = this.phase, sn = Math.sin(ph), cs = Math.cos(ph);
    let hipY = 0.98 - Math.abs(Math.sin(ph)) * 0.045 * amp;
    // locomotion
    T.thL[0] = -sn * 0.72 * amp; T.thR[0] = sn * 0.72 * amp;
    T.knL[0] = amp * (0.15 + 1.05 * Math.max(0, cs)); T.knR[0] = amp * (0.15 + 1.05 * Math.max(0, -cs));
    T.ftL[0] = -T.thL[0] * 0.25; T.ftR[0] = -T.thR[0] * 0.25;
    T.shL[0] = sn * 0.62 * amp; T.shR[0] = -sn * 0.62 * amp;
    T.shL[2] = 0.07; T.shR[2] = -0.07;
    T.elL[0] = -0.25 - 0.55 * amp; T.elR[0] = -0.25 - 0.55 * amp;
    T.spine[0] = 0.08 * amp + (s.sprint ? 0.12 : 0); T.spine[1] = sn * 0.12 * amp; T.chest[1] = -sn * 0.08 * amp;
    T.chest[0] = Math.sin(this.t * 1.9) * 0.02; T.head[0] = -T.spine[0] * 0.6;
    { // walk: heel strike and toe roll, hips sway over the planted foot
      const wk = clamp(sp / 1.5, 0, 1) * (1 - clamp((sp - 2.5) / 2, 0, 1));
      T.ftL[0] += wk * (Math.max(0, -sn) * -0.25 + Math.max(0, sn) * 0.3); T.ftR[0] += wk * (Math.max(0, sn) * -0.25 + Math.max(0, -sn) * 0.3);
      T.hips[2] += wk * cs * 0.05; T.hips[1] += wk * sn * 0.12; T.chest[2] -= wk * cs * 0.03;
    }
    const runK = clamp((sp - 2.6) / 2.4, 0, 1) * (s.grounded !== false ? 1 : 0);
    if (runK > 0) {
      const cyc = ((ph / (PI * 2)) % 1 + 1) % 1, cL = cyc, cR = (cyc + 0.5) % 1;
      // one leg through the stride: 0 contact, .12 down, .3 push-off, .45 flight, .62 fold, .8 knee drive
      const THK = [[0, -0.6], [0.12, -0.36], [0.3, 0.42], [0.45, 0.58], [0.62, 0.05], [0.8, -0.95], [1, -0.6]];
      const KNK = [[0, 0.22], [0.12, 0.62], [0.3, 0.15], [0.45, 1.25], [0.62, 2.05], [0.8, 1.35], [0.92, 0.45], [1, 0.22]];
      const FTK = [[0, -0.2], [0.12, 0.15], [0.3, 0.6], [0.45, 0.45], [0.62, 0.15], [0.8, -0.3], [1, -0.2]];
      const sprintK = s.sprint ? 1.12 : 1, mix = (i, v) => { T[i][0] += (v - T[i][0]) * runK; };
      mix('thL', kf(cL, THK) * sprintK); mix('thR', kf(cR, THK) * sprintK); mix('knL', kf(cL, KNK) * sprintK); mix('knR', kf(cR, KNK) * sprintK);
      mix('ftL', kf(cL, FTK)); mix('ftR', kf(cR, FTK));
      // arms pump opposite the legs, elbows tight, hands crossing slightly toward the centre line
      mix('shL', kf(cR, THK) * 0.95 - 0.12); mix('shR', kf(cL, THK) * 0.95 - 0.12);
      mix('elL', -1.35 - Math.max(0, -kf(cR, THK)) * 0.5); mix('elR', -1.35 - Math.max(0, -kf(cL, THK)) * 0.5);
      T.shL[1] += -0.25 * runK; T.shR[1] += 0.25 * runK; T.shL[2] += 0.06 * runK; T.shR[2] -= 0.06 * runK;
      // body: forward lean, hips counter-rotate against the shoulders, bob lowest on the down pose
      const bob = (kf(cyc, [[0, 0.3], [0.12, 0], [0.3, 0.55], [0.4, 1], [0.5, 0.3], [0.62, 0], [0.8, 0.55], [0.9, 1], [1, 0.3]]) - 0.5) * 0.07;
      hipY += (0.96 + bob - hipY) * runK;
      T.spine[0] += ((s.sprint ? 0.32 : 0.2) - T.spine[0]) * runK * 0.8;
      T.hips[1] += sn * 0.16 * runK; T.spine[1] += -sn * 0.1 * runK; T.chest[1] += -sn * 0.1 * runK;
      T.hips[2] += cs * 0.04 * runK; T.head[0] += (-T.spine[0] * 0.8 - T.head[0]) * runK; T.head[1] -= (T.spine[1] + T.chest[1] + T.hips[1]) * 0.8 * runK;
    }
    if (s.limp) { T.knR[0] *= 0.3; hipY -= Math.max(0, sn) * 0.05 * amp; T.spine[2] = sn * 0.08 * amp; }
    if (!s.grounded && !s.swim) { T.thL[0] = -0.6; T.thR[0] = 0.1; T.knL[0] = 1.0; T.knR[0] = 0.5; T.shL[2] = 0.5; T.shR[2] = -0.5; }
    if (s.crouch) { hipY -= 0.33; T.thL[0] += -1.05; T.thR[0] += -1.05; T.knL[0] += 1.75; T.knR[0] += 1.75; T.ftL[0] -= 0.7; T.ftR[0] -= 0.7; T.spine[0] += 0.4; T.head[0] -= 0.3; }
    if (s.swim) {
      hipY = 0.98; const k = this.t * 3;
      T.shL[0] = -1.3 + Math.sin(k) * 0.7; T.shR[0] = -1.3 + Math.sin(k) * 0.7; T.shL[2] = 0.5 + Math.cos(k) * 0.5; T.shR[2] = -0.5 - Math.cos(k) * 0.5;
      T.thL[0] = Math.sin(k * 2) * 0.3; T.thR[0] = -Math.sin(k * 2) * 0.3; T.knL[0] = 0.3; T.knR[0] = 0.3;
    }
    if (s.dive) {
      const k = this.t * (sp > 0.3 ? 4.2 : 1.6), st = Math.cos(k);
      hipY = 0.98; T.hips[0] = 1.32; T.spine[0] = -0.08; T.head[0] = -0.85; T.neck[0] = -0.2;
      T.shL[0] = -2.75 + Math.sin(k) * 0.5; T.shR[0] = -2.75 + Math.sin(k) * 0.5; T.shL[2] = 0.2 + Math.max(0, st) * 1.0; T.shR[2] = -0.2 - Math.max(0, st) * 1.0;
      T.elL[0] = -0.2 - Math.max(0, -st) * 1.3; T.elR[0] = -0.2 - Math.max(0, -st) * 1.3;
      T.thL[0] = Math.sin(k * 2) * 0.32; T.thR[0] = -Math.sin(k * 2) * 0.32; T.knL[0] = 0.2 + Math.max(0, Math.sin(k * 2)) * 0.45; T.knR[0] = 0.2 + Math.max(0, -Math.sin(k * 2)) * 0.45;
      T.ftL[0] = 0.7; T.ftR[0] = 0.7;
    }
    const w = WEAPONS[this.weaponType || 'fists'];
    // holding pose
    if (this.weaponType && this.weaponType !== 'fists' && !s.swim) {
      if (w.leftHand) { T.elL[0] = -0.5; }
      else if (w.twoHand) { T.shR[0] = -0.5; T.elR[0] = -1.0; T.shL[0] = -0.6; T.elL[0] = -1.2; T.shL[1] = -0.4; T.shL[2] = -0.25; }
      else { T.elR[0] = Math.min(T.elR[0], -0.55); }
      if (w.kind === 'crossbow' || w.kind === 'blow') { T.shR[0] = -0.4; T.elR[0] = -1.1; }
    }
    // gripL orientation for bows (hang vs aim)
    const aimBlend = s.aiming ? 1 : 0;
    this.gripL.rotation.x = lerp(this.gripL.rotation.x, aimBlend * PI / 2, 1 - Math.exp(-dt * 12));
    // aiming ranged
    const pitch = s.pitch || 0;
    this.nock.visible = false;
    if (s.aiming && !s.swim) {
      if (w.kind === 'bow') {
        const d = s.draw || 0;
        T.shL[0] = -1.52 - pitch; T.shL[2] = 0.05; T.elL[0] = 0;
        T.shR[0] = -1.5 - pitch; T.shR[1] = 0.35; T.elR[0] = -0.4 - 1.9 * d; T.chest[1] = -0.3; T.spine[1] = -0.15;
        if (s.hasAmmo) { this.nock.visible = true; this.nock.position.set(0.05, 1.47 + Math.sin(pitch) * 0.4, 0.45 - d * 0.45); this.nock.rotation.set(-pitch, 0, 0); }
      } else if (w.kind === 'crossbow' || w.kind === 'blow') {
        T.shR[0] = -1.45 - pitch; T.elR[0] = -0.25; T.shL[0] = -1.4 - pitch; T.shL[1] = -0.35; T.elL[0] = -0.45;
        if (w.kind === 'blow') { T.shR[0] = -1.2 - pitch; T.elR[0] = -1.5; T.shL[0] = -1.25 - pitch; T.elL[0] = -1.4; }
      } else if (w.kind === 'thrown') {
        T.shR[0] = -2.6; T.elR[0] = -1.2; T.shL[0] = -1.0; T.chest[1] = -0.3;
      }
    }
    if (s.block && !s.aiming) {
      const bw = this.weaponType;
      if (this.shield && shieldHand(bw || 'fists')) { T.shL[0] = -1.25; T.shL[2] = -0.15; T.elL[0] = -1.15; T.shR[0] = -0.9; T.shR[2] = 0.35; T.elR[0] = -1.5; T.elR[1] = -0.4; T.head[0] += 0.08; }
      else if (!bw || bw === 'fists') { T.shR[0] = -1.35; T.shR[2] = 0.25; T.elR[0] = -2.3; T.shL[0] = -1.35; T.shL[2] = -0.25; T.elL[0] = -2.3; T.head[0] += 0.15; }
      else if (WEAPONS[bw]?.twoHand) { T.shR[0] = -1.3; T.shR[2] = 0.35; T.elR[0] = -1.1; T.elR[1] = -1.4; T.shL[0] = -1.3; T.shL[2] = -0.45; T.elL[0] = -1.2; }
      else { T.shR[0] = -1.25; T.shR[2] = 0.55; T.elR[0] = -1.45; T.elR[1] = -0.6; T.shL[0] = -1.0; T.elL[0] = -1.4; T.shL[2] = -0.3; }
      T.spine[0] += 0.12; hipY -= 0.06; T.knL[0] += 0.25; T.knR[0] += 0.25;
    }
    // channel (bandaging/eating/drinking)
    if (s.channel) { const k = Math.sin(this.t * 8) * 0.15; T.shR[0] = -1.1 + k; T.elR[0] = -1.6; T.shL[0] = -0.9 - k; T.elL[0] = -1.5; T.head[0] = 0.35; }
    // attacks
    const a = s.action, p = s.actionT || 0;
    const twoH = WEAPONS[this.weaponType]?.twoHand;
    const follow = () => { T.shL[0] = T.shR[0] + 0.25; T.shL[1] = -0.5; T.shL[2] = -0.3; T.elL[0] = T.elR[0] - 0.2; };
    if (a === 'slash' || a === 'heavy') { // diagonal cut from high right to low left
      T.shR[0] = kf(p, [[0, -0.5], [0.3, -2.6], [0.4, -2.8], [0.5, -1.2], [0.6, -0.25], [0.78, -0.3], [1, -0.5]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.3, -0.55], [0.4, -0.65], [0.5, 0.2], [0.6, 0.75], [0.78, 0.6], [1, -0.1]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.3, -1.4], [0.4, -1.5], [0.5, -0.5], [0.6, -0.1], [0.78, -0.2], [1, -0.6]]);
      T.spine[1] = kf(p, [[0, 0], [0.3, 0.5], [0.4, 0.6], [0.52, -0.35], [0.62, -0.62], [0.78, -0.55], [1, 0]]);
      T.spine[0] += kf(p, [[0, 0], [0.4, -0.12], [0.6, 0.32], [0.78, 0.25], [1, 0]]);
      if (a === 'heavy' || twoH) follow();
    } else if (a === 'overhead') { // straight vertical chop
      T.shR[0] = kf(p, [[0, -0.6], [0.32, -2.9], [0.42, -3.1], [0.52, -1.5], [0.6, -0.4], [0.78, -0.45], [1, -0.6]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.38, -0.15], [0.56, 0.08], [1, -0.1]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.38, -1.75], [0.56, -0.1], [1, -0.6]]);
      T.spine[0] += kf(p, [[0, 0], [0.38, -0.2], [0.56, 0.45], [1, 0]]);
      T.head[0] += kf(p, [[0, 0], [0.38, -0.15], [0.56, 0.2], [1, 0]]);
      hipY -= kf(p, [[0, 0], [0.56, 0.08], [1, 0]]);
      if (twoH) follow();
    } else if (a === 'slashSide' || a === 'heavySide') { // horizontal sweep from the right
      T.shR[0] = kf(p, [[0, -0.7], [0.35, -1.35], [0.58, -1.35], [1, -0.7]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.32, -1.2], [0.4, -1.35], [0.5, -0.2], [0.6, 0.85], [0.78, 0.7], [1, -0.1]]);
      T.shR[1] = kf(p, [[0, 0], [0.35, 0.55], [0.5, 0], [0.6, -0.5], [0.78, -0.45], [1, 0]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.35, -1.1], [0.58, -0.15], [1, -0.6]]);
      T.elR[1] = kf(p, [[0, 0], [0.3, -1.3], [0.62, -1.3], [1, 0]]);
      T.spine[1] = kf(p, [[0, 0], [0.32, 0.7], [0.4, 0.82], [0.52, 0], [0.62, -0.85], [0.78, -0.75], [1, 0]]);
      T.chest[1] = kf(p, [[0, 0], [0.4, 0.3], [0.62, -0.35], [0.78, -0.3], [1, 0]]);
      if (a === 'heavySide' || twoH) follow();
    } else if (a === 'slashUp') { // rising backhand
      T.shR[0] = kf(p, [[0, -0.5], [0.32, -0.1], [0.55, -2.3], [1, -0.5]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.32, 0.6], [0.55, -0.7], [1, -0.1]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.32, -1.3], [0.55, -0.2], [1, -0.6]]);
      T.spine[1] = kf(p, [[0, 0], [0.32, -0.55], [0.55, 0.5], [1, 0]]);
      T.spine[0] += kf(p, [[0, 0], [0.32, 0.3], [0.55, -0.1], [1, 0]]);
      if (twoH) follow();
    } else if (a === 'thrust' || a === 'stab' || a === 'thrustHigh' || a === 'stabLow') {
      const k = a === 'stab' || a === 'stabLow' ? 0.8 : 1, hi = a === 'thrustHigh', lo = a === 'stabLow';
      T.shR[0] = kf(p, [[0, -0.6], [0.3, -0.9 * k], [0.5, hi ? -1.95 : lo ? -1.0 : -1.55], [1, -0.6]]);
      T.elR[0] = kf(p, [[0, -1.0], [0.3, -2.0], [0.5, -0.05], [1, -1.0]]);
      T.spine[1] = kf(p, [[0, 0], [0.3, 0.35], [0.5, -0.35], [1, 0]]);
      if (lo) { T.spine[0] += kf(p, [[0, 0], [0.5, 0.35], [1, 0]]); hipY -= kf(p, [[0, 0], [0.5, 0.15], [1, 0]]); T.thL[0] -= kf(p, [[0, 0], [0.5, 0.5], [1, 0]]); T.knL[0] += kf(p, [[0, 0], [0.5, 0.6], [1, 0]]); }
      if (hi) { T.spine[0] += kf(p, [[0, 0], [0.5, -0.15], [1, 0]]); T.thR[0] += kf(p, [[0, 0], [0.5, 0.4], [1, 0]]); }
      if (twoH) { T.shL[0] = T.shR[0] + 0.3; T.elL[0] = -0.9; T.shL[1] = -0.5; }
    } else if (a === 'lungeStab') { // chamber the blade at the hip, then drive it straight in
      T.shR[0] = kf(p, [[0, -0.6], [0.3, -0.35], [0.4, -0.3], [0.5, -1.25], [0.58, -1.5], [0.78, -1.45], [1, -0.6]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.3, -0.45], [0.4, -0.5], [0.52, 0.05], [0.78, 0.05], [1, -0.1]]);
      T.shR[1] = kf(p, [[0, 0], [0.35, 0.3], [0.55, -0.15], [1, 0]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.3, -1.9], [0.4, -2.0], [0.5, -0.7], [0.58, -0.05], [0.78, -0.15], [1, -0.6]]);
      T.spine[1] = kf(p, [[0, 0], [0.35, 0.55], [0.42, 0.6], [0.56, -0.55], [0.78, -0.45], [1, 0]]);
      T.spine[0] += kf(p, [[0, 0], [0.4, -0.05], [0.58, 0.35], [0.78, 0.3], [1, 0]]);
      T.thL[0] -= kf(p, [[0, 0], [0.4, 0], [0.58, 0.45], [0.8, 0.4], [1, 0]]); T.knL[0] += kf(p, [[0, 0], [0.58, 0.55], [0.8, 0.5], [1, 0]]);
      hipY -= kf(p, [[0, 0], [0.58, 0.08], [0.8, 0.07], [1, 0]]);
      if (twoH) { T.shL[0] = T.shR[0] + 0.25; T.elL[0] = T.elR[0] - 0.4; T.shL[1] = -0.55; T.shL[2] = -0.2; }
    } else if (a === 'stabDown') { // overhand stab with the blade pointing down
      T.shR[0] = kf(p, [[0, -0.6], [0.32, -2.7], [0.42, -2.85], [0.54, -1.2], [0.62, -0.75], [0.8, -0.8], [1, -0.6]]);
      T.shR[2] = kf(p, [[0, -0.1], [0.32, -0.3], [0.55, 0.15], [1, -0.1]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.32, -1.7], [0.42, -1.85], [0.54, -0.7], [0.62, -0.45], [0.8, -0.5], [1, -0.6]]);
      T.spine[0] += kf(p, [[0, 0], [0.42, -0.18], [0.6, 0.38], [0.8, 0.3], [1, 0]]);
      T.spine[1] = kf(p, [[0, 0], [0.4, 0.25], [0.6, -0.2], [1, 0]]);
      hipY -= kf(p, [[0, 0], [0.6, 0.07], [1, 0]]);
    } else if (a === 'punch') {
      T.shR[0] = kf(p, [[0, -0.7], [0.3, -0.9], [0.5, -1.55], [1, -0.7]]);
      T.elR[0] = kf(p, [[0, -2.0], [0.3, -2.2], [0.5, -0.1], [1, -2.0]]);
      T.shL[0] = -0.8; T.elL[0] = -2.0; T.spine[1] = kf(p, [[0, 0], [0.3, 0.3], [0.5, -0.4], [1, 0]]);
    } else if (a === 'hook') {
      T.shR[0] = kf(p, [[0, -0.8], [0.3, -1.25], [0.5, -1.3], [1, -0.8]]);
      T.shR[2] = kf(p, [[0, -0.2], [0.3, -1.1], [0.5, 0.5], [1, -0.2]]);
      T.elR[0] = -1.7; T.shL[0] = -0.8; T.elL[0] = -2.0;
      T.spine[1] = kf(p, [[0, 0], [0.3, 0.5], [0.5, -0.6], [1, 0]]);
    } else if (a === 'throw') {
      T.shR[0] = kf(p, [[0, -1.0], [0.35, -2.9], [0.55, -0.9], [1, -0.6]]);
      T.elR[0] = kf(p, [[0, -0.6], [0.35, -1.5], [0.55, -0.1], [1, -0.6]]);
      T.spine[1] = kf(p, [[0, 0], [0.35, 0.5], [0.55, -0.5], [1, 0]]);
      T.shL[0] = kf(p, [[0, -0.5], [0.35, -1.2], [0.6, -0.2]]);
    } else if (a === 'bash') { // shove the shield forward from the shoulder, driving off the back foot
      T.shL[0] = kf(p, [[0, -1.2], [0.3, -0.9], [0.45, -1.5], [0.7, -1.45], [1, -1.2]]); T.elL[0] = kf(p, [[0, -1.2], [0.3, -1.6], [0.45, -0.35], [0.7, -0.4], [1, -1.2]]);
      T.spine[1] = kf(p, [[0, 0], [0.3, -0.45], [0.45, 0.35], [0.7, 0.3], [1, 0]]); T.spine[0] += kf(p, [[0, 0], [0.3, -0.05], [0.45, 0.25], [1, 0]]);
      T.thL[0] -= kf(p, [[0, 0], [0.45, 0.55], [0.75, 0.5], [1, 0]]); T.knL[0] += kf(p, [[0, 0], [0.45, 0.5], [1, 0]]); hipY -= kf(p, [[0, 0], [0.45, 0.07], [1, 0]]);
      T.shR[0] = -0.8; T.elR[0] = -1.3;
    } else if (a === 'reload') {
      T.shR[0] = -0.9; T.elR[0] = -1.6 + Math.sin(p * PI * 2) * 0.4; T.shL[0] = -0.8; T.elL[0] = -0.6; T.head[0] = 0.4;
    }
    const MELEE = ['slash', 'heavy', 'overhead', 'slashSide', 'heavySide', 'slashUp', 'thrust', 'stab', 'thrustHigh', 'stabLow', 'punch', 'hook', 'lungeStab', 'stabDown'];
    if (a === 'slash' || a === 'heavy' || a === 'overhead' || a === 'slashUp') T.haR[0] += kf(p, [[0, 0], [0.34, -0.55], [0.42, -0.6], [0.54, 0.5], [0.7, 0.3], [1, 0]]) * (a === 'slashUp' ? -1 : 1);
    else if (a === 'slashSide' || a === 'heavySide') T.haR[2] += kf(p, [[0, 0], [0.36, 0.55], [0.44, 0.6], [0.56, -0.5], [0.75, -0.3], [1, 0]]);
    if (a && MELEE.includes(a)) {
      const heavyA = a === 'heavy' || a === 'heavySide' || a === 'overhead' || twoH, g = heavyA ? 1.25 : 1, lk = 1 - runK * 0.65;
      const step = kf(p, [[0, 0], [0.32, -0.35], [0.42, -0.4], [0.56, 1], [0.78, 0.85], [1, 0]]) * g * lk;
      T.thL[0] -= Math.max(0, step) * 0.55 - Math.min(0, step) * 0.25; T.knL[0] += Math.abs(step) * 0.45;
      T.thR[0] += Math.max(0, step) * 0.35; T.knR[0] += Math.max(0, step) * 0.25 + Math.max(0, -step) * 0.35; T.ftR[0] += Math.max(0, step) * 0.35;
      hipY -= Math.abs(step) * 0.06;
      // hips lead the twist, shoulders follow (wind up to the right, release to the left)
      T.hips[1] += kf(p, [[0, 0], [0.38, 0.3], [0.56, -0.3], [0.8, -0.25], [1, 0]]) * g * lk;
      if (!twoH && a !== 'punch' && a !== 'hook') { // off hand: guards forward on the wind-up, pulls back to counterbalance the strike
        T.shL[0] = kf(p, [[0, -0.4], [0.38, -1.0], [0.58, 0.35], [0.8, 0.25], [1, -0.4]]); T.shL[2] = kf(p, [[0, 0.1], [0.58, 0.45], [1, 0.1]]); T.elL[0] = kf(p, [[0, -0.9], [0.38, -1.3], [0.58, -0.5], [1, -0.9]]);
      }
      T.head[1] -= T.spine[1] * 0.5; // eyes stay on the target
    }
    if (a === 'grab') { // lunge with both arms, seize, then twist and throw
      const sh = kf(p, [[0, -0.6], [0.3, -1.55], [0.55, -1.2], [1, -0.6]]), el = kf(p, [[0, -0.8], [0.3, -0.15], [0.55, -1.5], [1, -0.8]]);
      T.shR[0] = sh; T.shL[0] = sh; T.elR[0] = el; T.elL[0] = el; T.shR[2] = 0.15; T.shL[2] = -0.15;
      T.spine[0] += kf(p, [[0, 0], [0.3, 0.4], [0.6, -0.1], [1, 0]]); T.spine[1] = kf(p, [[0, 0], [0.45, 0], [0.7, 0.8], [1, 0]]);
      hipY -= kf(p, [[0, 0], [0.3, 0.12], [1, 0]]); T.thL[0] -= kf(p, [[0, 0], [0.3, 0.6], [1, 0]]); T.knL[0] += kf(p, [[0, 0], [0.3, 0.5], [1, 0]]);
    }
    if (s.charge > 0 && !a) { // winding up a power attack
      const k = Math.min(1, s.charge), tr = Math.sin(this.t * 38) * 0.03 * k;
      T.shR[0] = -1.0 - 1.9 * k + tr; T.shR[2] = -0.25; T.elR[0] = -0.8 - 0.9 * k; T.spine[0] += -0.15 * k; T.spine[1] = 0.4 * k; T.chest[1] = 0.2 * k;
      hipY -= 0.08 * k; T.knL[0] += 0.3 * k; T.knR[0] += 0.3 * k;
      if (twoH) follow(); else { T.shL[0] = -0.9; T.elL[0] = -1.2; }
    }
    if (s.throwAim && !a) { // weapon raised overhead, off-hand pointing at the target
      T.shR[0] = -2.55; T.shR[2] = -0.35; T.elR[0] = -1.0; T.elR[1] = 0.9; T.shL[0] = -1.45; T.shL[2] = 0.1; T.elL[0] = -0.2;
      T.chest[1] = -0.45; T.spine[1] = -0.3; T.spine[0] -= 0.1;
    }
    if (s.knock) { T.shL[2] = 1.0; T.shR[2] = -1.0; T.elL[0] = -0.4; T.elR[0] = -0.5; T.thL[0] = -0.35; T.knL[0] = 0.6; T.thR[0] = -0.1; T.knR[0] = 0.2; T.head[0] = -0.25; }
    const roll = s.roll ?? -1;
    if (roll >= 0 && roll < 1 && !s.dead) { hipY = 0.55; T.thL[0] = -1.9; T.thR[0] = -1.9; T.knL[0] = 2.3; T.knR[0] = 2.3; T.shL[0] = -1.1; T.shR[0] = -1.1; T.elL[0] = -1.9; T.elR[0] = -1.9; T.spine[0] = 0.7; T.head[0] = 0.5; }
    if (s.flinch > 0 && !s.knock) { T.spine[0] -= 0.3; T.head[0] -= 0.35; T.shL[0] -= 0.4; T.shR[0] -= 0.3; T.chest[1] += 0.15; }
    // climbing a trunk / perched on a branch / sleeping
    if (s.climb) {
      const k = Math.sin(this.t * 6) * (s.climbMove ? 1 : 0.15);
      hipY = 0.98; T.shL[0] = -2.7 + k * 0.4; T.shR[0] = -2.7 - k * 0.4; T.elL[0] = -0.5; T.elR[0] = -0.5;
      T.thL[0] = -0.9 - k * 0.4; T.thR[0] = -0.9 + k * 0.4; T.knL[0] = 1.3; T.knR[0] = 1.3; T.spine[0] = 0.1;
    } else if (s.perch) {
      hipY = 0.98; T.thL[0] = -1.45; T.thR[0] = -1.45; T.knL[0] = 1.35; T.knR[0] = 1.35; T.thL[2] = 0.15; T.thR[2] = -0.15;
      if (!s.aiming) { T.shL[0] = -0.4; T.shR[0] = -0.4; T.elL[0] = -0.8; T.elR[0] = -0.8; }
    }
    if (s.sleep) { T.head[0] = 0.6; T.shL[0] = -0.6; T.shR[0] = -0.6; T.elL[0] = -1.6; T.elR[0] = -1.6; if (!s.perch) { T.thL[0] = -1.0; T.thR[0] = -0.9; T.knL[0] = 1.5; T.knR[0] = 1.4; } }
    if (s.victory) { // arms raised in triumph
      const k = Math.sin(this.t * 2.2) * 0.08;
      T.shL[0] = -2.85 + k; T.shR[0] = -2.85 - k; T.shL[2] = 0.35; T.shR[2] = -0.35; T.elL[0] = -0.35; T.elR[0] = -0.35;
      T.spine[0] = -0.12; T.chest[0] = -0.08; T.head[0] = -0.3; hipY = 0.98;
    }
    // landing from a jump or fall: absorb it with the knees
    if (s.land > 0) { const k = Math.sin(s.land * PI); hipY -= 0.26 * k; T.thL[0] -= 0.7 * k; T.thR[0] -= 0.7 * k; T.knL[0] += 1.2 * k; T.knR[0] += 1.2 * k; T.spine[0] += 0.3 * k; T.shL[2] += 0.3 * k; T.shR[2] -= 0.3 * k; }
    // bending down to pick something up
    if (s.pick > 0 && !a) { const k = Math.sin((1 - s.pick) * PI); hipY -= 0.3 * k; T.spine[0] += 0.75 * k; T.thL[0] -= 0.8 * k; T.thR[0] -= 0.5 * k; T.knL[0] += 1.2 * k; T.knR[0] += 0.9 * k; T.shR[0] = -0.9 * k; T.elR[0] = -0.2; T.head[0] += 0.3 * k; }
    // kneeling to drink, butcher, cook or build a fire
    if (s.kneel && !s.swim) { hipY = 0.55; T.thL[0] = -1.45; T.knL[0] = 1.5; T.ftL[0] = 0; T.thR[0] = -0.15; T.knR[0] = 1.95; T.spine[0] = 0.45; T.head[0] = 0.4; T.shL[0] = -0.85; T.shR[0] = -0.85; T.elL[0] = -0.4; T.elR[0] = -0.4; }
    // idle life: glance around, shift weight
    const still = sp < 0.2 && !a && !s.emote && !s.aiming && !s.block && !s.climb && !s.perch && !s.sleep && !s.dead && !s.swim && !s.knock && !s.victory && !s.channel;
    this.idle += ((still ? 1 : 0) - this.idle) * Math.min(1, dt * 1.5);
    if (this.idle > 0.01) {
      const k = this.idle, lt = this.t;
      T.head[1] += (Math.sin(lt * 0.37) * 0.45 + Math.sin(lt * 1.3) * 0.08) * k; T.neck[1] += Math.sin(lt * 0.37) * 0.15 * k;
      T.hips[2] += Math.sin(lt * 0.42) * 0.035 * k; T.spine[2] -= Math.sin(lt * 0.42) * 0.03 * k;
      T.knL[0] += Math.max(0, Math.sin(lt * 0.42)) * 0.12 * k; T.knR[0] += Math.max(0, -Math.sin(lt * 0.42)) * 0.12 * k;
      if (!this.weaponType || this.weaponType === 'fists') { T.shL[2] += 0.05 * k; T.shR[2] -= 0.05 * k; }
    }
    // emote: twerk — squat with hands on the knees, hips bouncing
    if (s.emote && !s.dead) {
      const k = this.t * 15, b = Math.sin(k), bb = Math.abs(Math.sin(k));
      hipY = 0.72 - bb * 0.03;
      T.hips[0] = 0.5 + b * 0.24; T.hips[2] = Math.sin(this.t * 2.4) * 0.05;
      T.spine[0] = 0.32 - b * 0.12; T.chest[0] = 0.12; T.neck[0] = -0.25; T.head[0] = -0.5 + b * 0.06; T.head[1] = Math.sin(this.t * 1.3) * 0.3;
      T.thL[0] = -1.5 - b * 0.24; T.thR[0] = -1.5 - b * 0.24; T.thL[2] = 0.22; T.thR[2] = -0.22; T.knL[0] = 1.5; T.knR[0] = 1.5; T.ftL[0] = 0; T.ftR[0] = 0;
      T.shL[0] = -0.95; T.shR[0] = -0.95; T.shL[2] = 0.28; T.shR[2] = -0.28; T.elL[0] = -0.25; T.elR[0] = -0.25;
    }
    // aim pitch for chest/head
    if (!s.dead && !s.sleep) { T.chest[0] += -pitch * 0.25; T.head[0] += -pitch * 0.35; }
    // death
    const r = 1 - Math.exp(-dt * (a ? (p > 0.36 && p < 0.62 ? 34 : 22) : s.emote ? 32 : 13 + runK * 10));
    for (const n in T) { const c = this.cur[n], t = T[n]; c[0] += (t[0] - c[0]) * r; c[1] += (t[1] - c[1]) * r; c[2] += (t[2] - c[2]) * r; b[n].rotation.set(c[0], c[1], c[2]); }
    b.hips.position.y += (hipY - b.hips.position.y) * r;
    if (roll >= 0 && roll < 1 && !s.dead) { const e = roll * roll * (3 - 2 * roll); b.hips.rotation.x = PI * 2 * e; b.hips.position.y = 0.55 + Math.sin(roll * PI) * 0.15; }
    if (s.dead) {
      const d = clamp((s.deadT || 0) / 0.7, 0, 1), e = d * d;
      const dd = s.deathDir || 0; // 0: falls back, 1: falls forward onto the face, 2: crumples sideways
      if (dd === 0) { b.root.rotation.x = -PI / 2 * e; b.root.position.y = 0.1 * e; }
      else if (dd === 1) { b.root.rotation.x = PI / 2 * e; b.root.position.y = 0.14 * e; b.head.rotation.y = 1.0 * e; }
      else { b.root.rotation.z = PI / 2 * e; b.root.position.y = 0.16 * e; b.thL.rotation.x = -0.9 * e; b.knL.rotation.x = 1.4 * e; }
      b.shL.rotation.z = 1.2 * e; b.shR.rotation.z = -1.2 * e; if (dd !== 2) { b.thL.rotation.x = -0.2; b.knL.rotation.x = 0.3; }
    } else if (s.knock) {
      b.root.rotation.x += (-PI / 2 * 0.92 - b.root.rotation.x) * Math.min(1, dt * 12); b.root.rotation.z *= 0.8; b.root.position.y = 0.12;
    } else if (s.sleep && !s.perch) {
      b.root.rotation.x = 0; b.root.rotation.z += (Math.PI / 2 - b.root.rotation.z) * Math.min(1, dt * 4); b.root.position.y = 0.17; b.root.position.x = 0.0;
    } else { b.root.rotation.x *= 1 - Math.min(1, dt * 7); b.root.rotation.z *= 0.8; b.root.position.y *= 0.85; }
    // while aiming a throw, hold the weapon like a javelin: pointing forward and slightly up
    if (s.throwAim) {
      this.obj.updateMatrixWorld(true);
      const pq = this.gripR.parent.getWorldQuaternion(_q1), oq = this.obj.getWorldQuaternion(_q2);
      _q3.setFromUnitVectors(_Y, _v3.set(0, 0.25, 1).normalize().applyQuaternion(oq));
      this.gripR.quaternion.copy(pq.invert().multiply(_q3)); this.gripJav = true;
    } else if (this.gripJav) { this.gripR.rotation.set(PI / 2, 0, 0); this.gripJav = false; }
    const STABS = { thrust: 1, thrustHigh: 1, stab: 1, stabLow: 1, lungeStab: 1, stabDown: -1 };
    if (a && STABS[a] && this.weapon && !s.throwAim) {
      const wgt = kf(p, [[0, 0], [0.22, 1], [0.85, 1], [1, 0]]);
      this.obj.updateMatrixWorld(true);
      const pq = this.gripR.parent.getWorldQuaternion(_q1), oq = this.obj.getWorldQuaternion(_q2);
      const dir = STABS[a] < 0 ? _v3.set(0, -0.75, 0.66) : _v3.set(0, 0.04 + (s.pitch || 0) * 0.5, 1);
      _q3.setFromUnitVectors(_Y, dir.normalize().applyQuaternion(oq));
      const target = pq.invert().multiply(_q3);
      this.gripR.quaternion.setFromEuler(_eGrip).slerp(target, wgt); this.gripStab = true;
    } else if (this.gripStab && !s.throwAim) { this.gripR.rotation.set(PI / 2, 0, 0); this.gripStab = false; }
    // nocked arrow runs from the drawing hand through the bow hand
    if (this.nock.visible) {
      this.obj.updateMatrixWorld(true);
      const hl = b.haL.getWorldPosition(_v1), hr = b.haR.getWorldPosition(_v2); this.obj.worldToLocal(hl); this.obj.worldToLocal(hr);
      _v3.subVectors(hl, hr); const len = _v3.length(); _v3.normalize();
      this.nock.quaternion.setFromUnitVectors(_Z, _v3); this.nock.position.copy(hr).addScaledVector(_v3, Math.max(0.3, len - 0.3));
    }
    if (this.shield) this.placeShield(dt, s, a, p);
    this.updateTrail(a, p, s);
    // weapon swing alignment for one-handed bows held in left hand
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - dt * 4); for (const m of this.mats) m.emissive.setRGB(this.flash * 0.6, 0, 0); }
  }
}

// ---------------- Mutt (wolf-like beast) ----------------
const MUTT_BONES = [
  ['root', null, [0, 0, 0]], ['body', 'root', [0, 0.78, 0]], ['neck', 'body', [0, 0.12, 0.45]], ['head', 'neck', [0, 0.08, 0.2]], ['tail', 'body', [0, 0.1, -0.52]],
  ['fl', 'body', [0.17, -0.08, 0.36]], ['flk', 'fl', [0, -0.33, 0]], ['fr', 'body', [-0.17, -0.08, 0.36]], ['frk', 'fr', [0, -0.33, 0]],
  ['bl', 'body', [0.17, -0.06, -0.38]], ['blk', 'bl', [0, -0.33, 0]], ['br', 'body', [-0.17, -0.06, -0.38]], ['brk', 'br', [0, -0.33, 0]],
];
export const BEAST_KINDS = {
  wolf: { fur: '#2a2420', fur2: '#4a3e33', belly: '#5b4b3d', scale: [1.15, 1.15, 1.15], eyes: 0xff3010 },
  herder: { fur: '#7d7a74', fur2: '#a9a49b', belly: '#5e5a54', scale: [1.55, 1.55, 1.55], eyes: 0x8dff3a },
  deer: { fur: '#8a5a32', fur2: '#a7744a', belly: '#e3d2b8', scale: [1.0, 1.3, 1.15], antlers: true },
  boar: { fur: '#3a2c22', fur2: '#4b3a2d', belly: '#5a4a3c', scale: [1.15, 0.85, 1.05], tusks: true },
};
export class Mutt {
  constructor(kind = 'wolf') {
    const K = BEAST_KINDS[kind] || BEAST_KINDS.wolf;
    const fur = K.fur, fur2 = K.fur2, belly = K.belly;
    const S = (r, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h);
    const C = (r, l) => new THREE.CapsuleGeometry(r, l, 6, 12);
    const parts = [
      [C(0.27, 0.62), 'body', fur, [0, 0.8, -0.02], [PI / 2, 0, 0], [1, 1, 0.95]],
      [S(0.3, 16, 12), 'body', fur2, [0, 0.86, 0.28], null, [1, 1.05, 1]],
      [S(0.22), 'body', belly, [0, 0.66, 0.0], null, [0.9, 0.6, 1.8]],
      [C(0.15, 0.22), 'neck', fur2, [0, 0.98, 0.55], [1.0, 0, 0]],
      [S(0.17, 16, 12), 'head', fur, [0, 1.06, 0.74], null, [1, 0.92, 1.1]],
      [C(0.075, 0.18), 'head', fur2, [0, 1.0, 0.92], [PI / 2, 0, 0]],
      [S(0.035, 8, 6), 'head', '#0a0a0a', [0, 1.01, 1.04]],
      [new THREE.ConeGeometry(0.06, 0.16, 8), 'head', fur, [0.09, 1.2, 0.7], [-0.2, 0, -0.25]],
      [new THREE.ConeGeometry(0.06, 0.16, 8), 'head', fur, [-0.09, 1.2, 0.7], [-0.2, 0, 0.25]],
      [C(0.05, 0.42), 'tail', fur, [0, 0.82, -0.78], [-1.0, 0, 0]],
      [S(0.24, 14, 10), 'neck', fur2, [0, 0.95, 0.48], null, [1.2, 1.0, 0.8]],
      [new THREE.ConeGeometry(0.012, 0.05, 5), 'head', '#e8e0cc', [0.035, 0.95, 0.98], [PI, 0, 0]], [new THREE.ConeGeometry(0.012, 0.05, 5), 'head', '#e8e0cc', [-0.035, 0.95, 0.98], [PI, 0, 0]],
      [S(0.04, 8, 6), 'tail', fur2, [0, 0.62, -0.98]],
    ];
    for (const [n, x, z] of [['fl', 0.17, 0.36], ['fr', -0.17, 0.36], ['bl', 0.17, -0.38], ['br', -0.17, -0.38]]) {
      parts.push([C(0.075, 0.22), n, fur, [x, 0.55, z]]);
      parts.push([C(0.05, 0.26), n + 'k', fur2, [x, 0.22, z]]);
      parts.push([S(0.06, 10, 8), n + 'k', '#1a1512', [x, 0.05, z + 0.04], null, [1, 0.6, 1.4]]);
      for (const cx of [-0.025, 0, 0.025]) parts.push([new THREE.ConeGeometry(0.008, 0.035, 4), n + 'k', '#d8d0c0', [x + cx, 0.03, z + 0.12], [PI / 2, 0, 0]]);
    }
    const { mesh, bones, mat } = buildSkinned(MUTT_BONES, parts, { mat: texturedMat('fur') });
    this.mesh = mesh; this.b = bones; this.mats = [mat];
    this.obj = new THREE.Group(); this.obj.add(mesh); this.obj.scale.set(...K.scale);
    const eyeMat = K.eyes ? new THREE.MeshStandardMaterial({ color: 0x000000, emissive: K.eyes, emissiveIntensity: 3 }) : new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.2 });
    for (const x of [0.07, -0.07]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eyeMat); e.position.set(x, 0.12, 0.22); bones.head.add(e); }
    if (K.antlers) {
      const am = new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.7 });
      for (const s of [1, -1]) {
        const main = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.45, 6), am); main.position.set(s * 0.08, 0.32, 0.02); main.rotation.set(-0.3, 0, -s * 0.45); bones.head.add(main);
        for (let k = 0; k < 2; k++) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.017, 0.2, 5), am); t.position.set(s * (0.13 + k * 0.05), 0.4 + k * 0.1, 0.1); t.rotation.set(0.6, 0, -s * 0.2); bones.head.add(t); }
      }
    }
    if (K.tusks) {
      const tm = new THREE.MeshStandardMaterial({ color: 0xeae2cc, roughness: 0.5 });
      for (const s of [1, -1]) { const t = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.12, 6), tm); t.position.set(s * 0.06, 0.0, 0.33); t.rotation.set(-0.6, 0, s * 0.4); bones.head.add(t); }
    }
    this.phase = 0; this.t = 0; this.flash = 0;
  }
  update(dt, s) {
    this.t += dt; const b = this.b, sp = s.speed || 0, amp = clamp(sp / 7, 0, 1);
    this.phase += dt * (sp > 0.1 ? 3 + sp * 1.2 : 0);
    const ph = this.phase;
    b.fl.rotation.x = Math.sin(ph) * 0.8 * amp; b.fr.rotation.x = Math.sin(ph + 0.5) * 0.8 * amp;
    b.bl.rotation.x = Math.sin(ph + PI) * 0.8 * amp; b.br.rotation.x = Math.sin(ph + PI + 0.5) * 0.8 * amp;
    b.flk.rotation.x = -Math.max(0, Math.cos(ph)) * 0.9 * amp; b.frk.rotation.x = -Math.max(0, Math.cos(ph + 0.5)) * 0.9 * amp;
    b.blk.rotation.x = Math.max(0, Math.cos(ph + PI)) * 0.8 * amp; b.brk.rotation.x = Math.max(0, Math.cos(ph + PI + 0.5)) * 0.8 * amp;
    b.body.position.y = 0.78 + Math.sin(ph * 2) * 0.04 * amp; b.body.rotation.x = Math.sin(ph) * 0.06 * amp;
    b.tail.rotation.x = 0.3 + Math.sin(this.t * 6) * 0.15; b.tail.rotation.y = Math.sin(this.t * 4) * 0.3;
    const atk = s.attackT > 0 ? Math.sin(clamp(s.attackT, 0, 1) * PI) : 0;
    b.neck.rotation.x = 0.1 + atk * 0.5 - (sp < 0.5 ? Math.sin(this.t) * 0.05 : 0); b.head.rotation.x = -atk * 0.4;
    if (s.dead) { const d = clamp(s.deadT / 0.5, 0, 1); b.root.rotation.z = PI / 2 * d; b.root.position.y = 0.2 * d; }
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - dt * 4); for (const m of this.mats) m.emissive.setRGB(this.flash * 0.6, 0, 0); }
  }
}

// ---------------- Rabbit (food source) ----------------
export class Rabbit {
  constructor() {
    const m = new THREE.MeshStandardMaterial({ color: 0x9a8064, roughness: 0.95 });
    const w = new THREE.MeshStandardMaterial({ color: 0xe8e0d4, roughness: 0.95 });
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), m); body.scale.set(1, 0.85, 1.35); body.position.set(0, 0.15, 0); g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), m); head.position.set(0, 0.25, 0.17); g.add(head);
    for (const x of [0.035, -0.035]) { const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.12, 4, 8), m); e.position.set(x, 0.37, 0.15); e.rotation.x = -0.2; g.add(e); }
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), w); tail.position.set(0, 0.17, -0.2); g.add(tail);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    this.obj = g; this.body = body; this.t = Math.random() * 10;
  }
  update(dt, speed, dead) {
    this.t += dt;
    if (dead) { this.obj.rotation.z = PI / 2; return; }
    const hop = speed > 0.3 ? Math.abs(Math.sin(this.t * 9)) * 0.18 : 0;
    this.body.position.y = 0.15 + hop; this.obj.children.forEach((c, i) => { if (i > 0) c.position.y = [0, 0.25, 0.37, 0.37, 0.17][i] + hop; });
  }
}

// ---------------- Crow mutt (flying) ----------------
export class Bird {
  constructor() {
    const fur = surfaceTex('fur');
    const m = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.55, map: fur, bumpMap: fur, bumpScale: 1.2 });
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), m); torso.scale.set(0.8, 0.75, 1.5); body.add(torso);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 9), m); head.position.set(0, 0.07, 0.25); body.add(head);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.13, 8), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.3 }));
    beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.05, 0.37); body.add(beak);
    const eyeM = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xff2a10, emissiveIntensity: 3 });
    for (const x of [0.045, -0.045]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 5), eyeM); e.position.set(x, 0.1, 0.31); body.add(e); }
    const tail = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6), m); tail.scale.set(0.9, 0.12, 1.2); tail.position.set(0, 0.01, -0.3); body.add(tail);
    const wing = () => { const p = new THREE.Group(), w = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 6), m); w.scale.set(1.8, 0.08, 0.85); w.position.x = 0.4; p.add(w); return p; };
    this.wl = wing(); this.wl.position.set(0.07, 0.05, 0.02); body.add(this.wl);
    this.wr = wing(); this.wr.rotation.y = Math.PI; this.wr.position.set(-0.07, 0.05, 0.02); body.add(this.wr);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    g.scale.setScalar(1.7);
    this.obj = g; this.body = body; this.mats = [m]; this.flash = 0; this.t = Math.random() * 10;
  }
  update(dt, s) {
    this.t += dt;
    if (s.dead) { const d = Math.min(1, s.deadT / 0.4); this.body.rotation.z = Math.PI / 2 * d; this.wl.rotation.z = 0.3; this.wr.rotation.z = -0.3; return; }
    const diving = s.attackT > 0 || s.diving;
    const f = Math.sin(this.t * (diving ? 9 : 15)) * (diving ? 0.25 : 0.9);
    this.wl.rotation.z = f + (diving ? 0.6 : 0); this.wr.rotation.z = -f - (diving ? 0.6 : 0);
    this.body.rotation.x = diving ? 0.5 : Math.sin(this.t * 2) * 0.05;
    this.body.position.y = Math.sin(this.t * 15) * 0.03;
    if (this.flash > 0) { this.flash = Math.max(0, this.flash - dt * 4); for (const mm of this.mats) mm.emissive.setRGB(this.flash * 0.6, 0, 0); }
  }
}

let BLOB_TEX = null;
function blobTex() {
  if (BLOB_TEX) return BLOB_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.55, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  BLOB_TEX = new THREE.CanvasTexture(c); BLOB_TEX.format = THREE.RGBAFormat; return BLOB_TEX;
}
