// The Sunken Sands: a desert arena with dunes, mesas, a ruined temple and an oasis.
// The Cornucopia is an old ship moored in the middle of the oasis — tributes swim out to it.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, clamp, lerp, smoothstep } from './noise.js';
import { Stream, inject, natureTex, propGeos } from './world.js';

export const D_LAKES = [[0, 0, 33], [-250, 190, 20], [240, -230, 17], [300, 250, 13]];
export const TEMPLE = { x: 175, z: 150, y: 6.5, yaw: 0.35 };
export const SHIP = { x: 2, z: 0, L: 28, B: 8.4, deck: 1.35, yaw: 0.4 };
const MESAS = [[-210, -130, 34], [110, 330, 30], [-340, 300, 40], [360, -60, 28], [-60, -360, 26]];
const RUINS = [[-120, 60], [60, -150], [-280, -20], [260, 90], [-30, 250], [150, -330]];
const PLATE_R = 52, LADDERS = [-6, 0, 6];
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

// ---------- local frames ----------
export function nearShip(x, z, m = 4) { const [lx, lz] = shipLocal(x, z); return Math.abs(lx) < SHIP.L / 2 + m && Math.abs(lz) < hullHW(lx) + m; }
export function shipLocal(x, z) { const dx = x - SHIP.x, dz = z - SHIP.z, c = Math.cos(SHIP.yaw), s = Math.sin(SHIP.yaw); return [dx * c + dz * s, -dx * s + dz * c]; }
export function shipWorld(lx, lz) { const c = Math.cos(SHIP.yaw), s = Math.sin(SHIP.yaw); return [SHIP.x + lx * c - lz * s, SHIP.z + lx * s + lz * c]; }
export function hullHW(lx) { const t = clamp(lx / (SHIP.L / 2), -1, 1); return SHIP.B / 2 * (t > 0 ? Math.pow(Math.max(0, 1 - Math.pow(t, 1.7)), 0.55) : 1 - 0.42 * Math.pow(-t, 3)); }
function onDeck(x, z) { const [lx, lz] = shipLocal(x, z); return Math.abs(lx) < SHIP.L / 2 - 0.3 && Math.abs(lz) < hullHW(lx) - 0.2; }
function templeLocal(x, z) { const dx = x - TEMPLE.x, dz = z - TEMPLE.z, c = Math.cos(TEMPLE.yaw), s = Math.sin(TEMPLE.yaw); return [dx * c + dz * s, -dx * s + dz * c]; }
function templeWorld(tx, tz) { const c = Math.cos(TEMPLE.yaw), s = Math.sin(TEMPLE.yaw); return [TEMPLE.x + tx * c - tz * s, TEMPLE.z + tx * s + tz * c]; }
const rectD = (x, z, hx, hz) => Math.max(Math.abs(x) - hx, Math.abs(z) - hz);
// temple tiers (half sizes) and their top heights
const TIERS = [[24, 16, 7.4], [20, 12, 8.3], [16, 9, 9.2]];

// ---------- exact walkable heights (the height grid is too coarse for a ship deck and stone steps) ----------
export function exactHeight(x, z) {
  if (onDeck(x, z)) return SHIP.deck;
  const [tx, tz] = templeLocal(x, z);
  const stairs = Math.abs(tx) < 3.4 && tz > -18.5 && tz < -9;
  if (rectD(tx, tz, TIERS[0][0], TIERS[0][1]) >= 0 && !stairs) return null;
  let h = -1e9;
  for (const [hx, hz, top] of TIERS) if (rectD(tx, tz, hx, hz) < 0) h = Math.max(h, top);
  if (stairs) h = Math.max(h, lerp(TEMPLE.y, TIERS[2][2], clamp((tz + 18.5) / 9.5, 0, 1)));
  return h;
}

// ---------- heights ----------
export function desertHeight(w, x, z, withShip = true) {
  const n = w.n1, n2 = w.n2, d = Math.hypot(x, z);
  let h = 3 + n.fbm(x * 0.0025, z * 0.0025, 4) * 5;
  // long dunes: gentle windward slope, steep slip face
  const warp = n.fbm(x * 0.004 + 11, z * 0.004 - 7, 2) * 40;
  const u = (x * 0.8 + z * 0.6 + warp) * 0.028, ph = u - Math.floor(u);
  const ridge = ph < 0.72 ? ph / 0.72 : (1 - ph) / 0.28;
  h += Math.pow(ridge, 1.6) * (2.5 + 5 * smoothstep(-0.2, 0.6, n2.fbm(x * 0.003, z * 0.003, 3)));
  h += n.fbm(x * 0.03, z * 0.03, 2) * 0.35;
  h = lerp(2.4 + n.noise(x * 0.02, z * 0.02) * 0.35, h, smoothstep(62, 160, d));
  // sandstone mesas with terraces
  for (const [mx, mz, mr] of MESAS) {
    const dm = Math.hypot(x - mx, z - mz) + n.noise(x * 0.05, z * 0.05) * 5, k = smoothstep(mr + 9, mr - 4, dm);
    if (k > 0) { const top = 16 + (mr % 7) * 1.5, t = (k * top) / 4; h = Math.max(h, Math.floor(t) * 4 + smoothstep(0.65, 1, t % 1) * 4); }
  }
  // cliffs at the edge of the arena
  const e = Math.max(Math.abs(x), Math.abs(z)), m = smoothstep(370, 485, e);
  if (m > 0) { const t = m * (48 + n.fbm(x * 0.01, z * 0.01, 3) * 24) / 6; h += Math.floor(t) * 6 + smoothstep(0.6, 1, t % 1) * 6; }
  // the temple: a paved plaza and a stepped platform with a front staircase
  const [tx, tz] = templeLocal(x, z), pk = smoothstep(9, 0, rectD(tx, tz, 36, 28));
  if (pk > 0) {
    h = lerp(h, TEMPLE.y, pk);
    for (const [hx, hz, top] of TIERS) if (rectD(tx, tz, hx, hz) < 0) h = top;
    if (Math.abs(tx) < 3.4 && tz > -18.5 && tz < -9) h = Math.max(h, lerp(TEMPLE.y, TIERS[2][2], clamp((tz + 18.5) / 9.5, 0, 1)));
  }
  // oasis and waterholes
  for (const [lx, lz, lr] of D_LAKES) {
    const dl = Math.hypot(x - lx, z - lz) + n.noise(x * 0.03, z * 0.03) * 5, k = 1 - smoothstep(lr * 0.55, lr * 1.05, dl);
    if (k > 0) h = lerp(h, -3.2 - 5.0 * (1 - smoothstep(0, lr * 0.62, dl)), k);
  }
  if (withShip && onDeck(x, z)) h = SHIP.deck; // walkable deck of the ship (physics only — the ground is not drawn there)
  return h;
}

