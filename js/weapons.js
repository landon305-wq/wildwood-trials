import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// kind: melee | bow | crossbow | thrown | blow
export const WEAPONS = {
  fists:    { name: 'Fists', kind: 'melee', anims: ['punch','hook'], anim: 'punch', dmg: 7, cd: 0.5, reach: 1.5, stam: 6, bleed: 0, blunt: 0.04, tier: 0 },
  knife:    { name: 'Hunting Knife', kind: 'melee', stab: 'knife', anims: ['stab','slashSide','stabLow'], anim: 'stab', dmg: 15, cd: 0.42, reach: 1.6, stam: 7, bleed: 0.45, throwable: true, throwDmg: 30, throwSpd: 30, tier: 1, desc: 'Fast. Causes bleeding. Throwable (R).' },
  tknife:   { name: 'Throwing Knives', kind: 'thrown', anim: 'throw', dmg: 26, cd: 0.65, stam: 8, bleed: 0.45, speed: 34, stack: 8, tier: 2, desc: 'Stack of knives. Click to throw.' },
  machete:  { name: 'Machete', kind: 'melee', anims: ['slash','slashSide','slashUp'], anim: 'slash', dmg: 23, cd: 0.6, reach: 2.1, stam: 11, bleed: 0.4, tier: 1, desc: 'Reliable slashing blade.' },
  sword:    { name: 'Longsword', kind: 'melee', stab: 'sword', anims: ['slash','slashSide','slashUp','thrust'], anim: 'slash', dmg: 37, cd: 0.66, reach: 2.8, stam: 12, bleed: 0.35, tier: 3, desc: 'Long reach, strong cuts.' },
  sickle:   { name: 'Sickle', kind: 'melee', anims: ['slashSide','slash','slashUp'], anim: 'slash', dmg: 19, cd: 0.5, reach: 1.8, stam: 9, bleed: 0.55, tier: 1, desc: 'Quick hooks. Heavy bleeding.' },
  hatchet:  { name: 'Hatchet', kind: 'melee', anims: ['overhead','slashSide','slash'], anim: 'slash', dmg: 25, cd: 0.65, reach: 2.0, stam: 11, bleed: 0.25, blunt: 0.15, throwable: true, throwDmg: 42, throwSpd: 26, tier: 1, desc: 'Chops hard. Throwable (R).' },
  baxe:     { name: 'Battle Axe', kind: 'melee', anims: ['heavy','heavySide'], anim: 'heavy', dmg: 60, cd: 1.0, reach: 3.1, stam: 18, bleed: 0.3, blunt: 0.3, twoHand: true, tier: 3, desc: 'Slow, devastating two-hander.' },
  spear:    { name: 'Spear', kind: 'melee', stab: 'spear', anims: ['thrust','thrustHigh'], anim: 'thrust', dmg: 33, cd: 0.68, reach: 4.0, stam: 11, bleed: 0.3, throwable: true, throwDmg: 58, throwSpd: 30, twoHand: true, tier: 2, desc: 'Longest reach. Throw it for big damage (R).' },
  trident:  { name: 'Trident', kind: 'melee', stab: 'spear', anims: ['thrust','thrustHigh'], anim: 'thrust', dmg: 41, cd: 0.78, reach: 3.7, stam: 13, bleed: 0.45, throwable: true, throwDmg: 62, throwSpd: 27, twoHand: true, tier: 3, desc: 'Three barbed prongs. Throwable (R).' },
  mace:     { name: 'Spiked Mace', kind: 'melee', anims: ['overhead','slash','slashSide'], anim: 'slash', dmg: 37, cd: 0.78, reach: 2.4, stam: 13, bleed: 0.1, blunt: 0.4, tier: 2, desc: 'Breaks bones, causes concussions.' },
  club:     { name: 'Wooden Club', kind: 'melee', anims: ['overhead','slashSide','slash'], anim: 'slash', dmg: 18, cd: 0.62, reach: 2.1, stam: 10, bleed: 0, blunt: 0.25, tier: 0, desc: 'Crude but can break bones.' },
  arrow:    { name: 'Arrow (stab)', kind: 'melee', stab: 'knife', anim: 'stab', anims: ['stab','stabLow','slashSide'], dmg: 10, cd: 0.45, reach: 1.5, stam: 6, bleed: 0.5, tier: 0, virtual: true, desc: 'No bow? Stab with an arrow. It may snap.' },
  bow:      { name: 'Hunting Bow', kind: 'bow', leftHand: true, dmg: 27, draw: 0.95, cd: 0.4, speed: 52, ammo: 'arrow', spread: 0.015, bleed: 0.4, tier: 2, desc: 'Hold to draw, release to fire.' },
  longbow:  { name: 'Longbow', kind: 'bow', leftHand: true, dmg: 41, draw: 1.45, cd: 0.5, speed: 68, ammo: 'arrow', spread: 0.009, bleed: 0.45, tier: 3, desc: 'Slow draw, huge range and damage.' },
  crossbow: { name: 'Crossbow', kind: 'crossbow', dmg: 40, reload: 2.3, cd: 0.2, speed: 78, ammo: 'arrow', spread: 0.006, bleed: 0.4, tier: 3, desc: 'Pre-loaded shot. Slow reload.' },
  sling:    { name: 'Slingshot', kind: 'bow', leftHand: true, dmg: 17, draw: 0.45, cd: 0.2, speed: 42, ammo: 'stone', spread: 0.02, blunt: 0.3, tier: 0, desc: 'Fires stones. Gather more at rocks (E).' },
  blowgun:  { name: 'Blowgun', kind: 'blow', dmg: 6, cd: 1.0, speed: 44, ammo: 'dart', spread: 0.008, poison: 30, tier: 1, desc: 'Silent poison darts.' },
};
export const MELEE_LIST = Object.keys(WEAPONS).filter(k => k !== 'fists' && k !== 'arrow');

