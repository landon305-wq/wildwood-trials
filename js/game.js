import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Humanoid, Mutt, Rabbit } from './character.js';
import { WEAPONS, CONSUMABLES, itemLabel, rollWeapon, ammoFor, rollSupply, packContents, buildWeaponMesh, buildItemMesh, buildParachute } from './weapons.js';
import { U, PLAY } from './world.js';
import { rng, clamp, lerp, angDiff } from './noise.js';
import { Hud } from './hud.js';

const DIFF = {
  easy: { acc: 0.11, react: 0.8, aggr: 0.6, block: 0.08, sight: 0.75 },
  normal: { acc: 0.055, react: 0.45, aggr: 1.0, block: 0.28, sight: 1 },
  hard: { acc: 0.028, react: 0.22, aggr: 1.3, block: 0.5, sight: 1.2 },
};
const ZONE = [{ t: 240, to: 400, dur: 90 }, { t: 450, to: 285, dur: 80 }, { t: 640, to: 185, dur: 70 }, { t: 810, to: 110, dur: 60 }, { t: 960, to: 58, dur: 55 }, { t: 1090, to: 20, dur: 50 }];
const MUTT_WAVES = [{ t: 400, n: 4 }, { t: 760, n: 6 }, { t: 1040, n: 7 }];
const FOG_EVENT = { t: 560, r: 75, dur: 120 };
const FEAST = { announce: 500, t: 530 };
const DAY_LEN = 540, START_TOD = 0.3, Z0 = 720;
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const ANIMS = ['slash', 'heavy', 'thrust', 'stab', 'punch', 'throw', 'reload'];

class Tribute {
  constructor(game, d) {
    this.id = d.id; this.name = d.name; this.look = d.look; this.bot = !!d.bot; this.owner = d.owner || 'host';
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0; this.pitch = 0;
    this.hp = 100; this.hunger = 100; this.thirst = 100; this.stam = 100; this.maxStam = 100;
    this.inj = { bleed: 0, leg: false, arm: false, poison: 0, infect: 0, conc: 0 };
    this.inv = { w: [{ t: 'fists', n: 1 }], sel: 0, ammo: { arrow: 0, stone: 0, dart: 0 }, c: { bandage: 0, splint: 0, medkit: 0, bread: 0, jerky: 0, apple: 0, meat: 0, iodine: 0 }, canteen: -1 };
    this.alive = true; this.kills = 0; this.action = null; this.cd = 0; this.draw = 0; this.block = false; this.crouch = false; this.sprint = false;
    this.grounded = true; this.swim = false; this.loaded = false; this.stamUse = 0; this.bleedT = 0; this.deadT = 0; this.channel = null;
    this.lastHitBy = null; this.lastHitT = -99; this.lastCause = ''; this.stepAcc = 0; this.speed2d = 0; this.aiming = false; this.place = 0;
    this.model = new Humanoid(d.look); game.scene.add(this.model.obj);
    this.remote = { p: new THREE.Vector3(), yaw: 0, pitch: 0, flags: 8, anim: 0, at: 0, dur: 1, wt: 'fists', draw: 0, last: null };
    this.prevPos = new THREE.Vector3();
  }
  get weapon() { return this.inv.w[this.inv.sel] || this.inv.w[0]; }
  get wdef() { return WEAPONS[this.weapon.t]; }
}

