import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Ambient life around the camera: butterflies (day), fireflies (night), birds circling high, leaves drifting down.
// Everything is instanced and only lives near the viewer, so it costs very little.
const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();

function glowTex() {
  const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d');
  const g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c);
}

export class AmbientLife {
  constructor(parent, world) {
    this.world = world; this.t = 0; const W = world; this.dread = W.biome === 'dread';
    const rand = (a, b) => a + Math.random() * (b - a);
    // --- fireflies ---
    const fn = 220, fp = new Float32Array(fn * 3);
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
    this.fireflies = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xd9ff70, size: 0.14, map: glowTex(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.fireflies.frustumCulled = false; parent.add(this.fireflies);
    if (this.dread) this.fireflies.material.color.set(0x9de8c8); // pale will-o'-wisps
    this.ff = Array.from({ length: fn }, () => ({ x: 0, y: 0, z: 0, ph: Math.random() * 10, init: false }));
    // --- butterflies ---
    const wingR = new THREE.PlaneGeometry(0.09, 0.07).translate(0.045, 0, 0), wingL = new THREE.PlaneGeometry(0.09, 0.07).translate(-0.045, 0, 0);
    const bg = mergeGeometries([wingR, wingL]); bg.rotateX(-Math.PI / 2);
    this.bfMesh = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.7, emissive: 0x222222 }), 36);
    this.bfMesh.frustumCulled = false; parent.add(this.bfMesh);
    const bcols = [0xff9a2a, 0xffffff, 0x4a8cff, 0xffe04a, 0xd060ff];
    this.bf = Array.from({ length: 36 }, (_, i) => { this.bfMesh.setColorAt(i, new THREE.Color(bcols[i % bcols.length])); return { x: 0, y: 0, z: 0, h: 0, yaw: 0, ph: Math.random() * 10, init: false }; });
    // --- birds circling high ---
    const wing = (s) => new THREE.BoxGeometry(0.9, 0.04, 0.22).translate(0.45 * s, 0, 0).rotateZ(0.25 * s);
    const birdGeo = mergeGeometries([wing(1), wing(-1), new THREE.BoxGeometry(0.16, 0.12, 0.5)]);
    this.birdMesh = new THREE.InstancedMesh(birdGeo, new THREE.MeshBasicMaterial({ color: 0x141414, fog: true }), 14);
    this.birdMesh.frustumCulled = false; parent.add(this.birdMesh);
    this.birds = Array.from({ length: 14 }, (_, i) => ({ a: Math.random() * 6.28, r: rand(25, 60), h: rand(40, 70), sp: rand(0.12, 0.25) * (i % 3 ? 1 : -1), ph: Math.random() * 10, g: i % 2 }));
    this.birdC = [new THREE.Vector2(), new THREE.Vector2()];
    // --- falling leaves ---
    const leafGeo = new THREE.PlaneGeometry(0.08, 0.06);
    this.leafMesh = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 }), 120);
    this.leafMesh.frustumCulled = false; parent.add(this.leafMesh);
    const lcols = [0xc8782a, 0x9a5a22, 0xd8a83a, 0x6a8a2a, 0xb04a1a];
    this.leaves = Array.from({ length: 120 }, (_, i) => { this.leafMesh.setColorAt(i, new THREE.Color(lcols[i % lcols.length])); return { x: 0, y: -999, z: 0, ph: Math.random() * 10, spin: rand(1, 3), init: false }; });
    this.rand = rand;
  }
  place(o, cam, rMin, rMax, yMin, yMax, needForest) {
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * 6.28, d = this.rand(rMin, rMax), x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d;
      const gy = this.world.heightAt(x, z);
      if (gy < 0.3) continue;
      if (needForest && this.world.forestDensity(x, z) < 0.3) continue;
      o.x = x; o.z = z; o.y = gy + this.rand(yMin, yMax); o.init = true; return true;
    }
    o.init = false; return false;
  }
  update(dt, cam, day) {
    this.t += dt; const t = this.t, W = this.world, night = 1 - day;
    // fireflies glow at night, hovering low and blinking
    this.fireflies.visible = night > 0.2;
    if (this.fireflies.visible) {
      const pa = this.fireflies.geometry.attributes.position;
      this.ff.forEach((f, i) => {
        if (!f.init || Math.hypot(f.x - cam.x, f.z - cam.z) > 32) this.place(f, cam, 2, 30, 0.3, 2.5, false);
        f.x += Math.sin(t * 0.5 + f.ph) * dt * 0.4; f.z += Math.cos(t * 0.43 + f.ph) * dt * 0.4; f.y += Math.sin(t * 0.9 + f.ph * 2) * dt * 0.15;
        const on = Math.sin(t * 1.7 + f.ph * 3) > 0.2 ? 1 : 0;
        pa.setXYZ(i, f.x, on ? f.y : -999, f.z);
      });
      pa.needsUpdate = true; this.fireflies.material.opacity = Math.min(1, (night - 0.2) * 2);
    }
    // butterflies flutter over the grass in daylight
    this.bfMesh.visible = day > 0.4;
    if (this.bfMesh.visible) {
      this.bf.forEach((b, i) => {
        if (!b.init || Math.hypot(b.x - cam.x, b.z - cam.z) > 30) { this.place(b, cam, 4, 26, 0.3, 1.4, false); b.h = b.y - W.heightAt(b.x, b.z); }
        b.yaw += Math.sin(t * 0.7 + b.ph) * dt * 2.2;
        b.x += Math.sin(b.yaw) * dt * 1.1; b.z += Math.cos(b.yaw) * dt * 1.1;
        b.y = W.heightAt(b.x, b.z) + b.h + Math.sin(t * 2.3 + b.ph) * 0.25;
        const flap = 0.15 + Math.abs(Math.sin(t * 18 + b.ph)) * 0.85;
        e.set(0, b.yaw, 0); q.setFromEuler(e); sc.set(flap, 1, 1); p.set(b.x, b.y, b.z);
        m4.compose(p, q, sc); this.bfMesh.setMatrixAt(i, m4);
      });
      this.bfMesh.instanceMatrix.needsUpdate = true;
    }
    // birds circle slowly overhead in two loose groups
    this.birdC[0].lerp(new THREE.Vector2(cam.x + 40, cam.z - 30), dt * 0.05); this.birdC[1].lerp(new THREE.Vector2(cam.x - 50, cam.z + 45), dt * 0.05);
    const gy0 = W.heightAt(cam.x, cam.z);
    this.birds.forEach((b, i) => {
      b.a += b.sp * dt; const C = this.birdC[b.g];
      const x = C.x + Math.cos(b.a) * b.r, z = C.y + Math.sin(b.a) * b.r, y = Math.max(gy0, 0) + b.h + Math.sin(t * 0.3 + b.ph) * 3;
      e.set(Math.sin(t * 6 + b.ph) * 0.05, -b.a - (b.sp > 0 ? 0 : Math.PI), Math.sin(t * 7 + b.ph) * 0.35); q.setFromEuler(e);
      const flap = 0.6 + Math.abs(Math.sin(t * 5 + b.ph)) * 0.4; sc.set(flap, 1, 1); p.set(x, y, z);
      m4.compose(p, q, sc); this.birdMesh.setMatrixAt(i, m4);
    });
    this.birdMesh.instanceMatrix.needsUpdate = true; this.birdMesh.material.color.setScalar(0.02 + 0.06 * day);
    // leaves drift down from the canopy in forested areas
    this.leaves.forEach((l, i) => {
      if (!l.init || l.y < W.heightAt(l.x, l.z) + 0.05 || Math.hypot(l.x - cam.x, l.z - cam.z) > 28) this.place(l, cam, 3, 26, 4, 10, true);
      if (l.init) { l.y -= dt * 0.7; l.x += Math.sin(t * 1.3 + l.ph) * dt * 0.6; l.z += Math.cos(t * 1.1 + l.ph) * dt * 0.4; }
      e.set(t * l.spin + l.ph, t * 0.7 + l.ph, Math.sin(t * 2 + l.ph)); q.setFromEuler(e);
      sc.setScalar(l.init ? 1 : 0); p.set(l.x, l.y, l.z); m4.compose(p, q, sc); this.leafMesh.setMatrixAt(i, m4);
    });
    this.leafMesh.instanceMatrix.needsUpdate = true;
  }
}