export const CONSUMABLES = {
  bandage: { name: 'Bandage', desc: 'Stops bleeding (+5 HP)', time: 3 },
  splint:  { name: 'Splint', desc: 'Sets a broken leg', time: 4 },
  medkit:  { name: 'Medicine Kit', desc: '+45 HP, cures poison, infection, bleeding', time: 5 },
  bread:   { name: 'Bread', desc: '+40 hunger', time: 1.5, food: 40 },
  jerky:   { name: 'Dried Meat', desc: '+30 hunger', time: 1.5, food: 30 },
  apple:   { name: 'Apple', desc: '+15 hunger, +8 thirst', time: 1.2, food: 15, water: 8 },
  meat:    { name: 'Raw Meat', desc: '+25 hunger (may make you sick). Cook it at a campfire', time: 2, food: 25 },
  cooked:  { name: 'Cooked Meat', desc: '+40 hunger, safe to eat', time: 1.5, food: 40 },
  canteen: { name: 'Canteen', desc: 'Holds 3 drinks. Refill at water (E)', time: 1 },
};
export const AMMO = { arrow: 'Arrows', stone: 'Stones', dart: 'Poison Darts' };
// Armor: red = fraction of damage absorbed, dur = damage it can absorb before breaking
export const ARMOR = {
  leather: { name: 'Leather Armor', slot: 'body', red: 0.25, dur: 90, slow: 0 },
  scale:   { name: 'Scale Mail', slot: 'body', red: 0.42, dur: 150, slow: 0.08 },
  helmet:  { name: 'Iron Helmet', slot: 'head', red: 0.5, dur: 80, slow: 0 },
  // shields: worn on the left arm, raised when you block. red = share of a blocked hit they stop
  wshield: { name: 'Wooden Shield', slot: 'shield', red: 0.9, dur: 140, slow: 0 },
  ishield: { name: 'Iron Shield', slot: 'shield', red: 0.97, dur: 260, slow: 0.05 },
};
// does this weapon leave the left arm free for a shield?
export const shieldHand = (wt) => { const w = WEAPONS[wt]; return !!w && !w.twoHand && !w.leftHand && !['bow', 'crossbow', 'blow'].includes(w.kind); };
export function buildShieldMesh(type) {
  const M = mats(), g = new THREE.Group(), iron = type === 'ishield';
  const face = iron ? new THREE.MeshStandardMaterial({ color: 0x7d848a, metalness: 0.85, roughness: 0.42, envMap: M.steel.envMap })
    : new THREE.MeshStandardMaterial({ map: shieldWoodTex(), color: 0xb08a60, roughness: 0.85 });
  const R = iron ? 0.3 : 0.33, disc = new THREE.CylinderGeometry(R, R, 0.035, 36); disc.rotateX(Math.PI / 2);
  if (iron) { const p = disc.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i), r = Math.hypot(p.getX(i), p.getY(i)); p.setZ(i, z - r * r * 0.35); } disc.computeVertexNormals(); } // slightly domed
  g.add(mesh(disc, face));
  const rim = new THREE.TorusGeometry(R, iron ? 0.014 : 0.018, 8, 40); g.add(mesh(rim, iron ? M.steel : M.dsteel, 0, 0, iron ? -0.03 : 0));
  g.add(mesh(new THREE.SphereGeometry(0.075, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.dsteel, 0, 0, 0.018, Math.PI / 2));
  if (!iron) for (const y of [-0.16, 0.16]) g.add(mesh(new THREE.BoxGeometry(R * 1.9, 0.03, 0.012), M.dsteel, 0, y, 0.022));
  else for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.add(mesh(new THREE.SphereGeometry(0.012, 6, 4), M.steel, Math.cos(a) * (R - 0.04), Math.sin(a) * (R - 0.04), -0.008)); }
  g.add(mesh(new THREE.BoxGeometry(0.05, 0.16, 0.03), M.leather, 0, 0, -0.04)); // arm strap
  return g;
}
let _swt = null;
function shieldWoodTex() {
  if (_swt) return _swt;
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d');
  for (let i = 0; i < 6; i++) { const l = 120 + Math.random() * 40; x.fillStyle = `rgb(${l},${l * 0.72 | 0},${l * 0.48 | 0})`; x.fillRect(i * 43, 0, 43, 256); }
  for (let i = 0; i < 900; i++) { x.strokeStyle = `rgba(60,35,15,${Math.random() * 0.25})`; const px = Math.random() * 256; x.beginPath(); x.moveTo(px, Math.random() * 256); x.lineTo(px + (Math.random() - 0.5) * 3, Math.random() * 256); x.stroke(); }
  x.fillStyle = 'rgba(30,18,8,0.6)'; for (let i = 1; i < 6; i++) x.fillRect(i * 43 - 1, 0, 2, 256);
  _swt = new THREE.CanvasTexture(c); _swt.colorSpace = THREE.SRGBColorSpace; return _swt;
}