export class Game {
  constructor(app, opts) {
    this.app = app; this.scene = app.scene; this.camera = app.camera; this.world = app.world; this.audio = app.audio; this.net = app.net; this.settings = app.settings;
    this.mode = opts.mode; this.isHost = opts.mode !== 'client'; this.myId = opts.myId; this.seed = opts.seed;
    this.diff = DIFF[opts.difficulty] || DIFF.normal;
    this.rand = rng(opts.seed);
    this.time = -10; this.phase = 'countdown';
    this.tributes = []; this.tmap = new Map(); this.items = new Map(); this.crates = []; this.projs = []; this.mutts = new Map(); this.rabbits = [];
    this.paras = []; this.fog = null; this.fogSprites = []; this.itemSeq = 0; this.muttSeq = 0; this.fallenToday = []; this.lastNight = 0;
    this.camYaw = 0; this.camPitch = -0.15; this.camDist = 3.6; this.shake = 0; this.keys = {}; this.mouse = { l: false, r: false }; this.pressed = {};
    this.inventoryOpen = false; this.mapOpen = false; this.chatOpen = false; this.spectating = null; this.over = false; this.netT = 0; this.evDone = {};
    this.interactPrompt = null; this.interactAction = null; this.sponsorT = 150;
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.particles = new Particles(this.group);
    // tributes
    opts.roster.forEach(d => { const t = new Tribute(this, d); this.tributes.push(t); this.tmap.set(t.id, t); if (t.bot) t.brain = this.newBrain(t); });
    this.me = this.tmap.get(this.myId);
    this.tributes.forEach((t, i) => {
      const p = this.world.plates[i % 24];
      t.pos.set(p.x, p.y, p.z); t.yaw = p.yaw; t.remote.p.copy(t.pos); t.remote.yaw = t.yaw; t.prevPos.copy(t.pos);
    });
    this.camYaw = this.me.yaw;
    // crates (deterministic positions; contents rolled by host when opened)
    const crateGeo = new RoundedBoxGeometry(1.1, 0.75, 0.8, 3, 0.06), lidGeo = new RoundedBoxGeometry(1.14, 0.12, 0.84, 2, 0.04);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x7d5a36, roughness: 0.85 }), bandMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, metalness: 0.7, roughness: 0.5, envMap: this.world.envTex });
    this.world.crateSpots.forEach(([x, z], i) => {
      const y = this.world.heightAt(x, z), g = new THREE.Group();
      const body = new THREE.Mesh(crateGeo, crateMat); body.position.y = 0.37; g.add(body);
      const band = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.06, 0.82), bandMat); band.position.y = 0.5; g.add(band);
      const lid = new THREE.Mesh(lidGeo, crateMat); lid.position.y = 0.8; g.add(lid);
      g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      g.position.set(x, y, z); g.rotation.y = i * 1.3; this.group.add(g);
      this.crates.push({ id: i, x, y, z, opened: false, g, lid });
    });
    // rabbits (local to each client)
    const rr = rng(opts.seed + 7);
    for (let i = 0; i < 45; i++) this.spawnRabbit(rr);
    // host: initial loot
    if (this.isHost) this.spawnInitialLoot();
    this.hud = new Hud(this);
    this.bindInput();
    if (this.net && this.net.peer) this.bindNet();
    this.audio.setMode('game'); this.audio.intensity = 0.6;
    this.hud.announce('Take your positions', 'The Trials begin when the countdown ends. Stay on your plate.', 6);
  }

  // ---------------- helpers ----------------
  isSim(t) { return this.isHost ? t.owner === 'host' : t.id === this.myId; }
  aliveCount() { let n = 0; for (const t of this.tributes) if (t.alive) n++; return n; }
  tod() { return START_TOD + Math.max(0, this.time) / DAY_LEN; }
  zoneR() {
    let R = Z0;
    for (const z of ZONE) { if (this.time < z.t) break; R = lerp(R, z.to, clamp((this.time - z.t) / z.dur, 0, 1)); }
    return R;
  }
  zoneTarget() { for (const z of ZONE) if (this.time < z.t + z.dur) return z.to; return 20; }
  nextZone() { for (const z of ZONE) if (this.time < z.t) return z.t; return null; }
  viewTarget() { return this.spectating || this.me; }
  newBrain(t) {
    const r = this.rand;
    const a = r() * Math.PI * 2, d = 160 + r() * 200;
    return { think: r() * 0.3, mode: 'idle', goal: null, goalKind: null, enemy: null, aggr: 0.3 + r() * 0.9, rusher: r() < 0.45, home: [Math.cos(a) * d, Math.sin(a) * d],
      strafe: 1, strafeT: 0, react: 0, drawTarget: 0.9, aimErr: new THREE.Vector3(), lastPos: new THREE.Vector3(), stuckT: 0, unstickT: 0, side: r() < 0.5 ? 1 : -1, blockT: 0, wantDrink: false, useCd: 0 };
  }
  findTarget(id) { return this.tmap.get(id) || this.mutts.get(id) || this.rabbits.find(r => r.id === id); }

  // ---------------- input ----------------
  bindInput() {
    const cv = this.app.renderer.domElement;
    this.onKeyDown = (e) => {
      if (this.chatOpen) { if (e.code === 'Enter') this.sendChat(); if (e.code === 'Escape') this.closeChat(); return; }
      if (this.app.paused) return;
      if (e.code === 'Tab') { e.preventDefault(); this.toggleInventory(); return; }
      if (e.code === 'KeyM') { this.mapOpen = !this.mapOpen; this.hud.toggleBig(this.mapOpen); return; }
      if (e.code === 'Enter' && this.net?.peer) { this.openChat(); e.preventDefault(); return; }
      if (!this.keys[e.code]) this.pressed[e.code] = true;
      this.keys[e.code] = true;
      if (e.code.startsWith('Digit')) { const n = +e.code.slice(5) - 1; if (n >= 0 && n < this.me.inv.w.length && !this.me.action) { this.me.inv.sel = n; this.me.draw = 0; } }
      if (['Space', 'Tab'].includes(e.code)) e.preventDefault();
    };
    this.onKeyUp = (e) => { this.keys[e.code] = false; };
    this.onMouseMove = (e) => {
      if (document.pointerLockElement !== cv) return;
      const s = this.settings.sens * 0.0022 * (this.me.inj.conc > 0 ? 0.6 : 1) * (this.mouse.r ? 0.65 : 1);
      this.camYaw -= e.movementX * s; this.camPitch -= e.movementY * s * (this.settings.invertY ? -1 : 1);
      this.camPitch = clamp(this.camPitch, -1.2, 1.1);
    };
    this.onMouseDown = (e) => {
      if (this.app.paused || this.inventoryOpen) return;
      if (document.pointerLockElement !== cv) { if (!this.over || this.spectating) cv.requestPointerLock(); return; }
      if (this.spectating && e.button === 0) { this.nextSpectate(); return; }
      if (e.button === 0) { this.mouse.l = true; this.pressed.M0 = true; }
      if (e.button === 2) this.mouse.r = true;
    };
    this.onMouseUp = (e) => { if (e.button === 0) this.mouse.l = false; if (e.button === 2) this.mouse.r = false; };
    this.onWheel = (e) => { if (this.inventoryOpen || this.me.action) return; const n = this.me.inv.w.length; this.me.inv.sel = (this.me.inv.sel + (e.deltaY > 0 ? 1 : -1) + n) % n; this.me.draw = 0; };
    this.onCtx = (e) => e.preventDefault();
    this.onLock = () => { const locked = document.pointerLockElement === cv; document.getElementById('clickToPlay').classList.toggle('hidden', locked || this.over || this.inventoryOpen || this.chatOpen); if (!locked) { this.mouse.l = this.mouse.r = false; this.keys = {}; } };
    window.addEventListener('keydown', this.onKeyDown); window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove); cv.addEventListener('mousedown', this.onMouseDown); window.addEventListener('mouseup', this.onMouseUp);
    cv.addEventListener('wheel', this.onWheel, { passive: true }); window.addEventListener('contextmenu', this.onCtx);
    document.addEventListener('pointerlockchange', this.onLock);
    cv.requestPointerLock?.();
    setTimeout(() => this.onLock(), 50);
  }
  toggleInventory() {
    this.inventoryOpen = !this.inventoryOpen;
    this.hud.showInventory(this.inventoryOpen);
    if (this.inventoryOpen) document.exitPointerLock(); else this.app.renderer.domElement.requestPointerLock();
  }
  openChat() { const i = document.getElementById('chatInput'); this.chatOpen = true; i.classList.remove('hidden'); document.exitPointerLock(); setTimeout(() => i.focus(), 0); }
  closeChat() { const i = document.getElementById('chatInput'); this.chatOpen = false; i.value = ''; i.classList.add('hidden'); i.blur(); this.app.renderer.domElement.requestPointerLock(); }
  sendChat() {
    const i = document.getElementById('chatInput'), text = i.value.trim().slice(0, 120);
    if (text) { const m = { type: 'chat', name: this.me.name, text }; if (this.isHost) { this.net.broadcast(m); this.hud.chat(m.name, m.text); } else this.net.toHost(m); }
    this.closeChat();
  }
  playerControl(dt) {
    const t = this.me, k = this.keys, c = blankCtrl();
    if (!t.alive || this.inventoryOpen || this.chatOpen || this.app.paused) { this.pressed = {}; c.aimPoint = this.aimPoint(); return c; }
    const f = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0), s = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw), rx = -fz, rz = fx;
    let mx = fx * f + rx * s, mz = fz * f + rz * s; const l = Math.hypot(mx, mz); if (l > 0) { mx /= l; mz /= l; }
    c.mx = mx; c.mz = mz;
    c.sprint = !!(k.ShiftLeft || k.ShiftRight) && f > 0;
    c.jump = !!this.pressed.Space;
    if (this.pressed.KeyC) this.crouchToggle = !this.crouchToggle;
    if (c.sprint || c.jump) this.crouchToggle = false;
    c.crouch = this.crouchToggle || !!k.ControlLeft;
    c.attack = this.mouse.l; c.attackPressed = !!this.pressed.M0;
    const w = t.wdef;
    c.block = this.mouse.r && w.kind === 'melee';
    c.aim = this.mouse.r && w.kind !== 'melee';
    c.throwPressed = !!this.pressed.KeyR;
    if (c.attack || c.aim || c.block || t.action || t.draw > 0) c.faceYaw = this.camYaw;
    c.aimPoint = this.aimPoint();
    if (this.pressed.KeyE && this.interactAction) this.interactAction();
    if (this.pressed.KeyQ) this.useItem(t, 'quickheal');
    if (this.pressed.KeyF) this.useItem(t, 'food');
    if (this.pressed.KeyG) this.useItem(t, 'canteen');
    if (this.pressed.KeyX && t.inv.sel > 0) this.dropWeapon(t, t.inv.sel);
    this.pressed = {};
    return c;
  }
  aimPoint() {
    const cam = this.camera, dir = tmpV.set(0, 0, -1).applyQuaternion(cam.quaternion), o = cam.position;
    let best = 250;
    const test = (p, h, r) => {
      const cx = p.x - o.x, cy = p.y + h - o.y, cz = p.z - o.z, along = cx * dir.x + cy * dir.y + cz * dir.z;
      if (along < 2.5 || along > best) return;
      const px = cx - dir.x * along, py = cy - dir.y * along, pz = cz - dir.z * along;
      if (px * px + py * py + pz * pz < r * r) best = along;
    };
    for (const t of this.tributes) if (t !== this.me && t.alive) test(t.pos, 1.1, 0.65);
    for (const m of this.mutts.values()) if (m.alive) test(m.pos, 0.7, 0.6);
    for (let d = 3; d < best; d += 1.5) { const y = o.y + dir.y * d; if (y < this.world.heightAt(o.x + dir.x * d, o.z + dir.z * d)) { best = d; break; } }
    return new THREE.Vector3().copy(o).addScaledVector(dir, best);
  }

  // ---------------- main update ----------------
  update(dt) {
    dt = Math.min(dt, 0.05);
    if (this.isHost) this.time += dt; else this.time += dt; // clients get corrected by snapshots
    const wasCountdown = this.phase === 'countdown';
    this.phase = this.time < 0 ? 'countdown' : (this.over ? 'over' : 'play');
    if (wasCountdown) {
      const s = Math.ceil(-this.time);
      if (s !== this.lastBeep && s <= 5 && s > 0) { this.lastBeep = s; this.audio.play('beep'); }
    }
    if (wasCountdown && this.phase === 'play') { this.audio.play('gong'); this.audio.play('go'); this.hud.announce('The Trials have begun', 'Only one walks out of the Wildwood.', 5); this.audio.intensity = 0.8; }
    U.time.value += dt; U.zone.value = this.zoneR();
    if (this.isHost && this.phase === 'play') this.hostEvents(dt);
    // tributes
    const pc = this.playerControl(dt);
    for (const t of this.tributes) {
      if (this.isSim(t)) {
        if (!t.alive) { t.deadT += dt; continue; }
        const c = t === this.me ? pc : (t.bot ? this.botControl(t, dt) : blankCtrl());
        this.simulate(t, c, dt);
      } else this.remoteUpdate(t, dt);
    }
    if (this.isHost) this.separate();
    for (const t of this.tributes) this.animate(t, dt);
    this.updateMutts(dt); this.updateRabbits(dt); this.updateProjectiles(dt); this.updateItems(dt); this.updateParas(dt); this.updateFog(dt);
    this.particles.update(dt);
    if (this.me.alive) this.findInteraction(); else this.interactPrompt = null;
    // day/night
    const tod = this.tod();
    const nightIndex = Math.floor(tod - 0.75 + 1);
    if (this.time > 0 && nightIndex > this.lastNight) { this.lastNight = nightIndex; this.nightFall(); }
    this.updateCamera(dt);
    this.world.setTime(tod % 1, this.viewTarget().pos);
    this.world.update(dt, this.camera.position);
    const fd = this.world.updateFire(U.zone.value, this.camera.position);
    this.audio.setFire(fd < 60 ? 1 - fd / 60 : 0);
    this.audio.day = this.world.dayFactor;
    const v = this.viewTarget();
    this.audio.listener.x = this.camera.position.x; this.audio.listener.z = this.camera.position.z; this.audio.listener.yaw = this.camYaw;
    // music intensity: enemies near
    let near = 0; for (const o of this.tributes) if (o !== v && o.alive && o.pos.distanceTo(v.pos) < 25) near = 1;
    this.audio.intensity = lerp(this.audio.intensity, near ? 1 : 0.35, dt * 0.5);
    this.hud.update(dt);
    this.netTick(dt);
  }

  // ---------------- simulation of a tribute (local player or host bots) ----------------
  simulate(t, c, dt) {
    const W = this.world;
    this.survival(t, dt); if (!t.alive) return;
    if (t.channel) { t.channel.t += dt; if (t.channel.t >= t.channel.dur) this.finishChannel(t); }
    const w = t.wdef, cd = this.phase === 'countdown';
    t.swim = W.waterDepth(t.pos.x, t.pos.z) > 1.15;
    t.crouch = c.crouch && !t.swim;
    const moving = Math.hypot(c.mx, c.mz) > 0.1;
    const canSprint = c.sprint && moving && t.stam > 4 && !t.inj.leg && !t.crouch && !c.aim && !t.swim && !t.block;
    let speed = canSprint ? 7.6 : t.crouch ? 2.4 : 5.0;
    if (t.inj.leg) speed *= 0.55;
    if (c.aim || t.draw > 0) speed *= 0.55;
    if (t.hunger < 15 || t.thirst < 15) speed *= 0.85;
    if (t.channel) speed *= 0.4;
    if (t.block) speed *= 0.6;
    if (t.swim) speed = Math.min(speed, 2.7);
    if (cd) speed = 0;
    const acc = t.grounded || t.swim ? 14 : 2.5, k = Math.min(1, acc * dt);
    t.vel.x += (c.mx * speed - t.vel.x) * k; t.vel.z += (c.mz * speed - t.vel.z) * k;
    t.sprint = canSprint;
    if (canSprint) { t.stam -= 13 * dt; t.stamUse = 0.8; }
    if (c.jump && t.grounded && !t.swim && t.stam > 10 && !cd && !t.inj.leg) { t.vel.y = 7.2; t.grounded = false; t.stam -= 10; t.stamUse = 0.8; }
    if (t.swim) { t.vel.y = (-1.25 - t.pos.y) * 4; t.grounded = false; if (!t.wasSwim) this.audio.play('splash', t.pos); }
    else t.vel.y -= 22 * dt;
    t.wasSwim = t.swim;
    t.pos.addScaledVector(t.vel, dt);
    W.collide(t.pos, 0.35);
    const gy = W.heightAt(t.pos.x, t.pos.z);
    if (!t.swim) {
      if (t.pos.y <= gy || (t.grounded && t.vel.y <= 0 && t.pos.y - gy < 0.35)) {
        if (!t.grounded && t.vel.y < -13) this.fallDamage(t, -t.vel.y);
        t.pos.y = gy; t.vel.y = 0; t.grounded = true;
      } else if (t.pos.y > gy + 0.35) t.grounded = false;
    }
    // facing
    if (c.faceYaw != null) t.yaw += angDiff(t.yaw, c.faceYaw) * Math.min(1, dt * 20);
    else if (moving) t.yaw += angDiff(t.yaw, Math.atan2(c.mx, c.mz)) * Math.min(1, dt * 10);
    t.pitch = c.aimPoint ? Math.atan2(c.aimPoint.y - (t.pos.y + 1.5), Math.hypot(c.aimPoint.x - t.pos.x, c.aimPoint.z - t.pos.z)) : 0;
    // stamina
    t.maxStam = 100 * (t.hunger < 20 ? 0.7 : 1) * (t.thirst < 20 ? 0.7 : 1);
    t.stamUse -= dt;
    if (t.stamUse <= 0 && !t.block && t.draw === 0) t.stam = Math.min(t.maxStam, t.stam + 20 * dt);
    t.stam = Math.max(0, Math.min(t.maxStam, t.stam));
    // combat
    t.cd -= dt;
    if (t.swim || t.channel || cd) { t.draw = 0; t.block = false; t.aiming = false; if (t.action && t.action.t < 1) this.advanceAction(t, dt); return; }
    this.combat(t, c, dt);
    // footsteps
    t.stepAcc += Math.hypot(t.vel.x, t.vel.z) * dt;
    if (t.stepAcc > (t.sprint ? 2.2 : 1.7) && t.grounded) { t.stepAcc = 0; this.audio.play('step', t.pos, t.crouch ? 0.3 : t === this.me ? 0.6 : 1); }
  }
  fallDamage(t, v) {
    const dmg = (v - 13) * 7;
    this.applyDamage(t, { amt: dmg, loc: 'leg', from: null, cause: 'fell to their death', fall: true });
    if (v > 16 && Math.random() < 0.5 + (v - 16) * 0.15) { t.inj.leg = true; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', 'You broke your leg. Use a splint (Q).', 3); }
  }
  survival(t, dt) {
    if (this.phase === 'countdown') return;
    const run = t.sprint ? 1.6 : 1, I = t.inj;
    t.hunger = Math.max(0, t.hunger - dt * 0.15 * run);
    t.thirst = Math.max(0, t.thirst - dt * 0.22 * run * (this.world.dayFactor > 0.5 ? 1.1 : 0.8));
    let dmg = 0, cause = '';
    if (t.hunger <= 0) { dmg += 0.45 * dt; cause = 'starved'; }
    if (t.thirst <= 0) { dmg += 0.7 * dt; cause = 'died of thirst'; }
    if (I.bleed > 0) { dmg += I.bleed * 0.5 * dt; cause = cause || 'bled out'; t.bleedT += dt; if (t.bleedT > 50) I.infect = Math.min(1, I.infect + dt / 120); if (Math.random() < dt * I.bleed * 2) this.particles.blood(tmpV.copy(t.pos).setY(t.pos.y + 0.8), 1); }
    if (I.infect > 0.05) { dmg += I.infect * 0.25 * dt; cause = cause || 'succumbed to infection'; }
    if (I.poison > 0) { dmg += 1.1 * dt; I.poison -= dt; cause = cause || 'was poisoned'; }
    if (I.conc > 0) I.conc -= dt;
    // fire zone
    const d = Math.hypot(t.pos.x, t.pos.z);
    t.burning = d > U.zone.value;
    if (t.burning) { dmg += (4 + (d - U.zone.value) * 0.06) * dt; cause = 'burned in the fire'; if (t === this.me) this.hud.flash('255,120,20', 0.35); if (Math.random() < dt * 4) this.particles.spark(tmpV.copy(t.pos).setY(t.pos.y + 1), 2); }
    // toxic fog
    t.inFog = !!(this.fog && Math.hypot(t.pos.x - this.fog.x, t.pos.z - this.fog.z) < this.fog.r);
    if (t.inFog) { dmg += 2.2 * dt; I.poison = Math.max(I.poison, 4); cause = 'choked in the toxic fog'; }
    if (t.hunger > 55 && t.thirst > 55 && I.bleed === 0 && I.poison <= 0 && I.infect <= 0.05 && !t.burning && !t.inFog) t.hp = Math.min(100, t.hp + 0.3 * dt);
    if (dmg > 0) {
      t.hp -= dmg;
      if (t.hp <= 0) { const recent = this.time - t.lastHitT < 12 ? t.lastHitBy : null; this.kill(t, recent, recent ? t.lastCause : cause); }
    }
  }

  // ---------------- combat ----------------
  combat(t, c, dt) {
    const w = t.wdef, wt = t.weapon.t;
    if (t.action) this.advanceAction(t, dt);
    t.block = !!(c.block && w.kind === 'melee' && !t.action && t.stam > 5);
    if (t.block) t.stamUse = 0.4;
    t.aiming = !!(c.aim || t.draw > 0 || (w.kind === 'thrown' && t.action));
    if (w.kind === 'melee') {
      if (c.attackPressed && !t.action && t.cd <= 0 && t.stam >= w.stam * 0.4) {
        const dur = w.cd * (t.inj.arm ? 1.25 : 1) * (t.stam < 20 ? 1.3 : 1);
        t.action = { anim: w.anim, t: 0, dur, hitAt: w.anim === 'heavy' ? 0.52 : 0.48, fired: false, kind: 'melee' };
        t.cd = dur; t.stam -= w.stam; t.stamUse = 1;
        this.audio.play(w.anim === 'heavy' ? 'heavySwing' : 'swing', t.pos, 0.8);
      }
      if (c.throwPressed && w.throwable && !t.action && t.cd <= 0 && t.stam > 8) {
        t.action = { anim: 'throw', t: 0, dur: 0.6, hitAt: 0.5, fired: false, kind: 'throwWeapon', wt, aimPoint: c.aimPoint };
        t.cd = 0.7; t.stam -= 10; t.stamUse = 1;
      }
    } else if (w.kind === 'bow') {
      const ammo = t.inv.ammo[w.ammo];
      if (c.attack && ammo > 0 && t.cd <= 0) {
        t.draw = Math.min(1, t.draw + dt / (w.draw * (t.inj.arm ? 1.4 : 1)));
        t.stamUse = 0.5; t.stam -= dt * 3;
      } else if (t.draw > 0) {
        if (t.draw > 0.3 && ammo > 0) { t.inv.ammo[w.ammo]--; this.fire(t, wt, t.draw, c.aimPoint); this.audio.play('bow', t.pos); }
        t.draw = 0; t.cd = w.cd;
      }
    } else if (w.kind === 'crossbow') {
      if (!t.loaded && !t.action && t.inv.ammo.arrow > 0 && t.cd <= 0) { t.action = { anim: 'reload', t: 0, dur: w.reload * (t.inj.arm ? 1.4 : 1), hitAt: 0.95, fired: false, kind: 'reload' }; }
      else if (c.attackPressed && t.loaded && t.cd <= 0 && !t.action) { t.loaded = false; this.fire(t, wt, 1, c.aimPoint); this.audio.play('bow', t.pos); t.cd = w.cd; }
    } else if (w.kind === 'blow') {
      if (c.attackPressed && t.inv.ammo.dart > 0 && t.cd <= 0) { t.inv.ammo.dart--; this.fire(t, wt, 1, c.aimPoint); this.audio.play('throw', t.pos, 0.4); t.cd = w.cd; }
    } else if (w.kind === 'thrown') {
      if (c.attackPressed && !t.action && t.cd <= 0 && t.stam > 6) {
        t.action = { anim: 'throw', t: 0, dur: 0.55, hitAt: 0.45, fired: false, kind: 'throwStack', wt, aimPoint: c.aimPoint };
        t.cd = w.cd; t.stam -= w.stam; t.stamUse = 1;
      }
    }
    if (t.action && t.action.aimPoint) t.action.aimPoint = c.aimPoint;
  }
  advanceAction(t, dt) {
    const a = t.action; a.t += dt / a.dur;
    if (!a.fired && a.t >= a.hitAt) {
      a.fired = true;
      if (a.kind === 'melee') this.meleeHit(t);
      else if (a.kind === 'reload') { if (t.inv.ammo.arrow > 0) { t.inv.ammo.arrow--; t.loaded = true; this.audio.play('click', t.pos); } }
      else if (a.kind === 'throwStack') {
        const w = t.weapon; if (w.t === a.wt && w.n > 0) { this.fire(t, a.wt, 1, a.aimPoint); this.audio.play('throw', t.pos); w.n--; if (w.n <= 0) this.removeWeapon(t, t.inv.sel); }
      } else if (a.kind === 'throwWeapon') {
        const idx = t.inv.w.findIndex(x => x.t === a.wt);
        if (idx > 0) { this.removeWeapon(t, idx); this.fire(t, a.wt, 1, a.aimPoint, true); this.audio.play('throw', t.pos); }
      }
    }
    if (a.t >= 1) t.action = null;
  }
  removeWeapon(t, idx) { t.inv.w.splice(idx, 1); if (t.inv.sel >= t.inv.w.length || t.inv.sel === idx) t.inv.sel = 0; t.draw = 0; }
  meleeHit(t) {
    const w = t.wdef, fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), cands = [];
    const consider = (o, rad, baseY) => {
      const dx = o.pos.x - t.pos.x, dz = o.pos.z - t.pos.z, dist = Math.hypot(dx, dz);
      if (dist > w.reach + rad || Math.abs(o.pos.y + baseY - t.pos.y) > 1.7) return;
      const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
      if (dist > 0.7 && dot < 0.45) return;
      cands.push({ o, dist, dx: dx / (dist || 1), dz: dz / (dist || 1) });
    };
    for (const o of this.tributes) if (o !== t && o.alive) consider(o, 0.35, 0);
    for (const m of this.mutts.values()) if (m.alive) consider(m, 0.55, 0);
    for (const r of this.rabbits) if (r.alive) consider(r, 0.3, 0);
    cands.sort((a, b) => a.dist - b.dist);
    const n = w.anim === 'heavy' ? 2 : 1;
    for (const h of cands.slice(0, n)) {
      const rr = Math.random() + t.pitch * 0.5;
      const loc = h.o.isRabbit ? 'torso' : rr > 0.86 ? 'head' : rr < 0.16 ? 'leg' : rr < 0.3 ? 'arm' : 'torso';
      let amt = w.dmg * (t.inj.arm ? 0.75 : 1) * (t.stam < 15 ? 0.75 : 1) * (0.9 + Math.random() * 0.2);
      // back-stab bonus
      if (h.o.yaw !== undefined && !h.o.isMutt) { const ofx = Math.sin(h.o.yaw), ofz = Math.cos(h.o.yaw); if (ofx * h.dx + ofz * h.dz > 0.4) amt *= 1.35; }
      this.dealDamage(h.o, { amt, from: t.id, loc, bleed: w.bleed, blunt: w.blunt || 0, cause: w.name, dir: { x: h.dx, z: h.dz }, melee: true }, t);
      this.audio.play(w.bleed > 0.2 ? 'slashHit' : 'hit', h.o.pos);
    }
  }
  fire(t, wt, power, aimPoint, thrownWeapon = false) {
    const w = WEAPONS[wt], fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    const start = new THREE.Vector3(t.pos.x + fx * 0.5, t.pos.y + (t.crouch ? 1.15 : 1.5), t.pos.z + fz * 0.5);
    const target = aimPoint || tmpV2.set(start.x + fx * 50, start.y, start.z + fz * 50);
    const dir = new THREE.Vector3().subVectors(target, start).normalize();
    const spread = (w.spread || 0.012) * (t.inj.arm ? 2.5 : 1) * (1 + (1 - power) * 2) + (t.inj.conc > 0 ? 0.02 : 0) + (t.sprint ? 0.03 : 0) + (thrownWeapon ? 0.01 : 0);
    dir.x += (Math.random() - 0.5) * spread * 2; dir.y += (Math.random() - 0.5) * spread * 2; dir.z += (Math.random() - 0.5) * spread * 2; dir.normalize();
    const speed = thrownWeapon ? w.throwSpd : w.speed * (0.45 + 0.55 * power);
    // gravity compensation: aim slightly up so long shots land where aimed
    const dist = start.distanceTo(target), tt = dist / speed; dir.y += 0.5 * 9.8 * tt * tt / Math.max(dist, 1) * 0.9; dir.normalize();
    const kind = thrownWeapon ? wt : w.ammo === 'arrow' ? 'arrow' : w.ammo === 'stone' ? 'stone' : w.ammo === 'dart' ? 'dart' : wt;
    const recover = thrownWeapon ? { k: 'w', t: wt, n: 1 } : kind === 'arrow' ? { k: 'a', t: 'arrow', n: 1 } : kind === 'tknife' ? { k: 'w', t: 'tknife', n: 1 } : null;
    const p = {
      owner: t.id, kind, pos: start, vel: dir.multiplyScalar(speed), sim: true,
      dmg: (thrownWeapon ? w.throwDmg : w.dmg) * (0.4 + 0.6 * power) * (t.inj.arm ? 0.85 : 1), bleed: w.bleed || 0, blunt: w.blunt || 0, poison: w.poison || 0,
      cause: w.name, recover,
    };
    this.addProjectile(p);
    const msg = { type: 'proj', o: t.id, k: kind, p: [r2(start.x), r2(start.y), r2(start.z)], v: [r2(p.vel.x), r2(p.vel.y), r2(p.vel.z)] };
    if (this.isHost) this.net?.broadcast(msg); else this.net?.toHost(msg);
  }
  addProjectile(p) {
    const meshKey = p.kind === 'arrow' ? 'arrowProj' : p.kind === 'stone' ? 'stoneProj' : p.kind === 'dart' ? 'dartProj' : p.kind;
    p.mesh = buildWeaponMesh(meshKey); p.spin = !['arrow', 'dart', 'stone', 'spear', 'trident'].includes(p.kind);
    p.mesh.position.copy(p.pos); this.group.add(p.mesh); p.life = 8; p.stuck = false;
    this.projs.push(p);
  }
  updateProjectiles(dt) {
    const W = this.world, prev = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), fwd = new THREE.Vector3(0, 0, 1);
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      if (p.stuck) { p.life -= dt; if (p.life <= 0) { this.group.remove(p.mesh); this.projs.splice(i, 1); } continue; }
      prev.copy(p.pos); p.vel.y -= 9.8 * dt; p.pos.addScaledVector(p.vel, dt); p.life -= dt;
      // entities
      const hit = this.segHitEntity(prev, p.pos, p.owner);
      if (hit) {
        if (p.sim) {
          const owner = this.tmap.get(p.owner);
          this.dealDamage(hit.o, { amt: p.dmg, from: p.owner, loc: hit.loc, bleed: p.bleed, blunt: p.blunt, poison: p.poison, cause: p.cause, dir: { x: p.vel.x, z: p.vel.z, n: true }, melee: false }, owner);
          if (p.recover && p.recover.k === 'w') this.requestDrop([{ it: p.recover, p: [hit.o.pos.x, hit.o.pos.z] }]);
        }
        this.audio.play('thunk', hit.o.pos, 0.8);
        this.group.remove(p.mesh); this.projs.splice(i, 1); continue;
      }
      // trees / rocks
      const th = W.segHit(prev, p.pos);
      let stuckAt = null;
      if (th >= 0) stuckAt = prev.clone().lerp(p.pos, th);
      else if (p.pos.y < W.heightAt(p.pos.x, p.pos.z)) stuckAt = p.pos.clone();
      if (stuckAt) {
        this.audio.play('thunk', stuckAt, 0.6);
        const inWater = W.waterDepth(stuckAt.x, stuckAt.z) > 0.3;
        if (p.sim && p.recover && !inWater && (p.recover.k === 'w' || Math.random() < 0.65)) {
          this.requestDrop([{ it: p.recover, p: [stuckAt.x, stuckAt.z] }]);
          this.group.remove(p.mesh); this.projs.splice(i, 1); continue;
        }
        p.pos.copy(stuckAt); p.mesh.position.copy(stuckAt); p.stuck = true; p.life = inWater ? 0.1 : 25; continue;
      }
      if (p.life <= 0 || Math.abs(p.pos.x) > 520 || Math.abs(p.pos.z) > 520) { this.group.remove(p.mesh); this.projs.splice(i, 1); continue; }
      p.mesh.position.copy(p.pos);
      const dir = tmpV.copy(p.vel).normalize();
      if (p.spin) { p.mesh.quaternion.setFromUnitVectors(up, dir); p.mesh.rotateX(U.time.value * 18); }
      else if (p.kind === 'spear' || p.kind === 'trident') p.mesh.quaternion.setFromUnitVectors(up, dir);
      else p.mesh.quaternion.setFromUnitVectors(fwd, dir);
    }
  }
  segHitEntity(a, b, ownerId) {
    const steps = Math.max(1, Math.ceil(a.distanceTo(b) / 0.3));
    let best = null;
    const check = (o, r, y0, y1) => {
      for (let s = 1; s <= steps; s++) {
        const k = s / steps, x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k;
        const dx = x - o.pos.x, dz = z - o.pos.z, hy = y - o.pos.y;
        if (dx * dx + dz * dz < r * r && hy > y0 && hy < y1) {
          if (!best || k < best.k) {
            const top = y1 - y0;
            const loc = o.isMutt || o.isRabbit ? 'torso' : hy > y0 + top * 0.83 ? 'head' : hy < y0 + top * 0.48 ? 'leg' : (Math.hypot(dx, dz) > 0.24 ? 'arm' : 'torso');
            best = { o, k, loc };
          }
          return;
        }
      }
    };
    for (const t of this.tributes) if (t.alive && t.id !== ownerId) check(t, 0.38, 0, t.crouch ? 1.3 : 1.85);
    for (const m of this.mutts.values()) if (m.alive) check(m, 0.55, 0.2, 1.3);
    for (const r of this.rabbits) if (r.alive) check(r, 0.3, 0, 0.4);
    return best;
  }

  // ---------------- damage routing ----------------
  dealDamage(o, d, attacker) {
    const mine = attacker === this.me;
    if (o.isRabbit) { o.hp -= d.amt; this.particles.blood(tmpV.copy(o.pos).setY(o.pos.y + 0.2), 4); if (o.hp <= 0) { o.alive = false; o.deadT = 0; } if (mine) this.hud.hitmark(!o.alive); return; }
    if (mine) this.hud.hitmark(false);
    this.particles.blood(tmpV.copy(o.pos).setY(o.pos.y + (o.isMutt ? 0.8 : d.loc === 'head' ? 1.65 : d.loc === 'leg' ? 0.5 : 1.15)), 6);
    if (o.isMutt) {
      if (this.isHost) this.damageMutt(o, d); else this.net?.toHost({ type: 'hit', target: o.id, d });
      return;
    }
    if (this.isSim(o)) this.applyDamage(o, d);
    else if (this.isHost) this.net?.send(o.owner, { type: 'dmg', d });
    else this.net?.toHost({ type: 'hit', target: o.id, d });
    if (!this.isSim(o)) o.model.hurt();
  }
  applyDamage(t, d) {
    if (!t.alive || this.phase === 'countdown') return;
    let amt = d.amt, blocked = false;
    if (d.dir && d.dir.n) { const l = Math.hypot(d.dir.x, d.dir.z) || 1; d.dir = { x: d.dir.x / l, z: d.dir.z / l }; }
    if (t.block && d.melee && d.dir) {
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      if (-(fx * d.dir.x + fz * d.dir.z) > 0.3) {
        blocked = true; amt *= 0.2; t.stam -= d.amt * 1.3; t.stamUse = 1;
        this.audio.play('clang', t.pos); this.particles.spark(tmpV.copy(t.pos).setY(t.pos.y + 1.3), 8);
        if (t.stam <= 0) { t.stam = 0; t.block = false; t.cd = 1.0; if (t === this.me) this.hud.announce('', 'Guard broken!', 1.5); }
      }
    }
    const mult = { head: 1.7, torso: 1, arm: 0.75, leg: 0.8 }[d.loc] || 1;
    const I = t.inj;
    if (!blocked && !d.fall) {
      if (Math.random() < (d.bleed || 0)) { I.bleed = Math.min(3, I.bleed + 1); }
      if (d.loc === 'leg' && Math.random() < (d.blunt || 0) * 0.9 + (d.melee ? 0.04 : 0.08)) { if (!I.leg) { I.leg = true; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', 'Your leg is broken! Use a splint (Q).', 3); } }
      if (d.loc === 'head' && Math.random() < (d.blunt || 0) * 1.4 + 0.08) I.conc = Math.max(I.conc, 25);
      if (d.loc === 'arm' && Math.random() < 0.2 + (d.blunt || 0)) I.arm = true;
      if (d.poison) I.poison += d.poison;
    }
    t.hp -= amt * mult;
    if (d.dir) { t.vel.x += d.dir.x * (blocked ? 1.5 : 3); t.vel.z += d.dir.z * (blocked ? 1.5 : 3); }
    if (t.channel && amt > 6) { t.channel = null; if (t === this.me) this.hud.announce('', 'Interrupted!', 1.2); }
    if (d.from) { t.lastHitBy = d.from; t.lastHitT = this.time; t.lastCause = d.cause || ''; }
    t.model.hurt();
    if (!blocked) this.audio.play('hurt', t.pos, 0.7);
    if (t === this.me) { this.hud.flash('200,0,0', Math.min(0.7, 0.2 + amt / 60)); this.shake = Math.min(1, this.shake + amt / 40); }
    if (t.bot && d.from && t.brain) { const a = this.tmap.get(d.from); if (a && a.alive) { t.brain.enemy = a; t.brain.mode = 'fight'; } }
    if (t.hp <= 0) this.kill(t, d.from, d.from ? (d.cause || '') : (d.cause || 'died'));
  }
  // death: run by whoever simulates the victim
  kill(t, killerId, cause) {
    if (!t.alive) return;
    t.alive = false; t.hp = 0; t.deadT = 0; t.channel = null; t.action = null; t.draw = 0;
    this.audio.play('death', t.pos);
    const loot = [];
    for (const w of t.inv.w) if (w.t !== 'fists') loot.push({ ...w, k: 'w' });
    for (const [k, v] of Object.entries(t.inv.ammo)) if (v > 0) loot.push({ k: 'a', t: k, n: v });
    for (const [k, v] of Object.entries(t.inv.c)) for (let i = 0; i < Math.min(v, 4); i++) loot.push({ k: 'c', t: k, n: 1 });
    if (t.inv.canteen >= 0) loot.push({ k: 'c', t: 'canteen', n: 1 });
    if (t.loaded) loot.push({ k: 'a', t: 'arrow', n: 1 });
    const drops = loot.map((it, i) => { const a = i * 2.4; return { it, p: [t.pos.x + Math.cos(a) * 0.9, t.pos.z + Math.sin(a) * 0.9] }; });
    if (this.isHost) { this.spawnItems(drops); this.onDeath(t.id, killerId, cause); }
    else this.net?.toHost({ type: 'dead', id: t.id, killer: killerId, cause, drops, pos: [t.pos.x, t.pos.y, t.pos.z] });
  }
  onDeath(id, killerId, cause) { // host
    const t = this.tmap.get(id); if (!t) return;
    t.alive = false; t.place = this.aliveCount() + 1;
    const k = killerId && this.tmap.get(killerId);
    if (k && k !== t) k.kills++;
    const msg = { type: 'kill', id, killer: k && k !== t ? k.id : null, cause, place: t.place };
    this.net?.broadcast(msg); this.handleKill(msg);
    const alive = this.tributes.filter(x => x.alive);
    if (alive.length <= 1 && !this.over) {
      const m = { type: 'end', winner: alive[0]?.id || null };
      setTimeout(() => { this.net?.broadcast(m); this.handleEnd(m); }, 2500);
    }
  }
  handleKill(m) {
    const t = this.tmap.get(m.id); if (!t) return;
    if (t.alive && !this.isSim(t)) { t.alive = false; t.deadT = 0; }
    t.alive = false; t.place = m.place;
    const k = m.killer && this.tmap.get(m.killer);
    if (k && !this.isHost) k.kills = Math.max(k.kills, (k.kills || 0));
    this.fallenToday.push(t.name);
    const nm = (x) => `<b>${esc(x.name)}</b>`;
    this.hud.feed(k ? `${nm(k)} killed ${nm(t)} <span class="muted">(${esc(m.cause)})</span>` : `${nm(t)} ${esc(m.cause || 'died')}`);
    setTimeout(() => this.audio.play('cannon'), 600);
    if (k === this.me) { this.hud.hitmark(true); this.hud.announce('', `You eliminated ${t.name}`, 2.5); }
    if (t === this.me) this.onMyDeath(k, m);
    if (this.spectating === t) setTimeout(() => this.nextSpectate(), 2500);
  }
  onMyDeath(k, m) {
    document.exitPointerLock();
    const el = (id) => document.getElementById(id);
    el('endTitle').textContent = 'You have fallen';
    el('endSub').textContent = k ? `Killed by ${k.name} (${m.cause})` : `You ${m.cause || 'died'}.`;
    el('endStats').innerHTML = `<div><b>#${m.place}</b>Placement</div><div><b>${this.me.kills}</b>Kills</div><div><b>${fmtTime(Math.max(0, this.time))}</b>Survived</div><div><b>${this.aliveCount()}</b>Still alive</div>`;
    el('spectateBtn').classList.remove('hidden');
    setTimeout(() => el('endScreen').classList.add('show'), 1800);
  }
  handleEnd(m) {
    if (this.over) return;
    this.over = true;
    const w = m.winner && this.tmap.get(m.winner);
    const el = (id) => document.getElementById(id);
    document.exitPointerLock();
    this.audio.play('gong');
    if (w === this.me) {
      el('endTitle').textContent = 'Victor of the Wildwood';
      el('endSub').textContent = 'You outlasted every other tribute.';
      this.audio.play('chime');
    } else {
      el('endTitle').textContent = w ? `${w.name} is the Victor` : 'No one survived';
      el('endSub').textContent = this.me.alive ? '' : el('endSub').textContent;
    }
    el('endStats').innerHTML = `<div><b>#${w === this.me ? 1 : this.me.place || 2}</b>Placement</div><div><b>${this.me.kills}</b>Kills</div><div><b>${fmtTime(Math.max(0, this.time))}</b>Match length</div><div><b>${w ? w.kills : 0}</b>Victor's kills</div>`;
    el('spectateBtn').classList.add('hidden');
    document.getElementById('spectateBar').classList.add('hidden');
    el('endScreen').classList.add('show');
  }
  startSpectate() { document.getElementById('endScreen').classList.remove('show'); this.nextSpectate(); this.app.renderer.domElement.requestPointerLock(); }
  nextSpectate() {
    const alive = this.tributes.filter(t => t.alive);
    if (!alive.length) return;
    const i = this.spectating ? (alive.indexOf(this.spectating) + 1) % alive.length : 0;
    this.spectating = alive[i];
    const bar = document.getElementById('spectateBar'); bar.classList.remove('hidden');
    document.getElementById('specName').textContent = this.spectating.name;
  }

  // ---------------- items, crates, interaction ----------------
  spawnInitialLoot() {
    const r = this.rand, out = [];
    const near = (rad0, rad1) => { const a = r() * Math.PI * 2, d = rad0 + r() * (rad1 - rad0); return [Math.cos(a) * d, Math.sin(a) * d]; };
    // inside/at the mouth of the horn: best gear
    for (let i = 0; i < 9; i++) { const w = rollWeapon(r, 'high'); const p = [-7 + r() * 5, (r() - 0.5) * 5]; out.push({ it: w, p }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [p[0] + 0.6, p[1] + 0.4] }); }
    for (let i = 0; i < 4; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, true) }, p: [-6 + r() * 4, (r() - 0.5) * 6] });
    // mid ring
    for (let i = 0; i < 16; i++) { const w = rollWeapon(r, 'mid'); const p = near(9, 20); out.push({ it: w, p }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [p[0] + 0.5, p[1] - 0.5] }); }
    for (let i = 0; i < 10; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, false) }, p: near(10, 22) });
    for (let i = 0; i < 12; i++) out.push({ it: rollSupply(r), p: near(6, 22) });
    // near plates: small stuff to tempt
    for (let i = 0; i < 10; i++) out.push({ it: r() < 0.5 ? rollSupply(r) : rollWeapon(r, 'low'), p: near(22, 32) });
    this.spawnItems(out);
  }
  spawnItems(list) { // host
    const add = [];
    for (const { it, p } of list) {
      const id = 'i' + (this.itemSeq++);
      this.addItem(id, it, p[0], p[1]);
      add.push({ id, it, p: [r2(p[0]), r2(p[1])] });
    }
    if (add.length) this.net?.broadcast({ type: 'itemAdd', list: add });
  }
  requestDrop(list) { if (this.isHost) this.spawnItems(list); else this.net?.toHost({ type: 'drop', list }); }
  addItem(id, it, x, z) {
    if (this.items.has(id)) return;
    const W = this.world, mesh = buildItemMesh(it), y = Math.max(W.heightAt(x, z), W.waterDepth(x, z) > 0.3 ? -0.2 : -99);
    const ring = new THREE.Mesh(RING_GEO, RING_MAT); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; mesh.add(ring);
    mesh.position.set(x, y + 0.02, z); mesh.rotation.y = Math.random() * 6.28;
    this.group.add(mesh);
    this.items.set(id, { id, it, pos: mesh.position, mesh, ring });
  }
  removeItem(id) { const i = this.items.get(id); if (!i) return; this.group.remove(i.mesh); this.items.delete(id); }
  hostPickup(t, id) {
    const i = this.items.get(id); if (!i || !t.alive) return;
    this.removeItem(id); this.net?.broadcast({ type: 'itemDel', id });
    if (this.isSim(t)) this.grant(t, i.it); else this.net?.send(t.owner, { type: 'grant', it: i.it });
  }
  grant(t, it) {
    const me = t === this.me;
    if (it.k === 'w') {
      if (it.t === 'tknife') { const ex = t.inv.w.find(x => x.t === 'tknife'); if (ex) { ex.n += it.n; this.picked(t, it); return; } }
      if (t.inv.w.length >= 5) { // full: swap with current
        const idx = t.inv.sel > 0 ? t.inv.sel : 1;
        this.dropWeapon(t, idx);
      }
      t.inv.w.push({ t: it.t, n: it.n || 1 });
      if (t.inv.sel === 0 || t.bot) t.inv.sel = t.inv.w.length - 1;
      if (it.t === 'crossbow') t.loaded = false;
      if (t.bot) this.botBestWeapon(t, 5);
    } else if (it.k === 'a') t.inv.ammo[it.t] = (t.inv.ammo[it.t] || 0) + it.n;
    else if (it.k === 'p') { for (const x of it.items || []) this.grant(t, x); if (me) this.hud.announce('', 'Supply pack: ' + (it.items || []).map(itemLabel).join(', '), 3); this.audio.play('pickup', t.pos); return; }
    else if (it.t === 'canteen') t.inv.canteen = 3;
    else if (it.t === 'iodine') t.inv.c.iodine += 5;
    else t.inv.c[it.t] = (t.inv.c[it.t] || 0) + (it.n || 1);
    this.picked(t, it);
  }
  picked(t, it) { if (t === this.me) { this.audio.play('pickup'); this.hud.announce('', 'Picked up ' + itemLabel(it), 1.6); } }
  dropWeapon(t, idx) {
    const w = t.inv.w[idx]; if (!w || w.t === 'fists') return;
    this.removeWeapon(t, idx);
    const a = t.yaw; this.requestDrop([{ it: { k: 'w', t: w.t, n: w.n }, p: [t.pos.x + Math.sin(a) * 1.0, t.pos.z + Math.cos(a) * 1.0] }]);
  }
  openCrate(t, id) { // host
    const c = this.crates[id]; if (!c || c.opened) return;
    this.crateOpened(id); this.net?.broadcast({ type: 'crate', id });
    const r = this.rand, n = 1 + Math.floor(r() * 3), out = [];
    for (let i = 0; i < n; i++) {
      const a = r() * 6.28, p = [c.x + Math.cos(a) * 1.3, c.z + Math.sin(a) * 1.3];
      if (r() < 0.38) { const w = rollWeapon(r, r() < 0.25 ? 'mid' : 'low'); out.push({ it: w, p }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [p[0] + 0.4, p[1]] }); }
      else out.push({ it: rollSupply(r), p });
    }
    this.spawnItems(out);
  }
  crateOpened(id) {
    const c = this.crates[id]; if (!c || c.opened) return;
    c.opened = true; c.lid.position.set(0.5, 0.45, 0.55); c.lid.rotation.set(0.3, 0.4, 1.2);
    this.audio.play('crate', c.g.position);
  }
  findInteraction() {
    const t = this.me, p = t.pos; let best = null, bd = 2.4;
    this.interactPrompt = null; this.interactAction = null;
    for (const i of this.items.values()) { const d = Math.hypot(i.pos.x - p.x, i.pos.z - p.z); if (d < bd && Math.abs(i.pos.y - p.y) < 2) { bd = d; best = i; } }
    if (best) {
      const id = best.id;
      this.interactPrompt = 'Pick up ' + itemLabel(best.it);
      this.interactAction = () => { if (this.isHost) this.hostPickup(t, id); else this.net.toHost({ type: 'pick', id }); };
      return;
    }
    for (const c of this.crates) if (!c.opened && Math.hypot(c.x - p.x, c.z - p.z) < 2.3) {
      this.interactPrompt = 'Open supply crate';
      this.interactAction = () => { if (this.isHost) this.openCrate(t, c.id); else this.net.toHost({ type: 'open', id: c.id }); };
      return;
    }
    for (const r of this.rabbits) if (!r.alive && !r.taken && r.pos.distanceTo(p) < 2) {
      this.interactPrompt = 'Take rabbit meat';
      this.interactAction = () => { r.taken = true; r.obj.visible = false; t.inv.c.meat++; this.picked(t, { k: 'c', t: 'meat' }); };
      return;
    }
    for (const b of this.world.berryBushes) if (b.has && Math.hypot(b.x - p.x, b.z - p.z) < 2) {
      const label = b.type === 'red' ? 'red berries' : b.type === 'blue' ? 'blue berries' : 'dark purple berries';
      this.interactPrompt = `Eat ${label}`;
      this.interactAction = () => this.eatBerries(t, b);
      return;
    }
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    if (this.world.waterDepth(p.x, p.z) > 0.15 || this.world.waterDepth(p.x + fx * 1.6, p.z + fz * 1.6) > 0.25) {
      this.interactPrompt = t.inv.canteen >= 0 && t.inv.canteen < 3 ? 'Drink & fill canteen' : 'Drink water';
      this.interactAction = () => this.useItem(t, 'water');
      return;
    }
    if (t.inv.w.some(w => w.t === 'sling')) {
      let rock = null; this.world.near(p.x, p.z, (c) => { if (c.kind === 'r' && Math.hypot(c.x - p.x, c.z - p.z) < c.r + 1.4) rock = c; });
      if (rock) { this.interactPrompt = 'Gather stones'; this.interactAction = () => { if (t.channel) return; t.channel = { key: 'stones', t: 0, dur: 1.5, label: 'Gathering stones' }; }; }
    }
  }
  eatBerries(t, b) {
    if (t.channel || !b.has) return;
    this.world.setBerries(b, false); b.regrow = 150;
    t.channel = { key: 'berries', t: 0, dur: 1.4, label: 'Eating berries', berry: b.type };
  }
  useItem(t, key) {
    if (!t.alive || t.channel || (t.action && t.action.kind !== 'reload')) return;
    const c = t.inv.c, I = t.inv;
    let k = key;
    if (key === 'quickheal') k = I.c.bandage > 0 && t.inj.bleed > 0 ? 'bandage' : I.c.splint > 0 && t.inj.leg ? 'splint' : I.c.medkit > 0 && (t.hp < 75 || t.inj.poison > 0 || t.inj.infect > 0.1 || t.inj.bleed > 0) ? 'medkit' : I.c.bandage > 0 && t.hp < 95 ? 'bandage' : null;
    if (key === 'food') k = ['bread', 'jerky', 'apple', 'meat'].find(f => c[f] > 0) || null;
    if (!k) { if (t === this.me) this.hud.announce('', key === 'food' ? 'You have no food.' : 'Nothing useful to treat with.', 1.5); return; }
    if (k === 'canteen') { if (I.canteen <= 0) { if (t === this.me) this.hud.announce('', I.canteen < 0 ? 'You have no canteen.' : 'Your canteen is empty.', 1.5); return; } }
    else if (k === 'water') { }
    else if (!(c[k] > 0)) return;
    if (k === 'splint' && !t.inj.leg) { if (t === this.me) this.hud.announce('', 'Your legs are fine.', 1.2); return; }
    const def = CONSUMABLES[k] || { time: 1, name: 'Water' };
    const labels = { bandage: 'Bandaging wounds', splint: 'Setting splint', medkit: 'Treating injuries', canteen: 'Drinking', water: 'Drinking' };
    t.channel = { key: k, t: 0, dur: k === 'water' ? 1.2 : def.time, label: labels[k] || `Eating ${def.name.toLowerCase()}` };
    this.audio.play(k === 'bandage' || k === 'splint' || k === 'medkit' ? 'bandage' : k === 'water' || k === 'canteen' ? 'drink' : 'eat', t.pos, 0.6);
  }
  finishChannel(t) {
    const ch = t.channel, c = t.inv.c, I = t.inj; t.channel = null;
    const msg = (s) => { if (t === this.me) this.hud.announce('', s, 2.2); };
    switch (ch.key) {
      case 'bandage': c.bandage--; I.bleed = 0; t.bleedT = 0; I.infect = Math.max(0, I.infect - 0.2); t.hp = Math.min(100, t.hp + 5); msg('Bleeding stopped.'); break;
      case 'splint': c.splint--; I.leg = false; msg('Leg splinted.'); break;
      case 'medkit': c.medkit--; t.hp = Math.min(100, t.hp + 45); I.poison = 0; I.infect = 0; I.bleed = 0; t.bleedT = 0; I.arm = false; msg('Injuries treated.'); break;
      case 'canteen': t.inv.canteen--; t.thirst = Math.min(100, t.thirst + 30); break;
      case 'water': {
        t.thirst = Math.min(100, t.thirst + 35);
        if (t.inv.canteen >= 0) t.inv.canteen = 3;
        if (c.iodine > 0) c.iodine--;
        else if (Math.random() < 0.06) { I.poison += 10; msg('The water made you sick…'); }
        break;
      }
      case 'stones': t.inv.ammo.stone += 4; this.picked(t, { k: 'a', t: 'stone', n: 4 }); break;
      case 'berries':
        if (ch.berry === 'poison') { I.poison += 38; t.hunger = Math.min(100, t.hunger + 5); msg('Those berries were poisonous!'); }
        else { t.hunger = Math.min(100, t.hunger + 13); t.thirst = Math.min(100, t.thirst + 3); }
        break;
      default: {
        const d = CONSUMABLES[ch.key];
        if (d && c[ch.key] > 0) { c[ch.key]--; t.hunger = Math.min(100, t.hunger + (d.food || 0)); t.thirst = Math.min(100, t.thirst + (d.water || 0)); if (ch.key === 'meat' && Math.random() < 0.25) { I.poison += 12; msg('The raw meat made you sick.'); } }
      }
    }
  }
  updateItems(dt) {
    const s = 1 + Math.sin(U.time.value * 3) * 0.12;
    for (const i of this.items.values()) i.ring.scale.setScalar(s);
    for (const b of this.world.berryBushes) if (!b.has && b.regrow > 0) { b.regrow -= dt; if (b.regrow <= 0) this.world.setBerries(b, true); }
  }

  // ---------------- remote tributes ----------------
  remoteUpdate(t, dt) {
    const R = t.remote;
    if (!t.alive) { t.deadT += dt; }
    const k = 1 - Math.exp(-dt * 12);
    t.prevPos.copy(t.pos);
    t.pos.lerp(R.p, k); if (t.pos.distanceTo(R.p) > 8) t.pos.copy(R.p);
    t.yaw += angDiff(t.yaw, R.yaw) * k; t.pitch += (R.pitch - t.pitch) * k;
    t.vel.subVectors(t.pos, t.prevPos).divideScalar(Math.max(dt, 1e-3));
    t.crouch = !!(R.flags & 1); t.block = !!(R.flags & 2); t.swim = !!(R.flags & 4); t.grounded = !!(R.flags & 16); t.aiming = !!(R.flags & 32);
    t.draw = R.draw;
    if (R.anim) { R.at += dt / Math.max(0.1, R.dur); if (R.at > 1) R.anim = 0; }
    if (t.inv.w[0].t !== R.wt) t.inv.w = [{ t: R.wt, n: 1 }];
    t.inv.sel = 0;
    t.stepAcc += Math.hypot(t.vel.x, t.vel.z) * dt;
    if (t.stepAcc > 1.8 && t.grounded && t.alive) { t.stepAcc = 0; this.audio.play('step', t.pos, t.crouch ? 0.3 : 1); }
  }
  animate(t, dt) {
    const m = t.model, R = t.remote, sim = this.isSim(t);
    m.setWeapon(t.weapon.t);
    m.obj.position.copy(t.pos); m.obj.rotation.y = t.yaw;
    const sp = Math.hypot(t.vel.x, t.vel.z);
    const a = sim ? t.action : (R.anim ? { anim: R.anim, t: R.at } : null);
    m.update(dt, {
      speed: t.alive ? sp : 0, grounded: t.grounded, crouch: t.crouch, sprint: sp > 6.5, swim: t.swim,
      action: a ? a.anim : null, actionT: a ? a.t : 0, block: t.block, draw: t.draw, aiming: t.aiming, pitch: t.pitch,
      dead: !t.alive, deadT: t.deadT, limp: t.inj.leg, channel: sim ? !!t.channel : !!(R.flags & 64), hasAmmo: sim ? (t.inv.ammo[t.wdef.ammo] > 0) : !!(R.flags & 128),
    });
    // bow string pull visual
    const wm = m.weapon; if (wm && wm.userData.string) { const pos = wm.userData.string.geometry.attributes.position; pos.setZ(1, -wm.userData.D - t.draw * 0.42); pos.needsUpdate = true; }
    // cull far models' shadows
    const dc = t.pos.distanceTo(this.camera.position);
    m.mesh.castShadow = dc < 60; m.obj.visible = dc < 330;
  }
  separate() {
    const L = this.tributes;
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; if (!a.alive || !b.alive) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 0.49 && d2 > 1e-6 && Math.abs(a.pos.y - b.pos.y) < 1.5) {
        const d = Math.sqrt(d2), push = (0.7 - d) / 2 / d;
        if (this.isSim(a)) { a.pos.x -= dx * push; a.pos.z -= dz * push; }
        if (this.isSim(b)) { b.pos.x += dx * push; b.pos.z += dz * push; }
      }
    }
  }

  // ---------------- bots (host) ----------------
  botBestWeapon(t, dist) {
    const W = t.inv.w; let best = 0, bs = -1;
    W.forEach((w, i) => {
      const d = WEAPONS[w.t]; let s;
      if (d.kind === 'melee') s = d.dmg / d.cd * (dist < 6 ? 1.4 : 0.6);
      else { const ammo = d.ammo ? t.inv.ammo[d.ammo] : w.n; if (!ammo && !(d.kind === 'crossbow' && t.loaded)) return; s = (d.dmg / (d.draw || d.reload || d.cd)) * (dist > 7 ? 1.6 : 0.3); }
      if (s > bs) { bs = s; best = i; }
    });
    if (t.inv.sel !== best && !t.action) { t.inv.sel = best; t.draw = 0; }
  }
  botControl(t, dt) {
    const B = t.brain, c = blankCtrl(), p = t.pos;
    if (this.phase === 'countdown') return c;
    B.think -= dt; B.react -= dt; B.blockT -= dt; B.useCd -= dt;
    if (B.think <= 0) { B.think = 0.25 + Math.random() * 0.2; this.botDecide(t); }
    let goal = B.goal, sprint = false;
    const e = B.enemy;
    if (B.mode === 'fight' && e && e.alive !== false) {
      const dx = e.pos.x - p.x, dz = e.pos.z - p.z, dist = Math.hypot(dx, dz);
      const w = t.wdef;
      c.faceYaw = Math.atan2(dx, dz);
      const ranged = w.kind !== 'melee';
      const tgtY = e.pos.y + (e.isMutt ? 0.7 : e.crouch ? 0.9 : 1.2);
      if (ranged) {
        // keep distance and shoot
        const speed = w.speed || 30, tt = dist / speed;
        const lead = tmpV.set(e.pos.x + (e.vel?.x || 0) * tt, tgtY, e.pos.z + (e.vel?.z || 0) * tt);
        c.aimPoint = lead.clone().add(B.aimErr);
        c.aim = true;
        if (dist < 9) goal = [p.x - dx, p.z - dz]; else if (dist > 38) goal = [e.pos.x, e.pos.z];
        else { B.strafeT -= dt; if (B.strafeT <= 0) { B.strafeT = 1 + Math.random() * 2; B.strafe = -B.strafe; } goal = [p.x - dz / dist * B.strafe * 5, p.z + dx / dist * B.strafe * 5]; }
        const facing = Math.abs(angDiff(t.yaw, c.faceYaw)) < 0.2;
        if (w.kind === 'bow') { c.attack = facing && B.react <= 0 && t.draw < B.drawTarget; if (t.draw >= B.drawTarget) { c.attack = false; B.react = this.diff.react * (0.5 + Math.random()); this.rerollAim(t, dist); } }
        else if (facing && B.react <= 0) { c.attackPressed = true; B.react = this.diff.react + 0.3; this.rerollAim(t, dist); }
      } else {
        const reach = w.reach * 0.85;
        if (dist > reach) { goal = [e.pos.x, e.pos.z]; sprint = dist > 7 && t.stam > 35; }
        else {
          goal = null; B.strafeT -= dt; if (B.strafeT <= 0) { B.strafeT = 0.6 + Math.random(); B.strafe = Math.random() < 0.5 ? 1 : -1; }
          c.mx = -dz / dist * B.strafe * 0.5; c.mz = dx / dist * B.strafe * 0.5;
          if (dist < 1.0) { c.mx -= dx / dist; c.mz -= dz / dist; }
        }
        // block incoming attacks
        if (!e.isMutt && dist < 3.6 && (e.action || (e.remote && e.remote.anim)) && B.blockT <= 0 && Math.random() < this.diff.block * dt * 12) B.blockT = 0.5;
        c.block = B.blockT > 0 && w.kind === 'melee';
        if (dist < w.reach * 0.98 && Math.abs(angDiff(t.yaw, c.faceYaw)) < 0.45 && t.cd <= 0 && B.react <= 0 && !c.block) { c.attackPressed = true; B.react = this.diff.react * (0.3 + Math.random() * 0.8); }
        if (w.throwable && dist > 7 && dist < 18 && Math.random() < dt * 0.25 && t.inv.w.length > 2) { c.throwPressed = true; c.aimPoint = tmpV.set(e.pos.x, tgtY, e.pos.z).clone(); }
        c.aimPoint = c.aimPoint || new THREE.Vector3(e.pos.x, tgtY, e.pos.z);
      }
    } else if (B.mode === 'flee' && e) {
      const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
      goal = [p.x + dx / d * 30, p.z + dz / d * 30]; sprint = t.stam > 15;
    }
    if (goal) {
      let dx = goal[0] - p.x, dz = goal[1] - p.z; const d = Math.hypot(dx, dz);
      if (d > 0.8) {
        dx /= d; dz /= d;
        // obstacle avoidance
        let blocked = false;
        this.world.near(p.x + dx * 2, p.z + dz * 2, (col) => { if (blocked) return; const ox = col.x - p.x, oz = col.z - p.z, along = ox * dx + oz * dz; if (along > 0 && along < 3) { const perp = Math.abs(ox * dz - oz * dx); if (perp < col.r + 0.5) blocked = true; } });
        if (blocked) { const a = 0.9 * B.side; const ndx = dx * Math.cos(a) - dz * Math.sin(a), ndz = dx * Math.sin(a) + dz * Math.cos(a); dx = ndx; dz = ndz; }
        // water avoidance
        if (B.goalKind !== 'water' && this.world.waterDepth(p.x + dx * 4, p.z + dz * 4) > 0.6 && !t.swim) { const a = 1.3 * B.side; const ndx = dx * Math.cos(a) - dz * Math.sin(a), ndz = dx * Math.sin(a) + dz * Math.cos(a); dx = ndx; dz = ndz; }
        c.mx = dx; c.mz = dz; c.sprint = sprint || (B.mode === 'zone' && t.stam > 30) || (B.goalKind === 'loot' && this.time < 40);
      } else if (B.mode !== 'fight') this.botArrive(t);
    }
    // stuck detection
    B.stuckT += dt;
    if (B.stuckT > 2) { if (B.lastPos.distanceTo(p) < 0.8 && (goal || B.mode === 'fight')) { B.unstickT = 0.8; B.side = -B.side; } B.lastPos.copy(p); B.stuckT = 0; }
    if (B.unstickT > 0) { B.unstickT -= dt; c.jump = Math.random() < 0.1; const a = 1.6 * B.side, mx = c.mx, mz = c.mz; c.mx = mx * Math.cos(a) - mz * Math.sin(a); c.mz = mx * Math.sin(a) + mz * Math.cos(a); }
    if (!c.aimPoint) c.aimPoint = null;
    t.crouch = false;
    return c;
  }
  rerollAim(t, dist) { const e = this.diff.acc * dist * (t.inj.arm ? 1.6 : 1); t.brain.aimErr.set((Math.random() - 0.5) * e, (Math.random() - 0.5) * e * 0.6, (Math.random() - 0.5) * e); t.brain.drawTarget = 0.75 + Math.random() * 0.25; }
  botDecide(t) {
    const B = t.brain, p = t.pos, D = this.diff, R = U.zone.value;
    // heal / eat when safe-ish
    const c = t.inv.c;
    const threat = this.botThreat(t);
    if (B.useCd <= 0 && !t.channel && (!threat || threat.dist > 18)) {
      if (t.inj.bleed > 0 && c.bandage > 0) { this.useItem(t, 'bandage'); B.useCd = 4; }
      else if (t.inj.leg && c.splint > 0) { this.useItem(t, 'splint'); B.useCd = 5; }
      else if ((t.hp < 55 || t.inj.poison > 8 || t.inj.infect > 0.3) && c.medkit > 0) { this.useItem(t, 'medkit'); B.useCd = 6; }
      else if (t.hunger < 50 && ['bread', 'jerky', 'apple', 'meat'].some(f => c[f] > 0)) { this.useItem(t, 'food'); B.useCd = 2; }
      else if (t.thirst < 50 && t.inv.canteen > 0) { this.useItem(t, 'canteen'); B.useCd = 2; }
    }
    // threats (during the bloodbath, unarmed tributes ignore others unless point-blank)
    const unarmed = t.inv.w.length < 2;
    if (threat && !(this.time < 45 && unarmed && threat.dist > 2.5 && !threat.o.isMutt)) {
      const e = threat.o;
      this.botBestWeapon(t, threat.dist);
      const armed = t.inv.w.length > 1;
      const fight = e.isMutt ? (armed || threat.dist < 4) : (armed && t.hp > 35 && B.aggr * D.aggr > 0.35 && !(t.inj.leg && threat.dist > 10)) || threat.dist < 3 || (B.enemy === e && B.mode === 'fight' && t.hp > 25);
      B.enemy = e; B.mode = fight ? 'fight' : 'flee';
      return;
    }
    B.enemy = null; if (B.mode === 'fight' || B.mode === 'flee') { B.mode = 'idle'; B.goal = null; }
    // fire zone
    const d0 = Math.hypot(p.x, p.z), tgtR = Math.min(R, this.zoneTarget());
    if (d0 > tgtR - 15 && R < 700) { const k = (tgtR * 0.55) / (d0 || 1); B.goal = [p.x * k, p.z * k]; B.mode = 'zone'; B.goalKind = 'zone'; return; }
    // poison fog
    if (this.fog && Math.hypot(p.x - this.fog.x, p.z - this.fog.z) < this.fog.r + 15) { const dx = p.x - this.fog.x, dz = p.z - this.fog.z, d = Math.hypot(dx, dz) || 1; B.goal = [this.fog.x + dx / d * (this.fog.r + 40), this.fog.z + dz / d * (this.fog.r + 40)]; B.goalKind = 'zone'; return; }
    // bloodbath
    if (this.time < 45) {
      if (B.rusher && t.inv.w.length < 3) { const it = this.nearestItem(p, 45, true); if (it) { B.goal = [it.pos.x, it.pos.z]; B.goalKind = 'loot'; B.target = it.id; return; } }
      if (!B.rusher || t.inv.w.length >= 3) { B.goal = B.home; B.goalKind = 'home'; return; }
    }
    // thirst
    if (t.thirst < 45 && t.inv.canteen <= 0) {
      let best = null, bd = 1e9; for (const s of this.world.shore) { const d = (s[0] - p.x) ** 2 + (s[1] - p.z) ** 2; if (d < bd && Math.hypot(s[0], s[1]) < R - 10) { bd = d; best = s; } }
      if (best) { B.goal = best; B.goalKind = 'water'; return; }
    }
    // hunger: berries
    if (t.hunger < 50) {
      let best = null, bd = 140 * 140; for (const b of this.world.berryBushes) { if (!b.has || b.type === 'poison') continue; const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2; if (d < bd && Math.hypot(b.x, b.z) < R - 10) { bd = d; best = b; } }
      if (best) { B.goal = [best.x, best.z]; B.goalKind = 'berry'; B.target = best; return; }
    }
    // loot
    const needs = t.inv.w.length < 3 || !t.inv.c.bandage || t.inv.canteen < 0;
    if (needs) {
      const it = this.nearestItem(p, 70, false); if (it) { B.goal = [it.pos.x, it.pos.z]; B.goalKind = 'loot'; B.target = it.id; return; }
      let bc = null, bd = 90 * 90; for (const cr of this.crates) { if (cr.opened) continue; const d = (cr.x - p.x) ** 2 + (cr.z - p.z) ** 2; if (d < bd && Math.hypot(cr.x, cr.z) < R - 10) { bd = d; bc = cr; } }
      if (bc) { B.goal = [bc.x, bc.z]; B.goalKind = 'crate'; B.target = bc.id; return; }
    }
    // wander / hunt
    if (!B.goal || B.goalKind !== 'wander' || Math.hypot(B.goal[0] - p.x, B.goal[1] - p.z) < 4) {
      const maxR = Math.min(R * 0.8, 420);
      // aggressive bots drift toward other tributes late game
      if (B.aggr > 0.8 && this.time > 300 && Math.random() < 0.5) { const o = this.tributes.find(x => x !== t && x.alive && x.pos.distanceTo(p) < 160); if (o) { B.goal = [o.pos.x, o.pos.z]; B.goalKind = 'wander'; return; } }
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * 6.28, d = 50 + Math.random() * 110, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        if (Math.hypot(x, z) > maxR || this.world.waterDepth(x, z) > 0.2) continue;
        B.goal = [x, z]; B.goalKind = 'wander'; break;
      }
      B.mode = 'idle';
    }
  }
  botThreat(t) {
    const D = this.diff, night = this.world.dayFactor < 0.3, p = t.pos;
    let best = null, bd = 1e9;
    const sight = (night ? 26 : 50) * D.sight;
    for (const o of this.tributes) {
      if (o === t || !o.alive) continue;
      const d = o.pos.distanceTo(p); let s = sight * (o.crouch ? 0.5 : 1);
      if (t.brain.enemy === o) s *= 1.6;
      if (this.time < 45 && !t.brain.rusher) s = 8;
      if (d < s && d < bd) { bd = d; best = o; }
    }
    for (const m of this.mutts.values()) { if (!m.alive) continue; const d = m.pos.distanceTo(p); if (d < 30 && d < bd + 6) { bd = d; best = m; } }
    return best ? { o: best, dist: bd } : null;
  }
  nearestItem(p, maxD, weaponsOnly) {
    let best = null, bd = maxD * maxD;
    for (const i of this.items.values()) {
      if (weaponsOnly && i.it.k !== 'w' && i.it.k !== 'p') continue;
      const d = (i.pos.x - p.x) ** 2 + (i.pos.z - p.z) ** 2; if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  botArrive(t) {
    const B = t.brain;
    if (B.goalKind === 'loot' && B.target) { const it = this.items.get(B.target); if (it && it.pos.distanceTo(t.pos) < 2.5) this.hostPickup(t, B.target); B.goal = null; }
    else if (B.goalKind === 'crate') { this.openCrate(t, B.target); B.goal = null; }
    else if (B.goalKind === 'water') { if (!t.channel) this.useItem(t, 'water'); if (t.thirst > 90) B.goal = null; }
    else if (B.goalKind === 'berry') { const b = B.target; if (b && b.has) this.eatBerries(t, b); B.goal = null; }
    else B.goal = null;
    // also grab anything close
    const it = this.nearestItem(t.pos, 2.2, false); if (it) this.hostPickup(t, it.id);
  }

  // ---------------- host events ----------------
  hostEvents(dt) {
    const T = this.time, once = (k) => { if (this.evDone[k]) return false; this.evDone[k] = true; return true; };
    ZONE.forEach((z, i) => {
      if (T > z.t - 25 && once('zw' + i)) this.announce(i === 0 ? 'The forest is burning' : 'The fire spreads', `A wall of fire is closing in. Move toward the Cornucopia — safe radius ${z.to}m.`);
    });
    MUTT_WAVES.forEach((w, i) => { if (T > w.t && once('mw' + i)) { this.spawnMutts(w.n); this.announce('Something stalks the woods', 'Mutts have been released into the arena.'); } });
    if (T > FOG_EVENT.t && once('fog')) {
      const R = this.zoneR(), a = Math.random() * 6.28, d = R * 0.45;
      this.fog = { x: Math.cos(a) * d, z: Math.sin(a) * d, r: FOG_EVENT.r, until: T + FOG_EVENT.dur, vx: -Math.cos(a) * 0.4, vz: -Math.sin(a) * 0.4 };
      this.announce('A toxic fog rolls in', 'Stay out of the green mist. It poisons all who breathe it.');
    }
    if (this.fog && T > this.fog.until) this.fog = null;
    if (T > FEAST.announce && once('feastA')) this.announce('A feast at the Cornucopia', 'In 30 seconds, supplies everyone needs will appear at the center.');
    if (T > FEAST.t && once('feast')) {
      const r = this.rand, out = [];
      for (let i = 0; i < 8; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, true) }, p: [-7 + r() * 6, (r() - 0.5) * 6] });
      for (let i = 0; i < 3; i++) { const w = rollWeapon(r, 'high'); out.push({ it: w, p: [-4 + r() * 4, (r() - 0.5) * 4] }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [-3, (r() - 0.5) * 4] }); }
      this.spawnItems(out); this.announce('The Feast has begun', 'Supplies wait at the Cornucopia.');
    }
    // sponsor gifts
    this.sponsorT -= dt;
    if (this.sponsorT <= 0) {
      this.sponsorT = 70 + Math.random() * 50;
      const alive = this.tributes.filter(t => t.alive);
      if (alive.length) {
        const t = alive.sort((a, b) => (b.kills * 2 + (100 - b.hp) / 25 + Math.random() * 3) - (a.kills * 2 + (100 - a.hp) / 25 + Math.random() * 3))[0];
        const r = this.rand, it = r() < 0.5 ? rollSupply(r, true) : r() < 0.5 ? { k: 'p', t: 'pack', n: 1, items: packContents(r, true) } : { k: 'a', t: 'arrow', n: 8 };
        const a = r() * 6.28, x = t.pos.x + Math.cos(a) * 6, z = t.pos.z + Math.sin(a) * 6;
        const msg = { type: 'para', x: r2(x), z: r2(z), to: t.id, it };
        this.net?.broadcast(msg); this.handlePara(msg);
      }
    }
  }
  announce(a, b) { const m = { type: 'ann', a, b }; this.net?.broadcast(m); this.hud.announce(a, b, 6); this.audio.play('chime'); }
  nightFall() {
    const names = this.fallenToday; this.fallenToday = [];
    this.hud.announce('Night falls', names.length ? `The fallen: ${names.join(', ')}` : 'No tribute fell today.', 7);
    this.audio.play('gong');
  }
  handlePara(m) {
    const g = buildParachute(), y = this.world.heightAt(m.x, m.z);
    g.position.set(m.x, y + 70, m.z); this.group.add(g);
    this.paras.push({ x: m.x, z: m.z, y, g, it: m.it, host: this.isHost });
    if (m.to === this.myId) { this.hud.announce('A sponsor sent you a gift', 'Look for the silver parachute nearby.', 4); this.audio.play('chime'); }
  }
  updateParas(dt) {
    for (let i = this.paras.length - 1; i >= 0; i--) {
      const p = this.paras[i]; p.g.position.y -= dt * 6; p.g.rotation.y += dt * 0.3;
      if (p.g.position.y <= p.y) { this.group.remove(p.g); this.paras.splice(i, 1); if (this.isHost) this.spawnItems([{ it: p.it, p: [p.x, p.z] }]); }
    }
  }
  // ---------------- toxic fog ----------------
  updateFog(dt) {
    if (this.fog && this.isHost) { this.fog.x += this.fog.vx * dt; this.fog.z += this.fog.vz * dt; }
    if (this.fog && !this.fogSprites.length) {
      const tex = fogTexture();
      for (let i = 0; i < 46; i++) {
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0x9be25a, transparent: true, opacity: 0.38, depthWrite: false }));
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * this.fog.r * 0.9; s.userData.o = [Math.cos(a) * d, Math.sin(a) * d, Math.random() * 6];
        s.scale.setScalar(26 + Math.random() * 22); this.group.add(s); this.fogSprites.push(s);
      }
    }
    if (!this.fog && this.fogSprites.length) { for (const s of this.fogSprites) this.group.remove(s); this.fogSprites = []; }
    if (this.fog) for (const s of this.fogSprites) { const o = s.userData.o, x = this.fog.x + o[0] + Math.sin(U.time.value * 0.2 + o[2]) * 3, z = this.fog.z + o[1]; s.position.set(x, this.world.heightAt(x, z) + 5 + Math.sin(U.time.value * 0.3 + o[2]) * 1.5, z); }
  }

  // ---------------- mutts ----------------
  spawnMutts(n) {
    const alive = this.tributes.filter(t => t.alive); if (!alive.length) return;
    const R = this.zoneR();
    for (let k = 0; k < n; k++) {
      const t = alive[Math.floor(Math.random() * alive.length)];
      const a = Math.random() * 6.28; let x = t.pos.x + Math.cos(a) * 55, z = t.pos.z + Math.sin(a) * 55;
      const d = Math.hypot(x, z); if (d > R - 5) { x *= (R - 10) / d; z *= (R - 10) / d; }
      if (this.world.waterDepth(x, z) > 0.3) { x = t.pos.x * 0.8; z = t.pos.z * 0.8; }
      this.addMutt('m' + (this.muttSeq++), x, z);
    }
  }
  addMutt(id, x, z) {
    const m = { id, isMutt: true, pos: new THREE.Vector3(x, this.world.heightAt(x, z), z), vel: new THREE.Vector3(), yaw: 0, hp: 65, alive: true, deadT: 0, atkCd: 0, attackT: 0, life: 110, target: null, retarget: 0, model: new Mutt(), name: 'a mutt' };
    this.group.add(m.model.obj); this.mutts.set(id, m); return m;
  }
  damageMutt(m, d) {
    if (!m.alive) return;
    m.hp -= d.amt * (d.loc === 'head' ? 1.5 : 1); m.model.flash = 1;
    if (d.dir) { const l = Math.hypot(d.dir.x, d.dir.z) || 1; m.vel.x += d.dir.x / l * 3; m.vel.z += d.dir.z / l * 3; }
    const a = d.from && this.tmap.get(d.from); if (a) m.target = a;
    if (m.hp <= 0) { m.alive = false; m.deadT = 0; this.audio.play('growl', m.pos, 0.6); }
  }
  updateMutts(dt) {
    const W = this.world;
    for (const [id, m] of this.mutts) {
      if (!m.alive) { m.deadT += dt; if (m.deadT > 20) { this.group.remove(m.model.obj); this.mutts.delete(id); continue; } }
      else if (this.isHost) {
        m.life -= dt; m.retarget -= dt; m.atkCd -= dt;
        if (m.life <= 0) { this.group.remove(m.model.obj); this.mutts.delete(id); continue; }
        if (m.retarget <= 0 || !m.target || !m.target.alive) {
          m.retarget = 1; let best = null, bd = 170;
          for (const t of this.tributes) { if (!t.alive) continue; const d = t.pos.distanceTo(m.pos); if (d < bd) { bd = d; best = t; } }
          m.target = best;
        }
        let tx = 0, tz = 0, sp = 0;
        if (m.target) {
          const dx = m.target.pos.x - m.pos.x, dz = m.target.pos.z - m.pos.z, d = Math.hypot(dx, dz);
          m.yaw += angDiff(m.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
          if (d > 1.5) { sp = m.target.swim ? 3 : 7.1; tx = dx / d; tz = dz / d; if (W.waterDepth(m.pos.x + tx * 2, m.pos.z + tz * 2) > 0.7) sp = 0; }
          if (d < 2.0 && m.atkCd <= 0 && Math.abs(m.target.pos.y - m.pos.y) < 1.5) {
            m.atkCd = 1.2; m.attackT = 0.001; this.audio.play('bite', m.pos);
            const tgt = m.target;
            setTimeout(() => { if (m.alive && tgt.alive && tgt.pos.distanceTo(m.pos) < 2.6) this.dealDamage(tgt, { amt: 11, from: null, loc: Math.random() < 0.5 ? 'leg' : 'arm', bleed: 0.45, cause: 'was mauled by mutts', dir: { x: tgt.pos.x - m.pos.x, z: tgt.pos.z - m.pos.z, n: true }, melee: true }, null); }, 220);
          }
          if (Math.random() < dt * 0.15) this.audio.play('growl', m.pos, 0.7);
        }
        m.vel.x += (tx * sp - m.vel.x) * Math.min(1, dt * 6); m.vel.z += (tz * sp - m.vel.z) * Math.min(1, dt * 6);
        m.pos.x += m.vel.x * dt; m.pos.z += m.vel.z * dt; m.pos.y = W.heightAt(m.pos.x, m.pos.z);
        W.collide(m.pos, 0.45);
        if (m.attackT > 0) { m.attackT += dt * 3; if (m.attackT > 1) m.attackT = 0; }
      } else {
        // client: interpolate
        if (m.net) { const k = 1 - Math.exp(-dt * 10); const px = m.pos.x, pz = m.pos.z; m.pos.lerp(m.net.p, k); m.yaw += angDiff(m.yaw, m.net.yaw) * k; m.vel.set((m.pos.x - px) / dt, 0, (m.pos.z - pz) / dt); }
        if (m.attackT > 0) { m.attackT += dt * 3; if (m.attackT > 1) m.attackT = 0; }
      }
      m.model.obj.position.copy(m.pos); m.model.obj.rotation.y = m.yaw;
      m.model.update(dt, { speed: m.alive ? Math.hypot(m.vel.x, m.vel.z) : 0, attackT: m.attackT, dead: !m.alive, deadT: m.deadT });
    }
  }

  // ---------------- rabbits (local) ----------------
  spawnRabbit(r) {
    for (let i = 0; i < 20; i++) {
      const x = (r() * 2 - 1) * 430, z = (r() * 2 - 1) * 430, h = this.world.heightAt(x, z);
      if (h < 1 || h > 35 || Math.hypot(x, z) < 60) continue;
      const rb = { id: 'r' + this.rabbits.length, isRabbit: true, pos: new THREE.Vector3(x, h, z), vel: new THREE.Vector3(), yaw: r() * 6.28, hp: 8, alive: true, taken: false, deadT: 0, t: 0, model: new Rabbit() };
      rb.obj = rb.model.obj; this.group.add(rb.obj); this.rabbits.push(rb); return;
    }
  }
  updateRabbits(dt) {
    const v = this.viewTarget().pos;
    for (const r of this.rabbits) {
      const d = r.pos.distanceTo(v);
      r.obj.visible = d < 120 && !r.taken;
      if (d > 150) continue;
      if (r.alive) {
        r.t -= dt;
        let flee = null;
        for (const t of this.tributes) if (t.alive && t.pos.distanceTo(r.pos) < (t.crouch ? 4 : 11)) { flee = t; break; }
        if (flee) { const dx = r.pos.x - flee.pos.x, dz = r.pos.z - flee.pos.z, l = Math.hypot(dx, dz) || 1; r.vel.set(dx / l * 6.5, 0, dz / l * 6.5); r.yaw = Math.atan2(dx, dz); }
        else if (r.t <= 0) { r.t = 1 + Math.random() * 3; if (Math.random() < 0.5) { r.yaw = Math.random() * 6.28; r.vel.set(Math.sin(r.yaw) * 2, 0, Math.cos(r.yaw) * 2); } else r.vel.set(0, 0, 0); }
        r.pos.x += r.vel.x * dt; r.pos.z += r.vel.z * dt;
        if (this.world.waterDepth(r.pos.x, r.pos.z) > 0.1) { r.pos.x -= r.vel.x * dt * 2; r.pos.z -= r.vel.z * dt * 2; r.vel.multiplyScalar(-1); }
        this.world.collide(r.pos, 0.2);
        r.pos.y = this.world.heightAt(r.pos.x, r.pos.z);
      }
      r.obj.position.copy(r.pos); r.obj.rotation.y = r.yaw;
      r.model.update(dt, Math.hypot(r.vel.x, r.vel.z), !r.alive);
    }
  }

  // ---------------- camera ----------------
  updateCamera(dt) {
    const v = this.viewTarget(), cam = this.camera, W = this.world;
    const aiming = v === this.me && v.alive && (this.mouse.r || v.draw > 0) && v.wdef.kind !== 'melee';
    const dTarget = aiming ? 2.0 : (v.alive ? 3.7 : 5);
    this.camDist += (dTarget - this.camDist) * Math.min(1, dt * 8);
    const fovT = aiming ? this.settings.fov - 18 * (v.wdef.kind === 'bow' ? (0.4 + v.draw * 0.6) : 1) : this.settings.fov;
    if (Math.abs(cam.fov - fovT) > 0.05) { cam.fov += (fovT - cam.fov) * Math.min(1, dt * 8); cam.updateProjectionMatrix(); }
    const yaw = this.camYaw, pitch = this.camPitch;
    const fx = Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = Math.cos(yaw) * Math.cos(pitch);
    const rx = -Math.cos(yaw), rz = Math.sin(yaw), sh = 0.55;
    const pivot = tmpV.set(v.pos.x + rx * sh, v.pos.y + (v.crouch ? 1.25 : v.swim ? 0.5 : 1.62), v.pos.z + rz * sh);
    if (!v.alive) pivot.y = v.pos.y + 0.8;
    let dist = this.camDist;
    for (let d = 0.5; d <= this.camDist; d += 0.25) {
      const x = pivot.x - fx * d, y = pivot.y - fy * d, z = pivot.z - fz * d;
      if (y < W.heightAt(x, z) + 0.35) { dist = Math.max(0.6, d - 0.25); break; }
    }
    // pull the camera in front of trees/rocks between it and the tribute
    const far = tmpV2.set(pivot.x - fx * (dist + 0.4), pivot.y - fy * (dist + 0.4), pivot.z - fz * (dist + 0.4));
    const hitT = W.segHit(pivot, far, 0.25);
    if (hitT >= 0) dist = Math.max(0.5, (dist + 0.4) * hitT - 0.35);
    cam.position.set(pivot.x - fx * dist, pivot.y - fy * dist, pivot.z - fz * dist);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2.5); const s = this.shake * 0.08; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
    cam.lookAt(pivot.x + fx * 10, pivot.y + fy * 10, pivot.z + fz * 10);
  }

  // ---------------- networking ----------------
  pack(t) {
    const a = t.action;
    let f = 0; if (t.crouch) f |= 1; if (t.block) f |= 2; if (t.swim) f |= 4; if (t.alive) f |= 8; if (t.grounded) f |= 16; if (t.aiming) f |= 32; if (t.channel) f |= 64;
    const wd = t.wdef; if (wd.ammo && t.inv.ammo[wd.ammo] > 0) f |= 128;
    return [t.id, r2(t.pos.x), r2(t.pos.y), r2(t.pos.z), r3(t.yaw), r3(t.pitch), f, a ? ANIMS.indexOf(a.anim) + 1 : 0, a ? r3(a.t) : 0, a ? r3(a.dur) : 0, t.weapon.t, Math.round(t.hp), t.kills, r3(t.draw)];
  }
  unpack(t, d) {
    const R = t.remote;
    R.p.set(d[1], d[2], d[3]); R.yaw = d[4]; R.pitch = d[5]; R.flags = d[6];
    const anim = d[7] ? ANIMS[d[7] - 1] : 0;
    if (anim && (anim !== R.anim || d[8] < R.at - 0.2)) { R.anim = anim; R.at = d[8]; R.dur = d[9]; } else if (!anim) R.anim = 0;
    R.wt = d[10]; t.hp = d[11]; t.kills = d[12]; R.draw = d[13];
    if (!(R.flags & 8) && t.alive && !this.isHost) { /* death arrives via kill message */ }
    R.last = d;
  }
  netTick(dt) {
    if (!this.net || !this.net.peer) return;
    this.netT -= dt; if (this.netT > 0) return; this.netT = 1 / 12;
    if (this.isHost) {
      const tr = this.tributes.map(t => this.isSim(t) ? this.pack(t) : (t.remote.last ? [...t.remote.last.slice(0, 12), t.kills, t.remote.last[13]] : this.pack(t)));
      const mu = []; for (const m of this.mutts.values()) mu.push([m.id, r2(m.pos.x), r2(m.pos.y), r2(m.pos.z), r3(m.yaw), m.alive ? 1 : 0, r3(m.attackT)]);
      this.net.broadcast({ type: 'snap', time: r3(this.time), tr, mu, fog: this.fog ? [r2(this.fog.x), r2(this.fog.z), this.fog.r] : 0 });
    } else this.net.toHost({ type: 'st', d: this.pack(this.me) });
  }
  bindNet() {
    const N = this.net;
    if (this.isHost) {
      N.on('st', (m, from) => { const t = this.tmap.get(m.d[0]); if (t && t.owner === from) { this.unpack(t, m.d); } });
      N.on('hit', (m) => { const o = this.findTarget(m.target); if (!o) return; if (o.isMutt) this.damageMutt(o, m.d); else if (this.isSim(o)) this.applyDamage(o, m.d); else N.send(o.owner, { type: 'dmg', d: m.d }); });
      N.on('proj', (m, from) => { N.broadcast(m, from); this.remoteProj(m); });
      N.on('pick', (m, from) => { const t = this.tributes.find(x => x.owner === from); if (t) this.hostPickup(t, m.id); });
      N.on('open', (m, from) => { const t = this.tributes.find(x => x.owner === from); if (t) this.openCrate(t, m.id); });
      N.on('drop', (m) => this.spawnItems(m.list.slice(0, 40)));
      N.on('dead', (m, from) => { const t = this.tmap.get(m.id); if (!t || t.owner !== from || !t.alive) return; t.pos.set(...m.pos); this.spawnItems(m.drops.slice(0, 40)); this.onDeath(m.id, m.killer, m.cause); });
      N.on('chat', (m) => { N.broadcast(m); this.hud.chat(m.name, m.text); });
      N.on('_leave', (m, from) => {
        const t = this.tributes.find(x => x.owner === from); if (!t) return;
        t.owner = 'host'; t.bot = true; t.brain = this.newBrain(t); t.pos.copy(t.remote.p);
        if (t.alive) this.announce('', `${t.name} lost connection — a bot takes over.`);
      });
    } else {
      N.on('snap', (m) => {
        if (Math.abs(m.time - this.time) > 0.5) this.time = m.time; else this.time += (m.time - this.time) * 0.1;
        for (const d of m.tr) { const t = this.tmap.get(d[0]); if (!t) continue; if (t === this.me) { t.kills = d[12]; continue; } this.unpack(t, d); }
        const seen = new Set();
        for (const d of m.mu) {
          seen.add(d[0]); let mm = this.mutts.get(d[0]);
          if (!mm) { mm = this.addMutt(d[0], d[1], d[3]); }
          mm.net = mm.net || { p: new THREE.Vector3(), yaw: 0 }; mm.net.p.set(d[1], d[2], d[3]); mm.net.yaw = d[4];
          if (!d[5] && mm.alive) { mm.alive = false; mm.deadT = 0; }
          if (d[6] > 0 && mm.attackT === 0) mm.attackT = 0.001;
        }
        for (const [id, mm] of this.mutts) if (!seen.has(id) && mm.alive) { this.group.remove(mm.model.obj); this.mutts.delete(id); }
        this.fog = m.fog ? { x: m.fog[0], z: m.fog[1], r: m.fog[2] } : null;
      });
      N.on('dmg', (m) => this.applyDamage(this.me, m.d));
      N.on('grant', (m) => this.grant(this.me, m.it));
      N.on('itemAdd', (m) => { for (const i of m.list) this.addItem(i.id, i.it, i.p[0], i.p[1]); });
      N.on('itemDel', (m) => this.removeItem(m.id));
      N.on('crate', (m) => this.crateOpened(m.id));
      N.on('proj', (m) => { if (m.o !== this.myId) this.remoteProj(m); });
      N.on('ann', (m) => { this.hud.announce(m.a, m.b, 6); this.audio.play('chime'); });
      N.on('kill', (m) => this.handleKill(m));
      N.on('end', (m) => this.handleEnd(m));
      N.on('para', (m) => this.handlePara(m));
      N.on('chat', (m) => this.hud.chat(m.name, m.text));
      N.on('_hostLeft', () => { if (!this.over) this.app.hostLeft(); });
    }
  }
  remoteProj(m) {
    this.addProjectile({ owner: m.o, kind: m.k, pos: new THREE.Vector3(...m.p), vel: new THREE.Vector3(...m.v), sim: false });
    const o = this.tmap.get(m.o); if (o) this.audio.play(m.k === 'arrow' ? 'bow' : 'throw', o.pos);
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown); window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove); this.app.renderer.domElement.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp); this.app.renderer.domElement.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('contextmenu', this.onCtx); document.removeEventListener('pointerlockchange', this.onLock);
    for (const t of this.tributes) this.scene.remove(t.model.obj);
    this.scene.remove(this.group);
    this.hud.destroy();
    U.zone.value = 9999;
    document.getElementById('spectateBar').classList.add('hidden');
    document.getElementById('clickToPlay').classList.add('hidden');
    document.getElementById('chatInput').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