// ---------- ground colours (returns grass density) ----------
export function desertColor(w, x, z, h, nrm, c) {
  const v = w.n3.fbm(x * 0.02, z * 0.02, 3), fine = w.n3.noise(x * 0.11, z * 0.11);
  c.copy(srgb(0.74, 0.58, 0.38)).lerp(srgb(0.82, 0.67, 0.46), smoothstep(-0.3, 0.6, v)).lerp(srgb(0.62, 0.46, 0.29), smoothstep(0.2, 0.7, fine) * 0.35);
  let g = 0;
  // shady troughs are darker, high crests paler
  c.multiplyScalar(0.9 + 0.12 * smoothstep(1, 9, h));
  // rock: steep faces, mesas and cliffs show banded sandstone
  const rk = clamp(smoothstep(0.86, 0.66, nrm.y) + smoothstep(13, 20, h), 0, 1);
  if (rk > 0) { const band = 0.5 + 0.5 * Math.sin(h * 1.7 + v * 3); c.lerp(srgb(0.6, 0.36, 0.22).lerp(srgb(0.74, 0.5, 0.32), band), rk); }
  // temple plaza paving half buried in sand
  const [tx, tz] = templeLocal(x, z);
  if (rectD(tx, tz, 36, 28) < 0) c.lerp(srgb(0.66, 0.6, 0.5), smoothstep(0.15, -0.35, fine) * 0.8);
  // oasis: wet sand at the water, then a lush ring of grass
  for (const [lx, lz, lr] of D_LAKES) {
    const dl = Math.hypot(x - lx, z - lz);
    if (dl < lr * 1.6) {
      const ring = smoothstep(lr * 1.6, lr * 1.05, dl) * smoothstep(-0.2, 0.6, h);
      if (h > -0.4) { c.lerp(srgb(0.34, 0.42, 0.16), ring * 0.85); g = Math.max(g, ring * smoothstep(0.3, 0.9, h) * (0.6 + 0.4 * fine)); }
      c.lerp(srgb(0.45, 0.36, 0.24), (1 - smoothstep(-0.3, 0.9, h)) * smoothstep(lr * 1.3, lr, dl));
    }
  }
  if (h < -0.4) { c.copy(srgb(0.6, 0.5, 0.34)); g = 0; }
  { const [lx, lz] = shipLocal(x, z); if (Math.abs(lx) < SHIP.L / 2 + 3 && Math.abs(lz) < hullHW(lx) + 3) { c.copy(srgb(0.2, 0.14, 0.1)); g = 0; } } // under and right around the hull: dark like the planks
  return g;
}