export function itemLabel(it) {
  if (it.k === 'r') return ARMOR[it.t].name;
  if (it.k === 'k') return 'Tracking Kit';
  if (it.k === 'w') return WEAPONS[it.t].name + (it.t === 'tknife' ? ` ×${it.n}` : '');
  if (it.k === 'a') return `${AMMO[it.t]} ×${it.n}`;
  if (it.k === 'p') return 'Supply Pack';
  return CONSUMABLES[it.t]?.name || it.t;
}

// Loot tables
const pick = (r, list) => { let tot = 0; for (const [, w] of list) tot += w; let x = r() * tot; for (const [v, w] of list) { if ((x -= w) <= 0) return v; } return list[0][0]; };
export function rollWeapon(r, tier) {
  const pool = {
    high: [['sword', 3], ['longbow', 3], ['trident', 2], ['baxe', 2], ['crossbow', 2], ['spear', 3], ['tknife', 2], ['mace', 2]],
    mid: [['knife', 3], ['machete', 3], ['hatchet', 3], ['bow', 3], ['sickle', 2], ['mace', 1], ['spear', 2], ['tknife', 2], ['sword', 1]],
    low: [['knife', 3], ['club', 3], ['sling', 2], ['blowgun', 2], ['hatchet', 1], ['sickle', 1], ['tknife', 1], ['bow', 1]],
  }[tier];
  const t = pick(r, pool);
  return { k: 'w', t, n: t === 'tknife' ? 4 + Math.floor(r() * 4) : 1 };
}
export function ammoFor(t, r) {
  const a = WEAPONS[t]?.ammo; if (!a) return null;
  return { k: 'a', t: a, n: a === 'arrow' ? 6 + Math.floor(r() * 6) : a === 'stone' ? 10 : 5 };
}
export function rollSupply(r, rich = false) {
  const t = pick(r, rich
    ? [['medkit', 3], ['bandage', 3], ['bread', 3], ['canteen', 2], ['splint', 2], ['jerky', 2]]
    : [['bandage', 3], ['bread', 2], ['jerky', 3], ['apple', 4], ['canteen', 2], ['splint', 1], ['medkit', 1]]);
  return { k: 'c', t, n: 1 };
}
export function packContents(r, rich) {
  const out = [];
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) out.push(rollSupply(r, rich));
  if (r() < 0.35) out.push({ k: 'a', t: 'arrow', n: 5 });
  return out;
}

