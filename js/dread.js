// The Hollow: the forest arena gone wrong. Endless night under a blood moon, dead trees, graves and red fire.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, smoothstep, clamp } from './noise.js';

const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const ASH = srgb(0.16, 0.15, 0.13), ROT = srgb(0.2, 0.17, 0.1), BLOOD = srgb(0.22, 0.07, 0.05), BLACK = srgb(0.06, 0.055, 0.05);
export const MOON_DIR = new THREE.Vector3(-0.45, 0.33, -0.83).normalize();

// ground: drain the colour out of the forest floor, scorch the clearing, stain it red near the horn
export function dreadTint(w, x, z, h, c) {
  const l = c.r * 0.3 + c.g * 0.55 + c.b * 0.15, d = Math.hypot(x, z);
  c.setRGB(l, l, l).lerp(ROT, 0.55).lerp(ASH, 0.25 + 0.3 * smoothstep(-0.2, 0.6, w.n2.noise(x * 0.01, z * 0.01)));
  c.multiplyScalar(0.62);
  if (d < 50) c.lerp(BLACK, (1 - smoothstep(18, 50, d)) * 0.55).lerp(BLOOD, (1 - smoothstep(6, 30, d)) * 0.35 * smoothstep(0.1, 0.6, w.n3.noise(x * 0.09, z * 0.09)));
  return c;
}