// ---------- textures ----------
const TX = {};
function canvasTex(key, w, h, draw, repeat) {
  if (TX[key]) return TX[key];
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (repeat) t.repeat.set(...repeat);
  return (TX[key] = t);
}
function plankTex() {
  return canvasTex('plank', 512, 512, (x, W, H) => {
    const r = rng(7), rows = 16, rh = H / rows;
    for (let i = 0; i < rows; i++) {
      const base = 70 + r() * 40; let px = -r() * 200;
      while (px < W) {
        const len = 160 + r() * 220, tone = base + (r() - 0.5) * 25;
        x.fillStyle = `rgb(${tone + 20},${tone * 0.78 + 8},${tone * 0.55})`; x.fillRect(px, i * rh, len, rh);
        for (let k = 0; k < 14; k++) { x.strokeStyle = `rgba(30,18,8,${0.08 + r() * 0.12})`; x.lineWidth = 1; x.beginPath(); const yy = i * rh + r() * rh; x.moveTo(px, yy); x.bezierCurveTo(px + len * 0.3, yy + (r() - 0.5) * 4, px + len * 0.7, yy + (r() - 0.5) * 4, px + len, yy); x.stroke(); }
        x.fillStyle = 'rgba(20,12,6,0.85)'; x.fillRect(px, i * rh, 2, rh);
        for (const nx of [px + 6, px + len - 8]) for (const ny of [i * rh + rh * 0.3, i * rh + rh * 0.7]) { x.fillStyle = 'rgba(40,30,25,0.9)'; x.beginPath(); x.arc(nx, ny, 1.6, 0, 7); x.fill(); }
        px += len;
      }
      x.fillStyle = 'rgba(15,9,4,0.9)'; x.fillRect(0, i * rh, W, 2);
    }
    for (let i = 0; i < 2600; i++) { x.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.08)' : 'rgba(255,240,210,0.06)'; x.fillRect(r() * W, r() * H, 2 + r() * 3, 1); }
    // weathered paint patches
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${60 + r() * 30},${90 + r() * 30},${90 + r() * 20},${0.08 + r() * 0.1})`; x.beginPath(); x.ellipse(r() * W, r() * H, 10 + r() * 50, 4 + r() * 14, 0, 0, 7); x.fill(); }
  });
}
function stoneTex() {
  return canvasTex('stone', 512, 512, (x, W, H) => {
    const r = rng(21); x.fillStyle = '#bba88a'; x.fillRect(0, 0, W, H);
    const rows = 6, rh = H / rows;
    for (let i = 0; i < rows; i++) { let px = (i % 2) * -60; while (px < W) { const len = 90 + r() * 90, t = (r() - 0.5) * 30; x.fillStyle = `rgb(${185 + t},${165 + t},${130 + t})`; x.fillRect(px + 2, i * rh + 2, len - 4, rh - 4); px += len; } }
    for (let i = 0; i < 9000; i++) { x.fillStyle = r() < 0.5 ? 'rgba(80,60,40,0.1)' : 'rgba(255,245,220,0.08)'; x.fillRect(r() * W, r() * H, 1 + r() * 2, 1 + r() * 2); }
    for (let i = 0; i < 60; i++) { x.strokeStyle = `rgba(70,50,35,${0.2 + r() * 0.3})`; x.lineWidth = 1; x.beginPath(); let px = r() * W, py = r() * H; x.moveTo(px, py); for (let k = 0; k < 5; k++) { px += (r() - 0.5) * 30; py += r() * 20; x.lineTo(px, py); } x.stroke(); }
  });
}
function sailTex() {
  return canvasTex('sail', 256, 256, (x, W, H) => {
    const r = rng(5); x.fillStyle = '#d8ccb0'; x.fillRect(0, 0, W, H);
    for (let i = 0; i < 8; i++) { x.fillStyle = 'rgba(120,100,70,0.25)'; x.fillRect(i * W / 8, 0, 2, H); }
    for (let i = 0; i < 1800; i++) { x.fillStyle = `rgba(110,90,60,${r() * 0.12})`; x.fillRect(r() * W, r() * H, 2, 2); }
    // torn holes and a ragged bottom edge (alpha cut-outs)
    x.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 9; i++) { x.beginPath(); const cx = r() * W, cy = H * 0.3 + r() * H * 0.6; x.moveTo(cx, cy); for (let k = 0; k < 7; k++) x.lineTo(cx + (r() - 0.5) * 50, cy + (r() - 0.5) * 40); x.fill(); }
    x.beginPath(); x.moveTo(0, H); for (let px = 0; px <= W; px += 8) x.lineTo(px, H - 10 - r() * 40); x.lineTo(W, H); x.fill();
  });
}

// ---------- palms & dead trees ----------
function palmGeos() {
  const trunk = [], segs = 12, Ht = 7.5;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs, t1 = (i + 1) / segs, x0 = 1.3 * t0 * t0, x1 = 1.3 * t1 * t1;
    const g = new THREE.CylinderGeometry(0.2 + 0.08 * (1 - t1), 0.22 + 0.09 * (1 - t0), Ht / segs * 1.02, 10, 1);
    const ang = Math.atan2(x1 - x0, Ht / segs); g.rotateZ(-ang); g.translate((x0 + x1) / 2, (t0 + t1) / 2 * Ht, 0);
    const col = new Float32Array(g.attributes.position.count * 3), cc = srgb(0.42, 0.33, 0.22).multiplyScalar(i % 2 ? 0.85 : 1.05);
    for (let k = 0; k < col.length; k += 3) { col[k] = cc.r; col[k + 1] = cc.g; col[k + 2] = cc.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); trunk.push(g);
  }
  const top = new THREE.Vector3(1.3, Ht, 0), fronds = [];
  for (let k = 0; k < 13; k++) {
    const f = new THREE.PlaneGeometry(1.0, 3.8, 2, 10), p = f.attributes.position, col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const u = (p.getY(i) + 1.9) / 3.8, xx = p.getX(i) * (1 - u * 0.75);
      const droop = -u * u * 2.2 + u * 0.5, fold = Math.abs(xx) * 0.35;
      p.setXYZ(i, xx, droop + fold, u * 3.6);
      const cc = srgb(0.22, 0.42, 0.12).lerp(srgb(0.6, 0.55, 0.22), Math.pow(u, 3) * 0.7).multiplyScalar(0.8 + 0.3 * (1 - Math.abs(xx) * 2));
      col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b;
    }
    f.setAttribute('color', new THREE.BufferAttribute(col, 3));
    f.rotateX(-0.15 - (k % 3) * 0.12); f.rotateY((k / 13) * Math.PI * 2 + (k % 2) * 0.2); f.translate(top.x, top.y, top.z); fronds.push(f);
  }
  // date clusters under the crown
  for (let k = 0; k < 4; k++) {
    const d = new THREE.SphereGeometry(0.16, 8, 6); d.scale(1, 1.6, 1); const a = k / 4 * Math.PI * 2;
    d.translate(top.x + Math.cos(a) * 0.35, top.y - 0.45, Math.sin(a) * 0.35);
    const col = new Float32Array(d.attributes.position.count * 3), cc = srgb(0.38, 0.17, 0.07);
    for (let i = 0; i < col.length; i += 3) { col[i] = cc.r; col[i + 1] = cc.g; col[i + 2] = cc.b; }
    d.setAttribute('color', new THREE.BufferAttribute(col, 3)); d.deleteAttribute('uv'); fronds.push(d.toNonIndexed());
  }
  return { trunk: mergeGeometries(trunk), leaf: mergeGeometries(fronds.map(g => { const q = g.index ? g.toNonIndexed() : g; if (q.attributes.uv) q.deleteAttribute('uv'); return q; })) };
}
function deadTreeGeo() {
  const parts = [], add = (r0, r1, len, rx, rz, x, y, z) => { const g = new THREE.CylinderGeometry(r1, r0, len, 7); g.translate(0, len / 2, 0); g.rotateZ(rz); g.rotateX(rx); g.translate(x, y, z); parts.push(g); };
  add(0.3, 0.18, 3.2, 0.05, 0.08, 0, 0, 0);
  add(0.14, 0.05, 2.2, 0.3, 0.9, -0.1, 2.4, 0); add(0.12, 0.04, 1.8, -0.5, -0.7, 0.1, 2.8, 0); add(0.1, 0.03, 1.6, 0.9, 0.2, 0, 3.0, 0.1);
  add(0.06, 0.02, 0.9, 0.2, 1.4, -1.2, 3.6, 0.3); add(0.06, 0.02, 1.0, -0.8, -1.1, 1.1, 3.9, -0.6);
  const g = mergeGeometries(parts); const col = new Float32Array(g.attributes.position.count * 3), cc = srgb(0.45, 0.4, 0.34);
  for (let i = 0; i < col.length; i += 3) { col[i] = cc.r; col[i + 1] = cc.g; col[i + 2] = cc.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
}
export function buildDesertTrees(w) {
  const r = rng(99), palms = [], dead = [];
  const plates = []; for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; plates.push([Math.cos(a) * PLATE_R, Math.sin(a) * PLATE_R]); }
  const tryPalm = (x, z) => {
    const h = w.heightAt(x, z); if (h < 0.5 || h > 12 || onDeck(x, z)) return;
    if (plates.some(([px, pz]) => Math.hypot(px - x, pz - z) < 5)) return;
    if (palms.some(p => Math.hypot(p.x - x, p.z - z) < 3.2)) return;
    const s = 0.8 + r() * 0.45, v = r();
    palms.push({ x, y: h - 0.2, z, s, ry: r() * Math.PI * 2, c: [lerp(.85, 1.15, v), lerp(.9, 1.1, v), lerp(.8, 1, v)] });
    w.addCollider(x, z, 0.3 * s, h + 7.5 * s, 't');
  };
  for (const [lx, lz, lr] of D_LAKES) for (let i = 0; i < lr * 2.4; i++) { const a = r() * Math.PI * 2, d = lr * (0.95 + r() * 0.65); tryPalm(lx + Math.cos(a) * d, lz + Math.sin(a) * d); }
  for (let i = 0; i < 14; i++) { const [x, z] = templeWorld((r() - 0.5) * 80, (r() < 0.5 ? -1 : 1) * (30 + r() * 10)); tryPalm(x, z); }
  for (let i = 0; i < 400 && dead.length < 70; i++) {
    const x = (r() * 2 - 1) * 440, z = (r() * 2 - 1) * 440, h = w.heightAt(x, z);
    if (Math.hypot(x, z) < 90 || h < 1 || h > 14 || w.normalAt(x, z).y < 0.85) continue;
    const s = 0.8 + r() * 0.6; dead.push({ x, y: h - 0.1, z, s, ry: r() * 6.3, c: [1, 1, 1] }); w.addCollider(x, z, 0.25 * s, h + 4.2 * s, 't');
  }
  w.treeCount = palms.length + dead.length;
  const R = [180, 260, 340][w.q], BT = natureTex('bark');
  const bark = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, map: BT, bumpMap: BT, bumpScale: 4 }));
  const leaf = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), { wind: 0.03, collapse: true });
  const g = palmGeos(), dg = deadTreeGeo();
  const plain = (l) => l.map(t => ({ ...t, c: [1, 1, 1] }));
  w.streams.push(new Stream(w.root, g.trunk, bark, plain(palms), R, { shadow: w.q > 0 }));
  w.streams.push(new Stream(w.root, g.leaf, leaf, palms, R, { shadow: w.q > 0 }));
  w.streams.push(new Stream(w.root, dg, bark, dead, R, { shadow: w.q > 0 }));
}

// ---------- rocks, shrubs, bones, berry bushes ----------
export function buildDesertProps(w) {
  const r = rng(31), g = propGeos(w.n3);
  const rocks = [], shrubs = [], pebbles = [];
  for (let i = 0; i < 1100; i++) {
    const x = (r() * 2 - 1) * 485, z = (r() * 2 - 1) * 485, h = w.heightAt(x, z);
    if (Math.hypot(x, z) < 64 || h < -0.5) continue;
    const [tx, tz] = templeLocal(x, z); if (rectD(tx, tz, 38, 30) < 0) continue;
    const big = h > 12 || r() < 0.18, s = big ? 1.8 + r() * 3.4 : 0.4 + r() * 1.1, v = 0.85 + r() * 0.25;
    rocks.push({ x, y: h - s * 0.25, z, s, sy: s * (0.5 + r() * 0.45), sx: s, sz: s * (0.8 + r() * 0.4), ry: r() * 6.3, c: [v * 2.5, v * 1.75, v * 1.15] });
    if (s > 0.7) w.addCollider(x, z, s * 0.85, h + s * 0.7);
  }
  for (let i = 0; i < 5000; i++) {
    const x = (r() * 2 - 1) * 470, z = (r() * 2 - 1) * 470, h = w.heightAt(x, z);
    if (h < 0.3 || h > 30 || onDeck(x, z)) continue;
    if (r() < 0.25) { const s = 0.4 + r() * 0.7, v = r(); shrubs.push({ x, y: h - 0.2, z, s, sy: s * 0.6, ry: r() * 6.3, c: [lerp(3.0, 3.5, v), lerp(1.8, 2.1, v), lerp(0.9, 1.1, v)] }); }
    else { const s = 0.06 + r() * 0.14, v = 0.85 + r() * 0.3; pebbles.push({ x, y: h - s * 0.2, z, s, sy: s * 0.6, ry: r() * 6.3, c: [v * 1.25, v, v * 0.75] }); }
  }
  const RT = natureTex('rock');
  const rockMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, map: RT, bumpMap: RT, bumpScale: 5 }), { burn: '0.06,0.055,0.05' });
  const shrubMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), { wind: 0.04, collapse: true });
  const clutterMat = inject(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  w.streams.push(new Stream(w.root, g.rock, rockMat, rocks, [220, 300, 340][w.q]));
  w.streams.push(new Stream(w.root, g.bush, shrubMat, shrubs, [100, 140, 180][w.q], { shadow: w.q === 2 }));
  w.streams.push(new Stream(w.root, g.pebble, clutterMat, pebbles, [35, 55, 75][w.q], { shadow: false }));

  // bleached bones of something enormous
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xe6dccb, roughness: 0.7 });
  for (const [bx, bz, br] of [[-150, -60, 0.4], [90, 210, 2.2], [-260, 90, 1.1], [200, -110, 4.0]]) {
    const h = w.heightAt(bx, bz), gr = new THREE.Group(); gr.position.set(bx, h - 0.2, bz); gr.rotation.y = br;
    const spine = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 11, 8), boneMat); spine.rotation.z = Math.PI / 2; spine.position.y = 1.4; gr.add(spine);
    for (let i = 0; i < 9; i++) { const rib = new THREE.Mesh(new THREE.TorusGeometry(1.9 - Math.abs(i - 4) * 0.12, 0.09, 6, 16, Math.PI * 1.1), boneMat); rib.position.set(-4 + i, 1.4, 0); rib.rotation.set(0, Math.PI / 2, Math.PI + 0.25); gr.add(rib); }
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), boneMat); skull.scale.set(1.6, 0.8, 0.9); skull.position.set(6.3, 0.8, 0); gr.add(skull);
    gr.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); w.root.add(gr);
    for (let k = -4.5; k <= 7; k += 1.3) { const x = bx + Math.cos(br) * k, z = bz - Math.sin(br) * k; w.addCollider(x, z, k > 5.5 ? 1.2 : 1.7, h + 3); } // rib cage, spine and skull
  }

  // desert berry shrubs near water and the temple: red and blue are safe, purple-black is poison
  const bb = [], berries = [];
  for (let i = 0; i < 4000 && bb.length < 220; i++) {
    let x, z;
    if (r() < 0.7) { const [lx, lz, lr] = D_LAKES[Math.floor(r() * D_LAKES.length)], a = r() * Math.PI * 2, d = lr * (1.1 + r() * 1.4); x = lx + Math.cos(a) * d; z = lz + Math.sin(a) * d; }
    else { x = (r() * 2 - 1) * 450; z = (r() * 2 - 1) * 450; }
    const h = w.heightAt(x, z); if (h < 0.6 || h > 18 || Math.hypot(x, z) < 45) continue;
    const roll = r(), type = roll < 0.45 ? 'red' : roll < 0.75 ? 'blue' : 'poison', s = 0.9 + r() * 0.3;
    bb.push({ x, y: h, z, type, s, has: true, regrow: 0, idx: berries.length });
    const col = type === 'red' ? [0.85, 0.08, 0.1] : type === 'blue' ? [0.18, 0.28, 0.85] : [0.18, 0.04, 0.22];
    for (let k = 0; k < 9; k++) { const a = r() * Math.PI * 2, rr = 0.45 + r() * 0.35, yy = 0.35 + r() * 0.6; berries.push({ x: x + Math.cos(a) * rr * s, y: h + yy * s, z: z + Math.sin(a) * rr * s, s: 0.055 + r() * 0.03, c: col }); }
  }
  w.berryBushes = bb;
  const bbMesh = new THREE.InstancedMesh(g.bush, shrubMat, Math.max(1, bb.length)), m = new THREE.Matrix4(), q = new THREE.Quaternion();
  bb.forEach((b, i) => { m.compose(new THREE.Vector3(b.x, b.y - 0.1, b.z), q.setFromEuler(new THREE.Euler(0, i, 0)), new THREE.Vector3(b.s, b.s * 0.85, b.s)); bbMesh.setMatrixAt(i, m); bbMesh.setColorAt(i, new THREE.Color(1.6, 1.35, 0.75)); });
  bbMesh.castShadow = true; bbMesh.receiveShadow = true; bbMesh.customDepthMaterial = shrubMat.userData.depth; w.root.add(bbMesh);
  w.berryMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.35 }), Math.max(1, berries.length));
  w.berryMats = berries.map((b, i) => { const mm = new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), q.identity(), new THREE.Vector3(b.s, b.s, b.s)); w.berryMesh.setMatrixAt(i, mm); w.berryMesh.setColorAt(i, new THREE.Color(...b.c)); return mm; });
  w.root.add(w.berryMesh);
}

// ---------- the temple and scattered ruins ----------
function flutedColumn(h, r, broken, rr) {
  const segs = 24, g = new THREE.CylinderGeometry(r * 0.92, r, h, segs, Math.max(1, Math.round(h * 2)), true), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x), y = p.getY(i), k = 1 - 0.07 * Math.max(0, Math.cos(a * 12)) ;
    let s = k; if (broken && y > h / 2 - 0.4) s *= 1 - rr() * 0.25;
    p.setX(i, x * s); p.setZ(i, z * s);
    if (broken && y > h / 2 - 0.05) p.setY(i, y - rr() * 0.6);
  }
  g.computeVertexNormals(); g.translate(0, h / 2, 0); return g;
}
export function buildDesertCenter(w) {
  const r = rng(77), stone = new THREE.MeshStandardMaterial({ map: stoneTex(), bumpMap: stoneTex(), bumpScale: 2.5, roughness: 0.9, color: 0xf0e2c8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 1 });
  const T = new THREE.Group(); T.position.set(TEMPLE.x, 0, TEMPLE.z); T.rotation.y = -TEMPLE.yaw; w.root.add(T);
  const box = (sx, sy, sz, x, y, z, mat = stone, ry = 0) => { const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; T.add(m); return m; };
  const colAt = (tx, tz, rad = 0.7) => { const [x, z] = templeWorld(tx, tz); w.addCollider(x, z, rad, 99, 'h'); };
  // stepped platform
  for (const [hx, hz, top] of TIERS) box(hx * 2 + 0.4, top - 4.5, hz * 2 + 0.4, 0, (top + 4.5) / 2, 0);
  // front staircase
  for (let i = 0; i < 12; i++) { const t = i / 11, y = lerp(TEMPLE.y, TIERS[2][2], t); box(6.8, 0.25 + (y - TEMPLE.y), 0.85, 0, (y + TEMPLE.y) / 2 - 0.1, -18.5 + t * 9.5); }
  // peristyle: columns around the top, many broken
  const top = TIERS[2][2], spots = [];
  for (let tx = -14; tx <= 14; tx += 4) spots.push([tx, -7.6], [tx, 7.6]);
  for (const tz of [-3.8, 0, 3.8]) spots.push([-14, tz], [14, tz]);
  const intact = [];
  spots.forEach(([tx, tz], i) => {
    const broken = r() < 0.45 && !(Math.abs(tx) < 3 && tz < 0), hgt = broken ? 1.5 + r() * 4.5 : 7.2;
    if (r() < 0.12 && broken) return; // missing entirely
    box(1.5, 0.35, 1.5, tx, top + 0.17, tz);
    const c = new THREE.Mesh(flutedColumn(hgt, 0.58, broken, r), stone); c.position.set(tx, top + 0.35, tz); c.castShadow = c.receiveShadow = true; T.add(c);
    if (!broken) { box(1.55, 0.4, 1.55, tx, top + 0.35 + hgt + 0.2, tz); intact.push([tx, tz]); }
    colAt(tx, tz);
  });
  // stretches of architrave still resting on neighbouring columns
  for (const [tx, tz] of intact) { const nb = intact.find(([a, b]) => b === tz && a === tx + 4); if (nb && r() < 0.8) box(4.9, 0.8, 1.3, tx + 2, top + 0.35 + 7.2 + 0.8, tz); }
  // the inner sanctum: walls with gaps and a collapsed corner
  const wall = (x0, z0, x1, z1, hgt) => {
    const len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0);
    box(len, hgt, 0.9, (x0 + x1) / 2, top + hgt / 2, (z0 + z1) / 2, stone, ry);
    for (let d = 0; d <= len; d += 0.8) { const t = d / len; colAt(lerp(x0, x1, t), lerp(z0, z1, t), 0.55); }
  };
  wall(-8, 4, 8, 4, 5.5); wall(-8, -4, -1.6, -4, 4.2); wall(1.6, -4, 8, -4, 2.2); wall(-8, -4, -8, 4, 5); wall(8, -4, 8, 1, 3.2);
  box(3.2, 0.6, 0.9, 0, top + 4.6, -4); // lintel over the doorway
  for (let i = 0; i < 7; i++) { const rx = 8 + r() * 4, rz = 1 + r() * 4, sz = 0.6 + r() * 0.9; box(sz, 0.5 + r() * 0.6, 0.6 + r() * 0.9, rx, top + 0.3, rz, stone, r() * 3); colAt(rx, rz, sz * 0.6); } // rubble
  // a broken statue at the back of the sanctum
  box(2.6, 1.6, 2, 0, top + 0.8, 2.6);
  { const s = new THREE.Group(); s.position.set(0, top + 1.6, 2.6); T.add(s);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 1.3), stone); body.position.y = 1.3; s.add(body);
    const knees = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, 1.6), stone); knees.position.set(0, 0.45, -0.9); s.add(knees);
    for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.24, 1.5, 10), stone); arm.position.set(sx * 1.05, 1.5, -0.4); arm.rotation.x = 0.9; s.add(arm); }
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.5, 10), stone); neck.position.y = 2.8; s.add(neck);
    s.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); colAt(0, 2.6, 1.6); }
  // the statue's head lies on the steps where it fell
  { const hd = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), stone); hd.scale.set(1, 1.15, 1); hd.position.set(4.5, TIERS[1][2] + 0.6, -10.5); hd.rotation.set(0.4, 0.8, 1.2); hd.castShadow = true; T.add(hd); colAt(4.5, -10.5, 0.8); }
  // braziers at the top of the stairs
  const ember = new THREE.MeshStandardMaterial({ color: 0x2a1408, emissive: 0xff6a20, emissiveIntensity: 1.6, roughness: 1 });
  for (const sx of [-4.2, 4.2]) { box(0.5, 1.1, 0.5, sx, top + 0.55, -8.4); const bowl = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), dark); bowl.position.set(sx, top + 1.5, -8.4); T.add(bowl); const coals = new THREE.Mesh(new THREE.CircleGeometry(0.5, 16), ember); coals.rotation.x = -Math.PI / 2; coals.position.set(sx, top + 1.45, -8.4); T.add(coals); colAt(sx, -8.4, 0.5); }
  // fallen column drums across the plaza
  for (let i = 0; i < 9; i++) {
    const tx = (r() - 0.5) * 60, tz = (r() < 0.5 ? -1 : 1) * (18 + r() * 8), n = 2 + Math.floor(r() * 3), ry = r() * Math.PI;
    for (let k = 0; k < n; k++) { const d = new THREE.Mesh(flutedColumn(1.4, 0.58, false, r), stone); d.rotation.z = Math.PI / 2; const ox = tx + Math.cos(ry) * k * 1.5, oz = tz + Math.sin(ry) * k * 1.5; d.position.set(ox, TEMPLE.y + 0.5, oz); d.rotation.y = ry; d.castShadow = d.receiveShadow = true; T.add(d); colAt(ox, oz, 0.7); }
  }
  // obelisks at the plaza corners, one toppled
  for (const [ox, oz, fallen] of [[-33, -25, 0], [33, -25, 1], [-33, 25, 0], [33, 25, 0]]) {
    const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.8, 9, 4), stone); ob.rotation.y = Math.PI / 4;
    if (fallen) { ob.rotation.z = Math.PI / 2 - 0.08; ob.position.set(ox - 4, TEMPLE.y + 0.6, oz); for (let d = -0.5; d <= 8.5; d += 1.0) colAt(ox - d, oz, 0.85); }
    else { ob.position.set(ox, TEMPLE.y + 4.5, oz); colAt(ox, oz, 1); }
    ob.castShadow = ob.receiveShadow = true; T.add(ob);
  }
  // smaller ruins out in the sands
  for (const [rx, rz] of RUINS) {
    const h = w.heightAt(rx, rz), G = new THREE.Group(); G.position.set(rx, h - 0.4, rz); G.rotation.y = r() * 6; w.root.add(G);
    const n = 2 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) { const broken = r() < 0.6, hh = broken ? 1.5 + r() * 3 : 6, c = new THREE.Mesh(flutedColumn(hh, 0.55, broken, r), stone); c.position.set(k * 4 - n * 2, 0, (r() - 0.5) * 2); c.castShadow = c.receiveShadow = true; G.add(c); }
    if (r() < 0.6) { const arch = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.45, 8, 20, Math.PI), stone); arch.position.set(0, 3.2, 4); arch.castShadow = true; G.add(arch); for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.2, 0.9), stone); p.position.set(s * 2.4, 1.6, 4); p.castShadow = true; G.add(p); } }
    G.updateMatrixWorld(true); G.traverse(o => { if (o.isMesh && o.geometry.type !== 'TorusGeometry') { const p = o.getWorldPosition(new THREE.Vector3()); w.addCollider(p.x, p.z, 0.7, 99, 'h'); } }); // pillars block, the archway itself is walkable
  }

  buildShip(w);

  // spawn plates in a full ring on the sand around the oasis, facing the ship
  w.plates = [];
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x6f767c, metalness: 0.9, roughness: 0.35, envMap: w.envTex }), plateGeo = new THREE.CylinderGeometry(0.8, 0.9, 0.18, 32);
  for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, x = Math.cos(a) * PLATE_R, z = Math.sin(a) * PLATE_R, h = w.heightAt(x, z);
    const pl = new THREE.Mesh(plateGeo, plateMat); pl.position.set(x, h + 0.05, z); pl.receiveShadow = pl.castShadow = true; w.root.add(pl);
    w.plates.push({ x, z, y: h + 0.14, yaw: Math.atan2(-x, -z) });
  }
}

// ---------- the ship ----------
function buildShip(w) {
  const S = new THREE.Group(); S.position.set(SHIP.x, 0, SHIP.z); S.rotation.y = -SHIP.yaw; w.root.add(S);
  const plank = plankTex(), wood = new THREE.MeshStandardMaterial({ map: plank, bumpMap: plank, bumpScale: 2, roughness: 0.85, side: THREE.DoubleSide, vertexColors: true });
  const deckTex = plank.clone(); deckTex.needsUpdate = true; deckTex.repeat.set(3, 1.2); deckTex.rotation = Math.PI / 2;
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTex, bumpMap: deckTex, bumpScale: 1.5, roughness: 0.9, color: 0xc9b496 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.9 });
  const rope = new THREE.MeshStandardMaterial({ color: 0x8a7550, roughness: 1 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x3c3a36, metalness: 0.7, roughness: 0.55 });
  const L = SHIP.L, H2 = L / 2, deck = SHIP.deck, ST = 56, PJ = 22;
  // hull: U-shaped sections along the length, sheer rising to bow and stern, a raised stern castle
  const pos = [], uv = [], col = [], idx = [];
  for (let i = 0; i <= ST; i++) {
    const t = i / ST * 2 - 1, lx = t * H2, hw = hullHW(lx) + 0.12;
    let topY = deck + 0.95 + 0.7 * t * t + (t < -0.62 ? 2.3 * smoothstep(-0.62, -0.72, t) : 0);
    const keel = -2.7 + 0.9 * Math.pow(Math.abs(t), 2.2);
    for (let j = 0; j <= PJ; j++) {
      const ph = (j / PJ * 2 - 1) * Math.PI / 2, sg = Math.sign(ph);
      const lz = hw * sg * Math.pow(Math.abs(Math.sin(ph)), 0.7), y = keel + (topY - keel) * Math.pow(1 - Math.cos(ph), 1.25);
      pos.push(lx, y, lz); uv.push(lx / 4, y / 2.2);
      const wl = smoothstep(0.3, -0.4, y), c = new THREE.Color(1, 1, 1).lerp(new THREE.Color(0.45, 0.55, 0.4), wl * 0.7).multiplyScalar(y < -0.2 ? 0.75 : 1);
      if (y > topY - 0.18) c.multiplyScalar(0.7); // dark cap rail
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < ST; i++) for (let j = 0; j < PJ; j++) { const a = i * (PJ + 1) + j, b = a + PJ + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  // flat transom across the stern
  const tb = pos.length / 3; { const hw = hullHW(-H2) + 0.12, topY = deck + 0.95 + 0.7 + 2.3, keel = -2.7 + 0.9;
    for (const [lz, y] of [[-hw, topY], [hw, topY], [hw * 0.7, keel + 0.4], [-hw * 0.7, keel + 0.4]]) { pos.push(-H2, y, lz); uv.push(lz / 4, y / 2.2); col.push(0.85, 0.8, 0.75); }
    idx.push(tb, tb + 1, tb + 2, tb, tb + 2, tb + 3); }
  const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); hg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); hg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); hg.setIndex(idx); hg.computeVertexNormals();
  const hull = new THREE.Mesh(hg, wood); hull.castShadow = hull.receiveShadow = true; S.add(hull);
  // deck
  const sh = new THREE.Shape(); for (let i = 0; i <= 40; i++) { const lx = -H2 + i / 40 * L; sh[i ? 'lineTo' : 'moveTo'](lx, hullHW(lx) + 0.05); } for (let i = 40; i >= 0; i--) { const lx = -H2 + i / 40 * L; sh.lineTo(lx, -hullHW(lx) - 0.05); }
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; S.add(m); return m; };
  // the deck: a solid planked floor (extruded so it has thickness) that faces up
  const dg = new THREE.ExtrudeGeometry(sh, { depth: 0.25, bevelEnabled: false, curveSegments: 4 }); dg.rotateX(-Math.PI / 2);
  { const dp = dg.attributes.position, duv = dg.attributes.uv; for (let i = 0; i < dp.count; i++) duv.setXY(i, dp.getX(i) / 6, dp.getZ(i) / 6); }
  deckMat.side = THREE.DoubleSide;
  const dk = new THREE.Mesh(dg, deckMat); dk.position.y = deck - 0.23; dk.receiveShadow = true; dk.castShadow = true; S.add(dk);
  // a second floor lower in the hull (the hold), so looking down past the rails never shows an empty shell
  const hold = new THREE.Mesh(new THREE.ShapeGeometry(sh, 4).rotateX(-Math.PI / 2).scale(0.92, 1, 0.82), deckMat); hold.position.y = -0.9; S.add(hold);
  // deck beams under the floor and a hatch with a grate
  for (let lx = -H2 + 3; lx < H2 - 2; lx += 2.2) add(new THREE.BoxGeometry(0.25, 0.25, hullHW(lx) * 2 - 0.2), dark, lx, deck - 0.36, 0);
  add(new THREE.BoxGeometry(2.0, 0.12, 1.6), dark, 0.2, deck + 0.06, 0);
  for (let k = -3; k <= 3; k++) add(new THREE.BoxGeometry(0.08, 0.06, 1.5), wood, 0.2 + k * 0.26, deck + 0.14, 0);
  // stern cabin with door, windows and a railed roof
  const cabX0 = -H2 + 0.6, cabX1 = -H2 + 6.2, cabW = hullHW(-H2 + 3) * 2 - 0.9;
  add(new THREE.BoxGeometry(cabX1 - cabX0, 2.4, cabW), wood, (cabX0 + cabX1) / 2, deck + 1.2, 0);
  add(new THREE.BoxGeometry(0.06, 1.7, 1.0), dark, cabX1 + 0.03, deck + 0.85, 0);
  for (const s of [-1, 1]) for (const wx of [cabX0 + 1.4, cabX0 + 3.6]) add(new THREE.BoxGeometry(0.7, 0.5, 0.06), dark, wx, deck + 1.6, s * (cabW / 2 + 0.03));
  add(new THREE.BoxGeometry(cabX1 - cabX0 + 0.4, 0.14, cabW + 0.4), wood, (cabX0 + cabX1) / 2, deck + 2.47, 0);
  // masts, yards, tattered sails and rigging
  const sailMat = new THREE.MeshStandardMaterial({ map: sailTex(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.95 });
  const masts = [[3, 15, 7.5], [-4.5, 11.5, 5.8]];
  for (const [mx, mh, yardL] of masts) {
    add(new THREE.CylinderGeometry(0.18, 0.3, mh, 14), wood, mx, deck + mh / 2, 0);
    add(new THREE.CylinderGeometry(0.42, 0.42, 0.35, 14), dark, mx, deck + 0.18, 0);
    add(new THREE.CylinderGeometry(0.11, 0.14, yardL, 10), wood, mx, deck + mh * 0.78, 0, Math.PI / 2);
    add(new THREE.CylinderGeometry(0.09, 0.11, yardL * 0.8, 10), wood, mx, deck + mh * 0.5, 0, Math.PI / 2);
    // sail: billowed, torn, hanging between the yards
    const sg = new THREE.PlaneGeometry(yardL * 0.95, mh * 0.28, 12, 8), sp = sg.attributes.position;
    for (let i = 0; i < sp.count; i++) { const sx = sp.getX(i) / (yardL / 2), sy = sp.getY(i) / (mh * 0.14); sp.setZ(i, (1 - sx * sx) * (1 - sy * sy * 0.6) * 0.9 + Math.sin(i * 1.7) * 0.04); }
    sg.computeVertexNormals(); const sail = add(sg, sailMat, mx + 0.35, deck + mh * 0.64, 0, 0, Math.PI / 2); sail.castShadow = true;
    // shrouds down to the rails
    for (const s of [-1, 1]) for (let k = -1; k <= 1; k++) {
      const a = new THREE.Vector3(mx, deck + mh * 0.92, 0), b = new THREE.Vector3(mx + k * 1.2, deck + 1.0, s * (hullHW(mx + k * 1.2) + 0.05));
      const len = a.distanceTo(b), line = add(new THREE.CylinderGeometry(0.025, 0.025, len, 4), rope, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
      line.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); line.castShadow = false;
    }
    const [wx, wz] = shipWorld(mx, 0); w.addCollider(wx, wz, 0.45, 99, 'h');
  }
  // bowsprit and forestay
  const bs = add(new THREE.CylinderGeometry(0.1, 0.2, 7, 10), wood, H2 + 2.2, deck + 1.9, 0, 0, 0, -1.25);
  { const a = new THREE.Vector3(3, deck + 14.5, 0), b = new THREE.Vector3(H2 + 5, deck + 3.1, 0), len = a.distanceTo(b); const l = add(new THREE.CylinderGeometry(0.03, 0.03, len, 4), rope, (a.x + b.x) / 2, (a.y + b.y) / 2, 0); l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); }
  bs.castShadow = true;
  // anchor hanging off the bow
  { const ax = H2 - 2.5, az = hullHW(H2 - 2.5) + 0.25;
    add(new THREE.CylinderGeometry(0.07, 0.07, 1.8, 8), metal, ax, deck - 0.6, az);
    add(new THREE.TorusGeometry(0.55, 0.08, 6, 14, Math.PI), metal, ax, deck - 1.4, az, 0, 0, Math.PI); }
  // rope ladders where you can climb aboard from the water
  for (const lxl of LADDERS) for (const s of [-1, 1]) {
    const lz = s * (hullHW(lxl) + 0.3), y0 = deck + 0.9, y1 = -1.3;
    for (const off of [-0.35, 0.35]) add(new THREE.CylinderGeometry(0.03, 0.03, y0 - y1, 5), rope, lxl + off, (y0 + y1) / 2, lz);
    for (let y = y1 + 0.2; y < y0; y += 0.35) add(new THREE.CylinderGeometry(0.035, 0.035, 0.7, 6), wood, lxl, y, lz, 0, 0, Math.PI / 2);
  }
  // cargo on deck: barrels, crates, coiled rope, a lantern on each mast
  const barrelG = new THREE.CylinderGeometry(0.42, 0.42, 1.0, 16), crateG = new THREE.BoxGeometry(1.0, 0.9, 1.0), coil = new THREE.TorusGeometry(0.35, 0.09, 6, 16);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 }), crateMat = new THREE.MeshStandardMaterial({ map: plank, color: 0xc0a080, roughness: 0.9 });
  for (const [lx, lz, kind] of [[-7.6, 2.4, 'b'], [-7.6, 1.5, 'b'], [-8.4, 2.1, 'b'], [9.5, -1.8, 'c'], [9.5, -1.8, 'c2'], [8.4, -2.1, 'c'], [-1.5, -2.8, 'r'], [5.5, 2.5, 'r'], [11.2, 1.2, 'b']]) {
    if (kind === 'r') { add(coil, rope, lx, deck + 0.1, lz, Math.PI / 2); continue; }
    const top = kind === 'c2'; add(kind === 'b' ? barrelG : crateG, kind === 'b' ? barrelMat : crateMat, lx, deck + (top ? 1.35 : kind === 'b' ? 0.5 : 0.45), lz, 0, lx);
    if (!top) { const [x, z] = shipWorld(lx, lz); w.addCollider(x, z, 0.55, deck + (kind === 'c' ? 0.9 : 1.0), 'h'); }
  }
  const lantern = new THREE.MeshStandardMaterial({ color: 0x332211, emissive: 0xffb050, emissiveIntensity: 1.2 });
  for (const [mx] of masts) add(new THREE.BoxGeometry(0.22, 0.32, 0.22), lantern, mx + 0.3, deck + 2.2, 0);
  // colliders: the bulwarks all round (gaps at the ladders), the stern cabin
  for (let d = -H2 + 0.3; d <= H2 - 0.3; d += 0.7) {
    if (LADDERS.some(l => Math.abs(d - l) < 1.1)) continue;
    for (const s of [-1, 1]) { const [x, z] = shipWorld(d, s * (hullHW(d) - 0.1)); w.addCollider(x, z, 0.35, 99, 'h'); }
  }
  for (let lz = -hullHW(-H2) + 0.2; lz <= hullHW(-H2) - 0.2; lz += 0.7) { const [x, z] = shipWorld(-H2 + 0.25, lz); w.addCollider(x, z, 0.35, 99, 'h'); }
  { const [x, z] = shipWorld(H2 - 0.2, 0); w.addCollider(x, z, 0.4, 99, 'h'); }
  for (let lx = cabX0 + 0.5; lx <= cabX1 - 0.4; lx += 0.9) for (let lz = -cabW / 2 + 0.4; lz <= cabW / 2 - 0.4; lz += 0.9) { const [x, z] = shipWorld(lx, lz); w.addCollider(x, z, 0.55, 99, 'h'); }
  // spars, cabin, ladders and grate use the same weathered planks without per-vertex tint
  const woodPlain = wood.clone(); woodPlain.vertexColors = false; woodPlain.color.set(0xb89a78);
  S.traverse(o => { if (o.isMesh && o.material === wood && !o.geometry.attributes.color) o.material = woodPlain; });
  w.ship = S;
}
// a random point on the open deck (for loot)
export function deckPoint(r) { for (let i = 0; i < 50; i++) { const lx = -6 + r() * 18, hw = hullHW(lx) - 1.2, lz = (r() * 2 - 1) * hw; const [x, z] = shipWorld(lx, lz); if (onDeck(x, z)) return [x, z]; } return shipWorld(2, 0); }