// ---------------- meshes ----------------
const MAT = {};
function mats() {
  if (MAT.steel) return MAT;
  MAT.steel = new THREE.MeshStandardMaterial({ color: 0xd3d9de, metalness: 0.95, roughness: 0.26 });
  MAT.dsteel = new THREE.MeshStandardMaterial({ color: 0x5f666c, metalness: 0.9, roughness: 0.45 });
  MAT.wood = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.8 });
  MAT.dwood = new THREE.MeshStandardMaterial({ color: 0x4a3020, roughness: 0.85 });
  MAT.leather = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.9 });
  MAT.gold = new THREE.MeshStandardMaterial({ color: 0xd4a53c, metalness: 1, roughness: 0.3 });
  MAT.string = new THREE.LineBasicMaterial({ color: 0xe8e0c8 });
  MAT.feather = new THREE.MeshStandardMaterial({ color: 0xb8352a, roughness: 0.9, side: THREE.DoubleSide });
  MAT.stone = new THREE.MeshStandardMaterial({ color: 0x8a8a85, roughness: 0.95 });
  MAT.white = new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.7 });
  MAT.red = new THREE.MeshStandardMaterial({ color: 0xc0302a, roughness: 0.6 });
  MAT.green = new THREE.MeshStandardMaterial({ color: 0x3b5a2c, roughness: 0.8 });
  MAT.orange = new THREE.MeshStandardMaterial({ color: 0xc8742a, roughness: 0.8 });
  MAT.bread = new THREE.MeshStandardMaterial({ color: 0xb27a3a, roughness: 0.9 });
  MAT.meat = new THREE.MeshStandardMaterial({ color: 0xa8443c, roughness: 0.7 });
  MAT.glass = new THREE.MeshStandardMaterial({ color: 0x5a3415, roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.85 });
  MAT.silver = new THREE.MeshStandardMaterial({ color: 0xe0e4e8, metalness: 1, roughness: 0.2 });
  return MAT;
}
export function setWeaponEnv(tex) { const m = mats(); for (const k of ['steel', 'dsteel', 'gold', 'silver']) { m[k].envMap = tex; m[k].needsUpdate = true; } }

function blade(len, w, tip, thick, curve = 0) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w / 2 + curve, len - tip);
  s.quadraticCurveTo(-w / 2 + curve, len - tip * 0.2, curve * 0.5, len);
  s.quadraticCurveTo(w / 2, len - tip * 0.5, w / 2, len - tip);
  s.lineTo(w / 2, 0); s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.5, bevelSize: Math.min(w * 0.2, 0.01), bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -thick / 2); g.computeVertexNormals();
  return g;
}
const mesh = (g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; return o; };
const cyl = (r1, r2, h, s = 12) => new THREE.CylinderGeometry(r1, r2, h, s);

