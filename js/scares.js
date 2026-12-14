// The Hollow's terrors. Everything here happens only on your own screen: things that watch from the fog,
// eyes in the dark, footsteps behind you, something that runs at you, red lightning that shows who is standing round you.
import * as THREE from 'three';

const _v = new THREE.Vector3(), _f = new THREE.Vector3();
let EYE_TEX = null;
function eyeTex() {
  if (EYE_TEX) return EYE_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,240,220,1)'); g.addColorStop(0.18, 'rgba(255,90,60,0.95)'); g.addColorStop(0.5, 'rgba(160,10,0,0.35)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); EYE_TEX = new THREE.CanvasTexture(c); return EYE_TEX;
}
// a long, starved shape: too tall, arms to the knees, head hanging to one side
function makeWatcher() {
  const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x0a0908, roughness: 1 });
  const add = (geo, x, y, z, rx = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, 0, rz); g.add(o); return o; };
  add(new THREE.CapsuleGeometry(0.15, 1.05, 4, 10), 0, 1.7, 0).scale.set(1, 1, 0.7);
  const head = new THREE.Group(); head.position.set(0, 2.55, 0.04); head.rotation.z = 0.35; g.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), m); skull.scale.set(0.85, 1.45, 0.95); head.add(skull);
  for (const s of [1, -1]) {
    add(new THREE.CylinderGeometry(0.035, 0.025, 1.45, 6), s * 0.24, 1.45, 0.05, 0.08, s * 0.1); // arms to the knees
    add(new THREE.CylinderGeometry(0.012, 0.004, 0.22, 4), s * 0.32, 0.66, 0.08, 0.2, s * 0.3); // fingers
    add(new THREE.CylinderGeometry(0.045, 0.03, 1.25, 6), s * 0.09, 0.62, 0, 0, s * 0.03); // legs
  }
  const eyes = [];
  for (const s of [1, -1]) { const e = new THREE.Sprite(new THREE.SpriteMaterial({ map: eyeTex(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); e.scale.setScalar(0.24); e.position.set(s * 0.055, 0.02, 0.13); head.add(e); eyes.push(e); }
  g.userData = { head, eyes }; g.visible = false;
  return g;
}
// the face that fills the screen
function faceCanvas() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
  x.save(); x.translate(S / 2, S * 0.5); x.rotate(0.13);
  // long, narrow, grey skin
  const g = x.createRadialGradient(0, -S * 0.06, 10, 0, 0, S * 0.46); g.addColorStop(0, '#a49d90'); g.addColorStop(0.45, '#6c665d'); g.addColorStop(0.8, '#2a2622'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.beginPath(); x.ellipse(0, 0, S * 0.235, S * 0.47, 0, 0, Math.PI * 2); x.fill();
  // sunken cheeks and temples
  for (const sx of [-1, 1]) for (const [cx, cy, r] of [[0.15, 0.1, 0.12], [0.17, -0.25, 0.09]]) { const h = x.createRadialGradient(sx * S * cx, S * cy, 2, sx * S * cx, S * cy, S * r); h.addColorStop(0, 'rgba(0,0,0,0.75)'); h.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = h; x.fillRect(-S, -S, 2 * S, 2 * S); }
  // eyes: hollow, uneven, leaking black down the face
  for (const [sx, sz] of [[-1, 1.0], [1, 1.25]]) {
    const ex = sx * S * 0.09, ey = -S * 0.1;
    const eg = x.createRadialGradient(ex, ey, 1, ex, ey, S * 0.085 * sz); eg.addColorStop(0, '#000'); eg.addColorStop(0.75, '#000'); eg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = eg; x.beginPath(); x.ellipse(ex, ey, S * 0.06 * sz, S * 0.085 * sz, sx * 0.25, 0, Math.PI * 2); x.fill();
    x.strokeStyle = 'rgba(0,0,0,0.85)'; for (let k = 0; k < 3; k++) { x.lineWidth = 3 + Math.random() * 5; x.beginPath(); let px = ex + (Math.random() - 0.5) * S * 0.06, py = ey + S * 0.06; x.moveTo(px, py); for (let n = 0; n < 8; n++) { px += (Math.random() - 0.5) * 6; py += 12 + Math.random() * 14; x.lineTo(px, py); } x.stroke(); }
    x.fillStyle = '#fff4e6'; x.beginPath(); x.arc(ex + sx * 4, ey + 5, sz > 1 ? 2.2 : 3.4, 0, Math.PI * 2); x.fill();
  }
  // mouth: hanging open far too wide, crooked
  x.fillStyle = '#030000'; x.beginPath(); x.moveTo(-S * 0.11, S * 0.16);
  x.bezierCurveTo(-S * 0.16, S * 0.33, -S * 0.05, S * 0.44, S * 0.03, S * 0.42); x.bezierCurveTo(S * 0.13, S * 0.4, S * 0.14, S * 0.26, S * 0.1, S * 0.15);
  x.bezierCurveTo(S * 0.04, S * 0.13, -S * 0.05, S * 0.14, -S * 0.11, S * 0.16); x.fill();
  x.fillStyle = '#b9ad93'; for (let i = 0; i < 9; i++) { const tx = -S * 0.095 + i * S * 0.024; x.beginPath(); x.moveTo(tx - 4, S * 0.155); x.lineTo(tx + 4, S * 0.15); x.lineTo(tx + (Math.random() - 0.5) * 4, S * (0.19 + Math.random() * 0.03)); x.fill(); }
  x.restore();
  // grime, veins, scratches
  for (let i = 0; i < 14000; i++) { x.fillStyle = `rgba(${Math.random() < 0.6 ? '10,6,4' : '200,190,175'},${Math.random() * 0.07})`; x.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
  for (let i = 0; i < 26; i++) { x.strokeStyle = `rgba(70,8,12,${0.15 + Math.random() * 0.3})`; x.lineWidth = 1; x.beginPath(); let px = S / 2 + (Math.random() - 0.5) * S * 0.35, py = S * 0.15 + Math.random() * S * 0.5; x.moveTo(px, py); for (let k = 0; k < 7; k++) { px += (Math.random() - 0.5) * 26; py += Math.random() * 20; x.lineTo(px, py); } x.stroke(); }
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`; x.fillRect(Math.random() * S, 0, 1, S); }
  return c;
}

export class Scares {
  constructor(game) {
    this.g = game; this.W = game.world; this.t = 0; this.fear = 0; this.heartT = 0;
    this.group = new THREE.Group(); game.group.add(this.group);
    this.lantern = new THREE.PointLight(0xffa868, 2.4, 12, 1.5); this.group.add(this.lantern);
    this.pool = Array.from({ length: 7 }, () => { const w = makeWatcher(); this.group.add(w); return w; });
    this.eyes = Array.from({ length: 3 }, () => { const e = makeWatcher(); e.children.forEach(c => { if (c.isMesh) c.visible = false; }); e.userData.head.children[0].visible = false; this.group.add(e); return e; });
    this.active = []; // {w, kind, t, life, ...}
    const r = (a, b) => a + Math.random() * (b - a);
    this.next = { watch: r(18, 30), eyes: r(10, 18), whisper: r(14, 26), lightning: r(35, 55), behind: r(60, 95), rush: r(110, 170) };
    this.r = r;
    // full-screen face and film grain
    const face = this.face = document.createElement('div'); face.id = 'scareFace'; face.appendChild(faceCanvas()); document.body.appendChild(face);
    const grain = this.grain = document.createElement('div'); grain.id = 'grain'; document.body.appendChild(grain);
    { const c = document.createElement('canvas'); c.width = c.height = 160; const x = c.getContext('2d'), d = x.createImageData(160, 160); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 34; } x.putImageData(d, 0, 0); grain.style.backgroundImage = `url(${c.toDataURL()})`; }
    document.body.classList.add('dread');
  }
  dispose() { this.g.group.remove(this.group); this.face.remove(); this.grain.remove(); document.body.classList.remove('dread'); }

  cam() { const c = this.g.camera; c.getWorldDirection(_f); _f.y = 0; _f.normalize(); return c.position; }
  ground(x, z) { return this.W.heightAt(x, z); }
  spawn(kind, ang, dist, life) {
    const w = this.pool.find(p => !p.visible && !this.active.some(q => q.w === p && !q.dead)); if (!w) return null;
    const cp = this.cam(), a = Math.atan2(_f.x, _f.z) + ang, x = cp.x + Math.sin(a) * dist, z = cp.z + Math.cos(a) * dist;
    if (this.W.waterDepth(x, z) > 0.2) return null;
    w.position.set(x, this.ground(x, z) - 0.05, z); w.rotation.y = Math.atan2(cp.x - x, cp.z - z); w.scale.setScalar(this.r(0.95, 1.15)); w.visible = true;
    w.userData.head.rotation.z = this.r(0.2, 0.55) * (Math.random() < 0.5 ? -1 : 1);
    const s = { w, kind, t: 0, life, stare: 0 }; this.active.push(s); return s;
  }
  vanish(s, quiet) { s.w.visible = false; s.dead = true; if (!quiet) this.g.audio.scare('gone'); }
  flashFace(sound = true) {
    const f = this.face; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
    if (sound) this.g.audio.scare('hit');
    this.g.shake = Math.max(this.g.shake, 1.2); this.fear = 1;
    setTimeout(() => f.classList.remove('on'), 420);
  }
  lightning() {
    const W = this.W, g = this.g; this.g.audio.scare('thunder');
    const reveal = []; const n = 3 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) { const s = this.spawn('flash', this.r(-2.6, 2.6), this.r(12, 34), 0.45); if (s) reveal.push(s); }
    const on = () => { W.dreadFlash = 1; };
    const off = () => { W.dreadFlash = 0; };
    on(); setTimeout(off, 90); setTimeout(on, 170); setTimeout(() => { off(); reveal.forEach(s => this.vanish(s, true)); }, 300);
    this.fear = Math.min(1, this.fear + 0.35);
  }
  update(dt) {
    const g = this.g, me = g.me, view = g.viewTarget(); if (!view) return;
    // your lantern: a small warm circle of light that flickers
    this.t += dt;
    this.lantern.position.set(view.pos.x, view.pos.y + 1.7, view.pos.z);
    this.lantern.intensity = 2.3 + Math.sin(this.t * 11) * 0.25 + Math.sin(this.t * 27.3) * 0.18 + (Math.random() < 0.006 ? -1.6 : 0);
    // heartbeat follows fear
    this.fear = Math.max(0, this.fear - dt * 0.05);
    this.heartT -= dt; if (this.fear > 0.25 && this.heartT <= 0) { this.heartT = 1.15 - this.fear * 0.65; g.audio.scare('heart', this.fear); }
    const busy = g.phase !== 'play' || g.time < 20 || g.app.paused || g.inventoryOpen || g.mapOpen || g.cutscene || g.over;
    // live scares
    const cp = this.cam();
    for (const s of this.active) {
      if (s.dead) continue; s.t += dt; const w = s.w;
      const dx = w.position.x - cp.x, dz = w.position.z - cp.z, d = Math.hypot(dx, dz), look = (dx * _f.x + dz * _f.z) / (d || 1);
      if (s.kind === 'watch') {
        w.rotation.y = Math.atan2(-dx, -dz); // always turned toward you
        if (look > 0.96 && d < 45) { s.stare += dt; this.fear = Math.min(1, this.fear + dt * 0.12); }
        if (s.stare > 1.2) w.userData.head.rotation.z += dt * 2.2 * Math.sign(w.userData.head.rotation.z || 1); // the head tilts further the longer you look
        if (d < 14 || s.t > s.life || s.stare > 2.4) this.vanish(s, d > 30);
      } else if (s.kind === 'eyes') {
        const blink = Math.sin(s.t * 3.2) > 0.96; w.userData.eyes.forEach(e => e.visible = !blink);
        if (d < 10 || s.t > s.life) this.vanish(s, true);
      } else if (s.kind === 'behind') {
        if (look > 0.55 && !s.seen) { s.seen = true; w.visible = true; this.flashFace(false); g.audio.scare('hit'); s.life = s.t + 0.32; }
        if (s.t > s.life) this.vanish(s, true);
      } else if (s.kind === 'rush') {
        if (s.t > 0.8) { // it runs at you
          if (!s.run) { s.run = true; g.audio.scare('rise'); }
          const sp = 26 * dt; w.position.x -= dx / d * sp; w.position.z -= dz / d * sp; w.position.y = this.ground(w.position.x, w.position.z) - 0.05;
          w.rotation.y = Math.atan2(-dx, -dz); w.userData.head.rotation.z = Math.sin(s.t * 40) * 0.3;
          if (d < 2.4) { this.vanish(s, true); this.flashFace(); }
        }
        if (s.t > s.life) this.vanish(s, true);
      }
    }
    this.active = this.active.filter(s => !s.dead);
    for (const e of this.eyes) if (e.userData.s && e.userData.s.dead) { e.visible = false; e.userData.s = null; }
    if (busy || !me.alive) return;
    // schedule new terrors
    const N = this.next, r = this.r;
    for (const k in N) N[k] -= dt;
    const fighting = g.tributes.some(o => o !== me && o.alive && o.pos.distanceTo(me.pos) < 9);
    if (N.watch <= 0) { N.watch = r(22, 45); this.spawn('watch', r(-0.9, 0.9), r(24, 40), r(5, 11)); }
    if (N.eyes <= 0) {
      N.eyes = r(10, 22); const e = this.eyes.find(x => !x.visible);
      if (e) { const a = Math.atan2(_f.x, _f.z) + r(-1.3, 1.3), dd = r(12, 24), x = cp.x + Math.sin(a) * dd, z = cp.z + Math.cos(a) * dd; e.position.set(x, this.ground(x, z) - r(0.6, 1.2), z); e.rotation.y = Math.atan2(cp.x - x, cp.z - z); e.visible = true; const s = { w: e, kind: 'eyes', t: 0, life: r(2.5, 6) }; e.userData.s = s; this.active.push(s); }
    }
    if (N.whisper <= 0) { N.whisper = r(15, 32); g.audio.scare('whisper'); this.fear = Math.min(1, this.fear + 0.15); }
    if (N.lightning <= 0) { N.lightning = r(38, 75); this.lightning(); }
    if (N.behind <= 0 && !fighting) {
      N.behind = r(70, 130); g.audio.scare('steps');
      setTimeout(() => { if (this.g.over) return; const s = this.spawn('behind', Math.PI + r(-0.3, 0.3), 2.3, 3.5); if (s) s.w.visible = false; }, 900);
    }
    if (N.rush <= 0 && !fighting) { N.rush = r(150, 260); this.spawn('rush', r(-0.25, 0.25), r(22, 28), 6); }
  }
}