// gravestones, crosses, bones and candle shrines across the arena; graveyards cluster in a ring round the horn
export function buildDreadProps(w) {
  const r = rng(666), stone = [], cross = [], bone = [], skull = [], candle = [];
  const ok = (x, z) => { const h = w.heightAt(x, z); return h > 0.6 && w.normalAt(x, z).y > 0.85 && Math.hypot(x, z) > 26 && Math.abs(x) < 470 && Math.abs(z) < 470; };
  const yard = (cx, cz, n, rad) => {
    const yaw = r() * Math.PI;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / 6), col = i % 6, lx = (col - 2.5) * 2.2 + (r() - 0.5) * 0.6, lz = (row - 1.5) * 2.6 + (r() - 0.5) * 0.6;
      const x = cx + lx * Math.cos(yaw) - lz * Math.sin(yaw), z = cz + lx * Math.sin(yaw) + lz * Math.cos(yaw);
      if (Math.hypot(lx, lz) > rad || !ok(x, z)) continue;
      const o = { x, y: w.heightAt(x, z), z, ry: yaw + (r() - 0.5) * 0.25, tx: (r() - 0.5) * 0.25, tz: (r() - 0.5) * 0.18, s: 0.8 + r() * 0.45 };
      (r() < 0.75 ? stone : cross).push(o); w.addCollider(x, z, 0.32, o.y + 1.1, 'r');
      if (r() < 0.22) candle.push({ x: x + 0.5, y: o.y, z: z + 0.3, s: 1 });
    }
  };
  for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2 + r() * 0.3, d = 60 + r() * 25; yard(Math.cos(a) * d, Math.sin(a) * d, 14 + Math.floor(r() * 12), 9); }
  for (let i = 0; i < 16; i++) { const x = (r() * 2 - 1) * 420, z = (r() * 2 - 1) * 420; if (ok(x, z)) yard(x, z, 8 + Math.floor(r() * 14), 8); }
  for (let i = 0; i < 260; i++) { const x = (r() * 2 - 1) * 460, z = (r() * 2 - 1) * 460; if (!ok(x, z)) continue; const o = { x, y: w.heightAt(x, z), z, ry: r() * 6.28, tx: (r() - 0.5) * 0.5, tz: (r() - 0.5) * 0.4, s: 0.7 + r() * 0.5 }; (r() < 0.5 ? stone : cross).push(o); w.addCollider(x, z, 0.3, o.y + 1, 'r'); }
  for (let i = 0; i < 520; i++) { const x = (r() * 2 - 1) * 460, z = (r() * 2 - 1) * 460; if (!ok(x, z)) continue; const o = { x, y: w.heightAt(x, z), z, ry: r() * 6.28, tx: (r() - 0.5) * 3, tz: (r() - 0.5) * 3, s: 0.6 + r() * 0.6 }; (r() < 0.25 ? skull : bone).push(o); }
  // shrines of candles at the foot of the horn
  for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2, d = 24 + r() * 6, x = Math.cos(a) * d - 3, z = Math.sin(a) * d; for (let k = 0; k < 5; k++) candle.push({ x: x + (r() - 0.5) * 0.9, y: w.heightAt(x, z), z: z + (r() - 0.5) * 0.9, s: 0.7 + r() * 0.6 }); }

  const gStone = new THREE.BoxGeometry(0.62, 1.0, 0.16, 2, 3, 1).translate(0, 0.42, 0);
  { const p = gStone.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); if (y > 0.8) p.setY(i, 0.8 + (0.12 * Math.sqrt(Math.max(0, 1 - (x / 0.31) ** 2)))); } gStone.computeVertexNormals(); }
  const gCross = mergeGeometries([new THREE.BoxGeometry(0.1, 1.35, 0.1).translate(0, 0.62, 0), new THREE.BoxGeometry(0.62, 0.1, 0.1).translate(0, 0.98, 0)]);
  const gBone = new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6).rotateZ(Math.PI / 2).translate(0, 0.03, 0);
  const gSkull = mergeGeometries([new THREE.SphereGeometry(0.1, 12, 10).scale(1, 0.9, 1.15).translate(0, 0.1, 0), new THREE.BoxGeometry(0.11, 0.06, 0.1).translate(0, 0.04, 0.06)]);
  const gCandle = mergeGeometries([new THREE.CylinderGeometry(0.035, 0.04, 0.22, 8).translate(0, 0.11, 0)]);
  const gFlame = new THREE.SphereGeometry(0.03, 6, 5).scale(1, 2, 1).translate(0, 0.27, 0);
  const mStone = new THREE.MeshStandardMaterial({ color: 0x6a6862, roughness: 0.95 }), mWood = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.95 });
  const mBone = new THREE.MeshStandardMaterial({ color: 0xcfc6ae, roughness: 0.7 }), mWax = new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.6 });
  const mFlame = new THREE.MeshBasicMaterial({ color: 0xff8a3a, fog: false });
  const inst = (geo, mat, list, shadow = true) => {
    if (!list.length) return;
    const m = new THREE.InstancedMesh(geo, mat, list.length), M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3();
    list.forEach((o, i) => { e.set(o.tx || 0, o.ry || 0, o.tz || 0); q.setFromEuler(e); s.setScalar(o.s || 1); p.set(o.x, o.y - 0.05, o.z); M.compose(p, q, s); m.setMatrixAt(i, M); });
    m.castShadow = shadow; m.receiveShadow = true; w.root.add(m); return m;
  };
  inst(gStone, mStone, stone); inst(gCross, mWood, cross); inst(gBone, mBone, bone, false); inst(gSkull, mBone, skull, false);
  inst(gCandle, mWax, candle, false); w.candleFlames = inst(gFlame, mFlame, candle, false);
}