export function buildWeaponMesh(type) {
  const M = mats(), g = new THREE.Group();
  const handle = (len, r = 0.018, m = M.leather, y0 = 0) => g.add(mesh(cyl(r, r * 1.05, len), m, 0, y0 + len / 2 - 0.03));
  switch (type) {
    case 'knife':
      handle(0.11); g.add(mesh(new RoundedBoxGeometry(0.07, 0.014, 0.03, 2, 0.005), M.dsteel, 0, 0.08));
      g.add(mesh(blade(0.17, 0.032, 0.05, 0.005), M.steel, 0, 0.085)); break;
    case 'tknife':
      g.add(mesh(cyl(0.012, 0.014, 0.08), M.dsteel, 0, 0.0)); g.add(mesh(blade(0.13, 0.03, 0.06, 0.004), M.steel, 0, 0.04)); break;
    case 'machete':
      handle(0.14, 0.02, M.wood); g.add(mesh(blade(0.44, 0.058, 0.08, 0.005, 0.012), M.steel, 0, 0.11)); break;
    case 'sword':
      handle(0.18, 0.019); g.add(mesh(new THREE.SphereGeometry(0.032, 12, 10), M.gold, 0, -0.045));
      g.add(mesh(new RoundedBoxGeometry(0.22, 0.026, 0.04, 2, 0.01), M.gold, 0, 0.15));
      g.add(mesh(blade(0.78, 0.046, 0.1, 0.008), M.steel, 0, 0.16)); break;
    case 'sickle': {
      handle(0.16, 0.019, M.wood);
      const tor = new THREE.TorusGeometry(0.13, 0.012, 8, 24, Math.PI * 1.25); tor.scale(1, 1, 0.35);
      g.add(mesh(tor, M.steel, 0.13, 0.13, 0, 0, 0, -0.2)); break;
    }
    case 'hatchet': {
      handle(0.42, 0.02, M.wood);
      const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.13, -0.04); s.quadraticCurveTo(0.17, 0.04, 0.13, 0.12); s.lineTo(0, 0.08); s.lineTo(0, 0);
      const hg = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2 }); hg.translate(0, 0, -0.01);
      g.add(mesh(hg, M.steel, 0.0, 0.3)); break;
    }
    case 'baxe': {
      handle(0.95, 0.024, M.dwood);
      for (const sx of [1, -1]) {
        const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(0.2, -0.1); s.quadraticCurveTo(0.27, 0.07, 0.2, 0.24); s.lineTo(0, 0.12); s.lineTo(0, 0);
        const hg = new THREE.ExtrudeGeometry(s, { depth: 0.025, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }); hg.translate(0, 0, -0.0125);
        const m = mesh(hg, M.dsteel, 0, 0.75); m.scale.x = sx; g.add(m);
      }
      g.add(mesh(cyl(0.03, 0.03, 0.14), M.dsteel, 0, 0.81)); break;
    }
    case 'spear':
      g.add(mesh(cyl(0.02, 0.022, 1.75, 10), M.wood, 0, 0.5));
      g.add(mesh(cyl(0.026, 0.026, 0.1), M.leather, 0, 1.36));
      g.add(mesh(blade(0.24, 0.055, 0.13, 0.008), M.steel, 0, 1.38)); break;
    case 'trident':
      g.add(mesh(cyl(0.02, 0.022, 1.5, 10), M.dwood, 0, 0.4));
      g.add(mesh(new RoundedBoxGeometry(0.22, 0.03, 0.035, 2, 0.01), M.gold, 0, 1.16));
      for (const x of [-0.09, 0, 0.09]) { g.add(mesh(cyl(0.011, 0.011, 0.26, 8), M.gold, x, 1.3)); g.add(mesh(new THREE.ConeGeometry(0.022, 0.08, 8), M.steel, x, 1.47)); }
      break;
    case 'mace': {
      handle(0.5, 0.02, M.wood);
      g.add(mesh(new THREE.SphereGeometry(0.075, 16, 12), M.dsteel, 0, 0.5));
      const sp = new THREE.ConeGeometry(0.018, 0.07, 6);
      const dirs = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0, 0.7, 0.7], [0, 0.7, -0.7], [0.7, -0.5, 0.5], [-0.7, -0.5, -0.5]];
      for (const d of dirs) { const v = new THREE.Vector3(...d).normalize(); const m = mesh(sp, M.steel, v.x * 0.09, 0.5 + v.y * 0.09, v.z * 0.09); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v); g.add(m); }
      break;
    }
    case 'club': {
      g.add(mesh(cyl(0.065, 0.025, 0.65, 12), M.wood, 0, 0.3));
      for (const [y, a] of [[0.45, 0], [0.55, 2], [0.38, 4]]) g.add(mesh(new THREE.SphereGeometry(0.03, 8, 6), M.dwood, Math.cos(a) * 0.05, y, Math.sin(a) * 0.05));
      break;
    }
    case 'bow': case 'longbow': {
      const L = type === 'bow' ? 0.62 : 0.85, D = type === 'bow' ? 0.14 : 0.12;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -L, -D), new THREE.Vector3(0, 0, D * 1.6), new THREE.Vector3(0, L, -D));
      g.add(mesh(new THREE.TubeGeometry(curve, 24, type === 'bow' ? 0.016 : 0.018, 8), type === 'bow' ? M.wood : M.dwood));
      g.add(mesh(cyl(0.024, 0.024, 0.14), M.leather, 0, 0, 0.04));
      const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -L, -D), new THREE.Vector3(0, 0, -D), new THREE.Vector3(0, L, -D)]);
      const line = new THREE.Line(sg, M.string); g.add(line); g.userData.string = line; g.userData.D = D;
      break;
    }
    case 'crossbow': {
      g.add(mesh(new RoundedBoxGeometry(0.06, 0.07, 0.62, 2, 0.015), M.wood, 0, 0.02, 0.18));
      g.add(mesh(new RoundedBoxGeometry(0.05, 0.12, 0.05, 2, 0.01), M.dwood, 0, -0.06, 0.0));
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.32, 0.04, 0.38), new THREE.Vector3(0, 0.04, 0.6), new THREE.Vector3(0.32, 0.04, 0.38));
      g.add(mesh(new THREE.TubeGeometry(curve, 16, 0.014, 8), M.dsteel));
      const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-0.32, 0.04, 0.38), new THREE.Vector3(0, 0.04, 0.24), new THREE.Vector3(0.32, 0.04, 0.38)]);
      g.add(new THREE.Line(sg, M.string)); break;
    }
    case 'sling': {
      handle(0.13, 0.016, M.wood);
      for (const s of [1, -1]) g.add(mesh(cyl(0.012, 0.013, 0.13), M.wood, s * 0.04, 0.15, 0, 0, 0, -s * 0.45));
      const sg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.07, 0.2, 0), new THREE.Vector3(0, 0.17, -0.04), new THREE.Vector3(-0.07, 0.2, 0)]);
      g.add(new THREE.Line(sg, new THREE.LineBasicMaterial({ color: 0x6b4a2a }))); break;
    }
    case 'blowgun':
      g.add(mesh(cyl(0.014, 0.016, 0.95, 10), M.dwood, 0, 0, 0.35, Math.PI / 2));
      g.add(mesh(cyl(0.02, 0.02, 0.06, 10), M.leather, 0, 0, -0.08, Math.PI / 2)); break;
    // projectiles (point along +Z)
    case 'arrowProj': {
      g.add(mesh(cyl(0.006, 0.006, 0.7, 6), M.wood, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.ConeGeometry(0.014, 0.06, 8), M.dsteel, 0, 0, 0.37, Math.PI / 2));
      for (let i = 0; i < 3; i++) { const f = mesh(new THREE.PlaneGeometry(0.03, 0.1), M.feather, 0, 0, -0.3, 0, 0, 0); f.rotation.set(Math.PI / 2, 0, i * 2.09); f.position.set(Math.sin(i * 2.09) * 0.012, Math.cos(i * 2.09) * 0.012, -0.3); g.add(f); }
      break;
    }
    case 'dartProj':
      g.add(mesh(cyl(0.004, 0.004, 0.14, 6), M.dwood, 0, 0, 0, Math.PI / 2));
      g.add(mesh(new THREE.SphereGeometry(0.014, 8, 6), M.red, 0, 0, -0.07)); break;
    case 'arrow': { const a = buildWeaponMesh('arrowProj'); a.rotation.x = -Math.PI / 2; a.position.y = 0.22; g.add(a); break; }
    case 'stoneProj':
      g.add(mesh(new THREE.DodecahedronGeometry(0.035, 1), M.stone)); break;
  }
  return g;
}