function blankCtrl() { return { mx: 0, mz: 0, sprint: false, jump: false, crouch: false, attack: false, attackPressed: false, aim: false, block: false, throwPressed: false, faceYaw: null, aimPoint: null }; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtTime(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
const RING_GEO = new THREE.RingGeometry(0.42, 0.5, 32);
const RING_MAT = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
let FOG_TEX = null;
function fogTexture() {
  if (FOG_TEX) return FOG_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); FOG_TEX = new THREE.CanvasTexture(c); return FOG_TEX;
}

// Simple pooled particle system (blood, sparks)
class Particles {
  constructor(parent) {
    this.max = 400; this.list = [];
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), this.max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false; parent.add(this.mesh);
    this.m = new THREE.Matrix4(); this.c = new THREE.Color();
  }
  emit(p, n, color, speed, size, life, grav) {
    for (let i = 0; i < n && this.list.length < this.max; i++) {
      this.list.push({ p: p.clone(), v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed), life, max: life, size: size * (0.6 + Math.random() * 0.8), color, grav });
    }
  }
  blood(p, n) { this.emit(p, n, 0x7a0a0a, 3, 0.035, 0.7, 12); }
  spark(p, n) { this.emit(p, n, 0xffb040, 5, 0.025, 0.4, 6); }
  update(dt) {
    let k = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const q = this.list[i]; q.life -= dt; if (q.life <= 0) { this.list.splice(i, 1); continue; }
      q.v.y -= q.grav * dt; q.p.addScaledVector(q.v, dt);
      const s = q.size * (q.life / q.max);
      this.m.makeScale(s, s, s).setPosition(q.p); this.mesh.setMatrixAt(k, this.m); this.mesh.setColorAt(k, this.c.set(q.color)); k++;
    }
    this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
