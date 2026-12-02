// Life under the surface of the lakes and the river: weeds swaying on the bed, stones, sunken logs,
// schools of fish, bubbles from divers, drifting silt and shafts of light from the surface.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { U } from './world.js';

const SURF = 0;

export class Underwater {
  constructor(parent, world) {
    this.world = world; this.g = new THREE.Group(); parent.add(this.g);
    const W = world, R = Math.random, LAKES = world.lakes, riverX = world.riverX;
    // ---- where the water is ----
    const spots = [];
    const pick = () => {
      if (!riverX || R() < 0.62) { const [lx, lz, lr] = LAKES[Math.floor(R() * LAKES.length)], a = R() * 6.28, d = Math.sqrt(R()) * lr; return [lx + Math.cos(a) * d, lz + Math.sin(a) * d]; }
      const z = -470 + R() * 940; return [riverX(z) + (R() - 0.5) * 22, z];
    };
    for (let i = 0; i < 12000 && spots.length < 2600; i++) { const [x, z] = pick(), dp = W.waterDepth(x, z); if (dp > 0.9) spots.push([x, z, dp]); }
    this.spots = spots;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s = new THREE.Vector3(), col = new THREE.Color();

    // ---- swaying waterweed (three crossed ribbons per clump) ----
    const blade = (rot, off) => { const b = new THREE.PlaneGeometry(0.11, 1, 1, 6); b.translate(off, 0.5, 0); b.rotateY(rot); return b; };
    const weedGeo = mergeGeometries([blade(0, 0.02), blade(2.1, -0.03), blade(4.2, 0.01)]);
    const weedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x0b2410, emissiveIntensity: 0.6 });
    weedMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.time;
      sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float hh = position.y;
        transformed.x += sin(uTime * 1.2 + ip.x * 0.7 + ip.z * 0.5 + hh * 2.2) * hh * hh * 0.22;
        transformed.z += cos(uTime * 0.9 + ip.z * 0.6 + hh * 1.8) * hh * hh * 0.16;`);
    };
    const NW = Math.min(1800, spots.length);
    this.weeds = new THREE.InstancedMesh(weedGeo, weedMat, NW);
    for (let i = 0; i < NW; i++) {
      const [x, z, dp] = spots[i], h = Math.min(dp - 0.35, 0.5 + R() * 2.2);
      q.setFromEuler(e.set(0, R() * 6.28, 0)); m4.compose(v.set(x, W.heightAt(x, z) - 0.05, z), q, s.set(0.8 + R() * 0.8, h, 0.8 + R() * 0.8));
      this.weeds.setMatrixAt(i, m4); this.weeds.setColorAt(i, col.setHSL(0.24 + R() * 0.1, 0.45 + R() * 0.2, 0.16 + R() * 0.12));
    }
    this.weeds.frustumCulled = false; this.g.add(this.weeds);

    // ---- stones on the bed ----
    const rockGeo = new THREE.IcosahedronGeometry(1, 2); { const p = rockGeo.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); v.multiplyScalar(0.8 + Math.sin(v.x * 5.1 + v.z * 3.7) * 0.12 + Math.sin(v.y * 7.3) * 0.08); p.setXYZ(i, v.x, v.y * 0.6, v.z); } rockGeo.computeVertexNormals(); }
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const NR = Math.min(420, spots.length - NW);
    this.rocks = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, NR));
    for (let i = 0; i < NR; i++) {
      const [x, z] = spots[NW + i], r = 0.15 + R() * R() * 0.9;
      q.setFromEuler(e.set(R(), R() * 6.28, R())); m4.compose(v.set(x, W.heightAt(x, z) + r * 0.15, z), q, s.set(r, r, r * (0.7 + R() * 0.6)));
      this.rocks.setMatrixAt(i, m4); this.rocks.setColorAt(i, col.setHSL(0.18 + R() * 0.1, 0.12, 0.22 + R() * 0.12));
    }
    this.rocks.frustumCulled = false; this.g.add(this.rocks);

    // ---- sunken logs ----
    const logMat = new THREE.MeshStandardMaterial({ color: 0x3a2e22, roughness: 1 });
    for (let i = 0; i < 26 && NW + NR + i < spots.length; i++) {
      const [x, z] = spots[NW + NR + i], len = 2.5 + R() * 4;
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.18 + R() * 0.12, 0.24 + R() * 0.12, len, 10), logMat);
      log.rotation.set(Math.PI / 2 + (R() - 0.5) * 0.3, R() * 6.28, 0, 'YXZ'); log.position.set(x, W.heightAt(x, z) + 0.15, z); log.castShadow = false; this.g.add(log);
    }

    // ---- fish: schools circling in the deeper water ----
    const body = new THREE.SphereGeometry(1, 10, 8); body.scale(0.045, 0.075, 0.22);
    const tail = new THREE.ConeGeometry(0.07, 0.12, 4); tail.rotateX(Math.PI / 2); tail.scale(0.35, 1, 1); tail.translate(0, 0, -0.26);
    const fin = new THREE.ConeGeometry(0.03, 0.08, 3); fin.translate(0, 0.08, 0.02);
    const fishGeo = mergeGeometries([body.toNonIndexed(), tail.toNonIndexed(), fin.toNonIndexed()]);
    const fishMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.45 });
    this.schools = [];
    const deep = spots.filter(p => p[2] > 2.2);
    for (let i = 0; i < 34 && deep.length; i++) {
      const [x, z, dp] = deep[Math.floor(R() * deep.length)];
      this.schools.push({ x, z, y: -(0.9 + R() * Math.max(0.3, dp - 1.8)), r: 2 + R() * 4, w: (R() < 0.5 ? -1 : 1) * (0.25 + R() * 0.35), a: R() * 6.28, n: 5 + Math.floor(R() * 7), hue: R() });
    }
    const NF = this.schools.reduce((a, sc) => a + sc.n, 0);
    this.fish = new THREE.InstancedMesh(fishGeo, fishMat, Math.max(1, NF)); this.fish.frustumCulled = false; this.g.add(this.fish);
    this.fishOff = []; let k = 0;
    for (const sc of this.schools) for (let j = 0; j < sc.n; j++, k++) {
      this.fishOff.push({ sc, da: j * 0.32 + R() * 0.2, dr: (R() - 0.5) * 1.2, dy: (R() - 0.5) * 0.6, ph: R() * 6.28 });
      this.fish.setColorAt(k, col.setHSL(0.1 + sc.hue * 0.45, 0.25, 0.42 + R() * 0.15));
    }

    // ---- bubbles from divers ----
    this.NB = 160; this.bub = [];
    const bg = new THREE.BufferGeometry(); this.bubPos = new Float32Array(this.NB * 3).fill(-999); bg.setAttribute('position', new THREE.BufferAttribute(this.bubPos, 3));
    this.bubbles = new THREE.Points(bg, new THREE.PointsMaterial({ color: 0xe8fbff, size: 0.07, transparent: true, opacity: 0.8, depthWrite: false }));
    this.bubbles.frustumCulled = false; this.g.add(this.bubbles);
    for (let i = 0; i < this.NB; i++) this.bub.push({ life: 0 });

    // ---- drifting silt around the camera ----
    const NS = 500; this.siltPos = new Float32Array(NS * 3); for (let i = 0; i < NS * 3; i++) this.siltPos[i] = (R() - 0.5) * 16;
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(this.siltPos, 3));
    this.silt = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xcfe6d8, size: 0.035, transparent: true, opacity: 0.45, depthWrite: false, fog: false }));
    this.silt.frustumCulled = false; this.silt.visible = false; this.g.add(this.silt);

    // ---- light shafts from the surface ----
    const c = document.createElement('canvas'); c.width = 32; c.height = 128; const x = c.getContext('2d');
    const gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 128);
    const gx = x.getImageData(0, 0, 32, 128); for (let yy = 0; yy < 128; yy++) for (let xx = 0; xx < 32; xx++) { const k2 = (yy * 32 + xx) * 4 + 3; gx.data[k2] *= Math.sin(xx / 31 * Math.PI); } x.putImageData(gx, 0, 0);
    const rayTex = new THREE.CanvasTexture(c);
    this.rays = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: rayTex, transparent: true, opacity: 0, color: 0xbff4ff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.userData = { ox: (R() - 0.5) * 18, oz: (R() - 0.5) * 18, w: 0.6 + R() * 1.6, ph: R() * 6.28 }; m.visible = false; this.g.add(m); this.rays.push(m);
    }

    // ---- the water volume: hides the open sky when you are under the surface ----
    this.volume = new THREE.Mesh(new THREE.SphereGeometry(32, 24, 16), new THREE.MeshBasicMaterial({ color: 0x0c3a40, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.volume.renderOrder = -5; this.volume.visible = false; this.g.add(this.volume);
    this.t = 0;
  }
  setVolumeColor(c) { this.volume.material.color.copy(c); }
  update(dt, cam, under, day, divers) {
    this.t += dt; const t = this.t, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    // fish (only schools near the camera are animated)
    let k = 0;
    for (const f of this.fishOff) {
      const sc = f.sc, near = Math.abs(sc.x - cam.x) < 110 && Math.abs(sc.z - cam.z) < 110;
      if (!near) { if (f.vis !== false) { m4.makeScale(0, 0, 0); this.fish.setMatrixAt(k, m4); f.vis = false; } k++; continue; }
      f.vis = true;
      const a = sc.a + sc.w * t + f.da, r = sc.r + f.dr + Math.sin(t * 0.7 + f.ph) * 0.4;
      let px = sc.x + Math.cos(a) * r, pz = sc.z + Math.sin(a) * r, py = sc.y + f.dy + Math.sin(t * 1.3 + f.ph) * 0.12;
      // scatter from a nearby diver
      for (const d of divers) { const dx = px - d.pos.x, dz = pz - d.pos.z, dd = Math.hypot(dx, dz); if (dd < 3) { px += dx / (dd || 1) * (3 - dd) * 0.8; pz += dz / (dd || 1) * (3 - dd) * 0.8; } }
      py = Math.min(py, SURF - 0.25); py = Math.max(py, this.world.heightAt(px, pz) + 0.25);
      const yaw = Math.atan2(-Math.sin(a) * Math.sign(sc.w), Math.cos(a) * Math.sign(sc.w)) + Math.sin(t * 9 + f.ph) * 0.12;
      q.setFromAxisAngle(up, yaw); m4.compose(v.set(px, py, pz), q, s.set(1, 1, 1)); this.fish.setMatrixAt(k, m4); k++;
    }
    this.fish.instanceMatrix.needsUpdate = true;
    // bubbles
    for (const d of divers) { d.bubT = (d.bubT || 0) - dt; if (d.bubT <= 0) { d.bubT = 0.15 + Math.random() * 0.5; const n = 1 + Math.floor(Math.random() * 3); for (let i = 0; i < n; i++) { const b = this.bub.find(x => x.life <= 0); if (!b) break; b.life = 6; b.x = d.pos.x + (Math.random() - 0.5) * 0.15; b.y = d.pos.y + 1.6; b.z = d.pos.z + (Math.random() - 0.5) * 0.15; b.ph = Math.random() * 6; } } }
    for (let i = 0; i < this.NB; i++) {
      const b = this.bub[i]; if (b.life > 0) { b.life -= dt; b.y += dt * (0.7 + (i % 5) * 0.12); b.x += Math.sin(t * 6 + b.ph) * dt * 0.08; if (b.y > SURF - 0.03) b.life = 0; }
      this.bubPos[i * 3] = b.life > 0 ? b.x : 0; this.bubPos[i * 3 + 1] = b.life > 0 ? b.y : -999; this.bubPos[i * 3 + 2] = b.life > 0 ? b.z : 0;
    }
    this.bubbles.geometry.attributes.position.needsUpdate = true;
    // underwater-only: volume, silt, light shafts
    this.volume.visible = under; this.silt.visible = under;
    if (under) {
      this.volume.position.copy(cam);
      const P = this.siltPos;
      for (let i = 0; i < P.length; i += 3) {
        P[i] += Math.sin(t * 0.3 + i) * dt * 0.05; P[i + 1] += Math.cos(t * 0.21 + i) * dt * 0.03;
        for (let a = 0; a < 3; a++) { const c = a === 0 ? cam.x : a === 1 ? cam.y : cam.z; let d = P[i + a] - c; if (d > 8) P[i + a] -= 16; else if (d < -8) P[i + a] += 16; }
      }
      this.silt.geometry.attributes.position.needsUpdate = true;
    }
    for (const r of this.rays) {
      r.visible = under; if (!under) continue;
      const u = r.userData, x = Math.floor(cam.x / 18) * 18 + u.ox + 9, z = Math.floor(cam.z / 18) * 18 + u.oz + 9;
      const bed = this.world.heightAt(x, z), len = Math.max(0.5, SURF - bed);
      r.scale.set(u.w, len, 1); r.position.set(x, SURF - len / 2, z); r.rotation.set(0, Math.atan2(cam.x - x, cam.z - z), 0.12);
      r.material.opacity = (0.06 + 0.05 * Math.sin(t * 0.8 + u.ph)) * day * (this.world.waterDepth(x, z) > 0.4 ? 1 : 0);
    }
  }
}