// the horn tarnished black, braziers of red fire round the clearing, a blood moon overhead
export function buildDreadCenter(w) {
  if (w.horn) { const m = w.horn.material; m.color.set(0x55402c); m.roughness = 0.58; m.envMapIntensity = 0.35; m.needsUpdate = true; }
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2624, metalness: 0.7, roughness: 0.6 });
  const bowl = new THREE.SphereGeometry(0.55, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), leg = new THREE.CylinderGeometry(0.04, 0.05, 1.3, 6);
  w.braziers = [];
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2 + 0.2, x = -6 + Math.cos(a) * 30, z = Math.sin(a) * 30, y = w.heightAt(x, z), g = new THREE.Group();
    const b = new THREE.Mesh(bowl, iron); b.position.y = 1.35; b.castShadow = true; g.add(b);
    for (let k = 0; k < 3; k++) { const l = new THREE.Mesh(leg, iron); const la = k / 3 * Math.PI * 2; l.position.set(Math.cos(la) * 0.25, 0.65, Math.sin(la) * 0.25); l.rotation.set(Math.sin(la) * 0.3, 0, -Math.cos(la) * 0.3); g.add(l); }
    if (w.flameMat) {
      const geo = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), seeds = new Float32Array(5); for (let k = 0; k < 5; k++) seeds[k] = Math.random();
      geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
      const f = new THREE.InstancedMesh(geo, w.flameMat, 5), M = new THREE.Matrix4();
      for (let k = 0; k < 5; k++) { const s = 0.8 + Math.random() * 0.4; M.makeScale(s, s * 1.3, s).setPosition(x + (Math.random() - 0.5) * 0.3, y + 1.3, z + (Math.random() - 0.5) * 0.3); f.setMatrixAt(k, M); }
      f.frustumCulled = false; w.root.add(f);
    }
    g.position.set(x, y, z); w.root.add(g); w.addCollider(x, z, 0.5, y + 1.8, 'h');
    if (i % (w.q > 0 ? 2 : 4) === 0) { const L = new THREE.PointLight(0xff3c18, 30, 34, 1.7); L.position.set(x, y + 2.2, z); w.root.add(L); w.braziers.push(L); }
  }
  // blood moon with a soft halo
  const moon = new THREE.Mesh(new THREE.SphereGeometry(150, 32, 16), new THREE.MeshBasicMaterial({ color: 0x8a1c10, fog: false }));
  moon.position.copy(MOON_DIR).multiplyScalar(3700); w.root.add(moon);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 10, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,70,40,0.55)'); gr.addColorStop(0.35, 'rgba(160,20,10,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), fog: false, depthWrite: false, blending: THREE.AdditiveBlending, transparent: true }));
  halo.scale.setScalar(1100); halo.material.opacity = 0.55; halo.position.copy(moon.position); w.root.add(halo);
  w.moon = moon;
}

// lighting: always night, whatever the arena clock says. Gameplay still sees the real day factor.
export function dreadTime(w, day, focus, U) {
  w.dayFactor = day; U.day.value = 0;
  w.sky.material.uniforms.sunPosition.value.set(0.2, -0.6, 0.3);
  w.stars.material.opacity = 0.12;
  // pitch dark: a faint red moon, near-black fog that swallows everything past ~50 m
  w.sun.intensity = 0.42; w.sun.color.setRGB(0.9, 0.45, 0.4);
  w.hemi.intensity = 0.26; w.hemi.color.setRGB(0.24, 0.26, 0.36); w.hemi.groundColor.setRGB(0.04, 0.03, 0.03);
  const fog = w.scene.fog; fog.color.setRGB(0.008, 0.008, 0.011); fog.near = 2; fog.far = 56;
  w.renderer.toneMappingExposure = 0.66;
  if (w.dreadFlash) { w.hemi.intensity = 2.6; w.hemi.color.setRGB(1, 0.32, 0.28); w.sun.intensity = 3; fog.color.setRGB(0.16, 0.03, 0.03); fog.far = 150; w.renderer.toneMappingExposure = 0.85; } // red lightning
  w.sun.position.copy(focus).addScaledVector(MOON_DIR, 180); w.sun.target.position.copy(focus);
  const wu = w.waterMat.uniforms;
  wu.uSun.value.copy(MOON_DIR); wu.uSunI.value = 0.12; wu.uFog.value.copy(fog.color); wu.uFogFar.value = fog.far; wu.uLight.value = 0.2; wu.uSky.value.setRGB(0.05, 0.025, 0.03);
  wu.uTint.value.set(0.4, 0.42, 0.38);
  if (w.grassMat) { const gu = w.grassMat.uniforms; gu.uLight.value = w.dreadFlash ? 1.2 : 0.28; gu.uFog.value.copy(fog.color); gu.uFogNear.value = 4; gu.uFogFar.value = fog.far; }
  // braziers flicker
  const t = performance.now() * 0.001;
  if (w.braziers) w.braziers.forEach((L, i) => { L.intensity = (Math.sin(t * 0.7 + i * 2.1) > 0.93 ? 4 : 22) + Math.sin(t * 9 + i) * 4 + Math.sin(t * 23 + i * 3) * 3; }); // they gutter now and then
}
export { clamp };