export function buildItemMesh(it) {
  const M = mats(), g = new THREE.Group();
  if (it.k === 'w') {
    const w = buildWeaponMesh(it.t);
    w.rotation.set(0, 0, Math.PI / 2); w.position.y = 0.05;
    if (WEAPONS[it.t].kind === 'bow') w.rotation.set(Math.PI / 2, 0, 0);
    if (it.t === 'crossbow' || it.t === 'blowgun') w.rotation.set(0, 0, 0);
    g.add(w);
  } else if (it.k === 'a') {
    const t = it.t === 'arrow' ? 'arrowProj' : it.t === 'dart' ? 'dartProj' : 'stoneProj';
    for (let i = 0; i < 3; i++) { const m = buildWeaponMesh(t); m.position.set((i - 1) * 0.05, 0.04, 0); m.rotation.y = i * 0.15; g.add(m); }
  } else if (it.k === 'r' && ARMOR[it.t].slot === 'shield') {
    const s = buildShieldMesh(it.t); s.rotation.x = -Math.PI / 2; s.position.y = 0.06; g.add(s);
  } else if (it.k === 'r') {
    const metal = it.t !== 'leather';
    const m = new THREE.MeshStandardMaterial(metal ? { color: 0x8a9096, metalness: 0.8, roughness: 0.38, envMap: M.steel.envMap } : { color: 0x6b4426, roughness: 0.8 });
    if (it.t === 'helmet') { g.add(mesh(new THREE.SphereGeometry(0.14, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), m, 0, 0.0)); }
    else { const v = mesh(new THREE.CapsuleGeometry(0.17, 0.26, 6, 16), m, 0, 0.12, 0, Math.PI / 2); v.scale.set(1.2, 1, 0.45); g.add(v); }
  } else if (it.k === 'k') {
    g.add(mesh(new RoundedBoxGeometry(0.34, 0.12, 0.24, 3, 0.04), M.leather, 0, 0.06));
    g.add(mesh(cyl(0.07, 0.07, 0.03, 24), M.gold, 0.05, 0.135, 0));
    const face = mesh(cyl(0.058, 0.058, 0.032, 24), M.white, 0.05, 0.138, 0); g.add(face);
    g.add(mesh(new THREE.ConeGeometry(0.012, 0.09, 6), M.red, 0.05, 0.158, 0, Math.PI / 2, 0, 0));
    g.add(mesh(cyl(0.012, 0.012, 0.2, 8), M.dsteel, -0.09, 0.13, 0, 0, 0, Math.PI / 2));
  } else if (it.k === 'p') {
    g.add(mesh(new RoundedBoxGeometry(0.45, 0.5, 0.28, 3, 0.07), M.orange, 0, 0.25));
    g.add(mesh(new RoundedBoxGeometry(0.42, 0.18, 0.3, 3, 0.06), M.green, 0, 0.44));
    g.add(mesh(new RoundedBoxGeometry(0.3, 0.16, 0.08, 2, 0.03), M.green, 0, 0.18, 0.16));
  } else {
    switch (it.t) {
      case 'bandage': g.add(mesh(cyl(0.05, 0.05, 0.08, 16), M.white, 0, 0.05, 0, Math.PI / 2)); break;
      case 'splint': for (const x of [-0.04, 0.04]) g.add(mesh(new RoundedBoxGeometry(0.03, 0.02, 0.5, 2, 0.008), M.wood, x, 0.02)); g.add(mesh(new RoundedBoxGeometry(0.14, 0.025, 0.05, 2, 0.01), M.leather, 0, 0.03)); break;
      case 'medkit': g.add(mesh(new RoundedBoxGeometry(0.34, 0.16, 0.24, 3, 0.04), M.white, 0, 0.08)); g.add(mesh(new THREE.BoxGeometry(0.14, 0.01, 0.04), M.red, 0, 0.165)); g.add(mesh(new THREE.BoxGeometry(0.04, 0.01, 0.14), M.red, 0, 0.165)); break;
      case 'bread': g.add(mesh(new THREE.CapsuleGeometry(0.07, 0.16, 6, 12), M.bread, 0, 0.06, 0, 0, 0, Math.PI / 2)); break;
      case 'jerky': for (let i = 0; i < 3; i++) g.add(mesh(new RoundedBoxGeometry(0.14, 0.015, 0.05, 2, 0.006), M.meat, 0, 0.01 + i * 0.016, (i - 1) * 0.02, 0, i * 0.3)); break;
      case 'apple': g.add(mesh(new THREE.SphereGeometry(0.055, 14, 12), M.red, 0, 0.055)); g.add(mesh(cyl(0.004, 0.004, 0.03), M.dwood, 0, 0.12)); break;
      case 'meat': g.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), M.meat, 0, 0.05)); break;
      case 'cooked': g.add(mesh(new THREE.SphereGeometry(0.07, 10, 8), M.bread, 0, 0.05)); break;
      case 'canteen': g.add(mesh(cyl(0.1, 0.1, 0.05, 20), M.green, 0, 0.1, 0, Math.PI / 2)); g.add(mesh(cyl(0.02, 0.02, 0.05), M.dsteel, 0, 0.22)); break;
    }
  }
  return g;
}

export function buildParachute() {
  const M = mats(), g = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xdfe5ea, metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide }));
  canopy.position.y = 2.6; canopy.scale.y = 0.6; g.add(canopy);
  const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.25, 6, 14), M.silver); pod.position.y = 0.3; g.add(pod);
  const pts = []; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; pts.push(new THREE.Vector3(0, 0.5, 0), new THREE.Vector3(Math.cos(a) * 1.05, 2.4, Math.sin(a) * 1.05)); }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x999999 })));
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
