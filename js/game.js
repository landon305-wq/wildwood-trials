import * as THREE from 'three';
import { Humanoid, Mutt, Rabbit, Bird, surfaceTex } from './character.js';
import { WEAPONS, CONSUMABLES, ARMOR, shieldHand, itemLabel, rollWeapon, buildWeaponMesh as _bwm, buildShieldMesh, ammoFor, rollSupply, packContents, buildWeaponMesh, buildItemMesh, buildParachute } from './weapons.js';
import { U } from './world.js';
import { deckPoint, shipWorld, hullHW } from './desert.js';
import { rng, clamp, lerp, angDiff } from './noise.js';
import { Hud } from './hud.js';
import { AmbientLife } from './life.js';
import { Underwater } from './underwater.js';
import { TouchControls, isTouch } from './touch.js';
import { Scares } from './scares.js';

const DIFF = {
  easy: { acc: 0.11, react: 0.8, aggr: 0.6, block: 0.08, sight: 0.75 },
  normal: { acc: 0.055, react: 0.45, aggr: 1.0, block: 0.28, sight: 1 },
  hard: { acc: 0.028, react: 0.22, aggr: 1.3, block: 0.5, sight: 1.2 },
};
const MUTT_WAVES = []; // mutts only hunt tributes outside the safe zone
const FOG_EVENT = { t: 560, r: 75, dur: 120 };
const FEAST = { announce: 500, t: 530 };
const DAY_LEN = 540, START_TOD = 0.3;
// How far from the nearest tribute you may roam before the woods send a herder after you
export const isoLimit = (time, alive) => Math.max(60, 230 - Math.max(0, time) * 0.13 - (24 - alive) * 2.5);
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
const ANIMS = ['slash', 'heavy', 'thrust', 'stab', 'punch', 'throw', 'reload', 'slashSide', 'slashUp', 'overhead', 'heavySide', 'thrustHigh', 'stabLow', 'hook', 'grab', 'lungeStab', 'stabDown', 'bash'];
const STAB_ANIMS = new Set(['thrust', 'thrustHigh', 'stab', 'stabLow', 'lungeStab', 'stabDown']);
const HEAVY_ANIMS = new Set(['heavy', 'heavySide', 'overhead']), WIDE_ANIMS = new Set(['slashSide', 'heavySide', 'hook']);
const BEASTS = ['wolf', 'herder', 'bird', 'wisp'];

class Tribute {
  constructor(game, d) {
    this.id = d.id; this.name = d.name; this.look = d.look; this.bot = !!d.bot; this.owner = d.owner || 'host';
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.yaw = 0; this.pitch = 0;
    this.hp = 100; this.hunger = 100; this.thirst = 100; this.stam = 100; this.maxStam = 100; this.energy = 100;
    this.inj = { bleed: 0, leg: false, arm: false, poison: 0, infect: 0, conc: 0 };
    this.inv = { w: [{ t: 'fists', n: 1 }], sel: 0, ammo: { arrow: 0, stone: 0, dart: 0 }, c: { bandage: 0, splint: 0, medkit: 0, bread: 0, jerky: 0, apple: 0, meat: 0, cooked: 0 }, canteen: -1 };
    this.armor = { body: null, head: null, shield: null };
    this.alive = true; this.kills = 0; this.action = null; this.cd = 0; this.draw = 0; this.block = false; this.crouch = false; this.sprint = false;
    this.grounded = true; this.swim = false; this.loaded = false; this.stamUse = 0; this.bleedT = 0; this.deadT = 0; this.channel = null;
    this.sleeping = false; this.climb = null; this.isoT = 0; this.isoWarned = false; this.herder = null; this.herderCd = 0; this.dN = 0;
    this.screamT = 0; this.breathT = 0; this.painT = 0; this.fireId = null;
    this.charge = 0; this.queueT = 0; this.rollT = 0; this.rollDir = { x: 0, z: 1 }; this.knockT = 0; this.getUpT = 0; this.flinchT = 0; this.blockStart = 0; this.throwAimT = 0; this.cawT = 0; this.shakeAcc = 0; this.outT = 0; this.zoneSpawnT = 0; this.breath = 100; this.dive = false; this.dunkT = 0;
    let h = 0; for (const c of d.id + d.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    this.strength = d.strength || 1; this.deathDir = h % 3; this.tracker = false; this.landT = 0; this.pickT = 0; this.printAcc = 0; this.prints = [];
    const fem = (h >> 3) % 2 === 0, vr = (h % 1000) / 1000;
    this.f0 = fem ? 188 + vr * 45 : 98 + vr * 38;
    this.lastHitBy = null; this.lastHitT = -99; this.lastCause = ''; this.stepAcc = 0; this.aiming = false; this.place = 0;
    this.model = new Humanoid(d.look); game.scene.add(this.model.obj);
    this.remote = { p: new THREE.Vector3(), yaw: 0, pitch: 0, flags: 8, anim: 0, at: 0, dur: 1, wt: 'fists', draw: 0, armor: 0, helmet: 0, last: null };
    this.prevPos = new THREE.Vector3();
  }
  get weapon() { return this.inv.w[this.inv.sel] || this.inv.w[0]; }
  get wdef() { return WEAPONS[this.weapon.t]; }
  get perched() { return !!(this.climb && this.climb.perched); }
}

export class Game {
  constructor(app, opts) {
    this.app = app; this.scene = app.scene; this.camera = app.camera; this.world = app.world; this.audio = app.audio; this.net = app.net; this.settings = app.settings;
    this.mode = opts.mode; this.isHost = opts.mode !== 'client'; this.myId = opts.myId; this.seed = opts.seed;
    this.diff = DIFF[opts.difficulty] || DIFF.normal;
    this.rand = rng(opts.seed);
    this.time = -10; this.phase = 'countdown';
    this.tributes = []; this.tmap = new Map(); this.items = new Map(); this.projs = []; this.mutts = new Map(); this.animals = [];
    this.paras = []; this.fog = null; this.fogSprites = []; this.itemSeq = 0; this.muttSeq = 0; this.fallenToday = []; this.lastNight = 0;
    this.fires = new Map(); this.fireSeq = 0;
    this.training = opts.mode === 'training'; this.dummies = []; this.tg = null; this.aloneT = 40; this.pingT = 3; this.trackPing = null;
    this.camYaw = 0; this.camPitch = -0.15; this.camDist = 3.6; this.shake = 0; this.keys = {}; this.mouse = { l: false, r: false }; this.pressed = {}; this.released = {};
    this.inventoryOpen = false; this.mapOpen = false; this.chatOpen = false; this.spectating = null; this.over = false; this.netT = 0; this.evDone = {};
    this.interactPrompt = null; this.interactAction = null; this.sponsorT = 150;
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.particles = new Particles(this.group);
    U.zone.value = 9999;
    opts.roster.forEach(d => { const t = new Tribute(this, d); this.tributes.push(t); this.tmap.set(t.id, t); if (t.bot) t.brain = this.newBrain(t); });
    this.me = this.tmap.get(this.myId);
    this.tributes.forEach((t, i) => {
      const p = this.world.plates[i % 24];
      t.pos.set(p.x, p.y, p.z); t.yaw = p.yaw; t.remote.p.copy(t.pos); t.remote.yaw = t.yaw; t.prevPos.copy(t.pos);
    });
    this.camYaw = this.me.yaw;
    // wildlife (simulated locally on each machine)
    const rr = this.training ? () => 0.5 : rng(opts.seed + 7);
    if (!this.training) for (let i = 0; i < 36; i++) this.spawnAnimal('rabbit', rr);
    if (!this.training) for (let i = 0; i < 24; i++) this.spawnAnimal('deer', rr);
    if (!this.training) for (let i = 0; i < 14; i++) this.spawnAnimal('boar', rr);
    if (!this.training) this.buildCache();
    if (this.training) this.setupTraining(); else if (this.isHost) this.spawnInitialLoot();
    this.buildZone(opts.seed);
    this.life = new AmbientLife(this.group, this.world);
    this.under = new Underwater(this.group, this.world); this.wasUnder = false;
    if (this.world.biome === 'dread' && !this.training) this.scares = new Scares(this);
    this.buildNests(opts.seed); this.swarms = []; this.sky = null; this.hitstop = 0; this.lock = null;
    { // pillar of golden light over the Cornucopia while the feast is on
      const pg = new THREE.CylinderGeometry(2.2, 3.2, 160, 32, 1, true); pg.translate(0, 80, 0);
      this.feastPillar = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: 0xffd36a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }));
      this.feastPillar.position.set(-4, this.world.heightAt(-4, 0), 0); this.feastPillar.visible = false; this.group.add(this.feastPillar);
    }
    this.hud = new Hud(this);
    this.bindInput();
    if (isTouch()) this.touch = new TouchControls(this);
    if (this.net && this.net.peer) this.bindNet();
    this.audio.biome = this.world.biome; this.audio.setMode('game');
    this.hud.announce('Take your positions', 'The Trials begin when the countdown ends. Stay on your plate.', 6);
  }

  // ---------------- helpers ----------------
  isSim(t) { return this.isHost ? t.owner === 'host' : t.id === this.myId; }
  aliveCount() { let n = 0; for (const t of this.tributes) if (t.alive) n++; return n; }
  tod() { return START_TOD + Math.max(0, this.time) / DAY_LEN; }
  isoLimit() { return 1e9; } // isolation herders retired: the safe zone does this job now
  nearestTribute(t) { let best = null, bd = 1e9; for (const o of this.tributes) { if (o === t || !o.alive) continue; const d = o.pos.distanceTo(t.pos); if (d < bd) { bd = d; best = o; } } return { o: best, d: bd }; }
  viewTarget() { return this.spectating || this.me; }
  newBrain(t) {
    const r = this.rand, a = r() * Math.PI * 2;
    this.lonerN = this.lonerN || 0; const loner = this.lonerN < 2 && r() < 0.2; if (loner) this.lonerN++;
    const d = loner ? 150 + r() * 120 : 50 + r() * 55;
    return { think: r() * 0.3, mode: 'idle', goal: null, goalKind: null, enemy: null, loner, aggr: loner ? 0.3 + r() * 0.4 : 0.6 + r() * 0.8, rusher: !loner && r() < 0.55, home: [Math.cos(a) * d, Math.sin(a) * d],
      strafe: 1, strafeT: 0, react: 0, drawTarget: 0.9, aimErr: new THREE.Vector3(), lastPos: new THREE.Vector3(), stuckT: 0, unstickT: 0, side: r() < 0.5 ? 1 : -1, blockT: 0, useCd: 0, wantSleep: false };
  }
  findTarget(id) { return this.tmap.get(id) || this.mutts.get(id); }

  // ---------------- input ----------------
  bindInput() {
    const cv = this.app.renderer.domElement;
    this.onKeyDown = (e) => {
      if (this.chatOpen) { if (e.code === 'Enter') this.sendChat(); if (e.code === 'Escape') this.closeChat(); return; }
      // the backpack and the big map can always be closed with Esc, Tab or I / M
      if (this.inventoryOpen && ['Escape', 'Tab', 'KeyI'].includes(e.code)) { e.preventDefault(); this.toggleInventory(); return; }
      if (this.mapOpen && ['Escape', 'KeyM'].includes(e.code)) { this.mapOpen = false; this.hud.toggleBig(false); return; }
      if (this.app.paused) return;
      if (e.code === 'KeyI') { this.toggleInventory(); return; }
      if (e.code === 'Tab') { e.preventDefault(); this.toggleInventory(); return; }
      if (e.code === 'KeyM') { this.mapOpen = !this.mapOpen; this.hud.toggleBig(this.mapOpen); return; }
      if (e.code === 'Enter' && this.net?.peer) { this.openChat(); e.preventDefault(); return; }
      if (!this.keys[e.code]) this.pressed[e.code] = true;
      this.keys[e.code] = true;
      if (e.code.startsWith('Digit')) { const n = +e.code.slice(5) - 1; if (n >= 0 && n < this.me.inv.w.length && !this.me.action) { this.me.inv.sel = n; this.me.draw = 0; } }
      if (['Space', 'Tab', 'AltLeft', 'AltRight'].includes(e.code)) e.preventDefault();
    };
    this.onKeyUp = (e) => { this.keys[e.code] = false; this.released[e.code] = true; };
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
      if (e.button === 2) { this.mouse.r = true; this.rDownAt = performance.now(); }
      if (e.button === 1) { this.pressed.Lock = true; e.preventDefault(); }
      if (e.button === 3 || e.button === 4) { this.pressed.Dodge = true; e.preventDefault(); }
    };
    this.onMouseUp = (e) => { if (e.button === 0) { this.mouse.l = false; this.released.M0 = true; } if (e.button === 2) { this.mouse.r = false; if (performance.now() - (this.rDownAt || 0) < 220) this.pressed.Lock = true; } };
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
    if (!t.alive || this.inventoryOpen || this.chatOpen || this.app.paused) { this.pressed = {}; this.released = {}; c.aimPoint = this.aimPoint(); return c; }
    if (this.pressed.KeyZ) this.toggleSleep(t);
    if (t.sleeping) { this.pressed = {}; this.released = {}; return c; }
    let f = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0), s = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const tm = this.touch?.move; if (tm && tm.on && Math.hypot(tm.x, tm.y) > 0.2) { f = -tm.y; s = tm.x; } // on-screen joystick
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw), rx = -fz, rz = fx;
    let mx = fx * f + rx * s, mz = fz * f + rz * s; const l = Math.hypot(mx, mz); if (l > 0) { mx /= l; mz /= l; }
    c.mx = mx; c.mz = mz; c.f = f;
    c.sprint = !!(k.ShiftLeft || k.ShiftRight || this.touch?.sprint) && f > 0;
    c.jump = !!this.pressed.Space;
    if (this.pressed.KeyC) this.crouchToggle = !this.crouchToggle;
    if (c.sprint || c.jump) this.crouchToggle = false;
    c.crouch = this.crouchToggle;
    c.attack = this.mouse.l; c.attackPressed = !!this.pressed.M0; c.attackReleased = !!this.released.M0;
    c.dodge = !!(this.pressed.AltLeft || this.pressed.Dodge); c.grab = !!this.pressed.KeyV;
    const w = t.wdef;
    c.block = this.mouse.r && w.kind === 'melee';
    c.aim = this.mouse.r && w.kind !== 'melee';
    // stab: hold your guard (right mouse) and click — swords, spears and knives
    c.stab = c.block && !!this.pressed.M0 && !!w.stab; if (c.stab) this.stabHeld = true;
    c.bash = c.block && !!this.pressed.M0 && !w.stab && this.shieldUp(t, true); if (c.bash) this.stabHeld = true;
    if (this.stabHeld) { c.attack = false; if (this.released.M0 || !this.mouse.l) { c.attackReleased = false; this.stabHeld = false; } }
    c.throwAim = !!(k.KeyR || this.pressed.KeyR);
    if (c.attack || c.aim || c.block || c.throwAim || c.grab || t.action || t.draw > 0 || t.perched) c.faceYaw = this.camYaw;
    c.aimPoint = this.aimPoint();
    if (this.pressed.Lock) this.toggleLock(); // right-click tap (or middle mouse)
    if (this.lock && (!this.lock.alive || this.lock.pos.distanceTo(t.pos) > 35)) this.lock = null;
    if (this.lock) { c.aimPoint = this.lock.pos.clone().setY(this.lock.pos.y + (this.lock.isMutt ? 0.7 : 1.2)); if (c.attack || c.block || c.grab || t.action || t.draw > 0 || c.throwAim) c.faceYaw = Math.atan2(this.lock.pos.x - t.pos.x, this.lock.pos.z - t.pos.z); }
    if (this.pressed.KeyT) this.tryClimb(t);
    if (this.pressed.KeyE && this.interactAction) this.interactAction();
    if (this.pressed.KeyQ) this.useItem(t, 'quickheal');
    if (this.pressed.KeyF) this.useItem(t, 'food');
    if (this.pressed.KeyG) this.useItem(t, 'canteen');
    if (this.pressed.KeyB) this.useItem(t, 'campfire');
    if (this.pressed.KeyX && t.inv.sel > 0) this.dropWeapon(t, t.inv.sel);
    if (this.pressed.KeyH) t.emote = !t.emote; // emote: twerk
    this.pressed = {}; this.released = {};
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
    for (const m of this.mutts.values()) if (m.alive && m.kind !== 'wisp') test(m.pos, m.kind === 'bird' ? 0 : 0.7, 0.7);
    for (const a of this.animals) if (a.alive && a.vis) test(a.pos, a.kind === 'rabbit' ? 0.2 : 0.8, a.kind === 'rabbit' ? 0.35 : 0.7);
    for (let d = 3; d < best; d += 1.5) { const y = o.y + dir.y * d; if (y < this.world.heightAt(o.x + dir.x * d, o.z + dir.z * d)) { best = d; break; } }
    return new THREE.Vector3().copy(o).addScaledVector(dir, best);
  }

  // ---------------- main update ----------------
  update(dt) {
    dt = Math.min(dt, 0.05); this.audio.now = this.time;
    this.touch?.update(); this.scares?.update(dt);
    if (this.hitstop > 0) { this.hitstop -= dt; dt *= 0.08; }
    this.updateSky(dt);
    if (this.cutscene) { this.updateCutscene(dt); return; }
    this.time += dt;
    const wasCountdown = this.phase === 'countdown';
    this.phase = this.time < 0 ? 'countdown' : (this.over ? 'over' : 'play');
    if (wasCountdown) { const s = Math.ceil(-this.time); if (s !== this.lastBeep && s <= 10 && s > 0) { this.lastBeep = s; this.audio.play('thud'); this.shake = Math.max(this.shake, 0.25); } }
    if (wasCountdown && this.phase === 'play') { this.audio.cannon(); this.shake = Math.max(this.shake, 0.7); this.hud.announce('The Trials have begun', 'Only one walks out of the Wildwood.', 5); }
    U.time.value += dt;
    this.updateZone(dt);
    if (this.cannonQ > 0 && this.time > 60 && this.time >= (this.nextCannon || 0)) { this.cannonQ--; this.nextCannon = this.time + 1.8; this.audio.play('cannon'); this.shake = Math.max(this.shake, 0.5); }
    { const f = this.time - FEAST.t, on = f > -30 && f < 120; this.feastPillar.visible = on;
      if (on) this.feastPillar.material.opacity = (f < 0 ? 0.12 : 0.35) * (0.8 + 0.2 * Math.sin(U.time.value * 2)) * Math.min(1, (120 - f) / 20); }
    if (this.isHost && this.phase === 'play' && !this.training) this.hostEvents(dt);
    const pc = this.playerControl(dt);
    for (const t of this.tributes) {
      if (this.isSim(t)) {
        if (!t.alive) { t.deadT += dt; continue; }
        const c = t === this.me ? pc : (t.bot ? this.botControl(t, dt) : blankCtrl());
        this.simulate(t, c, dt);
        this.syncArrowWeapon(t);
        t.chaseT = (t.chaseT ?? 4 + Math.random() * 8) - dt;
        if (t.chaseT <= 0 && t.alive) { t.chaseT = 7 + Math.random() * 9; /* chase voice line removed */ }
        t.apT = (t.apT || 0) - dt; if (t.apT <= 0 && t.alive) { t.apT = 0.2; this.autoPickup(t); }
      } else this.remoteUpdate(t, dt);
    }
    if (this.isHost) this.separate();
    for (const t of this.tributes) this.animate(t, dt);
    this.updateSwarms(dt);
    this.updatePrints(dt); if (this.training) this.updateTraining(dt); else this.updateAlone(dt);
    this.updateMutts(dt); this.updateAnimals(dt); this.updateProjectiles(dt); this.updateItems(dt); this.updateCrates(dt); this.updateParas(dt); this.updateFog(dt); this.updateFires(dt);
    this.particles.update(dt);
    if (this.me.alive) this.findInteraction(); else this.interactPrompt = null;
    const tod = this.tod();
    const nightIndex = Math.floor(tod - 0.75 + 1);
    if (this.time > 0 && nightIndex > this.lastNight) { this.lastNight = nightIndex; this.nightFall(); }
    this.updateCamera(dt);
    this.world.setTime(tod % 1, this.viewTarget().pos);
    this.world.update(dt, this.camera.position);
    const seenDay = this.world.biome === 'dread' ? 0 : this.world.dayFactor;
    this.audio.day = seenDay;
    this.life.update(dt, this.camera.position, seenDay);
    this.updateUnderwater(dt);
    for (const i of this.items.values()) if (i.float) { i.mesh.position.y = -0.04 + Math.sin(this.time * 1.6 + i.ph) * 0.05; i.mesh.rotation.z = Math.sin(this.time * 1.1 + i.ph) * 0.12; i.mesh.rotation.y += dt * 0.08; }
    this.audio.listener.x = this.camera.position.x; this.audio.listener.z = this.camera.position.z; this.audio.listener.yaw = this.camYaw;
    this.hud.update(dt);
    this.netTick(dt);
  }

  // ---------------- voices / sounds heard by everyone ----------------
  voice(t, k) {
    this.audio.voice(k, t.pos, t.f0);
    const m = { type: 'snd', k, id: t.id };
    if (this.isHost) this.net?.broadcast(m); else if (t === this.me) this.net?.toHost(m);
    if (k === 'scream' && this.isHost) {
      // predators hear screams and come looking
      for (const b of this.tributes) {
        if (!b.bot || !b.alive || b === t || b.brain.enemy) continue;
        if (b.pos.distanceTo(t.pos) < 110 && b.brain.aggr > 0.6 && b.inv.w.length > 1 && b.hp > 50) { b.brain.goal = [t.pos.x, t.pos.z]; b.brain.goalKind = 'hunt'; }
      }
    }
  }
  howl(pos) {
    this.audio.howl(pos);
    if (this.isHost) this.net?.broadcast({ type: 'snd', k: 'howl', p: [r2(pos.x), r2(pos.y), r2(pos.z)] });
  }

  // ---------------- simulation of a tribute (local player or host bots) ----------------
  simulate(t, c, dt) {
    const W = this.world;
    this.survival(t, dt); if (!t.alive) return;
    if (t.channel) { t.channel.t += dt; if (t.channel.t >= t.channel.dur) this.finishChannel(t); }
    if (t.sleeping) { t.vel.set(0, t.climb ? 0 : t.vel.y, 0); c = blankCtrl(); }
    if (t.knockT > 0) { t.knockT -= dt; c = blankCtrl(); if (t.knockT <= 0) t.getUpT = 0.5; }
    else if (t.getUpT > 0) { t.getUpT -= dt; c = blankCtrl(); }
    if (t.flinchT > 0) t.flinchT -= dt;
    if (t.landT > 0) t.landT -= dt; if (t.pickT > 0) t.pickT -= dt;
    const cd = this.phase === 'countdown';
    // --- climbing ---
    if (t.climb) {
      const C = t.climb, tr = C.c;
      t.shakeAcc = Math.max(0, t.shakeAcc - 10 * dt);
      if (c.jump || t.stam <= 0) { this.releaseClimb(t, true); }
      else {
        if (!C.perched) {
          C.h = clamp(C.h + (c.f || 0) * 1.8 * dt, 0, C.perch);
          if (c.f) { t.stam -= 6 * dt; t.stamUse = 0.6; C.stepT = (C.stepT || 0) + dt; if (C.stepT > 0.45) { C.stepT = 0; this.audio.play('climb', t.pos, 0.7); } }
          C.moving = !!c.f;
          if (C.h >= C.perch - 0.01) { C.perched = true; if (t === this.me) this.hud.announce('', 'Perched in the branches. Mutts can\'t reach you here.', 2.5); }
          if (C.h <= 0 && c.f < 0) { this.releaseClimb(t, false); }
        } else if (c.f < -0.5) { C.perched = false; C.h -= 0.05; }
        if (t.climb) {
          const ang = C.ang, R = tr.r + (C.perched ? 0.45 : 0.33);
          t.pos.set(tr.x + Math.cos(ang) * R, tr.base + C.h, tr.z + Math.sin(ang) * R);
          t.vel.set(0, 0, 0); t.grounded = false; t.swim = false; t.crouch = false;
          if (!C.perched) t.yaw = Math.atan2(tr.x - t.pos.x, tr.z - t.pos.z);
          else if (c.faceYaw != null) t.yaw += angDiff(t.yaw, c.faceYaw) * Math.min(1, dt * 20);
          t.pitch = c.aimPoint ? Math.atan2(c.aimPoint.y - (t.pos.y + 1.2), Math.hypot(c.aimPoint.x - t.pos.x, c.aimPoint.z - t.pos.z)) : 0;
          this.staminaTick(t, dt);
          t.cd -= dt;
          if (C.perched && !t.sleeping && !t.channel) this.combat(t, c, dt); else { t.draw = 0; t.block = false; t.aiming = false; }
          return;
        }
      }
    }
    const w = t.wdef;
    const wd = W.waterDepth(t.pos.x, t.pos.z);
    t.swim = wd > 1.15;
    if (t.dunkT > 0) { t.dunkT -= dt; c = blankCtrl(); }
    t.dive = t.swim && t.pos.y < -1.75;
    if (t.dive) { t.breath -= dt * (t.dunkT > 0 ? 16 : 9); if (t.breath <= 0) { t.breath = 0; t.hp -= 6 * dt; if (t.hp <= 0) { const rc = this.time - t.lastHitT < 12 ? t.lastHitBy : null; this.kill(t, rc, rc ? 'was drowned' : 'drowned'); return; } } }
    else { if (t.breath < 40 && t.swim && !t.gasped) { t.gasped = true; this.audio.play('gasp', t.pos); } if (t.breath > 60) t.gasped = false; t.breath = Math.min(100, t.breath + dt * 30); }
    t.crouch = c.crouch && !t.swim;
    const moving = Math.hypot(c.mx, c.mz) > 0.1;
    if (t.emote && (moving || t.action || t.swim || t.climb || !t.grounded || t.block || t.aiming || c.attack || c.jump || t.sleeping || t.knockT > 0)) t.emote = false;
    const canSprint = c.sprint && moving && t.stam > 4 && !t.inj.leg && !t.crouch && !c.aim && !t.swim && !t.block;
    let speed = canSprint ? 7.6 : t.crouch ? 2.4 : 5.0;
    if (t.inj.leg) speed *= 0.55;
    if (c.aim || t.draw > 0) speed *= 0.55;
    if (t.hunger < 15 || t.thirst < 15) speed *= 0.85;
    if (t.energy < 20) speed *= 0.9;
    if (t.armor.body) speed *= 1 - ARMOR[t.armor.body.t].slow;
    if (t.channel) speed *= 0.4;
    if (t.block) speed *= 0.6;
    if (t.swim) speed = Math.min(speed, 2.7);
    if (cd || t.sleeping) speed = 0;
    const acc = t.grounded || t.swim ? 14 : 2.5, k = Math.min(1, acc * dt);
    t.vel.x += (c.mx * speed - t.vel.x) * k; t.vel.z += (c.mz * speed - t.vel.z) * k;
    t.sprint = canSprint;
    if (c.dodge && t.rollT <= 0 && t.grounded && !t.swim && !t.action && t.stam >= 18 && !cd && !t.inj.leg && !t.channel) {
      let dx = c.mx, dz = c.mz; if (Math.hypot(dx, dz) < 0.1) { dx = -Math.sin(t.yaw); dz = -Math.cos(t.yaw); }
      t.rollT = 0.55; t.rollDir = { x: dx, z: dz }; t.stam -= 18; t.stamUse = 0.8; t.block = false; t.charge = 0; t.draw = 0; t.throwAimT = 0;
      this.audio.play('roll', t.pos);
    }
    if (t.rollT > 0) { t.rollT -= dt; const rs = 7.4 * Math.min(1, t.rollT / 0.2 + 0.35); t.vel.x = t.rollDir.x * rs; t.vel.z = t.rollDir.z * rs; }
    if (canSprint) { t.stam -= 13 * dt; t.stamUse = 0.8; }
    if (c.jump && t.grounded && !t.swim && t.stam > 10 && !cd && !t.inj.leg) { t.vel.y = 7.2; t.grounded = false; t.stam -= 10; t.stamUse = 0.8; }
    if (t.swim) {
      const surf = -1.25, bed = W.heightAt(t.pos.x, t.pos.z) + 0.3;
      let vy;
      if (t.dunkT > 0) vy = -2.4;
      else if (c.crouch) vy = moving ? clamp(Math.sin(t.pitch || 0) * 3.4 - 0.2, -2.6, 2.6) : -1.3; // swim toward where you look
      else vy = Math.min(2.4, (surf - t.pos.y) * 3); // float back up
      if (c.jump) vy = 2.8;
      if (t.pos.y + vy * dt < bed) vy = Math.max(0, (bed - t.pos.y) / Math.max(dt, 1e-3));
      if (t.pos.y + vy * dt > surf) vy = (surf - t.pos.y) / Math.max(dt, 1e-3);
      t.vel.y = vy; t.grounded = false; if (!t.wasSwim) this.audio.play('splash', t.pos);
    }
    else if (t.wasSwim && t === this.me) this.crouchToggle = false;
    if (!t.swim) t.vel.y -= 22 * dt;
    t.wasSwim = t.swim;
    t.pos.addScaledVector(t.vel, dt);
    W.collide(t.pos, 0.35);
    const gy = W.heightAt(t.pos.x, t.pos.z);
    t.onLadder = false;
    if (!t.swim && gy - t.pos.y > 1.0) {
      // climbing a ladder up out of the water (onto the ship's deck): hand over hand, not a teleport
      t.onLadder = true; t.pos.y = Math.min(gy, t.pos.y + 2.2 * dt); t.vel.x *= 0.15; t.vel.z *= 0.15; t.vel.y = 0;
      if (t.pos.y >= gy - 0.01) { t.pos.y = gy; t.grounded = true; t.onLadder = false; }
    } else if (!t.swim) {
      if (t.pos.y <= gy || (t.grounded && t.vel.y <= 0 && t.pos.y - gy < 0.35)) {
        if (!t.grounded && t.vel.y < -13) this.fallDamage(t, -t.vel.y);
        if (!t.grounded && t.vel.y < -6.5) t.landT = 0.35;
        t.pos.y = gy; t.vel.y = 0; t.grounded = true;
      } else if (t.pos.y > gy + 0.35) t.grounded = false;
    }
    if (t.rollT > 0) t.yaw += angDiff(t.yaw, Math.atan2(t.rollDir.x, t.rollDir.z)) * Math.min(1, dt * 20);
    else if (c.faceYaw != null) t.yaw += angDiff(t.yaw, c.faceYaw) * Math.min(1, dt * 20);
    else if (moving) t.yaw += angDiff(t.yaw, Math.atan2(c.mx, c.mz)) * Math.min(1, dt * 10);
    t.pitch = c.aimPoint ? Math.atan2(c.aimPoint.y - (t.pos.y + 1.5), Math.hypot(c.aimPoint.x - t.pos.x, c.aimPoint.z - t.pos.z)) : 0;
    this.staminaTick(t, dt);
    t.cd -= dt;
    if (t.dive || t.channel || cd || t.sleeping || t.rollT > 0 || t.knockT > 0 || t.getUpT > 0) { t.draw = 0; t.block = false; t.aiming = false; t.charge = 0; t.throwAimT = 0; if (t.action && t.action.t < 1) this.advanceAction(t, dt); return; }
    this.combat(t, c, dt);
    t.stepAcc += Math.hypot(t.vel.x, t.vel.z) * dt;
    if (t.stepAcc > (t.sprint ? 2.2 : 1.7) && t.grounded) { t.stepAcc = 0; this.audio.play('step', t.pos, t.crouch ? 0.3 : t === this.me ? 0.6 : 1); }
  }
  staminaTick(t, dt) {
    t.maxStam = 100 * (t.hunger < 20 ? 0.7 : 1) * (t.thirst < 20 ? 0.7 : 1) * (t.energy < 25 ? 0.6 : 1);
    t.stamUse -= dt;
    const heavy = t.armor.body?.t === 'scale' ? 0.8 : 1;
    if (t.stamUse <= 0 && !t.block && t.draw === 0) t.stam = Math.min(t.maxStam, t.stam + 20 * heavy * dt);
    t.stam = Math.max(0, Math.min(t.maxStam, t.stam));
    if (t.stam < 8 && !t.sleeping) { t.breathT -= dt; if (t.breathT <= 0) { t.breathT = 2.6 + Math.random() * 1.6; this.audio.voice('breath', t.pos, t.f0); } }
  }
  tryClimb(t) {
    if (!t.alive || t.sleeping) return;
    if (t.climb) { this.releaseClimb(t, true); return; }
    if (!t.grounded || t.swim || t.channel || t.inj.leg) { if (t === this.me && t.inj.leg) this.hud.announce('', 'You can\'t climb with a broken leg.', 1.5); return; }
    const tr = this.world.nearestTree(t.pos.x, t.pos.z, 1.1);
    if (!tr) { if (t === this.me) this.hud.announce('', 'Stand next to a tree trunk to climb (T).', 1.5); return; }
    const perch = clamp((tr.top - tr.base) * 0.45, 2.8, 6);
    t.climb = { c: tr, h: 0, perch, ang: Math.atan2(t.pos.z - tr.z, t.pos.x - tr.x), perched: false };
    t.action = null; t.draw = 0; t.block = false;
    this.audio.play('climb', t.pos);
  }
  releaseClimb(t, push) {
    const C = t.climb; if (!C) return;
    t.climb = null; t.grounded = false; t.vel.set(push ? Math.cos(C.ang) * 2 : 0, 0, push ? Math.sin(C.ang) * 2 : 0);
    if (t.sleeping) t.sleeping = false;
  }
  toggleSleep(t) {
    if (!t.alive) return;
    if (t.sleeping) { t.sleeping = false; if (t === this.me) this.hud.announce('', 'You wake up.', 1.2); return; }
    if (this.phase === 'countdown' || t.swim || (t.climb && !t.climb.perched) || (!t.grounded && !t.climb) || t.action || t.channel) return;
    if (t.energy > 92) { if (t === this.me) this.hud.announce('', 'You are not tired.', 1.2); return; }
    t.sleeping = true; t.draw = 0; t.block = false;
    if (t === this.me) this.hud.announce('', t.perched ? 'You sleep in the branches… (Z to wake)' : 'You lie down to sleep… (Z to wake). You are vulnerable.', 3);
  }
  fallDamage(t, v) {
    const dmg = (v - 13) * 7;
    const shaker = this.time - t.lastHitT < 6 ? t.lastHitBy : null;
    this.applyDamage(t, { amt: dmg, loc: 'leg', from: shaker, cause: shaker ? 'was shaken out of a tree' : 'fell to their death', fall: true });
    if (v > 16 && Math.random() < 0.5 + (v - 16) * 0.15) { t.inj.leg = true; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', 'You broke your leg. Use a splint (Q).', 3); }
  }
  survival(t, dt) {
    if (this.phase === 'countdown' || this.training) return;
    const run = t.sprint ? 1.6 : 1, I = t.inj, night = this.world.dayFactor < 0.3;
    t.hunger = Math.max(0, t.hunger - dt * 0.15 * run * (t.sleeping ? 0.5 : 1));
    t.thirst = Math.max(0, t.thirst - dt * 0.22 * run * (this.world.dayFactor > 0.5 ? 1.1 : 0.8) * (t.sleeping ? 0.5 : 1));
    const nearFire = this.nearFire(t.pos, 7);
    if (t.sleeping) {
      t.energy = Math.min(100, t.energy + dt * 4.2 * (nearFire ? 1.6 : 1) * (t.perched ? 0.85 : 1));
      if (t.energy >= 100) { t.sleeping = false; if (t === this.me) this.hud.announce('', 'You wake up rested.', 2); }
    } else t.energy = Math.max(0, t.energy - dt * 0.24 * run * (night && !nearFire ? 1.3 : 1));
    let dmg = 0, cause = '';
    if (t.hunger <= 0) { dmg += 0.45 * dt; cause = 'starved'; }
    if (t.thirst <= 0) { dmg += 0.7 * dt; cause = 'died of thirst'; }
    if (t.energy <= 0) { dmg += 0.25 * dt; cause = cause || 'collapsed from exhaustion'; }
    if (I.bleed > 0) { dmg += I.bleed * 0.5 * dt; cause = cause || 'bled out'; t.bleedT += dt; if (t.bleedT > 50) I.infect = Math.min(1, I.infect + dt / 120); if (Math.random() < dt * I.bleed * 2) this.particles.blood(tmpV.copy(t.pos).setY(t.pos.y + 0.8), 1); }
    if (I.infect > 0.05) { dmg += I.infect * 0.25 * dt; cause = cause || 'succumbed to infection'; }
    if (I.poison > 0) { dmg += 1.1 * dt; I.poison -= dt; cause = cause || 'was poisoned'; }
    if (I.conc > 0) I.conc -= dt;
    if (t.camo > 0) { t.camo -= dt; if (t.swim) t.camo = 0; }
    if (t.venom > 0) t.venom -= dt;
    t.burning = false;
    t.inFog = !!(this.fog && Math.hypot(t.pos.x - this.fog.x, t.pos.z - this.fog.z) < this.fog.r);
    if (t.inFog) { dmg += 2.2 * dt; I.poison = Math.max(I.poison, 4); cause = 'choked in the toxic fog'; }
    const regen = t.hunger > 55 && t.thirst > 55 && I.bleed === 0 && I.poison <= 0 && I.infect <= 0.05 && !t.inFog;
    if (regen) t.hp = Math.min(100, t.hp + (t.sleeping ? 0.9 : 0.3) * dt);
    if (dmg > 0) {
      t.hp -= dmg;
      if (t.hp <= 0) { const recent = this.time - t.lastHitT < 12 ? t.lastHitBy : null; this.kill(t, recent, recent ? t.lastCause : cause); return; }
    }
    // badly hurt tributes cry out — and everyone nearby can hear it
    if (t.hp < 30) { t.screamT -= dt; if (t.screamT <= 0) { t.screamT = 16 + Math.random() * 10; this.voice(t, 'scream'); } }
  }

  // ---------------- combat ----------------
  combat(t, c, dt) {
    const w = t.wdef, wt = t.weapon.t;
    if (t.swim) { // treading water: no bows, no blocking, no big two-handers (spears and tridents still thrust)
      if (['bow', 'crossbow', 'blow'].includes(w.kind) || (w.twoHand && w.anim !== 'thrust')) { t.draw = 0; t.aiming = false; t.block = false; t.charge = 0; if (t.action) this.advanceAction(t, dt); return; }
      c = { ...c, block: false, dodge: false };
    }
    if (t.action) this.advanceAction(t, dt);
    const wasBlock = t.block;
    t.block = !!(c.block && w.kind === 'melee' && !t.action && t.stam > 5 && !(t.charge > 0));
    if (t.block && !wasBlock) t.blockStart = this.time;
    if (t.block) t.stamUse = 0.4;
    t.aiming = !!(c.aim || t.draw > 0 || (w.kind === 'thrown' && t.action) || t.throwAimT > 0.1);
    if (c.grab && !t.action && t.cd <= 0 && t.stam >= 15) { t.action = { anim: 'grab', t: 0, dur: 0.6, hitAt: 0.32, fired: false, kind: 'grab' }; t.cd = 0.85; t.stam -= 15; t.stamUse = 1; t.charge = 0; t.draw = 0; t.block = false; }
    if (w.kind === 'melee') {
      if (c.bash) { if (this.canSwing(t) && t.stam > 12) { t.block = false; t.charge = 0; if (t.action) t.action = null; t.action = { anim: 'bash', t: 0, dur: 0.55, hitAt: 0.42, fired: false, kind: 'bash' }; t.cd = 0.75; t.stam -= 12; t.stamUse = 1; } }
      else if (c.stab) { if (this.canSwing(t)) { t.block = false; t.charge = 0; this.startMelee(t, w, false, true); } }
      else if (c.instant) { if (c.power) this.startMelee(t, w, true); else if (c.attackPressed) this.startMelee(t, w, false); }
      else {
        // tap = quick attack (several variations), hold = power attack that breaks guards
        if (c.attack && !t.action && t.cd <= 0 && !t.block) { t.charge = Math.min(1.2, t.charge + dt); if (t.charge > 0.3) t.stamUse = 0.5; }
        if (c.attackReleased || (!c.attack && t.charge > 0)) {
          const power = t.charge >= 0.6;
          if (this.canSwing(t)) this.startMelee(t, w, power); else t.queueT = 0.4;
          t.charge = 0;
        }
        if (t.queueT > 0) { t.queueT -= dt; if (this.canSwing(t)) { t.queueT = 0; this.startMelee(t, w, false); } }
      }
      if (w.throwable) {
        // hold R to aim a throw (longer hold = stronger), release to throw. Bots use throwPressed.
        if (c.throwPressed && !t.action && t.cd <= 0 && t.stam > 8) this.startThrow(t, wt, c.aimPoint, 1);
        if (c.throwAim && !t.action) { t.throwAimT += dt; t.aiming = true; t.charge = 0; }
        else if (t.throwAimT > 0) { if (!t.action && t.cd <= 0 && t.stam > 8) this.startThrow(t, wt, c.aimPoint, clamp(t.throwAimT / 0.7, 0.45, 1)); t.throwAimT = 0; }
      }
    } else if (w.kind === 'bow') {
      const ammo = t.inv.ammo[w.ammo];
      if (c.attack && ammo > 0 && t.cd <= 0) { t.draw = Math.min(1, t.draw + dt / (w.draw * (t.inj.arm ? 1.4 : 1))); t.stamUse = 0.5; t.stam -= dt * 3; }
      else if (t.draw > 0) {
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
      else if (a.kind === 'grab') this.grabHit(t);
      else if (a.kind === 'bash') this.bashHit(t);
      else if (a.kind === 'reload') { if (t.inv.ammo.arrow > 0) { t.inv.ammo.arrow--; t.loaded = true; this.audio.play('click', t.pos); } }
      else if (a.kind === 'throwStack') {
        const w = t.weapon; if (w.t === a.wt && w.n > 0) { this.fire(t, a.wt, 1, a.aimPoint); this.audio.play('throw', t.pos); w.n--; if (w.n <= 0) this.removeWeapon(t, t.inv.sel); }
      } else if (a.kind === 'throwWeapon') {
        const idx = t.inv.w.findIndex(x => x.t === a.wt);
        if (idx > 0) { this.removeWeapon(t, idx); this.fire(t, a.wt, a.power || 1, a.aimPoint, true); this.audio.play('throw', t.pos); }
      }
    }
    if (a.t >= 1) { if (a.kind === 'melee') t.lastSwingEnd = this.time; t.action = null; }
  }
  syncArrowWeapon(t) {
    const W = t.inv.w, hasBow = W.some(w => WEAPONS[w.t].ammo === 'arrow'), idx = W.findIndex(w => w.t === 'arrow');
    if (!hasBow && t.inv.ammo.arrow > 0) { if (idx < 0) W.push({ t: 'arrow', n: 1 }); }
    else if (idx >= 0 && !(t.action && t.inv.sel === idx)) { const sel = W[t.inv.sel]; W.splice(idx, 1); t.inv.sel = Math.max(0, W.indexOf(sel)); }
  }
  autoPickup(t) {
    if (t.climb) return;
    for (const i of this.items.values()) {
      if (!['c', 'p', 'a'].includes(i.it.k)) continue; // food, water, medicine, packs, ammo
      if (Math.hypot(i.pos.x - t.pos.x, i.pos.z - t.pos.z) > 1.7 || Math.abs(i.pos.y - t.pos.y) > 2) continue;
      if (this.isHost) this.hostPickup(t, i.id);
      else if (!i.req || this.time - i.req > 1) { i.req = this.time; this.net?.toHost({ type: 'pick', id: i.id }); }
    }
  }
  // a swing can start when idle, or cancel the recovery of a swing that already landed its hit frame
  canSwing(t) { return (!t.action && t.cd <= 0) || !!(t.action && t.action.kind === 'melee' && t.action.fired && t.action.t > 0.66); }
  startMelee(t, w, power, stab = false) {
    if (!this.canSwing(t) || t.stam < w.stam * 0.4) return;
    if (t.action) { t.action = null; t.lastSwingEnd = this.time; }
    const chain = !power && this.time - (t.lastSwingEnd ?? -9) < 0.5;
    t.combo = chain ? Math.min(2, (t.combo || 0) + 1) : 0;
    const lunge = !power && t.sprint && t.combo === 0;
    const list = w.anims || [w.anim];
    let anim;
    if (power) anim = list.includes('thrust') && !list.includes('slash') ? 'thrustHigh' : w.anim === 'heavy' ? 'heavy' : t.weapon.t === 'fists' ? 'hook' : 'overhead';
    else { anim = list[Math.floor(Math.random() * list.length)]; if (anim === t.lastAnim && list.length > 1) anim = list[(list.indexOf(anim) + 1) % list.length]; }
    if (t.combo === 2) anim = list.includes('thrust') && !list.includes('slash') ? 'thrustHigh' : w.anim === 'heavy' ? 'heavySide' : t.weapon.t === 'fists' ? 'hook' : 'overhead'; // combo finisher
    if (lunge) { anim = list.includes('thrust') ? 'thrust' : list.includes('stab') ? 'stab' : 'slashSide'; t.vel.x += Math.sin(t.yaw) * 4.5; t.vel.z += Math.cos(t.yaw) * 4.5; }
    if (w.stab && !power && (stab || (t.bot && Math.random() < 0.3))) {
      anim = w.stab === 'knife' ? (t.lastAnim === 'stab' ? 'stabDown' : 'stab') : 'lungeStab';
      if (anim === 'lungeStab' && !t.swim) { t.vel.x += Math.sin(t.yaw) * 3.4; t.vel.z += Math.cos(t.yaw) * 3.4; }
    }
    t.lastAnim = anim;
    const heavy = power || HEAVY_ANIMS.has(anim);
    const dur = w.cd * (t.inj.arm ? 1.25 : 1) * (t.stam < 20 ? 1.3 : 1) * (anim === 'overhead' ? 1.1 : 1) * (power ? 1.2 : 1) * (t.swim ? 1.35 : 1);
    t.action = { anim, t: 0, dur: dur * (t.combo === 1 ? 0.92 : 1), hitAt: heavy ? 0.54 : 0.48, fired: false, kind: 'melee', power, combo: t.combo, lunge };
    t.cd = dur; t.stam -= w.stam * (power ? 1.8 : 1); t.stamUse = 1;
    // long weapons lunge into their thrusts
    if ((anim === 'thrust' || anim === 'thrustHigh') && w.reach >= 3 && !t.swim) { t.vel.x += Math.sin(t.yaw) * 3.2; t.vel.z += Math.cos(t.yaw) * 3.2; }
  }
  startThrow(t, wt, aimPoint, power) {
    t.action = { anim: 'throw', t: 0, dur: 0.5, hitAt: 0.42, fired: false, kind: 'throwWeapon', wt, aimPoint, power };
    t.cd = 0.6; t.stam -= 10; t.stamUse = 1; t.throwAimT = 0;
  }
  // running hard at another tribute who is ahead of you
  isChasing(t) {
    const sp = Math.hypot(t.vel.x, t.vel.z); if (sp < 4.3 || this.phase !== 'play') return false;
    for (const o of this.tributes) {
      if (o === t || !o.alive) continue;
      const dx = o.pos.x - t.pos.x, dz = o.pos.z - t.pos.z, d = Math.hypot(dx, dz);
      if (d > 4 && d < 32 && (dx * t.vel.x + dz * t.vel.z) / (d * sp) > 0.75) return true;
    }
    return false;
  }
  // hitting a trunk shakes anyone climbing it; enough shaking knocks a perched tribute out
  upTree(o) { return this.isSim(o) ? !!o.climb : !!(o.remote.flags & 1536); }
  chopTree(t, w) {
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    const tr = this.world.nearestTree(t.pos.x + fx * 1.1, t.pos.z + fz * 1.1, 0.9);
    if (!tr || t.climb) return;
    for (const nest of this.nests) if (nest.alive && nest.tree === tr) this.dropNest(nest.i, t.id, true);
    const power = !!(t.action && t.action.power), axe = ['hatchet', 'baxe'].includes(t.weapon.t);
    const shake = (axe ? 38 : t.weapon.t === 'fists' ? 9 : 20) * (power ? 1.8 : 1) * (t.weapon.t === 'baxe' ? 1.5 : 1);
    this.audio.play('chop', tmpV.set(tr.x, t.pos.y + 1.2, tr.z));
    this.particles.emit(new THREE.Vector3(tr.x, t.pos.y + 1.2, tr.z), 6, 0x6b4a2a, 3, 0.03, 0.6, 9);
    this.particles.emit(new THREE.Vector3(tr.x, tr.base + 5, tr.z), 10, 0x3f7a2a, 2, 0.05, 1.6, 2);
    for (const o of this.tributes) {
      if (o === t || !o.alive || !this.upTree(o) || Math.hypot(o.pos.x - tr.x, o.pos.z - tr.z) > tr.r + 0.9) continue;
      this.dealDamage(o, { amt: 0, shake, from: t.id }, t);
    }
  }
  // a shield is usable when one is worn and the weapon in hand leaves the left arm free
  shieldUp(t, any = false) { return !!(t.armor.shield && shieldHand(t.weapon.t) && (any || t.block)); }
  wearShield(t, amt) {
    const S = t.armor.shield; if (!S) return;
    S.dur -= amt; this.audio.play(S.t === 'ishield' ? 'shieldIron' : 'shieldWood', t.pos);
    if (S.dur <= 0) { t.armor.shield = null; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', `Your ${ARMOR[S.t].name.toLowerCase()} splintered!`, 2); }
  }
  bashHit(t) {
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw); let hit = false;
    for (const o of [...this.tributes, ...this.mutts.values()]) {
      if (o === t || !o.alive) continue;
      const dx = o.pos.x - t.pos.x, dz = o.pos.z - t.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.0 || d < 0.01 || (dx * fx + dz * fz) / d < 0.45 || Math.abs(o.pos.y - t.pos.y) > 1.4) continue;
      hit = true;
      this.dealDamage(o, { amt: 6 * (t.strength || 1), from: t.id, loc: 'torso', blunt: 0.12, cause: 'Shield bash', dir: { x: dx / d * 1.4, z: dz / d * 1.4 }, melee: true, guardBreak: true }, t);
      if (!o.isMutt) this.dealDamage(o, { amt: 0, stagger: 0.85, from: t.id }, t);
    }
    if (hit) { this.audio.play(t.armor.shield?.t === 'ishield' ? 'shieldIron' : 'shieldWood', t.pos); if (t === this.me) { this.hitstop = 0.07; this.shake = Math.max(this.shake, 0.3); } }
  }
  grabHit(t) {
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw); let best = null, bd = 1.8;
    for (const o of this.tributes) {
      if (o === t || !o.alive || o.climb) continue;
      const dx = o.pos.x - t.pos.x, dz = o.pos.z - t.pos.z, d = Math.hypot(dx, dz);
      if (d > bd || Math.abs(o.pos.y - t.pos.y) > 1.2) continue;
      if (d > 0.5 && (dx * fx + dz * fz) / d < 0.4) continue;
      bd = d; best = o;
    }
    if (!best) return;
    const dx = (best.pos.x - t.pos.x) / (bd || 1), dz = (best.pos.z - t.pos.z) / (bd || 1);
    if (best.swim) this.dealDamage(best, { amt: 3, from: t.id, loc: 'torso', melee: true, grab: true, dunk: 2.2, cause: 'was drowned', dir: { x: dx * 0.5, z: dz * 0.5 } }, t);
    else this.dealDamage(best, { amt: 6, from: t.id, loc: 'torso', melee: true, grab: true, knock: 1.7, cause: 'was thrown down and finished off', dir: { x: dx * 1.8, z: dz * 1.8 } }, t);
    this.audio.play('grab', best.pos);
  }
  removeWeapon(t, idx) { t.inv.w.splice(idx, 1); if (t.inv.sel >= t.inv.w.length || t.inv.sel === idx) t.inv.sel = 0; t.draw = 0; }
  meleeHit(t) {
    const w = t.wdef, fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), cands = [];
    const anim = t.action ? t.action.anim : w.anim, wide = WIDE_ANIMS.has(anim);
    const consider = (o, rad) => {
      const dx = o.pos.x - t.pos.x, dz = o.pos.z - t.pos.z, dist = Math.hypot(dx, dz);
      if (dist > w.reach + rad + (t.action && t.action.lunge ? 0.7 : 0) || Math.abs(o.pos.y - t.pos.y) > 1.7) return;
      const dot = dist > 0.01 ? (dx * fx + dz * fz) / dist : 1;
      if (dist > 0.7 && dot < (wide ? 0.15 : 0.45)) return;
      cands.push({ o, dist, dx: dx / (dist || 1), dz: dz / (dist || 1) });
    };
    for (const o of this.tributes) if (o !== t && o.alive) consider(o, 0.35);
    for (const m of this.mutts.values()) if (m.alive && m.kind !== 'wisp') consider(m, m.kind === 'herder' ? 0.75 : 0.55);
    for (const a of this.animals) if (a.alive) consider(a, a.kind === 'rabbit' ? 0.3 : 0.6);
    for (const dm of this.dummies) consider(dm, 0.4);
    cands.sort((a, b) => a.dist - b.dist);
    const n = anim === 'heavy' || anim === 'heavySide' || (wide && Math.random() < 0.35) ? 2 : 1;
    for (const h of cands.slice(0, n)) {
      const rr = Math.random() + t.pitch * 0.5;
      const hb = anim === 'overhead' || anim === 'thrustHigh' || anim === 'stabDown' ? 0.12 : anim === 'stabLow' ? -0.25 : 0;
      const loc = h.o.isAnimal || h.o.isMutt ? 'torso' : rr + hb > 0.86 ? 'head' : rr + hb < 0.16 ? 'leg' : rr + hb < 0.3 ? 'arm' : 'torso';
      let amt = w.dmg * (t.inj.arm ? 0.75 : 1) * (t.stam < 15 ? 0.75 : 1) * (0.9 + Math.random() * 0.2);
      if (h.o.yaw !== undefined && !h.o.isMutt) { const ofx = Math.sin(h.o.yaw), ofz = Math.cos(h.o.yaw); if (ofx * h.dx + ofz * h.dz > 0.4) amt *= 1.35; }
      if (h.o.sleeping) amt *= 1.5;
      if (t.action) amt *= [1, 1.12, 1.35][t.action.combo || 0] * (t.action.lunge ? 1.2 : 1);
      if (h.o.knockT > 0 && t.action && t.action.power) amt *= 1.7; // finishing blow on a downed tribute
      if (h.o.knockT > 0) amt *= 1.3;
      amt *= t.strength || 1;
      if (t.swim) amt *= 0.85; if (h.o.dunkT > 0) amt *= 1.25;
      const power = !!(t.action && t.action.power); if (power) amt *= 1.6;
      if (anim === 'overhead') amt *= 1.12; else if (WIDE_ANIMS.has(anim)) amt *= 0.92; else if (anim === 'lungeStab') amt *= 1.15; else if (anim === 'stabDown') amt *= 1.1;
      if (t.weapon.t === 'arrow' && Math.random() < 0.25) { t.inv.ammo.arrow = Math.max(0, t.inv.ammo.arrow - 1); if (t === this.me) this.hud.announce('', 'Your arrow snapped!', 1.2); this.audio.play('break', t.pos, 0.5); }
      this.dealDamage(h.o, { amt, from: t.id, loc, bleed: w.bleed + (STAB_ANIMS.has(anim) ? 0.15 : 0), blunt: (w.blunt || 0) + (power ? 0.15 : 0), cause: w.name, dir: { x: h.dx * (power ? 1.6 : 1), z: h.dz * (power ? 1.6 : 1) }, melee: true, guardBreak: power }, t);
      this.audio.play(w.bleed > 0.2 ? 'slashHit' : 'hit', h.o.pos);
    }
    if (cands.length) {
      // contact: grunt, impact feel (hit-stop + shake) for whoever is involved on this screen
      if (Math.random() < 0.3 || (t.action && (t.action.power || t.action.combo === 2))) this.audio.voice('grunt', t.pos, t.f0);
      const heavyHit = !!(t.action && (t.action.power || t.action.combo === 2));
      if (t === this.me || cands.slice(0, n).some(h => h.o === this.me)) { this.hitstop = heavyHit ? 0.11 : 0.06; this.shake = Math.max(this.shake, heavyHit ? 0.45 : 0.22); }
    }
    if (!cands.length && !t.swim) this.chopTree(t, w);
  }
  fire(t, wt, power, aimPoint, thrownWeapon = false) {
    const w = WEAPONS[wt], fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    const start = new THREE.Vector3(t.pos.x + fx * 0.5, t.pos.y + (t.crouch ? 1.15 : t.perched ? 1.2 : 1.5), t.pos.z + fz * 0.5);
    const target = (aimPoint ? tmpV2.copy(aimPoint) : tmpV2.set(start.x + fx * 50, start.y, start.z + fz * 50));
    { const d = target.distanceTo(start); if (d > 140) target.sub(start).multiplyScalar(140 / d).add(start); } // looking at the sky: aim along the line of sight
    const speed = thrownWeapon ? w.throwSpd * (0.65 + 0.35 * power) : w.speed * (0.62 + 0.38 * power);
    // exact launch angle so the shot lands where the crosshair points (gravity 9.8)
    const hx = target.x - start.x, hz = target.z - start.z, hd = Math.max(0.01, Math.hypot(hx, hz)), dy = target.y - start.y, v2 = speed * speed, G = 9.8;
    const disc = v2 * v2 - G * (G * hd * hd + 2 * dy * v2);
    const ang = disc >= 0 ? Math.atan((v2 - Math.sqrt(disc)) / (G * hd)) : Math.PI / 4;
    const dir = new THREE.Vector3(hx / hd * Math.cos(ang), Math.sin(ang), hz / hd * Math.cos(ang));
    // a small, round spread: almost none at full draw standing still
    const spread = (w.spread || 0.012) * (t.inj.arm ? 2 : 1) * (0.3 + (1 - power) * 1.3) + (t.inj.conc > 0 ? 0.012 : 0) + (t.sprint ? 0.014 : 0) + (thrownWeapon ? 0.006 : 0) + (t.energy < 20 ? 0.006 : 0);
    if (spread > 0) { const a = Math.random() * Math.PI * 2, m = Math.sqrt(Math.random()) * spread, ux = -dir.z, uz = dir.x, ul = Math.hypot(ux, uz) || 1; dir.x += Math.cos(a) * m * ux / ul; dir.z += Math.cos(a) * m * uz / ul; dir.y += Math.sin(a) * m; dir.normalize(); }
    const kind = thrownWeapon ? wt : w.ammo === 'arrow' ? 'arrow' : w.ammo === 'stone' ? 'stone' : w.ammo === 'dart' ? 'dart' : wt;
    const recover = thrownWeapon ? { k: 'w', t: wt, n: 1 } : kind === 'arrow' ? { k: 'a', t: 'arrow', n: 1 } : kind === 'tknife' ? { k: 'w', t: 'tknife', n: 1 } : null;
    const p = {
      owner: t.id, kind, pos: start, vel: dir.multiplyScalar(speed), sim: true,
      dmg: (thrownWeapon ? w.throwDmg : w.dmg) * (0.4 + 0.6 * power) * (t.inj.arm ? 0.85 : 1) * (t.strength || 1), bleed: w.bleed || 0, blunt: w.blunt || 0, poison: w.poison || 0,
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
      for (const nest of this.nests) if (nest.alive && p.pos.distanceTo(nest.pos) < 0.6) { this.dropNest(nest.i, p.owner, true); }
      if (this.tg && p.sim && !p.wet) { const th = this.targetHit(p, prev); if (th) { this.projs.splice(i, 1); continue; } }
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
        if (!p.sim && !['arrow', 'stone', 'dart'].includes(p.kind)) { this.group.remove(p.mesh); this.projs.splice(i, 1); continue; }
        p.pos.copy(stuckAt); p.mesh.position.copy(stuckAt); p.stuck = true; p.life = inWater ? 0.1 : 25; continue;
      }
      if (!p.wet && p.pos.y < 0 && W.waterDepth(p.pos.x, p.pos.z) > 0.3) { p.wet = true; p.vel.multiplyScalar(0.18); p.dmg = (p.dmg || 0) * 0.25; this.audio.play('splash', p.pos, 0.4); }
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
            const loc = o.isMutt || o.isAnimal ? 'torso' : hy > y0 + top * 0.83 ? 'head' : hy < y0 + top * 0.48 ? 'leg' : (Math.hypot(dx, dz) > 0.24 ? 'arm' : 'torso');
            best = { o, k, loc };
          }
          return;
        }
      }
    };
    for (const t of this.tributes) if (t.alive && t.id !== ownerId) check(t, 0.38, 0, t.crouch || t.perched ? 1.3 : t.sleeping && !t.climb ? 0.5 : 1.85);
    for (const m of this.mutts.values()) if (m.alive && m.kind !== 'wisp') { if (m.kind === 'bird') check(m, 0.55, -0.45, 0.45); else check(m, m.kind === 'herder' ? 0.75 : 0.55, 0.2, m.kind === 'herder' ? 1.7 : 1.3); }
    for (const r of this.animals) if (r.alive) check(r, r.kind === 'rabbit' ? 0.3 : 0.6, 0, r.kind === 'rabbit' ? 0.4 : r.kind === 'deer' ? 1.6 : 1.0);
    for (const dm of this.dummies) check(dm, 0.38, 0.5, 1.95);
    return best;
  }

  // ---------------- damage routing ----------------
  dealDamage(o, d, attacker) {
    if (o.isDummy) { this.dummyHit(o, d, attacker); return; }
    const mine = attacker === this.me;
    if (o.isAnimal) {
      o.hp -= d.amt; o.model.flash = 1; this.particles.blood(tmpV.copy(o.pos).setY(o.pos.y + 0.4), 5);
      if (attacker) o.aggro = attacker;
      if (o.hp <= 0 && o.alive) { o.alive = false; o.deadT = 0; this.audio.play(o.kind === 'boar' ? 'boar' : 'deer', o.pos); }
      if (mine) this.hud.hitmark(!o.alive); return;
    }
    if (mine && d.amt > 0) this.hud.hitmark(false);
    if (d.amt > 0 && !d.gas) this.particles.blood(tmpV.copy(o.pos).setY(o.pos.y + (o.isMutt ? 0.8 : d.loc === 'head' ? 1.65 : d.loc === 'leg' ? 0.5 : 1.15)), 6);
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
    if (d.shake) {
      if (!t.climb) return;
      t.shakeAcc += d.shake; t.lastHitBy = d.from; t.lastHitT = this.time; t.lastCause = 'was shaken out of a tree';
      if (t === this.me) this.shake = Math.max(this.shake, 0.6);
      if (!t.climb.perched || t.shakeAcc >= 100) { t.shakeAcc = 0; t.sleeping = false; this.releaseClimb(t, true); t.flinchT = 0.5; this.voice(t, 'pain'); }
      return;
    }
    if (d.dunk) { if (t.swim) { t.dunkT = d.dunk; t.breath = Math.max(0, t.breath - 30); t.action = null; t.charge = 0; this.audio.play('dunk', t.pos); if (d.from) { t.lastHitBy = d.from; t.lastHitT = this.time; t.lastCause = d.cause; } t.model.hurt(); } return; }
    if (d.stagger) { t.action = null; t.charge = 0; t.cd = Math.max(t.cd, d.stagger); t.flinchT = 0.6; if (t === this.me) this.shake = Math.max(this.shake, 0.4); return; }
    if (t.rollT > 0.08 && d.melee) { this.audio.play('roll', t.pos, 0.4); return; } // dodged
    let amt = d.amt, blocked = false, bleedMul = 1;
    if (d.dir && d.dir.n) { const l = Math.hypot(d.dir.x, d.dir.z) || 1; d.dir = { x: d.dir.x / l, z: d.dir.z / l }; }
    if (t.sleeping) { t.sleeping = false; if (t === this.me) this.hud.announce('', 'You are attacked in your sleep!', 2); }
    const sh = this.shieldUp(t, true) && d.dir && !d.fall && !d.gas;
    if (sh && !d.melee && d.amt > 0) { // arrows, darts, stones and thrown weapons from the front
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), l = Math.hypot(d.dir.x, d.dir.z) || 1, front = -(fx * d.dir.x + fz * d.dir.z) / l;
      if (front > (t.block ? 0.25 : 0.6) && (t.block || (d.loc !== 'head' && d.loc !== 'leg' && Math.random() < 0.4))) {
        this.wearShield(t, d.amt * 0.5); this.particles.spark(tmpV.copy(t.pos).setY(t.pos.y + 1.2), 5); return;
      }
    }
    if (t.block && d.melee && d.dir) {
      const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
      if (-(fx * d.dir.x + fz * d.dir.z) > 0.3 && d.grab) { t.block = false; }
      else if (-(fx * d.dir.x + fz * d.dir.z) > 0.3 && d.guardBreak && sh && d.cause !== 'Shield bash') { // the shield takes the power blow
        blocked = true; amt *= 1 - ARMOR[t.armor.shield.t].red * 0.8; t.stam -= d.amt * 1.1; t.stamUse = 1; t.flinchT = 0.3; this.wearShield(t, d.amt * 0.8);
        if (t.stam <= 0) { t.stam = 0; t.block = false; t.cd = 1.0; }
      }
      else if (-(fx * d.dir.x + fz * d.dir.z) > 0.3 && d.guardBreak) {
        t.block = false; t.cd = 1.0; t.flinchT = 0.6; amt *= 0.6; this.audio.play('clang', t.pos); this.audio.play('break', t.pos, 0.6);
      } else if (-(fx * d.dir.x + fz * d.dir.z) > 0.3 && this.time - (t.blockStart || 0) < 0.3) {
        // perfect parry: no damage, attacker staggered
        this.audio.play('parry', t.pos); this.particles.spark(tmpV.copy(t.pos).setY(t.pos.y + 1.3), 16);
        const atk = d.from && this.tmap.get(d.from); if (atk) this.dealDamage(atk, { amt: 0, stagger: 0.9, from: t.id }, t);
        return;
      } else if (-(fx * d.dir.x + fz * d.dir.z) > 0.3) {
        blocked = true;
        if (sh) { amt *= 1 - ARMOR[t.armor.shield.t].red; t.stam -= d.amt * 0.6; this.wearShield(t, d.amt * 0.5); }
        else { amt *= t.weapon.t === 'fists' ? 0.5 : 0.2; t.stam -= d.amt * 1.3; this.audio.play('clang', t.pos); }
        t.stamUse = 1; this.particles.spark(tmpV.copy(t.pos).setY(t.pos.y + 1.3), sh ? 4 : 8);
        if (t.stam <= 0) { t.stam = 0; t.block = false; t.cd = 1.0; if (t === this.me) this.hud.announce('', 'Guard broken!', 1.5); }
      }
    }
    // armor
    if (!blocked && !d.fall) {
      const slot = d.loc === 'head' ? 'head' : (d.loc === 'torso' || d.loc === 'arm') ? 'body' : null;
      const A = slot && t.armor[slot];
      if (A) {
        const def = ARMOR[A.t], absorbed = amt * def.red * ((d.blunt || 0) > 0.2 ? 0.7 : 1);
        amt -= absorbed; A.dur -= absorbed; bleedMul = 1 - def.red;
        this.audio.play('armor', t.pos, 0.8);
        if (A.dur <= 0) { t.armor[slot] = null; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', `Your ${def.name.toLowerCase()} broke!`, 2); }
      }
    }
    const mult = { head: 1.7, torso: 1, arm: 0.75, leg: 0.8 }[d.loc] || 1;
    const I = t.inj;
    if (!blocked && !d.fall) {
      if (Math.random() < (d.bleed || 0) * bleedMul) I.bleed = Math.min(3, I.bleed + 1);
      if (d.loc === 'leg' && Math.random() < (d.blunt || 0) * 0.9 + (d.melee ? 0.04 : 0.08)) { if (!I.leg) { I.leg = true; this.audio.play('break', t.pos); if (t === this.me) this.hud.announce('', 'Your leg is broken! Use a splint (Q).', 3); } }
      if (d.loc === 'head' && !t.armor.head && Math.random() < (d.blunt || 0) * 1.4 + 0.08) I.conc = Math.max(I.conc, 25);
      if (d.loc === 'arm' && Math.random() < (0.2 + (d.blunt || 0)) * bleedMul) I.arm = true;
      if (d.poison) I.poison += d.poison;
      if (d.venom) t.venom = Math.min(45, (t.venom || 0) + 5);
    }
    if (t.knockT > 0 && !d.knock) amt *= 1.3;
    t.hp -= amt * mult;
    if (d.knock && !blocked) { t.knockT = d.knock; t.action = null; t.charge = 0; t.draw = 0; t.block = false; t.sleeping = false; t.rollT = 0; if (t.climb) this.releaseClimb(t, true); }
    else if (!blocked && amt * mult > 3) { t.flinchT = 0.3; if (amt * mult > 18 && t.action && !t.action.fired && t.action.kind === 'melee') { t.action = null; t.cd = 0.3; } }
    if (d.dir) { t.vel.x += d.dir.x * (blocked ? 1.5 : 3); t.vel.z += d.dir.z * (blocked ? 1.5 : 3); }
    if (t.channel && amt > 6) { t.channel = null; if (t === this.me) this.hud.announce('', 'Interrupted!', 1.2); }
    if (t.climb && !t.climb.perched && amt > 5 && Math.random() < 0.45) { this.releaseClimb(t, true); if (t === this.me) this.hud.announce('', 'You lose your grip!', 1.5); }
    if (d.from) { t.lastHitBy = d.from; t.lastHitT = this.time; t.lastCause = d.cause || ''; }
    t.model.hurt();
    if (!blocked && amt * mult > 4 && this.time - t.painT > 1.6 && t.hp > 0 && (amt * mult > 14 || Math.random() < 0.6)) { t.painT = this.time; this.voice(t, 'pain'); }
    if (t === this.me) { this.hud.flash('200,0,0', Math.min(0.7, 0.2 + amt / 60)); this.shake = Math.min(1, this.shake + amt / 40); }
    if (t.bot && t.brain) { const a = d.from && this.tmap.get(d.from); if (a && a.alive) { t.brain.enemy = a; t.brain.mode = 'fight'; } }
    if (t.hp <= 0) this.kill(t, d.from, d.from ? (d.cause || '') : (d.cause || 'died'));
  }
  kill(t, killerId, cause) {
    if (!t.alive) return;
    t.alive = false; t.hp = 0; t.deadT = 0; t.channel = null; t.action = null; t.draw = 0; t.sleeping = false;
    if (t.climb) { t.pos.y = this.world.heightAt(t.pos.x, t.pos.z); t.climb = null; }
    const loot = [];
    for (const w of t.inv.w) if (w.t !== 'fists' && w.t !== 'arrow') loot.push({ ...w, k: 'w' });
    for (const [k, v] of Object.entries(t.inv.ammo)) if (v > 0) loot.push({ k: 'a', t: k, n: v });
    for (const [k, v] of Object.entries(t.inv.c)) for (let i = 0; i < Math.min(v, 4); i++) loot.push({ k: 'c', t: k, n: 1 });
    if (t.inv.canteen >= 0) loot.push({ k: 'c', t: 'canteen', n: 1 });
    if (t.loaded) loot.push({ k: 'a', t: 'arrow', n: 1 });
    if (t.tracker) { loot.push({ k: 'k', t: 'tracker', n: 1 }); t.tracker = false; }
    for (const s of ['body', 'head', 'shield']) if (t.armor[s]) loot.push({ k: 'r', t: t.armor[s].t, n: 1, dur: t.armor[s].dur });
    const drops = loot.map((it, i) => { const a = i * 2.4; return { it, p: [t.pos.x + Math.cos(a) * 0.9, t.pos.z + Math.sin(a) * 0.9] }; });
    if (this.isHost) { this.spawnItems(drops); this.onDeath(t.id, killerId, cause); }
    else this.net?.toHost({ type: 'dead', id: t.id, killer: killerId, cause, drops, pos: [t.pos.x, t.pos.y, t.pos.z] });
  }
  onDeath(id, killerId, cause) {
    const t = this.tmap.get(id); if (!t) return;
    t.alive = false; t.place = this.aliveCount() + 1;
    if (t.herder) { const m = this.mutts.get(t.herder); if (m) m.retreat = true; t.herder = null; }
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
    if (t.alive && !this.isSim(t)) { t.deadT = 0; }
    t.alive = false; t.place = m.place;
    const k = m.killer && this.tmap.get(m.killer);
    this.fallenToday.push(t);
    const nm = (x) => `<b>${esc(x.name)}</b>`;
    this.hud.feed(k ? `${nm(k)} killed ${nm(t)} <span class="muted">(${esc(m.cause)})</span>` : `${nm(t)} ${esc(m.cause || 'died')}`);
    this.cannonQ = (this.cannonQ || 0) + 1;
    if (k === this.me) { this.hud.hitmark(true); this.hud.announce('', `You eliminated ${t.name}`, 2.5); }
    if (t === this.me) this.onMyDeath(k, m);
    if (this.spectating === t) setTimeout(() => this.nextSpectate(), 2500);
  }
  onMyDeath(k, m) {
    document.exitPointerLock();
    const el = (id) => document.getElementById(id);
    el('endTitle').textContent = 'You have fallen';
    el('endSub').textContent = k ? `Killed by ${k.name} (${m.cause})` : `You ${(m.cause || 'died').replace(/^was /, 'were ')}.`;
    el('endStats').innerHTML = `<div><b>#${m.place}</b>Placement</div><div><b>${this.me.kills}</b>Kills</div><div><b>${fmtTime(Math.max(0, this.time))}</b>Survived</div><div><b>${this.aliveCount()}</b>Still alive</div>`;
    el('spectateBtn').classList.remove('hidden');
    setTimeout(() => { if (!this.cutscene && !this.over) el('endScreen').classList.add('show'); }, 1800);
  }
  handleEnd(m) {
    if (this.over) return;
    this.over = true;
    const w = m.winner && this.tmap.get(m.winner);
    document.exitPointerLock();
    document.getElementById('spectateBar').classList.add('hidden');
    document.getElementById('endScreen').classList.remove('show');
    // every mutt flees; the arena falls silent apart from the fanfare
    for (const [id, mm] of this.mutts) { this.group.remove(mm.model.obj); this.mutts.delete(id); }
    if (this.cannonQ > 0) { this.cannonQ = 0; this.audio.play('cannon'); }
    if (!w) { this.showResults(null); return; }
    // --- crowning cutscene ---
    this.hud.el.hud.classList.add('hidden');
    const crown = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xe0b347, metalness: 1, roughness: 0.25, envMap: this.world.envTex, emissive: 0x3a2400 });
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.125, 0.07, 28, 1, true), gold); band.material.side = THREE.DoubleSide; crown.add(band);
    for (let i = 0; i < 8; i++) {
      const a2 = i / 8 * Math.PI * 2, sp = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.09, 8), gold);
      sp.position.set(Math.cos(a2) * 0.128, 0.075, Math.sin(a2) * 0.128); crown.add(sp);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xc0182a : 0x1a6ad0, emissive: i % 2 ? 0x400008 : 0x081a40, roughness: 0.1 }));
      gem.position.set(Math.cos(a2) * 0.131, 0.0, Math.sin(a2) * 0.131); crown.add(gem);
    }
    crown.traverse(o => { if (o.isMesh) o.castShadow = true; });
    w.model.b.head.add(crown);
    this.buildStage();
    w.sleeping = false; w.climb = null; w.knockT = 0; w.action = null; w.block = false; w.draw = 0;
    w.swim = false; w.pos.copy(this.stage.podium); w.yaw = Math.PI; w.inv.w = [{ t: 'fists', n: 1 }]; w.inv.sel = 0; w.model.setWeapon('fists');
    this.world.grass.visible = false; this.zoneWall.visible = false; this.feastPillar.visible = false;
    this.cutscene = { t: 0, w, crown, done: false };
    setTimeout(() => this.audio.victory(), 900);
  }
  updateCutscene(dt) {
    const C = this.cutscene, w = C.w, m = w.model, cam = this.camera, P = this.stage.podium;
    C.t += dt;
    const k = Math.min(1, Math.max(0, (C.t - 2) / 3.5)), e = 1 - Math.pow(1 - k, 3);
    C.crown.position.set(0, 0.17 + (1 - e) * 2.4, 0); C.crown.rotation.y = (1 - e) * 6;
    m.obj.position.copy(P); m.obj.rotation.y = w.yaw; m.blob.position.y = 0.03;
    m.update(dt, { speed: 0, grounded: true, pitch: 0, victory: C.t > 0.8 });
    this.updateStage(dt, C.t);
    this.particles.update(dt);
    // the camera sweeps in over the cheering crowd, then circles the crowned victor
    const ang = Math.PI + 0.6 + C.t * 0.1, rad = 16 - Math.min(1, C.t / 7) * 10, hgt = P.y + 1.6 + (1 - Math.min(1, C.t / 7)) * 6;
    cam.position.set(P.x + Math.sin(ang) * rad, hgt, P.z + Math.cos(ang) * rad);
    cam.lookAt(P.x, P.y + 1.55, P.z);
    if (Math.abs(cam.fov - 50) > 0.1) { cam.fov += (50 - cam.fov) * Math.min(1, dt * 2); cam.updateProjectionMatrix(); }
    this.world.setTime(0.745, P);
    U.time.value += dt;
    if (C.t > 12 && !C.done) { C.done = true; this.showResults(w); }
  }
  // A ceremony stage far from the arena: marble stage, golden podium, columns with banners, a cheering crowd,
  // spotlights, fireworks and confetti.
  buildStage() {
    if (this.stage) return;
    const SX = 1600, SZ = 0, g = new THREE.Group(); g.position.set(SX, 0, SZ);
    const marble = new THREE.MeshStandardMaterial({ color: 0xe9e3d6, roughness: 0.35, map: marbleTex(), envMap: this.world.envTex, envMapIntensity: 0.4 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.28, envMap: this.world.envTex });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23222a, roughness: 0.9 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(220, 64), dark); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; g.add(ground);
    const add = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    add(new THREE.CylinderGeometry(9.5, 10, 0.6, 64), marble, 0, 0.3, 0);
    add(new THREE.CylinderGeometry(7.8, 8.2, 0.6, 64), marble, 0, 0.9, 0);
    const rim = add(new THREE.TorusGeometry(7.85, 0.09, 8, 96), gold, 0, 1.2, 0); rim.rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(1.4, 1.6, 0.9, 40), gold, 0, 1.65, 0);
    // columns and banners
    const bannerMats = [0x8a1b24, 0x1f3f7a, 0x8a6a1b].map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2, x = Math.cos(a) * 13, z = Math.sin(a) * 13;
      add(new THREE.CylinderGeometry(0.45, 0.5, 10, 20), marble, x, 5, z);
      add(new THREE.CylinderGeometry(0.75, 0.6, 0.5, 20), gold, x, 10.2, z);
      add(new THREE.CylinderGeometry(0.7, 0.75, 0.4, 20), marble, x, 0.2, z);
      const ban = add(new THREE.PlaneGeometry(1.6, 5.5, 1, 6), bannerMats[i % 3], x * 0.94, 7, z * 0.94); ban.lookAt(0, 7, 0);
    }
    const ring = add(new THREE.TorusGeometry(13, 0.25, 8, 120), gold, 0, 10.5, 0); ring.rotation.x = Math.PI / 2;
    // stepped stands with a crowd
    const crowdGeo = new THREE.CapsuleGeometry(0.24, 0.55, 4, 8);
    const crowd = new THREE.InstancedMesh(crowdGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 420);
    const seats = [], cm = new THREE.Matrix4(), col = new THREE.Color();
    for (let row = 0; row < 5; row++) {
      const R = 20 + row * 2.6, y = 0.6 + row * 1.1;
      add(new THREE.CylinderGeometry(R + 1.3, R + 1.3, y * 2, 80, 1, true), dark, 0, y - 0.6, 0).material.side = THREE.DoubleSide;
      const ringTop = add(new THREE.RingGeometry(R - 1.3, R + 1.3, 80), dark, 0, y + 0.4, 0); ringTop.rotation.x = -Math.PI / 2;
      for (let k2 = 0; k2 < 84; k2++) { const a = (k2 + row * 0.5) / 84 * Math.PI * 2; seats.push({ x: Math.cos(a) * R, z: Math.sin(a) * R, y: y + 0.85, ph: Math.random() * 6 }); }
    }
    seats.forEach((st, i) => { crowd.setColorAt(i, col.setHSL(Math.random(), 0.5, 0.35 + Math.random() * 0.25)); });
    g.add(crowd);
    // spotlights on the podium
    const lights = [];
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * Math.PI * 2, sp = new THREE.SpotLight(0xfff1d0, 900, 70, 0.32, 0.6, 1.4);
      sp.position.set(Math.cos(a) * 14, 22, Math.sin(a) * 14); sp.target.position.set(0, 2, 0); g.add(sp); g.add(sp.target); lights.push(sp);
    }
    this.scene.add(g);
    this.stage = { g, crowd, seats, podium: new THREE.Vector3(SX, 2.1, SZ), center: new THREE.Vector3(SX, 0, SZ), fwT: 0, m: cm };
  }
  updateStage(dt, t) {
    const S = this.stage, m = S.m, q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    S.seats.forEach((st, i) => {
      const jump = Math.max(0, Math.sin(t * 7 + st.ph)) * 0.35;
      p.set(st.x, st.y + jump, st.z); m.compose(p, q, sc); S.crowd.setMatrixAt(i, m);
    });
    S.crowd.instanceMatrix.needsUpdate = true;
    // fireworks bursts and drifting confetti
    S.fwT -= dt;
    if (S.fwT <= 0 && t > 3) {
      S.fwT = 0.45 + Math.random() * 0.6;
      const c = [0xff4040, 0x40c0ff, 0xffd040, 0x80ff60, 0xff60e0][Math.floor(Math.random() * 5)];
      const a = Math.random() * 6.28, r = 8 + Math.random() * 14;
      this.particles.emit(new THREE.Vector3(S.center.x + Math.cos(a) * r, 26 + Math.random() * 10, S.center.z + Math.sin(a) * r), 40, c, 14, 0.09, 1.7, 4);
      this.audio.play('thunk', null, 0.5);
    }
    if (t > 4.5 && Math.random() < dt * 25) this.particles.emit(new THREE.Vector3(S.center.x + (Math.random() - 0.5) * 12, 14, S.center.z + (Math.random() - 0.5) * 12), 4, [0xffd040, 0xffffff, 0xff4060, 0x40a0ff][Math.floor(Math.random() * 4)], 1.5, 0.05, 4, 1.2);
  }

  // ---------------- underwater ----------------
  updateUnderwater(dt) {
    const cam = this.camera.position, W = this.world, day = W.dayFactor;
    const under = cam.y < -0.02 && W.waterDepth(cam.x, cam.z) > 0.2;
    const divers = []; for (const t of this.tributes) if (t.alive && t.swim && t.pos.y < -1.4 && t.pos.distanceTo(cam) < 40) divers.push(t);
    this.under.update(dt, cam, under, day, divers);
    const f = W.scene.fog, wu = W.waterMat.uniforms;
    if (under) {
      f.color.setRGB(0.02 + 0.08 * day, 0.1 + 0.22 * day, 0.12 + 0.22 * day); f.near = 0.3; f.far = 8 + 16 * day;
      wu.uFog.value.copy(f.color); wu.uFogNear.value = 0.3; wu.uFogFar.value = f.far; this.under.setVolumeColor(f.color);
    } else { f.near = 30; wu.uFogNear.value = 30; }
    if (under !== this.wasUnder) { this.wasUnder = under; this.audio.setUnderwater(under); document.getElementById('uwOverlay')?.classList.toggle('on', under); }
  }

  // ---------------- lock-on ----------------
  toggleLock() {
    if (this.lock) { this.lock = null; return; }
    const me = this.me, fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw); let best = null, bs = 1e9;
    const consider = (o) => {
      const dx = o.pos.x - me.pos.x, dz = o.pos.z - me.pos.z, d = Math.hypot(dx, dz); if (d < 1 || d > 30) return;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / d))); if (ang > 0.9) return;
      const score = ang * 12 + d; if (score < bs) { bs = score; best = o; }
    };
    for (const t of this.tributes) if (t !== me && t.alive) consider(t);
    for (const m of this.mutts.values()) if (m.alive && m.kind !== 'wisp') consider(m);
    this.lock = best; if (best) this.audio.play('click');
  }

  // ---------------- stinger nests (hanging wasp nests: drop one on your enemies) ----------------
  buildNests(seed) {
    this.nests = [];
    const r = rng(seed + 31337), trees = this.world.colliders.filter(c => c.kind === 't' && c.top - c.base > 6 && Math.hypot(c.x, c.z) > 90);
    const mat = new THREE.MeshStandardMaterial({ color: 0xb7a888, roughness: 0.95, map: surfaceTex('fur'), bumpMap: surfaceTex('fur'), bumpScale: 3 });
    for (let i = 0; i < 16 && trees.length; i++) {
      const tr = trees[Math.floor(r() * trees.length)], a = r() * 6.28, y = tr.base + (tr.top - tr.base) * 0.5;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), mat); body.scale.set(1, 1.35, 1); g.add(body);
      for (let k = 0; k < 4; k++) { const band = new THREE.Mesh(new THREE.TorusGeometry(0.36 - Math.abs(k - 1.5) * 0.06, 0.03, 6, 18), mat); band.rotation.x = Math.PI / 2; band.position.y = -0.3 + k * 0.2; g.add(band); }
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.5, 6), new THREE.MeshStandardMaterial({ color: 0x4a3420 })); stalk.position.y = 0.7; g.add(stalk);
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      const pos = new THREE.Vector3(tr.x + Math.cos(a) * (tr.r + 0.5), y, tr.z + Math.sin(a) * (tr.r + 0.5));
      g.position.copy(pos); this.group.add(g);
      this.nests.push({ i, tree: tr, pos, g, alive: true, fallV: 0, falling: false });
    }
  }
  dropNest(i, by, local) {
    const n = this.nests[i]; if (!n || !n.alive) return;
    n.alive = false; n.falling = true; n.by = by;
    this.audio.play('break', n.pos);
    if (local && this.net?.peer) { const m = { type: 'nest', i, by }; if (this.isHost) this.net.broadcast(m); else this.net.toHost(m); }
  }
  updateSwarms(dt) {
    const W = this.world;
    for (const n of this.nests) {
      if (!n.falling) continue;
      n.fallV += 18 * dt; n.pos.y -= n.fallV * dt; n.g.position.copy(n.pos); n.g.rotation.z += dt * 3;
      const gy = W.heightAt(n.pos.x, n.pos.z);
      if (n.pos.y <= gy + 0.3) {
        n.falling = false; n.g.visible = false;
        // the swarm bursts out
        const pts = new THREE.BufferGeometry(); pts.setAttribute('position', new THREE.BufferAttribute(new Float32Array(150 * 3), 3));
        const cloud = new THREE.Points(pts, new THREE.PointsMaterial({ color: 0x2a2208, size: 0.07 })); cloud.frustumCulled = false; this.group.add(cloud);
        this.swarms.push({ pos: new THREE.Vector3(n.pos.x, gy + 1.2, n.pos.z), life: 14, by: n.by, cloud, buzzT: 0, hitT: 0 });
        this.audio.play('buzz', n.pos, 1.2);
      }
    }
    for (let i = this.swarms.length - 1; i >= 0; i--) {
      const S = this.swarms[i]; S.life -= dt;
      if (S.life <= 0) { this.group.remove(S.cloud); this.swarms.splice(i, 1); continue; }
      // chase the nearest tribute (sprint to outrun them, or dive into water)
      let best = null, bd = 28; for (const t of this.tributes) { if (!t.alive || t.dive) continue; const d = t.pos.distanceTo(S.pos); if (d < bd) { bd = d; best = t; } }
      if (best) { const dir = tmpV.subVectors(best.pos, S.pos).setY(best.pos.y + 1.3 - S.pos.y); const l = dir.length(); if (l > 0.3) S.pos.addScaledVector(dir, Math.min(l, 5.6 * dt) / l); }
      const pa = S.cloud.geometry.attributes.position, tt = U.time.value;
      for (let k = 0; k < pa.count; k++) pa.setXYZ(k, S.pos.x + Math.sin(tt * 9 + k * 1.7) * (0.8 + (k % 5) * 0.2), S.pos.y + Math.sin(tt * 11 + k) * 0.7, S.pos.z + Math.cos(tt * 8 + k * 2.3) * (0.8 + (k % 7) * 0.15));
      pa.needsUpdate = true;
      S.buzzT -= dt; if (S.buzzT <= 0) { S.buzzT = 1.1; this.audio.play('buzz', S.pos); }
      S.hitT -= dt;
      if (S.hitT <= 0) {
        S.hitT = 0.5;
        for (const t of this.tributes) if (t.alive && !t.dive && this.isSim(t) && t.pos.distanceTo(S.pos) < 3.2) this.applyDamage(t, { amt: 3, loc: 'arm', poison: 2, venom: true, from: S.by && S.by !== t.id ? S.by : null, cause: 'was stung to death by a swarm' });
      }
    }
  }

  // ---------------- the fallen, shown in the night sky with the anthem ----------------
  skyTribute(fallen) {
    this.audio.play('gong');
    const frames = [sealTexture(), ...fallen.map(t => portraitTexture(t, this.app.renderer)), sealTexture()];
    this.audio.anthem(frames.length * 3.6 + 5);
    // fixed high in the sky, in the direction you were facing when night fell
    const c0 = this.camera.position, el = 0.5, D = 380, y0 = this.camYaw;
    const pos = new THREE.Vector3(c0.x + Math.sin(y0) * Math.cos(el) * D, c0.y + Math.sin(el) * D, c0.z + Math.cos(y0) * Math.cos(el) * D);
    if (this.sky) this.sky.items.forEach(it => this.group.remove(it.sp));
    this.sky = { t: 0, items: frames.map((tex, k) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, fog: false, depthWrite: false })); sp.scale.set(110, 110, 1); sp.position.copy(pos); sp.renderOrder = -1; this.group.add(sp); return { sp, start: 1.5 + k * 3.6 }; }), yaw: this.camYaw };
  }
  updateSky(dt) {
    if (!this.sky) return;
    const S = this.sky; S.t += dt; let alive = false;
    // projected across the sky: it drifts to stay in front of you wherever you look
    const c = this.camera.position, el = 0.42, D = 320;
    for (const it of S.items) {
      const k = S.t - it.start; const o = k < 0 || k > 4.2 ? 0 : Math.min(1, k / 0.7, (4.2 - k) / 0.7);
      it.sp.material.opacity = o * 0.9; if (k < 4.2) alive = true;
    }
    if (!alive) { S.items.forEach(it => this.group.remove(it.sp)); this.sky = null; }
  }

  // ---------------- tracking kit ----------------
  updatePrints(dt) {
    // every tribute leaves footprints; only the holder of the tracking kit can see them
    for (const t of this.tributes) {
      if (!t.alive || t.swim || t.climb || !t.grounded) continue;
      const v = Math.hypot(t.vel.x, t.vel.z); t.printAcc += v * dt;
      if (t.printAcc > 1.2) { t.printAcc = 0; t.prints.push({ x: t.pos.x, z: t.pos.z, y: t.pos.y, yaw: Math.atan2(t.vel.x, t.vel.z), time: this.time, side: (t.prints.length % 2) ? 1 : -1 }); if (t.prints.length > 70) t.prints.shift(); }
    }
    const me = this.me, show = me.alive && me.tracker;
    if (!this.printMesh) {
      const g = new THREE.CircleGeometry(1, 12); g.scale(0.09, 0.17, 1); g.rotateX(-Math.PI / 2);
      this.printMesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), 600);
      this.printMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(600 * 3), 3); this.printMesh.count = 0; this.printMesh.frustumCulled = false; this.group.add(this.printMesh);
      this.printT = 0;
    }
    this.printMesh.visible = show;
    if (show) {
      this.printT -= dt;
      if (this.printT <= 0) {
        this.printT = 0.25; let k = 0; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
        for (const o of this.tributes) {
          if (o === me || !o.alive || o.pos.distanceTo(me.pos) > 110) continue;
          for (const pr of o.prints) {
            const age = this.time - pr.time; if (age > 80 || k >= 600) continue;
            const ox = Math.cos(pr.yaw) * 0.13 * pr.side, oz = -Math.sin(pr.yaw) * 0.13 * pr.side;
            e.set(0, pr.yaw, 0); q.setFromEuler(e); m.compose(new THREE.Vector3(pr.x + ox, this.world.heightAt(pr.x + ox, pr.z + oz) + 0.04, pr.z + oz), q, new THREE.Vector3(1, 1, 1));
            this.printMesh.setMatrixAt(k, m); this.printMesh.setColorAt(k, c.setRGB(1, 0.55, 0.12).multiplyScalar(Math.max(0.08, 1 - age / 80))); k++;
          }
        }
        this.printMesh.count = k; this.printMesh.instanceMatrix.needsUpdate = true; this.printMesh.instanceColor.needsUpdate = true;
      }
      // sonar ping: the nearest tribute flashes on the minimap
      this.pingT -= dt;
      if (this.pingT <= 0) { this.pingT = 6; const n = this.nearestTribute(me).o; if (n) { this.trackPing = { x: n.pos.x, z: n.pos.z, until: this.time + 2.5 }; } }
    }
  }
  // the lonely forest: an occasional sound when nobody is near
  updateAlone(dt) {
    if (!this.me.alive || this.phase !== 'play') return;
    // once per second, while you're more than 75 m from every other tribute: a 1-in-100 chance of an eerie cue
    this.aloneAcc = (this.aloneAcc || 0) + dt; this.aloneGap = (this.aloneGap || 0) - dt;
    while (this.aloneAcc >= 1) { this.aloneAcc -= 1; if (this.aloneGap <= 0 && this.nearestTribute(this.me).d > 75 && Math.random() < 0.01) { this.aloneGap = 6; this.audio.play('alone'); } }
  }

  // ---------------- training center ----------------
  setupTraining() {
    const TX = 30, TZ = -40, W = this.world, me = this.me;
    this.phase = 'play'; this.time = 0;
    for (const t of this.tributes) if (t !== me) { t.alive = false; t.model.obj.visible = false; }
    me.pos.set(TX, W.heightAt(TX, TZ), TZ); me.yaw = 0; this.camYaw = 0;
    this.tg = { score: 0, time: 120, done: false, targets: [], refillT: 15 };
    // weapon rack
    const rack = ['sword', 'spear', 'hatchet', 'knife', 'mace', 'bow', 'tknife', 'baxe', 'trident'];
    const list = rack.map((t, i) => ({ it: { k: 'w', t, n: t === 'tknife' ? 8 : 1 }, p: [TX - 6 + i * 1.5, TZ - 3] }));
    list.push({ it: { k: 'a', t: 'arrow', n: 30 }, p: [TX + 1.5, TZ - 1.8] });
    this.spawnItems(list);
    // straw dummies (one moves on a rail)
    const straw = new THREE.MeshStandardMaterial({ color: 0xc9a75a, roughness: 0.95, map: surfaceTex('fur'), bumpMap: surfaceTex('fur'), bumpScale: 2 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a3d22, roughness: 0.9 }), rope = new THREE.MeshStandardMaterial({ color: 0x3a2a18, roughness: 1 });
    const mkDummy = (x, z, move) => {
      const g = new THREE.Group();
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 1.0, 10), wood); post.position.y = 0.5; g.add(post);
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.5, 6, 14), straw); body.position.y = 1.3; g.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), straw); head.position.y = 1.85; g.add(head);
      const arms = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.9, 4, 10), straw); arms.rotation.z = Math.PI / 2; arms.position.y = 1.5; g.add(arms);
      for (const y of [1.05, 1.3, 1.55]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.015, 6, 20), rope); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
      g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      const y = W.heightAt(x, z); g.position.set(x, y, z); this.group.add(g);
      const d = { isDummy: true, alive: true, pos: g.position, yaw: Math.PI, obj: g, wob: 0, move, x0: x, ph: Math.random() * 6 };
      this.dummies.push(d);
    };
    for (let i = 0; i < 5; i++) mkDummy(TX - 6 + i * 3, TZ + 8 + (i % 2) * 2.5);
    mkDummy(TX, TZ + 15, true);
    // archery targets at 15, 25 and 35 m
    const ringCols = [0xf2efe6, 0x1d1d1d, 0x2f6fd0, 0xd0342c, 0xf0c030];
    for (const [dx, dist] of [[-8, 15], [2, 25], [11, 35]]) {
      const x = TX + dx, z = TZ + dist, y = W.heightAt(x, z), g = new THREE.Group();
      for (const s of [-0.55, 0.55]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 8), wood); leg.position.set(s, 1.0, -0.15); leg.rotation.x = -0.15; g.add(leg); }
      ringCols.forEach((c, i) => { const r = 0.8 * (1 - i * 0.2); const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.08 + i * 0.01, 32), new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })); disc.rotation.x = Math.PI / 2; disc.position.set(0, 1.5, 0.0 - i * 0.006); g.add(disc); });
      g.traverse(o => { if (o.isMesh) o.castShadow = true; });
      g.position.set(x, y, z); g.lookAt(TX, y, TZ); this.group.add(g);
      const n = new THREE.Vector3(TX - x, 0, TZ - z).normalize();
      this.tg.targets.push({ c: new THREE.Vector3(x, y + 1.5, z), n, r: 0.8 });
    }
  }
  dummyHit(o, d, attacker) {
    o.wob = 1; this.audio.play('hit', o.pos, 0.8);
    this.particles.emit(tmpV.copy(o.pos).setY(o.pos.y + 1.4), 8, 0xd8c070, 2.5, 0.03, 0.8, 8);
    if (attacker === this.me && this.tg && !this.tg.done) { const pts = Math.round(d.amt * (d.loc === 'head' ? 1.5 : 1) * (o.move ? 1.5 : 1)); this.tg.score += pts; this.hud.hitmark(false); }
  }
  targetHit(p, prev) {
    for (const T of this.tg.targets) {
      const a0 = tmpV.subVectors(prev, T.c).dot(T.n), a1 = tmpV2.subVectors(p.pos, T.c).dot(T.n);
      if (a0 > 0 && a1 <= 0) {
        const hp = prev.clone().lerp(p.pos, a0 / (a0 - a1)), r = hp.distanceTo(T.c);
        if (r < T.r) {
          const pts = r < 0.12 ? 50 : r < 0.28 ? 35 : r < 0.45 ? 25 : r < 0.62 ? 15 : 8;
          if (p.owner === this.me.id && !this.tg.done) { this.tg.score += pts; this.hud.hitmark(pts >= 35); }
          this.audio.play('thunk', hp); p.pos.copy(hp); p.mesh.position.copy(hp); p.stuck = true; p.life = 30;
          this.projs.push(p); // keep it stuck in the target
          return true;
        }
      }
    }
    return false;
  }
  updateTraining(dt) {
    const T = this.tg; if (!T) return;
    for (const d of this.dummies) {
      if (d.move) d.pos.x = d.x0 + Math.sin(this.time * 0.8 + d.ph) * 6, d.pos.y = this.world.heightAt(d.pos.x, d.pos.z);
      d.wob = Math.max(0, d.wob - dt * 1.8); d.obj.rotation.x = Math.sin(this.time * 18) * 0.25 * d.wob;
    }
    this.me.hunger = this.me.thirst = this.me.energy = 100; this.me.hp = 100; this.me.inj.bleed = 0;
    T.refillT -= dt; if (T.refillT <= 0) { T.refillT = 15; if (this.me.inv.ammo.arrow < 10) this.me.inv.ammo.arrow += 10; }
    if (!T.done) {
      T.time -= dt;
      const el = document.getElementById('trainHud');
      if (el) { el.classList.remove('hidden'); const s = Math.max(0, Math.ceil(T.time)); el.innerHTML = `<b>TRAINING</b><span>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</span><span>Score <b>${T.score}</b></span>`; }
      if (T.time <= 0) { T.done = true; this.audio.play('bell'); document.exitPointerLock(); this.app.trainingDone(T.score); }
    }
  }
  showResults(w) {
    const el = (id) => document.getElementById(id);
    if (w === this.me) { el('endTitle').textContent = 'Victor of the Wildwood'; el('endSub').textContent = 'You outlasted every other tribute.'; }
    else { el('endTitle').textContent = w ? `${w.name} is the Victor` : 'No one survived'; el('endSub').textContent = this.me.alive ? '' : el('endSub').textContent; }
    el('endStats').innerHTML = `<div><b>#${w === this.me ? 1 : this.me.place || 2}</b>Placement</div><div><b>${this.me.kills}</b>Kills</div><div><b>${fmtTime(Math.max(0, this.time))}</b>Match length</div><div><b>${w ? w.kills : 0}</b>Victor's kills</div>`;
    el('spectateBtn').classList.add('hidden');
    el('endScreen').classList.add('show');
  }
  startSpectate() { document.getElementById('endScreen').classList.remove('show'); this.nextSpectate(); this.app.renderer.domElement.requestPointerLock(); }
  nextSpectate() {
    const alive = this.tributes.filter(t => t.alive);
    if (!alive.length) return;
    const i = this.spectating ? (alive.indexOf(this.spectating) + 1) % alive.length : 0;
    this.spectating = alive[i];
    document.getElementById('spectateBar').classList.remove('hidden');
    document.getElementById('specName').textContent = this.spectating.name;
  }

  // ---------------- items & interaction ----------------
  // ---------------- weapon racks and supply crates at the Cornucopia ----------------
  buildCache() {
    const W = this.world, racks = [], crates = []; this.cacheCols = [];
    if (W.biome === 'desert') { // on the ship's deck, along the rails
      for (const [lx, side] of [[-5, 1], [-5, -1], [5, 1], [5, -1]]) { const lz = side * (hullHW(lx) - 1.1), [x, z] = shipWorld(lx, lz); racks.push({ x, z, yaw: 0.4 + (side > 0 ? Math.PI : 0) }); }
      for (const [lx, lz] of [[-9, 0.5], [9.5, -0.6], [1.5, 2.2]]) { const [x, z] = shipWorld(lx, lz); crates.push({ x, z }); }
      for (const a of [0.9, 2.6, 4.2, 5.6]) { let d = 38; while (d < 60 && W.waterDepth(Math.cos(a) * d, Math.sin(a) * d) > 0) d += 2; crates.push({ x: Math.cos(a) * (d + 2), z: Math.sin(a) * (d + 2) }); }
    } else { // an arc of racks in front of the horn's mouth, crates scattered among the supplies
      for (const a of [-0.95, -0.42, 0.42, 0.95]) { const x = -6 + Math.cos(Math.PI + a) * 10.5, z = Math.sin(Math.PI + a) * 10.5; racks.push({ x, z, yaw: Math.atan2(x + 6, z) }); }
      for (const [a, d] of [[2.2, 15], [-2.3, 16], [2.75, 19], [-2.8, 18.5], [1.5, 13], [-1.45, 13.5], [3.12, 23]]) crates.push({ x: -6 + Math.cos(a) * d, z: Math.sin(a) * d });
    }
    const wood = new THREE.MeshStandardMaterial({ color: 0x6e4a2a, roughness: 0.85 }), dark = new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.9 }), iron = new THREE.MeshStandardMaterial({ color: 0x4d5257, metalness: 0.8, roughness: 0.5 });
    const box = (w, h, d, m, x, y, z, p) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; p.add(o); return o; };
    this.racks = racks.map((rk) => {
      const g = new THREE.Group(), y = W.heightAt(rk.x, rk.z); g.position.set(rk.x, y, rk.z); g.rotation.y = rk.yaw;
      for (const sx of [-0.95, 0.95]) { box(0.09, 1.55, 0.09, wood, sx, 0.77, -0.28, g); box(0.09, 0.09, 0.7, dark, sx, 0.05, -0.1, g); }
      box(2.0, 0.08, 0.08, wood, 0, 1.22, -0.28, g); box(2.0, 0.07, 0.07, wood, 0, 0.14, 0.12, g);
      for (let i = 0; i < 5; i++) box(0.05, 0.05, 0.12, iron, -0.8 + i * 0.4, 1.22, -0.2, g);
      this.group.add(g); this.cacheCols.push(W.addCollider(rk.x - Math.sin(rk.yaw) * 0.25, rk.z - Math.cos(rk.yaw) * 0.25, 0.35, y + 1.5, 'h'));
      const fx = Math.sin(rk.yaw), fz = Math.cos(rk.yaw), sx = Math.cos(rk.yaw), sz = -Math.sin(rk.yaw);
      return { ...rk, slots: [-0.6, -0.2, 0.2, 0.6].map(o => ({ x: rk.x + sx * o + fx * 0.08, z: rk.z + sz * o + fz * 0.08 })) };
    });
    const plank = new THREE.MeshStandardMaterial({ color: 0x8a6239, roughness: 0.85 });
    this.crates = crates.map((c, i) => {
      const y = W.heightAt(c.x, c.z), g = new THREE.Group(); g.position.set(c.x, y, c.z); g.rotation.y = Math.atan2(-6 - c.x, -c.z) + Math.PI;
      box(1.1, 0.7, 0.75, plank, 0, 0.35, 0, g);
      for (const sx of [-0.5, 0.5]) box(0.07, 0.72, 0.78, iron, sx, 0.36, 0, g);
      const lid = new THREE.Group(); lid.position.set(0, 0.7, -0.375); g.add(lid);
      box(1.14, 0.1, 0.79, plank, 0, 0.05, 0.375, lid); box(0.08, 0.11, 0.8, iron, -0.5, 0.05, 0.375, lid); box(0.08, 0.11, 0.8, iron, 0.5, 0.05, 0.375, lid); box(0.16, 0.14, 0.04, iron, 0, -0.02, 0.78, lid);
      this.group.add(g); this.cacheCols.push(W.addCollider(c.x, c.z, 0.62, y + 0.85, 'h'));
      return { id: i, x: c.x, z: c.z, y, yaw: g.rotation.y, open: false, lid, openT: 0 };
    });
  }
  openCrate(id) {
    const c = this.crates?.[id]; if (!c || c.open) return false;
    c.open = true; this.audio.play('crateOpen', tmpV.set(c.x, c.y + 0.6, c.z)); return true;
  }
  hostOpenCrate(id) {
    if (!this.openCrate(id)) return;
    this.net?.broadcast({ type: 'crate', id });
    const c = this.crates[id], r = this.rand, fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), out = [];
    const roll = () => { const x = r(); return x < 0.32 ? rollWeapon(r, r() < 0.3 ? 'high' : 'mid') : x < 0.47 ? { k: 'r', t: r() < 0.25 ? 'ishield' : 'wshield', n: 1 } : x < 0.6 ? { k: 'r', t: r() < 0.5 ? 'leather' : 'helmet', n: 1 } : x < 0.8 ? { k: 'p', t: 'pack', n: 1, items: packContents(r, true) } : rollSupply(r, true); };
    const n = 2 + (r() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) { const it = roll(), s = (i - (n - 1) / 2) * 0.55; out.push({ it, p: [c.x + fx * 1.0 + fz * s, c.z + fz * 1.0 - fx * s] }); const am = it.k === 'w' && ammoFor(it.t, r); if (am) out.push({ it: am, p: [c.x + fx * 1.4 + fz * s, c.z + fz * 1.4 - fx * s] }); }
    this.spawnItems(out);
  }
  updateCrates(dt) {
    for (const c of this.crates || []) {
      if (c.open && c.openT < 1) { c.openT = Math.min(1, c.openT + dt * 2.2); const e = 1 - Math.pow(1 - c.openT, 3); c.lid.rotation.x = -1.95 * e - Math.sin(c.openT * Math.PI) * 0.15; }
      // bots near a closed crate pry it open
      if (!c.open && this.isHost && this.phase === 'play') for (const t of this.tributes) if (t.bot && t.alive && !t.channel && Math.hypot(t.pos.x - c.x, t.pos.z - c.z) < 1.8 && Math.random() < dt * 0.6) { this.hostOpenCrate(c.id); break; }
    }
  }
  spawnInitialLoot() {
    // Everything starts at the Cornucopia — there are no supply crates in the woods.
    const r = this.rand, out = [];
    const near = (rad0, rad1) => { const a = r() * Math.PI * 2, d = rad0 + r() * (rad1 - rad0); return [Math.cos(a) * d, Math.sin(a) * d]; };
    out.push({ it: { k: 'k', t: 'tracker', n: 1 }, p: [-2.2, 0.2] }); // one tracking kit, deep in the mouth of the horn
    // weapon racks: the best weapons stand on the racks around the horn, with shields
    this.racks.forEach((rk, ri) => rk.slots.forEach((sl, si) => {
      const it = si === 3 && ri % 2 === 1 ? { k: 'r', t: ri === 1 ? 'ishield' : 'wshield', n: 1 } : rollWeapon(r, ri < 2 ? 'high' : 'mid');
      out.push({ it, p: [sl.x, sl.z], o: { rack: 1, yaw: rk.yaw } });
      const am = it.k === 'w' && ammoFor(it.t, r); if (am) out.push({ it: am, p: [sl.x + Math.sin(rk.yaw) * 0.9, sl.z + Math.cos(rk.yaw) * 0.9] });
    }));
    out.push({ it: { k: 'r', t: 'scale', n: 1 }, p: [-5, 1.2] }, { it: { k: 'r', t: 'helmet', n: 1 }, p: [-4, -1.5] });
    for (let i = 0; i < 3; i++) out.push({ it: { k: 'r', t: i === 2 ? 'helmet' : 'leather', n: 1 }, p: near(8, 16) });
    for (let i = 0; i < 6; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, true) }, p: [-6 + r() * 4, (r() - 0.5) * 6] });
    for (let i = 0; i < 2; i++) { const w = rollWeapon(r, 'mid'); const p = near(9, 20); out.push({ it: w, p }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [p[0] + 0.5, p[1] - 0.5] }); }
    out.push({ it: { k: 'r', t: 'wshield', n: 1 }, p: near(12, 22) });
    for (let i = 0; i < 9; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, false) }, p: near(10, 22) });
    for (let i = 0; i < 22; i++) out.push({ it: rollSupply(r), p: near(6, 22) });
    for (let i = 0; i < 8; i++) out.push({ it: rollSupply(r), p: near(22, 32) });
    // desert: weapons and supplies drift on the oasis around the ship
    if (this.world.biome === 'desert') {
      const W = this.world, wet = (n, make) => { for (let k = 0, tries = 0; k < n && tries < 400; tries++) { const p = near(8, 29); if (W.waterDepth(p[0], p[1]) < 1.2) continue; out.push({ it: make(), p, float: true }); k++; } };
      wet(5, () => rollWeapon(r, r() < 0.3 ? 'high' : 'mid')); wet(6, () => ({ k: 'p', t: 'pack', n: 1, items: packContents(r, false) })); wet(9, () => rollSupply(r));
    }
    this.spawnItems(out);
  }
  spawnItems(list) {
    list = list.map(o => ({ ...o })); // positions may be adjusted below
    const add = [];
    // desert: anything that would fall into the oasis is set on the ship's deck instead
    if (this.world.biome === 'desert') for (const o of list) if (!o.float && !o.o && this.world.waterDepth(o.p[0], o.p[1]) > 0.2 && Math.hypot(o.p[0], o.p[1]) < 40) o.p = deckPoint(this.rand);
    for (const { it, p, o } of list) {
      const id = 'i' + (this.itemSeq++);
      this.addItem(id, it, p[0], p[1], o);
      add.push({ id, it, p: [r2(p[0]), r2(p[1])], o });
    }
    if (add.length) this.net?.broadcast({ type: 'itemAdd', list: add });
  }
  requestDrop(list) { if (this.isHost) this.spawnItems(list); else this.net?.toHost({ type: 'drop', list }); }
  addItem(id, it, x, z, o = null) {
    if (this.items.has(id)) return;
    const W = this.world, rack = !!(o && o.rack), float = !rack && W.waterDepth(x, z) > 0.3, y = float ? -0.04 : W.heightAt(x, z);
    let mesh;
    if (rack) { // standing on a weapon rack, leaning back against the crossbar
      mesh = new THREE.Group(); const m = it.k === 'r' ? buildShieldMesh(it.t) : _bwm(it.t);
      if (it.k === 'r') { m.position.set(0, 0.36, 0); m.rotation.x = -0.25; } else { m.rotation.x = -0.27; m.position.y = it.t === 'spear' || it.t === 'trident' ? 0.4 : WEAPONS[it.t]?.kind === 'bow' ? 0.72 : 0.06; }
      mesh.add(m); mesh.rotation.y = o.yaw;
    } else mesh = buildItemMesh(it);
    const ring = new THREE.Mesh(RING_GEO, RING_MAT); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; mesh.add(ring); if (rack) ring.visible = false;
    mesh.position.set(x, y + 0.02, z); if (!rack) mesh.rotation.y = Math.random() * 6.28;
    this.group.add(mesh);
    if (float) ring.visible = false; // things bob on the surface instead
    this.items.set(id, { id, it, pos: mesh.position, mesh, ring, float, ph: Math.random() * 6.28 });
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
      if (t.inv.w.filter(x => x.t !== 'arrow').length >= 5) { let idx = t.inv.sel > 0 && t.inv.w[t.inv.sel].t !== 'arrow' ? t.inv.sel : t.inv.w.findIndex((x, i) => i > 0 && x.t !== 'arrow'); this.dropWeapon(t, idx); }
      t.inv.w.push({ t: it.t, n: it.n || 1 });
      if (t.inv.sel === 0 || t.bot) t.inv.sel = t.inv.w.length - 1;
      if (it.t === 'crossbow') t.loaded = false;
      if (t.bot) this.botBestWeapon(t, 5);
    } else if (it.k === 'a') t.inv.ammo[it.t] = (t.inv.ammo[it.t] || 0) + it.n;
    else if (it.k === 'r') {
      const def = ARMOR[it.t], slot = def.slot, old = t.armor[slot];
      if (old) this.requestDrop([{ it: { k: 'r', t: old.t, n: 1, dur: old.dur }, p: [t.pos.x + 0.8, t.pos.z] }]);
      t.armor[slot] = { t: it.t, dur: it.dur ?? def.dur };
    }
    else if (it.k === 'k') { t.tracker = true; }
    else if (it.k === 'p') { for (const x of it.items || []) this.grant(t, x); if (me) this.hud.announce('', 'Supply pack: ' + (it.items || []).map(itemLabel).join(', '), 3); this.audio.play('pickup', t.pos); return; }
    else if (it.t === 'canteen') t.inv.canteen = 3;
    else t.inv.c[it.t] = (t.inv.c[it.t] || 0) + (it.n || 1);
    this.picked(t, it);
  }
  picked(t, it) {
    if (this.isSim(t) && !t.climb && !t.swim) t.pickT = 0.5; if (t === this.me) { this.audio.play('pickup'); this.hud.announce('', 'Picked up ' + itemLabel(it), 1.6); } }
  dropWeapon(t, idx) {
    const w = t.inv.w[idx]; if (!w || w.t === 'fists' || w.t === 'arrow') return;
    this.removeWeapon(t, idx);
    const a = t.yaw; this.requestDrop([{ it: { k: 'w', t: w.t, n: w.n }, p: [t.pos.x + Math.sin(a) * 1.0, t.pos.z + Math.cos(a) * 1.0] }]);
  }
  findInteraction() {
    const t = this.me, p = t.pos; let best = null, bd = 2.4;
    this.interactPrompt = null; this.interactAction = null;
    if (t.sleeping) { this.interactPrompt = { k: 'Z', text: 'Wake up' }; return; }
    if (t.climb) { this.interactPrompt = t.climb.perched ? { k: 'Z', text: 'Sleep in the branches · S climb down · T let go' } : { k: 'W/S', text: 'Climb up / down · T let go' }; return; }
    for (const i of this.items.values()) { const d = Math.hypot(i.pos.x - p.x, i.pos.z - p.z); if (d < bd && Math.abs(i.pos.y - p.y) < 2) { bd = d; best = i; } }
    if (best) {
      const id = best.id;
      this.interactPrompt = 'Pick up ' + itemLabel(best.it);
      this.interactAction = () => { if (this.isHost) this.hostPickup(t, id); else this.net.toHost({ type: 'pick', id }); };
      return;
    }
    for (const cr of this.crates || []) if (!cr.open && Math.hypot(cr.x - p.x, cr.z - p.z) < 1.9 && Math.abs(cr.y - p.y) < 1.5) {
      this.interactPrompt = 'Pry open the crate';
      this.interactAction = () => { if (t.channel) return; t.channel = { key: 'crate', t: 0, dur: 1.3, label: 'Prying the lid', crate: cr.id }; this.audio.play('crate', t.pos, 0.6); };
      return;
    }
    for (const a of this.animals) if (!a.alive && !a.taken && a.pos.distanceTo(p) < 2.4) {
      const n = { rabbit: 1, deer: 3, boar: 2 }[a.kind];
      this.interactPrompt = `Butcher the ${a.kind} (+${n} meat)`;
      this.interactAction = () => { if (t.channel) return; t.channel = { key: 'butcher', t: 0, dur: a.kind === 'rabbit' ? 1.2 : 3, label: 'Butchering', animal: a }; this.audio.play('bandage', t.pos); };
      return;
    }
    const fire = this.nearFire(p, 3);
    if (fire && t.inv.c.meat > 0) {
      this.interactPrompt = `Cook ${t.inv.c.meat} raw meat`;
      this.interactAction = () => { if (!t.channel) t.channel = { key: 'cook', t: 0, dur: 3.5, label: 'Cooking meat' }; };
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
      if (rock) { this.interactPrompt = 'Gather stones'; this.interactAction = () => { if (t.channel) return; t.channel = { key: 'stones', t: 0, dur: 1.5, label: 'Gathering stones' }; }; return; }
    }
    if (t.grounded && this.world.nearestTree(p.x, p.z, 1.1)) this.interactPrompt = { k: 'T', text: 'Climb tree' };
  }
  eatBerries(t, b) {
    if (t.channel || !b.has) return;
    this.world.setBerries(b, false); b.regrow = 150;
    t.channel = { key: 'berries', t: 0, dur: 1.4, label: 'Eating berries', berry: b.type };
  }
  useItem(t, key) {
    if (!t.alive || t.channel || t.sleeping || (t.action && t.action.kind !== 'reload')) return;
    const c = t.inv.c, I = t.inv;
    const say = (s) => { if (t === this.me) this.hud.announce('', s, 1.5); };
    let k = key;
    if (key === 'quickheal') k = I.c.bandage > 0 && t.inj.bleed > 0 ? 'bandage' : I.c.splint > 0 && t.inj.leg ? 'splint' : I.c.medkit > 0 && (t.hp < 75 || t.inj.poison > 0 || t.inj.infect > 0.1 || t.inj.bleed > 0) ? 'medkit' : I.c.bandage > 0 && t.hp < 95 ? 'bandage' : null;
    if (key === 'food') k = ['cooked', 'bread', 'jerky', 'apple', 'meat'].find(f => c[f] > 0) || null;
    if (!k) { say(key === 'food' ? 'You have no food.' : 'Nothing useful to treat with.'); return; }
    if (k === 'campfire') {
      if (t.climb || t.swim || !t.grounded) return;
      if (this.world.waterDepth(t.pos.x, t.pos.z) > 0) { say('Too wet to build a fire here.'); return; }
      t.channel = { key: 'campfire', t: 0, dur: 4, label: 'Building a campfire' }; this.audio.play('bandage', t.pos); return;
    }
    if (k === 'canteen') { if (I.canteen <= 0) { say(I.canteen < 0 ? 'You have no canteen.' : 'Your canteen is empty.'); return; } }
    else if (k !== 'water' && !(c[k] > 0)) return;
    if (k === 'splint' && !t.inj.leg) { say('Your legs are fine.'); return; }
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
      case 'water':
        t.thirst = Math.min(100, t.thirst + 35);
        if (t.inv.canteen >= 0) t.inv.canteen = 3;
        break;
      case 'crate': if (this.isHost) this.hostOpenCrate(ch.crate); else this.net?.toHost({ type: 'crate', id: ch.crate }); break;
      case 'stones': t.inv.ammo.stone += 4; this.picked(t, { k: 'a', t: 'stone', n: 4 }); break;
      case 'berries':
        if (ch.berry === 'poison') { I.poison += 38; t.hunger = Math.min(100, t.hunger + 5); msg('Those berries were poisonous!'); }
        else { t.hunger = Math.min(100, t.hunger + 13); t.thirst = Math.min(100, t.thirst + 3); }
        break;
      case 'butcher': {
        const a = ch.animal; if (!a || a.taken) break;
        a.taken = true; a.obj.visible = false; a.respawnT = 120;
        const n = { rabbit: 1, deer: 3, boar: 2 }[a.kind]; c.meat += n; this.picked(t, { k: 'c', t: 'meat' }); msg(`+${n} raw meat. Cook it at a campfire (B to build one).`);
        break;
      }
      case 'cook': { const n = c.meat; c.meat = 0; c.cooked += n; msg(`Cooked ${n} meat.`); this.audio.play('ignite', t.pos, 0.5); break; }
      case 'campfire': {
        const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), x = t.pos.x + fx * 1.4, z = t.pos.z + fz * 1.4;
        const id = (this.isHost ? 'h' : this.myId) + '-' + (this.fireSeq++);
        this.addFire(id, x, z); const m = { type: 'fire', id, x: r2(x), z: r2(z) };
        if (this.isHost) this.net?.broadcast(m); else this.net?.toHost(m);
        msg('Your fire crackles to life. Its smoke can be seen from far away.');
        break;
      }
      default: {
        const d = CONSUMABLES[ch.key];
        if (d && c[ch.key] > 0) { c[ch.key]--; t.hunger = Math.min(100, t.hunger + (d.food || 0)); t.thirst = Math.min(100, t.thirst + (d.water || 0)); if (ch.key === 'meat' && Math.random() < 0.3) { I.poison += 12; msg('The raw meat made you sick.'); } }
      }
    }
  }
  updateItems(dt) {
    const s = 1 + Math.sin(U.time.value * 3) * 0.12;
    for (const i of this.items.values()) i.ring.scale.setScalar(s);
    for (const b of this.world.berryBushes) if (!b.has && b.regrow > 0) { b.regrow -= dt; if (b.regrow <= 0) this.world.setBerries(b, true); }
  }

  // ---------------- campfires ----------------
  addFire(id, x, z) {
    if (this.fires.has(id)) return;
    const obj = this.world.makeCampfire(x, z); this.group.add(obj);
    this.fires.set(id, { id, x, z, obj, life: 150 });
    this.audio.play('ignite', obj.userData.pos);
  }
  nearFire(p, d) { for (const f of this.fires.values()) if (Math.hypot(f.x - p.x, f.z - p.z) < d) return f; return null; }
  updateFires(dt) {
    let best = null, bd = 60;
    const cam = this.camera.position;
    for (const [id, f] of this.fires) {
      f.life -= dt;
      if (f.life <= 0) { this.group.remove(f.obj); this.fires.delete(id); continue; }
      const d = Math.hypot(f.x - cam.x, f.z - cam.z); if (d < bd) { bd = d; best = f; }
    }
    const L = this.world.fireLight;
    if (best) { L.position.copy(best.obj.userData.pos).y += 0.6; L.intensity = 40 * Math.min(1, best.life / 10) * (0.85 + Math.random() * 0.3); L.distance = 28; }
    else L.intensity = 0;
  }

  // ---------------- remote tributes ----------------
  remoteUpdate(t, dt) {
    const R = t.remote;
    if (!t.alive) t.deadT += dt;
    const k = 1 - Math.exp(-dt * 12);
    t.prevPos.copy(t.pos);
    t.pos.lerp(R.p, k); if (t.pos.distanceTo(R.p) > 8) t.pos.copy(R.p);
    t.yaw += angDiff(t.yaw, R.yaw) * k; t.pitch += (R.pitch - t.pitch) * k;
    t.vel.subVectors(t.pos, t.prevPos).divideScalar(Math.max(dt, 1e-3));
    t.crouch = !!(R.flags & 1); t.block = !!(R.flags & 2); t.swim = !!(R.flags & 4); t.grounded = !!(R.flags & 16); t.aiming = !!(R.flags & 32);
    t.sleeping = !!(R.flags & 256);
    t.knockT = R.flags & 2048 ? 1 : 0; t.charge = R.flags & 4096 ? 0.8 : 0; t.throwAimT = R.flags & 8192 ? 0.5 : 0; t.flinchT = R.flags & 16384 ? 0.2 : 0;
    if (R.flags & 32768) { if (!t.rRoll) t.rRoll = this.time; } else t.rRoll = 0;
    t.dive = !!(R.flags & 65536); t.camo = R.flags & 131072 ? 1 : 0;
    t.draw = R.draw;
    if (R.anim) { R.at += dt / Math.max(0.1, R.dur); if (R.at > 1) R.anim = 0; }
    if (t.inv.w[0].t !== R.wt) t.inv.w = [{ t: R.wt, n: 1 }];
    t.inv.sel = 0;
    t.stepAcc += Math.hypot(t.vel.x, t.vel.z) * dt;
    if (t.stepAcc > 1.8 && t.grounded && t.alive) { t.stepAcc = 0; this.audio.play('step', t.pos, t.crouch ? 0.3 : 1); }
  }
  animate(t, dt) {
    const m = t.model, R = t.remote, sim = this.isSim(t);
    m.setWeapon(t.weapon.t); m.setCamo(t.camo > 0);
    if (sim) m.setArmor(t.armor.body?.t || '', !!t.armor.head, t.armor.shield?.t || ''); else m.setArmor(R.armor || '', !!R.helmet, R.shield || '');
    m.obj.position.copy(t.pos); m.obj.rotation.y = t.yaw;
    m.blob.visible = t.alive && !t.swim; m.blob.position.y = this.world.heightAt(t.pos.x, t.pos.z) - t.pos.y + 0.03;
    const climbing = sim ? !!((t.climb && !t.climb.perched) || t.onLadder) : !!(R.flags & 512), perched = sim ? t.perched : !!(R.flags & 1024);
    const sp = climbing || perched ? 0 : Math.hypot(t.vel.x, t.vel.z);
    const a = sim ? t.action : (R.anim ? { anim: R.anim, t: R.at } : null);
    m.update(dt, {
      speed: t.alive && !t.sleeping && !(t.rollT > 0) && !t.rRoll && !(t.knockT > 0) ? sp : 0, grounded: t.grounded || climbing || perched, crouch: t.crouch, sprint: sp > 6.5, swim: t.swim,
      action: a ? a.anim : null, actionT: a ? a.t : 0, block: t.block, draw: t.draw, aiming: t.aiming, pitch: t.pitch,
      deathDir: t.deathDir, land: t.landT > 0 ? t.landT / 0.35 : 0, pick: t.pickT > 0 ? t.pickT / 0.5 : 0, kneel: sim && t.channel && (t.channel.key === 'water' || t.channel.key === 'butcher' || t.channel.key === 'cook' || t.channel.key === 'campfire'),
      dead: !t.alive, deadT: t.deadT, limp: t.inj.leg, channel: sim ? !!t.channel : !!(R.flags & 64), hasAmmo: sim ? (t.inv.ammo[t.wdef.ammo] > 0) : !!(R.flags & 128),
      climb: climbing, climbMove: sim ? !!t.climb?.moving : Math.abs(t.vel.y) > 0.2, perch: perched, sleep: t.sleeping && t.alive,
      roll: sim ? (t.rollT > 0 ? 1 - t.rollT / 0.55 : -1) : (t.rRoll ? Math.min(0.999, (this.time - t.rRoll) / 0.55) : -1),
      emote: t.alive && (sim ? !!t.emote : !!(R.flags & 262144)), dive: t.alive && (sim ? !!t.dive : !!(R.flags & 65536)), knock: t.alive && t.knockT > 0, charge: t.charge > 0.3 ? Math.min(1, (t.charge - 0.3) / 0.5) : 0, throwAim: t.throwAimT > 0.1, flinch: t.flinchT > 0 ? 1 : 0,
    });
    const wm = m.weapon; if (wm && wm.userData.string) { const pos = wm.userData.string.geometry.attributes.position; pos.setZ(1, -wm.userData.D - t.draw * 0.42); pos.needsUpdate = true; }
    const dc = t.pos.distanceTo(this.camera.position);
    m.mesh.castShadow = dc < 60; m.obj.visible = dc < 330;
  }
  separate() {
    const L = this.tributes;
    // safety net: a tribute whose position ever becomes invalid goes back to its last good spot
    for (const t of L) { const p = t.pos; if (Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z)) (t.lastGood || (t.lastGood = new THREE.Vector3())).copy(p); else { p.copy(t.lastGood || new THREE.Vector3(0, this.world.heightAt(0, 50), 50)); t.vel.set(0, 0, 0); } }
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
      const a = L[i], b = L[j]; if (!a.alive || !b.alive || a.climb || b.climb) continue;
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
    const B = t.brain, c = blankCtrl(), p = t.pos; c.instant = true;
    if (this.phase === 'countdown') return c;
    B.think -= dt; B.react -= dt; B.blockT -= dt; B.useCd -= dt;
    if (B.think <= 0) { B.think = 0.25 + Math.random() * 0.2; this.botDecide(t); }
    // sleeping / climbing behaviour
    if (t.sleeping) { if (B.mode === 'fight' || B.mode === 'flee' || t.energy > 97) this.toggleSleep(t); return c; }
    if (t.climb) {
      const threatened = B.enemy && !B.enemy.isMutt && B.mode === 'fight';
      if (!t.climb.perched) { c.f = B.wantSleep || (B.enemy && B.enemy.isMutt) ? 1 : -1; }
      else if (B.wantSleep && t.energy < 95 && !threatened) { this.toggleSleep(t); }
      else if (B.enemy && B.enemy.isMutt && B.enemy.alive) { c.faceYaw = Math.atan2(B.enemy.pos.x - p.x, B.enemy.pos.z - p.z); c.aimPoint = B.enemy.pos.clone().setY(B.enemy.pos.y + 0.7); if (t.wdef.kind === 'bow') c.attack = t.draw < 0.9; }
      else c.f = -1;
      return c;
    }
    let goal = B.goal, sprint = false;
    const e = B.enemy;
    if (B.mode === 'fight' && e && e.alive !== false) {
      const dx = e.pos.x - p.x, dz = e.pos.z - p.z, dist = Math.hypot(dx, dz);
      const w = t.wdef;
      c.faceYaw = Math.atan2(dx, dz);
      const ranged = w.kind !== 'melee';
      const tgtY = e.pos.y + (e.isMutt ? 0.7 : e.crouch || e.perched ? 0.9 : 1.2);
      if (ranged) {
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
        const etree = !e.isMutt && this.upTree(e) && e.pos.y - p.y > 1.6 ? this.world.nearestTree(e.pos.x, e.pos.z, 1.5) : null;
        if (etree) {
          const tdx = etree.x - p.x, tdz = etree.z - p.z, td = Math.hypot(tdx, tdz);
          c.faceYaw = Math.atan2(tdx, tdz); B.goalKind = 'tree';
          if (td > etree.r + 1.0) goal = [etree.x, etree.z]; else { goal = null; if (t.cd <= 0 && B.react <= 0) { if (Math.random() < 0.3 && t.stam > 50) c.power = true; else c.attackPressed = true; B.react = 0.3 + Math.random() * 0.4; } }
        } else if (dist > reach) { goal = [e.pos.x, e.pos.z]; sprint = dist > 7 && t.stam > 35; }
        else {
          goal = null; B.strafeT -= dt; if (B.strafeT <= 0) { B.strafeT = 0.6 + Math.random(); B.strafe = Math.random() < 0.5 ? 1 : -1; }
          c.mx = -dz / dist * B.strafe * 0.5; c.mz = dx / dist * B.strafe * 0.5;
          if (dist < 1.0) { c.mx -= dx / dist; c.mz -= dz / dist; }
        }
        const eAttacking = !e.isMutt && (e.action || (e.remote && e.remote.anim) || e.charge > 0.3);
        if (eAttacking && dist < 3.6 && B.blockT <= 0 && Math.random() < this.diff.block * dt * 12) B.blockT = 0.5;
        if (eAttacking && dist < 3.2 && t.stam > 30 && Math.random() < this.diff.block * dt * 3) { c.dodge = true; c.mx = -dz / dist * B.strafe - dx / dist * 0.5; c.mz = dx / dist * B.strafe - dz / dist * 0.5; }
        if (!e.isMutt && e.block && dist < 1.6 && t.cd <= 0 && Math.random() < dt * 2.5) c.grab = true;
        c.block = B.blockT > 0 && w.kind === 'melee';
        if (dist < w.reach * 0.98 && Math.abs(angDiff(t.yaw, c.faceYaw)) < 0.45 && t.cd <= 0 && B.react <= 0 && !c.block && Math.abs(e.pos.y - p.y) < 1.6) { if (t.stam > 50 && (Math.random() < 0.2 || e.block || e.knockT > 0)) c.power = true; else c.attackPressed = true; B.react = this.diff.react * (0.3 + Math.random() * 0.8); }
        if (w.throwable && dist > 7 && dist < 18 && Math.random() < dt * 0.25 && t.inv.w.length > 2) { c.throwPressed = true; c.aimPoint = new THREE.Vector3(e.pos.x, tgtY, e.pos.z); }
        c.aimPoint = c.aimPoint || new THREE.Vector3(e.pos.x, tgtY, e.pos.z);
      }
    } else if (B.mode === 'flee' && e) {
      const dx = p.x - e.pos.x, dz = p.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
      goal = [p.x + dx / d * 30, p.z + dz / d * 30]; sprint = t.stam > 15;
      // pursued by a herder: run toward the nearest tribute instead
      if (e.isMutt && (e.kind === 'herder' || e.zq)) { const nt = this.nearestTribute(t); goal = e.zq ? [this.zone.x, this.zone.z] : nt.o && nt.d < this.zcDist(p) ? [nt.o.pos.x, nt.o.pos.z] : [this.zone.x, this.zone.z]; }
    }
    if (goal) {
      let dx = goal[0] - p.x, dz = goal[1] - p.z; const d = Math.hypot(dx, dz);
      if (d > 0.8) {
        dx /= d; dz /= d;
        let blocked = false;
        this.world.near(p.x + dx * 2, p.z + dz * 2, (col) => { if (blocked) return; const ox = col.x - p.x, oz = col.z - p.z, along = ox * dx + oz * dz; if (along > 0 && along < 3) { const perp = Math.abs(ox * dz - oz * dx); if (perp < col.r + 0.5) blocked = true; } });
        if (blocked && B.goalKind !== 'tree') { const a = 0.9 * B.side; const ndx = dx * Math.cos(a) - dz * Math.sin(a), ndz = dx * Math.sin(a) + dz * Math.cos(a); dx = ndx; dz = ndz; }
        if (B.goalKind !== 'water' && this.world.waterDepth(p.x + dx * 4, p.z + dz * 4) > 0.6 && !t.swim) { const a = 1.3 * B.side; const ndx = dx * Math.cos(a) - dz * Math.sin(a), ndz = dx * Math.sin(a) + dz * Math.cos(a); dx = ndx; dz = ndz; }
        c.mx = dx; c.mz = dz; c.sprint = sprint || (B.goalKind === 'loot' && this.time < 40) || (B.goalKind === 'regroup' && t.stam > 50) || (B.goalKind === 'zone' && t.stam > 20);
        if (B.goalKind === 'tree' && d < 1.6) this.botArrive(t);
      } else if (B.mode !== 'fight') this.botArrive(t);
    }
    B.stuckT += dt;
    if (B.stuckT > 2) { if (B.lastPos.distanceTo(p) < 0.8 && (goal || B.mode === 'fight')) { B.unstickT = 0.8; B.side = -B.side; } B.lastPos.copy(p); B.stuckT = 0; }
    if (B.unstickT > 0) { B.unstickT -= dt; c.jump = Math.random() < 0.1; const a = 1.6 * B.side, mx = c.mx, mz = c.mz; c.mx = mx * Math.cos(a) - mz * Math.sin(a); c.mz = mx * Math.sin(a) + mz * Math.cos(a); }
    return c;
  }
  rerollAim(t, dist) { const e = this.diff.acc * dist * (t.inj.arm ? 1.6 : 1); t.brain.aimErr.set((Math.random() - 0.5) * e, (Math.random() - 0.5) * e * 0.6, (Math.random() - 0.5) * e); t.brain.drawTarget = 0.75 + Math.random() * 0.25; }
  botDecide(t) {
    const B = t.brain, p = t.pos, D = this.diff;
    const c = t.inv.c;
    const threat = this.botThreat(t);
    if (B.useCd <= 0 && !t.channel && !t.climb && (!threat || threat.dist > 18)) {
      if (t.inj.bleed > 0 && c.bandage > 0) { this.useItem(t, 'bandage'); B.useCd = 4; }
      else if (t.inj.leg && c.splint > 0) { this.useItem(t, 'splint'); B.useCd = 5; }
      else if ((t.hp < 55 || t.inj.poison > 8 || t.inj.infect > 0.3) && c.medkit > 0) { this.useItem(t, 'medkit'); B.useCd = 6; }
      else if (t.hunger < 50 && ['cooked', 'bread', 'jerky', 'apple', 'meat'].some(f => c[f] > 0)) { this.useItem(t, 'food'); B.useCd = 2; }
      else if (t.thirst < 50 && t.inv.canteen > 0) { this.useItem(t, 'canteen'); B.useCd = 2; }
    }
    const Z = this.zone, NZ = this.nextZoneC(), dzc = this.zcDist(p), dnz = Math.hypot(p.x - NZ.x, p.z - NZ.z);
    if (dzc > Z.r - 4) { const d = dzc || 1; B.goal = [Z.x + (p.x - Z.x) / d * Z.r * 0.5, Z.z + (p.z - Z.z) / d * Z.r * 0.5]; B.goalKind = 'zone'; B.mode = 'idle'; B.enemy = null; return; }
    const unarmed = t.inv.w.length < 2;
    if (threat && !(this.time < 45 && unarmed && threat.dist > 2.5 && !threat.o.isMutt)) {
      const e = threat.o;
      this.botBestWeapon(t, threat.dist);
      const armed = !unarmed;
      let fight;
      if (e.isMutt && e.kind === 'wisp') fight = false;
      else if (e.isMutt) {
        fight = e.kind === 'herder' ? (armed && t.hp > 70 && B.aggr > 0.9) || threat.dist < 2.5 : (armed || threat.dist < 4);
        // unarmed tributes escape mutts up a tree
        if (!fight && !t.climb && e.kind !== 'herder' && this.world.nearestTree(p.x, p.z, 6)) { const tr = this.world.nearestTree(p.x, p.z, 6); B.goal = [tr.x, tr.z]; B.goalKind = 'tree'; B.enemy = e; B.mode = 'idle'; return; }
      } else fight = (armed && t.hp > 35 && B.aggr * D.aggr > 0.35 && !(t.inj.leg && threat.dist > 10)) || threat.dist < 3 || (B.enemy === e && B.mode === 'fight' && t.hp > 25);
      B.enemy = e; B.mode = fight ? 'fight' : 'flee';
      return;
    }
    B.enemy = null; if (B.mode === 'fight' || B.mode === 'flee') { B.mode = 'idle'; B.goal = null; }
    if (B.goalKind === 'hunt' && B.goal && Math.hypot(B.goal[0] - p.x, B.goal[1] - p.z) > 5) return;
    if (this.timeToShrink() < 45 && dnz > NZ.r - 8) { const d = dnz || 1; B.goal = [NZ.x + (p.x - NZ.x) / d * NZ.r * 0.45, NZ.z + (p.z - NZ.z) / d * NZ.r * 0.45]; B.goalKind = 'zone'; return; }
    // toxic fog
    if (this.fog && Math.hypot(p.x - this.fog.x, p.z - this.fog.z) < this.fog.r + 15) { const dx = p.x - this.fog.x, dz = p.z - this.fog.z, d = Math.hypot(dx, dz) || 1; B.goal = [this.fog.x + dx / d * (this.fog.r + 40), this.fog.z + dz / d * (this.fog.r + 40)]; B.goalKind = 'fog'; return; }
    if (this.time < 45) {
      if (B.rusher && t.inv.w.length < 3) { const it = this.nearestItem(p, 45, true); if (it) { B.goal = [it.pos.x, it.pos.z]; B.goalKind = 'loot'; B.target = it.id; return; } }
      if (!B.rusher || t.inv.w.length >= 3) { B.goal = B.home; B.goalKind = 'home'; return; }
    }
    // isolation: don't stray too far or the woods send a herder
    const lim = this.isoLimit();
    if (t.dN > lim * 0.8) { const nt = this.nearestTribute(t), n = nt.o && nt.d < this.zcDist(p) ? nt.o : { pos: new THREE.Vector3(this.zone.x, 0, this.zone.z) }; if (n) { const dx = n.pos.x - p.x, dz = n.pos.z - p.z, d = Math.hypot(dx, dz) || 1; const keep = lim * 0.45; B.goal = [n.pos.x - dx / d * keep, n.pos.z - dz / d * keep]; B.goalKind = 'regroup'; return; } }
    // sleep when exhausted (preferably up a tree)
    if (t.energy < 28 || (B.wantSleep && t.energy < 90)) {
      B.wantSleep = true;
      const tr = this.world.nearestTree(p.x, p.z, 35);
      if (tr && !t.inj.leg) { B.goal = [tr.x, tr.z]; B.goalKind = 'tree'; return; }
      if (t.grounded) { this.toggleSleep(t); return; }
    } else B.wantSleep = false;
    if (t.thirst < 45 && t.inv.canteen <= 0) {
      let best = null, bd = 1e9; for (const s of this.world.shore) { const d = (s[0] - p.x) ** 2 + (s[1] - p.z) ** 2; if (d < bd) { bd = d; best = s; } }
      if (best) { B.goal = best; B.goalKind = 'water'; return; }
    }
    if (t.hunger < 50) {
      let best = null, bd = 140 * 140; for (const b of this.world.berryBushes) { if (!b.has || b.type === 'poison') continue; const d = (b.x - p.x) ** 2 + (b.z - p.z) ** 2; if (d < bd) { bd = d; best = b; } }
      if (best) { B.goal = [best.x, best.z]; B.goalKind = 'berry'; B.target = best; return; }
    }
    if (t.tracker && B.aggr > 0.5 && t.inv.w.length > 1 && t.hp > 50) { const n = this.nearestTribute(t).o; if (n && n.pos.distanceTo(p) < 250) { B.goal = [n.pos.x, n.pos.z]; B.goalKind = 'hunt'; return; } }
    const needs = t.inv.w.length < 3 || !t.inv.c.bandage || t.inv.canteen < 0 || !t.armor.body;
    if (needs) { const it = this.nearestItem(p, 70, false); if (it) { B.goal = [it.pos.x, it.pos.z]; B.goalKind = 'loot'; B.target = it.id; return; } }
    // fighters go looking for other tributes instead of drifting off to the edge of the map
    if (!B.loner && this.time > 45 && (!B.goal || B.goalKind !== 'seek' || Math.hypot(B.goal[0] - p.x, B.goal[1] - p.z) < 6)) {
      const armed = t.inv.w.length > 1, others = this.tributes.filter(x => x !== t && x.alive);
      if (others.length && (armed || Math.random() < 0.5)) {
        others.sort((u, v) => u.pos.distanceToSquared(p) - v.pos.distanceToSquared(p));
        const o = others[Math.floor(Math.random() * Math.min(3, others.length))], keep = armed && t.hp > 45 ? 6 : 22, ang = Math.random() * 6.28;
        const gx = o.pos.x + Math.cos(ang) * keep, gz = o.pos.z + Math.sin(ang) * keep;
        if (Math.hypot(gx - NZ.x, gz - NZ.z) < NZ.r * 0.9 && this.world.waterDepth(gx, gz) < 0.2) { B.goal = [gx, gz]; B.goalKind = 'seek'; B.mode = 'idle'; return; }
      }
    }
    if (B.goalKind === 'seek' && B.goal && Math.hypot(B.goal[0] - p.x, B.goal[1] - p.z) >= 6) return;
    if (!B.goal || B.goalKind !== 'wander' || Math.hypot(B.goal[0] - p.x, B.goal[1] - p.z) < 4) {
      if (B.aggr > 0.8 && this.time > 240 && Math.random() < 0.5) { const o = this.tributes.find(x => x !== t && x.alive && x.pos.distanceTo(p) < 160); if (o) { B.goal = [o.pos.x, o.pos.z]; B.goalKind = 'wander'; return; } }
      const n = this.nearestTribute(t).o;
      for (let i = 0; i < 8; i++) {
        const a = Math.random() * 6.28, d = 40 + Math.random() * 90, x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
        if (Math.max(Math.abs(x), Math.abs(z)) > 430 || this.world.waterDepth(x, z) > 0.2 || Math.hypot(x - NZ.x, z - NZ.z) > NZ.r * 0.85) continue;
        if (n && Math.hypot(n.pos.x - x, n.pos.z - z) > lim * 0.75) continue;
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
      const d = o.pos.distanceTo(p); let s = sight * (o.camo > 0 ? 0.45 : 1) * (o.crouch ? 0.5 : 1) * (o.perched ? 0.45 : 1) * (o.sleeping ? 0.6 : 1);
      if (t.brain.enemy === o) s *= 1.6;
      if (this.time < 45 && !t.brain.rusher) s = 8;
      if (d < s && d < bd) { bd = d; best = o; }
    }
    for (const m of this.mutts.values()) {
      if (!m.alive || m.retreat) continue;
      if ((m.kind === 'herder' && m.iso && m.quarry !== t.id) || (m.zq && m.zq !== t.id)) continue;
      const d = m.pos.distanceTo(p); if (d < (m.kind === 'herder' ? 60 : 30) && d < bd + 6) { bd = d; best = m; }
    }
    return best ? { o: best, dist: bd } : null;
  }
  nearestItem(p, maxD, weaponsOnly) {
    let best = null, bd = maxD * maxD;
    for (const i of this.items.values()) {
      if (weaponsOnly && i.it.k !== 'w' && i.it.k !== 'p' && i.it.k !== 'r') continue;
      const d = (i.pos.x - p.x) ** 2 + (i.pos.z - p.z) ** 2; if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  botArrive(t) {
    const B = t.brain;
    if (B.goalKind === 'loot' && B.target) { const it = this.items.get(B.target); if (it && it.pos.distanceTo(t.pos) < 2.5) this.hostPickup(t, B.target); B.goal = null; }
    else if (B.goalKind === 'water') { if (!t.channel) this.useItem(t, 'water'); if (t.thirst > 90) B.goal = null; }
    else if (B.goalKind === 'berry') { const b = B.target; if (b && b.has) this.eatBerries(t, b); B.goal = null; }
    else if (B.goalKind === 'tree') { this.tryClimb(t); B.goal = null; }
    else B.goal = null;
    const it = this.nearestItem(t.pos, 2.2, false); if (it) this.hostPickup(t, it.id);
  }

  // ---------------- host events ----------------
  hostEvents(dt) {
    this.zoneSpawns(dt);
    const T = this.time, once = (k) => { if (this.evDone[k]) return false; this.evDone[k] = true; return true; };
    MUTT_WAVES.forEach((w, i) => { if (T > w.t && once('mw' + i)) { this.spawnMutts(w.n); this.announce('Something stalks the woods', 'A pack of mutts has been released into the arena.', null); } });
    if (T > FOG_EVENT.t && once('fog')) {
      const a = Math.random() * 6.28, d = 180;
      this.fog = { x: Math.cos(a) * d, z: Math.sin(a) * d, r: FOG_EVENT.r, until: T + FOG_EVENT.dur, vx: -Math.cos(a) * 0.4, vz: -Math.sin(a) * 0.4 };
      this.announce('A toxic fog rolls in', 'Stay out of the green mist. It poisons all who breathe it.', 'hiss');
    }
    if (this.fog && T > this.fog.until) this.fog = null;
    if (T > FEAST.announce && once('feastA')) this.announce('A feast at the Cornucopia', 'In 30 seconds, supplies everyone needs will appear at the center.', 'feast');
    if (T > FEAST.t && once('feast')) {
      const r = this.rand, out = [];
      for (let i = 0; i < 8; i++) out.push({ it: { k: 'p', t: 'pack', n: 1, items: packContents(r, true) }, p: [-7 + r() * 6, (r() - 0.5) * 6] });
      for (let i = 0; i < 1; i++) { const w = rollWeapon(r, 'high'); out.push({ it: w, p: [-4 + r() * 4, (r() - 0.5) * 4] }); const am = ammoFor(w.t, r); if (am) out.push({ it: am, p: [-3, (r() - 0.5) * 4] }); }
      out.push({ it: { k: 'r', t: 'scale', n: 1 }, p: [-5, 0] });
      this.spawnItems(out); this.announce('The Feast has begun', 'Supplies wait at the Cornucopia.', 'feast');
    }
    // isolation herders: stray too far from everyone and something comes to drive you back
    const lim = this.isoLimit();
    for (const t of this.tributes) {
      if (!t.alive) continue;
      t.dN = Math.min(this.nearestTribute(t).d, this.zcDist(t.pos)); t.herderCd -= dt;
      if (T < 60) continue;
      if (t.dN > lim) {
        t.isoT += dt;
        // warning: crows gather and caw around you
        t.cawT -= dt;
        if (t.isoT > 5 && t.cawT <= 0 && !t.herder) { t.cawT = 5 + Math.random() * 3; const a = Math.random() * 6.28; this.personalSnd(t, 'caw', new THREE.Vector3(t.pos.x + Math.cos(a) * 18, t.pos.y + 6, t.pos.z + Math.sin(a) * 18)); }
        if (t.isoT > 22 && !t.herder && t.herderCd <= 0) this.spawnHerder(t);
      } else { t.isoT = Math.max(0, t.isoT - dt * 2); if (t.isoT === 0) t.isoWarned = false; }
    }
    // sponsor gifts
    this.sponsorT -= dt;
    if (this.sponsorT <= 0) {
      this.sponsorT = 70 + Math.random() * 50;
      const alive = this.tributes.filter(t => t.alive);
      if (alive.length) {
        const t = alive.sort((a, b) => (b.kills * 2 + (100 - b.hp) / 25 + Math.random() * 3) - (a.kills * 2 + (100 - a.hp) / 25 + Math.random() * 3))[0];
        const r = this.rand, roll = r();
        const it = roll < 0.4 ? rollSupply(r, true) : roll < 0.7 ? { k: 'p', t: 'pack', n: 1, items: packContents(r, true) } : roll < 0.85 ? { k: 'a', t: 'arrow', n: 8 } : { k: 'r', t: r() < 0.5 ? 'leather' : 'helmet', n: 1 };
        const a = r() * 6.28, x = t.pos.x + Math.cos(a) * 6, z = t.pos.z + Math.sin(a) * 6;
        const msg = { type: 'para', x: r2(x), z: r2(z), to: t.id, it };
        this.net?.broadcast(msg); this.handlePara(msg);
      }
    }
  }
  // a sound only one tribute should hear (warnings)
  personalSnd(t, k, pos) { if (t === this.me) this.audio.play(k, pos); else if (!t.bot && t.owner !== 'host') this.net?.send(t.owner, { type: 'snd', k, p: [r2(pos.x), r2(pos.y), r2(pos.z)] }); }
  // a sound everyone near it hears (mutt barks, howls)
  beastSnd(k, pos) { if (k === 'howl') this.audio.howl(pos); else this.audio.play(k, pos); this.net?.broadcast({ type: 'snd', k, p: [r2(pos.x), r2(pos.y), r2(pos.z)] }); }
  tell(t, a, b) { if (t === this.me) { this.hud.announce(a, b, 6); } else if (!t.bot && t.owner !== 'host') this.net?.send(t.owner, { type: 'ann', a, b }); }
  spawnHerder(t) {
    const nt = this.nearestTribute(t), toC = this.zcDist(t.pos), n = nt.o && nt.d < toC ? nt.o : null;
    let dx = t.pos.x - (n ? n.pos.x : this.zone.x), dz = t.pos.z - (n ? n.pos.z : this.zone.z); const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    let x = t.pos.x + dx * 45 - dz * 8, z = t.pos.z + dz * 45 + dx * 8;
    x = clamp(x, -460, 460); z = clamp(z, -460, 460);
    if (this.world.waterDepth(x, z) > 0.3) { x = t.pos.x + dx * 15; z = t.pos.z + dz * 15; }
    const m = this.addMutt('m' + (this.muttSeq++), x, z, 'herder');
    m.quarry = t.id; m.iso = true; t.herder = m.id;
    this.howl(m.pos);
  }
  announce(a, b, snd = 'chime') { const m = { type: 'ann', a, b, snd }; this.net?.broadcast(m); this.hud.announce(a, b, 6); if (snd) this.audio.play(snd); }
  nightFall() {
    const fallen = this.fallenToday; this.fallenToday = [];
    this.hud.announce('Night falls', fallen.length ? `The fallen: ${fallen.map(t => t.name).join(', ')}` : 'No tribute fell today.', 7);
    this.skyTribute(fallen);
  }
  handlePara(m) {
    const g = buildParachute(), y = this.world.heightAt(m.x, m.z);
    g.position.set(m.x, y + 70, m.z); this.group.add(g);
    this.paras.push({ x: m.x, z: m.z, y, g, it: m.it });
    if (m.to === this.myId) { this.hud.announce('A sponsor sent you a gift', 'Look for the silver parachute nearby.', 4); this.audio.play('chime'); }
  }
  updateParas(dt) {
    for (let i = this.paras.length - 1; i >= 0; i--) {
      const p = this.paras[i]; p.g.position.y -= dt * 6; p.g.rotation.y += dt * 0.3;
      if (p.g.position.y <= p.y) { this.group.remove(p.g); this.paras.splice(i, 1); if (this.isHost) this.spawnItems([{ it: p.it, p: [p.x, p.z] }]); }
    }
  }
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

  // ---------------- mutts (host-simulated) ----------------
  spawnMutts(n) {
    const alive = this.tributes.filter(t => t.alive); if (!alive.length) return;
    for (let k = 0; k < n; k++) {
      const t = alive[Math.floor(Math.random() * alive.length)];
      const a = Math.random() * 6.28; let x = clamp(t.pos.x + Math.cos(a) * 55, -460, 460), z = clamp(t.pos.z + Math.sin(a) * 55, -460, 460);
      if (this.world.waterDepth(x, z) > 0.3) { x = t.pos.x * 0.8; z = t.pos.z * 0.8; }
      const mm = this.addMutt('m' + (this.muttSeq++), x, z, 'wolf');
      if (k % 2 === 0) this.beastSnd('howl', mm.pos);
    }
  }
  addMutt(id, x, z, kind = 'wolf') {
    const S = { wolf: [65, 120], herder: [150, 1e9], bird: [14, 90], wisp: [1e9, 45] }[kind] || [65, 120];
    const model = kind === 'bird' ? new Bird() : kind === 'wisp' ? new Wisp() : new Mutt(kind);
    const y = this.world.heightAt(x, z) + (kind === 'bird' ? 14 : kind === 'wisp' ? 1.5 : 0);
    const m = { id, kind, isMutt: true, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: 0, hp: S[0], alive: true, deadT: 0, atkCd: 0, attackT: 0, life: S[1], target: null, retarget: 0, model, name: 'a mutt', retreat: false, dive: 0, diveCd: 1 + Math.random() * 2, auraT: 0 };
    this.group.add(model.obj); this.mutts.set(id, m); return m;
  }
  damageMutt(m, d) {
    if (!m.alive) return;
    m.hp -= d.amt * (d.loc === 'head' ? 1.5 : 1); m.model.flash = 1;
    if (d.dir) { const l = Math.hypot(d.dir.x, d.dir.z) || 1; m.vel.x += d.dir.x / l * (m.kind === 'herder' ? 1 : 3); m.vel.z += d.dir.z / l * (m.kind === 'herder' ? 1 : 3); }
    const a = d.from && this.tmap.get(d.from); if (a && m.kind !== 'herder') m.target = a;
    if (m.hp <= 0) {
      m.alive = false; m.deadT = 0; this.audio.play('growl', m.pos, 0.6);
      if (m.kind === 'herder') { const q = this.tmap.get(m.quarry); if (q) { q.herder = null; q.herderCd = 90; q.isoT = 0;  } }
    }
  }
  updateMutts(dt) {
    const W = this.world, lim = this.isoLimit();
    for (const [id, m] of this.mutts) {
      if (!m.alive) { m.deadT += dt; if (m.kind === 'bird') m.pos.y = Math.max(W.heightAt(m.pos.x, m.pos.z), m.pos.y - dt * 9); if (m.deadT > 20) { this.group.remove(m.model.obj); this.mutts.delete(id); continue; } }
      else if (this.isHost) {
        m.life -= dt; m.retarget -= dt; m.atkCd -= dt;
        if (m.life <= 0) { this.group.remove(m.model.obj); this.mutts.delete(id); continue; }
        // who is it hunting?
        if (m.iso) {
          const q = this.tmap.get(m.quarry);
          if (!m.retreat && (!q || !q.alive || q.dN < lim * 0.55)) { m.retreat = true; m.life = 7; if (q) { q.herder = null; q.herderCd = 40; q.isoT = 0; } this.howl(m.pos); }
          m.target = m.retreat ? null : q;
        } else if (m.zq) {
          const q = this.tmap.get(m.zq);
          if (!m.retreat && (!q || !q.alive || !this.outsideZone(q))) { m.retreat = true; m.life = Math.min(m.life, m.kind === 'wisp' ? 2.5 : 6); }
          m.target = m.retreat ? null : q;
        } else if (m.retarget <= 0 || !m.target || !m.target.alive) {
          m.retarget = 1; let best = null, bd = 170;
          for (const t of this.tributes) { if (!t.alive) continue; const d = t.pos.distanceTo(m.pos) + (t.perched ? 60 : 0); if (d < bd) { bd = d; best = t; } }
          m.target = best;
        }
        if (m.kind === 'bird') this.birdStep(m, dt);
        else if (m.kind === 'wisp') this.wispStep(m, dt);
        else this.beastStep(m, dt);
        if (m.attackT > 0) { m.attackT += dt * 3; if (m.attackT > 1) m.attackT = 0; }
      } else {
        if (m.net) { const k = 1 - Math.exp(-dt * 10); const px = m.pos.x, pz = m.pos.z; m.pos.lerp(m.net.p, k); m.yaw += angDiff(m.yaw, m.net.yaw) * k; m.vel.set((m.pos.x - px) / dt, 0, (m.pos.z - pz) / dt); }
        if (m.attackT > 0) { m.attackT += dt * 3; if (m.attackT > 1) m.attackT = 0; }
      }
      m.model.obj.position.copy(m.pos); m.model.obj.rotation.y = m.yaw;
      m.model.update(dt, { speed: m.alive ? Math.hypot(m.vel.x, m.vel.z) : 0, attackT: m.attackT, diving: m.dive > 0, dead: !m.alive, deadT: m.deadT, life: m.life });
    }
  }
  // wolves and big hunters run on the ground; when hunting someone outside the zone they leap at climbers too
  beastStep(m, dt) {
    const W = this.world, T = m.target; let tx = 0, tz = 0, sp = 0;
    if (m.retreat) {
      const ref = T || this.tmap.get(m.zq) || this.tmap.get(m.quarry);
      if (ref) { const dx = m.pos.x - ref.pos.x, dz = m.pos.z - ref.pos.z, d = Math.hypot(dx, dz) || 1; tx = dx / d; tz = dz / d; sp = 8; m.yaw += angDiff(m.yaw, Math.atan2(tx, tz)) * Math.min(1, dt * 6); }
    } else if (T) {
      const dx = T.pos.x - m.pos.x, dz = T.pos.z - m.pos.z, d = Math.hypot(dx, dz), dy = T.pos.y - m.pos.y;
      const leap = !!m.zq && dy > 1.4 && dy < 8; // zone hunters jump at tributes hiding in trees
      m.yaw += angDiff(m.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8);
      const stop = T.perched || leap ? 1.6 : 1.5;
      if (d > stop) { sp = T.swim ? 3 : (m.kind === 'herder' ? 7.25 : 7.1); tx = dx / d; tz = dz / d; if (W.waterDepth(m.pos.x + tx * 2, m.pos.z + tz * 2) > 0.7 && !m.zq) sp = 0; }
      const reachOk = Math.abs(dy) < 1.5 || leap;
      if (!m.approached && d < 35) { m.approached = true; this.beastSnd('mutt_approach', m.pos); }
      if (d < (m.kind === 'herder' ? 2.4 : 2.1) && m.atkCd <= 0 && reachOk && !(m.zq && !this.outsideZone(T))) {
        m.atkCd = m.kind === 'herder' ? 1.3 : 1.2; m.attackT = 0.001; this.audio.play('bite', m.pos);
        const herder = m.kind === 'herder';
        setTimeout(() => {
          if (!m.alive || !T.alive || Math.hypot(T.pos.x - m.pos.x, T.pos.z - m.pos.z) > 3) return;
          if (m.zq && !this.outsideZone(T)) return; // safe again: the attack never lands
          if (!(Math.abs(T.pos.y - m.pos.y) < 1.5 || leap)) return;
          this.dealDamage(T, { amt: herder ? 17 : 11, from: null, loc: Math.random() < 0.5 ? 'leg' : 'arm', bleed: herder ? 0.55 : 0.45, cause: herder ? 'was run down by a herder mutt' : 'was mauled by mutts', dir: { x: T.pos.x - m.pos.x, z: T.pos.z - m.pos.z, n: true }, melee: true }, null);
          if (leap && Math.random() < 0.35) this.dealDamage(T, { amt: 0, shake: 100, from: null }, null);
        }, 220);
      }
      m.barkT = (m.barkT ?? Math.random()) - dt;
      if (m.barkT <= 0) { m.barkT = (m.kind === 'herder' || m.zq ? 1.4 : 3) + Math.random() * 2.5; this.beastSnd(Math.random() < 0.7 ? 'bark' : 'growl', m.pos); }
    }
    m.vel.x += (tx * sp - m.vel.x) * Math.min(1, dt * 6); m.vel.z += (tz * sp - m.vel.z) * Math.min(1, dt * 6);
    m.pos.x += m.vel.x * dt; m.pos.z += m.vel.z * dt; m.pos.y = W.heightAt(m.pos.x, m.pos.z);
    W.collide(m.pos, m.kind === 'herder' ? 0.6 : 0.45);
  }
  // crows circle above their prey and dive to peck; they reach tributes in trees
  birdStep(m, dt) {
    const W = this.world, T = m.target, goal = tmpV2;
    if (m.retreat || !T) {
      if (!m.away) { const a = Math.random() * 6.28; m.away = [Math.cos(a), Math.sin(a)]; }
      goal.set(m.pos.x + m.away[0] * 30, W.heightAt(m.pos.x, m.pos.z) + 30, m.pos.z + m.away[1] * 30);
    } else {
      m.orbit = (m.orbit ?? Math.random() * 6.28) + dt * 1.7;
      const head = T.pos.y + (T.swim ? 0.4 : 1.5);
      m.diveCd -= dt;
      if (m.diveCd <= 0 && m.dive <= 0) { m.dive = 1.3; m.diveCd = 2.2 + Math.random() * 2.2; }
      if (m.dive > 0) goal.set(T.pos.x, head, T.pos.z);
      else goal.set(T.pos.x + Math.cos(m.orbit) * 3.5, head + 3.2 + Math.sin(m.orbit * 2) * 0.6, T.pos.z + Math.sin(m.orbit) * 3.5);
      if (m.dive > 0) {
        m.dive -= dt;
        if (m.atkCd <= 0 && m.pos.distanceTo(tmpV.set(T.pos.x, head, T.pos.z)) < 1.3 && !(m.zq && !this.outsideZone(T))) {
          m.atkCd = 1.0; m.attackT = 0.001; m.dive = 0; this.audio.play('bite', m.pos, 0.5);
          this.dealDamage(T, { amt: 5, from: null, loc: Math.random() < 0.4 ? 'head' : 'arm', bleed: 0.25, cause: 'was torn apart by crows', dir: { x: m.vel.x, z: m.vel.z, n: true }, melee: false }, null);
        }
      }
      m.barkT = (m.barkT ?? Math.random() * 4) - dt;
      if (m.barkT <= 0) { m.barkT = 6 + Math.random() * 5; this.beastSnd('caw', m.pos); }
    }
    const dx = goal.x - m.pos.x, dy = goal.y - m.pos.y, dz = goal.z - m.pos.z, d = Math.hypot(dx, dy, dz) || 1, sp = m.dive > 0 ? 11 : 8.5;
    const k = Math.min(1, dt * 4);
    m.vel.x += (dx / d * sp - m.vel.x) * k; m.vel.y += (dy / d * sp - m.vel.y) * k; m.vel.z += (dz / d * sp - m.vel.z) * k;
    m.pos.addScaledVector(m.vel, dt); m.pos.y = Math.max(m.pos.y, W.heightAt(m.pos.x, m.pos.z) + 0.6);
    m.yaw = Math.atan2(m.vel.x, m.vel.z);
  }
  // poison wisps drift after their prey; their gas reaches up into the trees. They can't be killed, only outrun.
  wispStep(m, dt) {
    const W = this.world, T = m.target;
    let tx = 0, tz = 0;
    if (T && !m.retreat) { const dx = T.pos.x - m.pos.x, dz = T.pos.z - m.pos.z, d = Math.hypot(dx, dz) || 1; if (d > 1) { tx = dx / d; tz = dz / d; } }
    m.vel.x += (tx * 3.4 - m.vel.x) * Math.min(1, dt * 2); m.vel.z += (tz * 3.4 - m.vel.z) * Math.min(1, dt * 2);
    m.pos.x += m.vel.x * dt; m.pos.z += m.vel.z * dt; m.pos.y = W.heightAt(m.pos.x, m.pos.z) + 1.5;
    m.auraT -= dt;
    if (m.auraT <= 0 && !m.retreat) {
      m.auraT = 0.5;
      for (const t of this.tributes) {
        if (!t.alive) continue;
        const h = Math.hypot(t.pos.x - m.pos.x, t.pos.z - m.pos.z), dy = t.pos.y - m.pos.y;
        if (h < 4.5 && dy > -3 && dy < 9 && !(m.zq && !this.outsideZone(t))) this.dealDamage(t, { amt: 2.5, from: null, loc: 'torso', poison: 2, gas: true, cause: 'choked on a poison wisp' }, null);
      }
    }
    m.barkT = (m.barkT ?? Math.random() * 3) - dt;
    if (m.barkT <= 0) { m.barkT = 4 + Math.random() * 3; this.beastSnd('hiss', m.pos); }
  }

  // ---------------- the safe zone ----------------
  buildZone(seed) {
    const r = rng(seed + 991), phases = [[150, 90, 330], [390, 80, 230], [610, 70, 150], [800, 60, 95], [960, 55, 50], [1100, 50, 18]];
    let cx = 0, cz = 0, R = 700;
    this.zonePhases = [];
    for (const [t, dur, to] of phases) {
      const fromR = Math.min(R, 480);
      let nx = cx, nz = cz;
      for (let i = 0; i < 12; i++) { // pick a new centre inside the old circle, away from deep water
        const a = r() * 6.28, d = Math.sqrt(r()) * (fromR - to) * 0.8, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        nx = x; nz = z; if (this.world.waterDepth(x, z) < 0.5 && Math.max(Math.abs(x), Math.abs(z)) < 430 - to * 0.5) break;
      }
      this.zonePhases.push({ t, dur, from: { x: cx, z: cz, r: R }, to: { x: nx, z: nz, r: to } });
      cx = nx; cz = nz; R = to;
    }
    this.zone = { x: 0, z: 0, r: 700 }; this.zonePhase = -1;
    const geo = new THREE.CylinderGeometry(1, 1, 1, 160, 1, true); geo.translate(0, 0.5, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: U.time },
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime; varying vec2 vUv; varying vec3 vW;
        void main(){
          float st = 0.5 + 0.5 * sin(vUv.x * 1400.0 + vUv.y * 40.0 - uTime * 1.6);
          float h = vUv.y;
          float a = (0.10 + 0.14 * st) * (1.0 - smoothstep(0.15, 0.75, h)) + 0.35 * (1.0 - smoothstep(0.17, 0.215, h)) * step(0.16, h);
          a *= 1.0 - smoothstep(160.0, 520.0, length(vW - cameraPosition));
          gl_FragColor = vec4(mix(vec3(0.55, 0.12, 0.35), vec3(1.0, 0.45, 0.6), st), a);
        }`,
    });
    this.zoneWall = new THREE.Mesh(geo, mat); this.zoneWall.frustumCulled = false; this.zoneWall.renderOrder = 3;
    this.group.add(this.zoneWall);
  }
  zoneAt(time) {
    let z = { x: 0, z: 0, r: 700 };
    for (const p of this.zonePhases) { if (time < p.t) break; const k = clamp((time - p.t) / p.dur, 0, 1); z = { x: lerp(p.from.x, p.to.x, k), z: lerp(p.from.z, p.to.z, k), r: lerp(p.from.r, p.to.r, k) }; }
    return z;
  }
  nextZoneC() { for (const p of this.zonePhases) if (this.time < p.t + p.dur) return p.to; return this.zonePhases[this.zonePhases.length - 1].to; }
  timeToShrink() { for (const p of this.zonePhases) if (this.time < p.t) return p.t - this.time; return 999; }
  zcDist(p) { return Math.hypot(p.x - this.zone.x, p.z - this.zone.z); }
  outsideZone(t) { return this.zcDist(t.pos) > this.zone.r; }
  updateZone(dt) {
    this.zone = this.zoneAt(Math.max(0, this.time));
    const ph = this.zonePhases.findIndex(p => this.time >= p.t && this.time < p.t + p.dur);
    if (ph >= 0 && ph !== this.zonePhase) { this.zonePhase = ph; this.audio.play('thud'); setTimeout(() => this.audio.play('thud'), 700); }
    if (ph < 0) this.zonePhase = -1;
    const Z = this.zone; this.zoneWall.position.set(Z.x, -30, Z.z); this.zoneWall.scale.set(Z.r, 190, Z.r);
    this.zoneWall.visible = Z.r < 690;
  }
  // host: escalating mutt attacks on anyone outside the safe zone
  zoneSpawns(dt) {
    for (const t of this.tributes) {
      if (!t.alive) continue;
      if (this.outsideZone(t)) {
        t.outT += dt; t.zoneSpawnT -= dt;
        if (t.outT > 3 && t.zoneSpawnT <= 0) {
          let n = 0; for (const m of this.mutts.values()) if (m.zq === t.id && m.alive && !m.retreat) n++;
          if (n < 14) this.spawnZoneMutt(t);
          t.zoneSpawnT = Math.max(1.2, 7 - t.outT * 0.14);
        }
      } else { t.outT = Math.max(0, t.outT - dt * 3); t.zoneSpawnT = 0; }
    }
  }
  spawnZoneMutt(t) {
    const Z = this.zone, r = Math.random();
    const kind = t.outT > 18 && r < 0.15 ? 'herder' : r < 0.5 ? 'bird' : r < 0.82 ? 'wolf' : 'wisp';
    let dx = t.pos.x - Z.x, dz = t.pos.z - Z.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const a = (Math.random() - 0.5) * 1.6, ca = Math.cos(a), sa = Math.sin(a), ox = dx * ca - dz * sa, oz = dx * sa + dz * ca;
    const dist = kind === 'wisp' ? 22 : 28 + Math.random() * 10;
    const x = clamp(t.pos.x + ox * dist, -480, 480), z = clamp(t.pos.z + oz * dist, -480, 480);
    const n = kind === 'bird' ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const m = this.addMutt('m' + (this.muttSeq++), x + (Math.random() - 0.5) * 4, z + (Math.random() - 0.5) * 4, kind);
      m.zq = t.id; m.life = kind === 'wisp' ? 45 : 120;
      if (i === 0) this.beastSnd(kind === 'bird' ? 'caw' : kind === 'wisp' ? 'hiss' : 'howl', m.pos);
    }
  }

  // ---------------- wildlife (local): rabbits, deer, boars ----------------
  spawnAnimal(kind, r = Math.random) {
    for (let i = 0; i < 30; i++) {
      const x = (r() * 2 - 1) * 430, z = (r() * 2 - 1) * 430, h = this.world.heightAt(x, z);
      if (h < 1 || h > 38 || Math.hypot(x, z) < 70) continue;
      const model = kind === 'rabbit' ? new Rabbit() : new Mutt(kind);
      const a = { id: 'a' + this.animals.length, kind, isAnimal: true, pos: new THREE.Vector3(x, h, z), vel: new THREE.Vector3(), yaw: r() * 6.28,
        hp: { rabbit: 8, deer: 45, boar: 70 }[kind], alive: true, taken: false, deadT: 0, t: 0, atkCd: 0, attackT: 0, aggro: null, model, obj: model.obj, vis: false };
      this.group.add(a.obj); this.animals.push(a); return a;
    }
  }
  updateAnimals(dt) {
    const v = this.viewTarget().pos, W = this.world, respawn = [];
    for (const a of this.animals) {
      if (a.taken) { a.respawnT -= dt; if (a.respawnT <= 0) respawn.push(a); continue; }
      const d = a.pos.distanceTo(v);
      a.vis = d < 160; a.obj.visible = a.vis;
      if (d > 200) continue;
      if (a.alive) {
        a.t -= dt; a.atkCd -= dt;
        let near = null, nd = 1e9;
        for (const t of this.tributes) if (t.alive) { const dd = t.pos.distanceTo(a.pos); if (dd < nd) { nd = dd; near = t; } }
        const sneaky = near && near.crouch;
        let speed = 0;
        if (a.kind === 'boar' && near && (a.aggro === near || nd < 8) && !near.climb && nd < 35) {
          // boars charge
          const dx = near.pos.x - a.pos.x, dz = near.pos.z - a.pos.z;
          a.yaw += angDiff(a.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6); speed = nd > 1.4 ? 6.6 : 0;
          if (nd < 1.8 && a.atkCd <= 0) {
            a.atkCd = 1.5; a.attackT = 0.001; this.audio.play('boar', a.pos);
            if (this.isSim(near)) this.applyDamage(near, { amt: 13, loc: 'leg', bleed: 0.4, cause: 'was gored by a boar', dir: { x: dx, z: dz, n: true }, melee: true });
          }
          if (Math.random() < dt * 0.3) this.audio.play('boar', a.pos, 0.6);
        } else if (near && nd < (a.kind === 'rabbit' ? (sneaky ? 4 : 11) : a.kind === 'deer' ? (sneaky ? 12 : 30) : 0)) {
          const dx = a.pos.x - near.pos.x, dz = a.pos.z - near.pos.z;
          a.yaw += angDiff(a.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 8); speed = a.kind === 'rabbit' ? 6.5 : 9.5;
        } else {
          if (a.t <= 0) { a.t = 2 + Math.random() * 4; a.wander = Math.random() < 0.45; if (a.wander) a.yaw = Math.random() * 6.28; }
          speed = a.wander ? (a.kind === 'rabbit' ? 2 : 1.4) : 0;
        }
        a.vel.set(Math.sin(a.yaw) * speed, 0, Math.cos(a.yaw) * speed);
        const nx = a.pos.x + a.vel.x * dt, nz = a.pos.z + a.vel.z * dt;
        if (W.waterDepth(nx, nz) > 0.1 || Math.abs(nx) > 470 || Math.abs(nz) > 470) { a.yaw += Math.PI * 0.6; a.vel.set(0, 0, 0); }
        else { a.pos.x = nx; a.pos.z = nz; }
        W.collide(a.pos, a.kind === 'rabbit' ? 0.2 : 0.45);
        a.pos.y = W.heightAt(a.pos.x, a.pos.z);
        if (a.attackT > 0) { a.attackT += dt * 3; if (a.attackT > 1) a.attackT = 0; }
      } else a.deadT += dt;
      a.obj.position.copy(a.pos); a.obj.rotation.y = a.yaw;
      if (a.kind === 'rabbit') a.model.update(dt, Math.hypot(a.vel.x, a.vel.z), !a.alive);
      else a.model.update(dt, { speed: a.alive ? Math.hypot(a.vel.x, a.vel.z) : 0, attackT: a.attackT, dead: !a.alive, deadT: a.deadT });
    }
    for (const a of respawn) { this.group.remove(a.obj); this.animals.splice(this.animals.indexOf(a), 1); this.spawnAnimal(a.kind); }
  }

  // ---------------- camera ----------------
  updateCamera(dt) {
    const v = this.viewTarget(), cam = this.camera, W = this.world;
    const aiming = v === this.me && v.alive && (((this.mouse.r || v.draw > 0) && v.wdef.kind !== 'melee') || v.throwAimT > 0.1);
    const dTarget = aiming ? 2.0 : (v.alive ? (v.climb ? 4.2 : 3.7) : 5);
    this.camDist += (dTarget - this.camDist) * Math.min(1, dt * 8);
    const fovT = aiming ? this.settings.fov - 18 * (v.wdef.kind === 'bow' ? (0.4 + v.draw * 0.6) : 1) : this.settings.fov;
    if (Math.abs(cam.fov - fovT) > 0.05) { cam.fov += (fovT - cam.fov) * Math.min(1, dt * 8); cam.updateProjectionMatrix(); }
    if (this.lock && v === this.me) { // locked on: the camera keeps the target in view
      const L = this.lock; this.camYaw += angDiff(this.camYaw, Math.atan2(L.pos.x - v.pos.x, L.pos.z - v.pos.z)) * Math.min(1, dt * 7);
      this.camPitch += (-0.16 - this.camPitch) * Math.min(1, dt * 3);
    }
    const yaw = this.camYaw, pitch = this.camPitch;
    const fx = Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = Math.cos(yaw) * Math.cos(pitch);
    const rx = -Math.cos(yaw), rz = Math.sin(yaw), sh = v.climb ? 0.8 : 0.55;
    const lying = v.sleeping && !v.climb;
    const pivot = tmpV.set(v.pos.x + rx * sh, v.pos.y + (lying ? 0.6 : v.perched ? 1.15 : v.crouch ? 1.25 : v.swim ? (v.dive ? 1.0 : 1.5) : 1.62), v.pos.z + rz * sh);
    if (!v.alive) pivot.y = v.pos.y + 0.8;
    let dist = this.camDist;
    for (let d = 0.5; d <= this.camDist; d += 0.25) {
      const x = pivot.x - fx * d, y = pivot.y - fy * d, z = pivot.z - fz * d;
      if (y < W.heightAt(x, z) + 0.35) { dist = Math.max(0.6, d - 0.25); break; }
    }
    {
      const far = tmpV2.set(pivot.x - fx * (dist + 0.4), pivot.y - fy * (dist + 0.4), pivot.z - fz * (dist + 0.4));
      const hitT = W.segHit(pivot, far, 0.25);
      if (hitT >= 0) dist = Math.max(0.5, (dist + 0.4) * hitT - 0.35);
    }
    cam.position.set(pivot.x - fx * dist, pivot.y - fy * dist, pivot.z - fz * dist);
    if (!(v.dive && v.alive) && cam.position.y < 0.25 && W.waterDepth(cam.position.x, cam.position.z) > 0) cam.position.y = 0.25;
    if (v.dive && v.alive && cam.position.y > -0.2) cam.position.y = -0.2;
    // when up a tree, thin out the foliage around the tribute so the view isn't buried in leaves
    U.fadeC.value.set(v.pos.x, v.pos.y + 1, v.pos.z); U.fadeR.value += ((v.climb ? 8 : 0) - U.fadeR.value) * Math.min(1, dt * 4);
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 2.5); const s = this.shake * 0.08; cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; }
    cam.lookAt(pivot.x + fx * 10, pivot.y + fy * 10, pivot.z + fz * 10);
  }

  // ---------------- networking ----------------
  pack(t) {
    const a = t.action;
    let f = 0; if (t.crouch) f |= 1; if (t.block) f |= 2; if (t.swim) f |= 4; if (t.alive) f |= 8; if (t.grounded) f |= 16; if (t.aiming) f |= 32; if (t.channel) f |= 64;
    const wd = t.wdef; if (wd.ammo && t.inv.ammo[wd.ammo] > 0) f |= 128;
    if (t.sleeping) f |= 256; if ((t.climb && !t.climb.perched) || t.onLadder) f |= 512; if (t.perched) f |= 1024;
    if (t.knockT > 0) f |= 2048; if (t.charge > 0.3) f |= 4096; if (t.throwAimT > 0.1) f |= 8192; if (t.flinchT > 0) f |= 16384; if (t.rollT > 0) f |= 32768; if (t.dive) f |= 65536; if (t.camo > 0) f |= 131072; if (t.emote) f |= 262144;
    return [t.id, r2(t.pos.x), r2(t.pos.y), r2(t.pos.z), r3(t.yaw), r3(t.pitch), f, a ? ANIMS.indexOf(a.anim) + 1 : 0, a ? r3(a.t) : 0, a ? r3(a.dur) : 0, t.weapon.t, Math.round(t.hp), t.kills, r3(t.draw), t.armor.body?.t || 0, t.armor.head ? 1 : 0, t.armor.shield?.t || 0];
  }
  unpack(t, d) {
    const R = t.remote;
    R.p.set(d[1], d[2], d[3]); R.yaw = d[4]; R.pitch = d[5]; R.flags = d[6];
    const anim = d[7] ? ANIMS[d[7] - 1] : 0;
    if (anim && (anim !== R.anim || d[8] < R.at - 0.2)) { R.anim = anim; R.at = d[8]; R.dur = d[9]; } else if (!anim) R.anim = 0;
    R.wt = d[10]; t.hp = d[11]; t.kills = d[12]; R.draw = d[13]; R.armor = d[14] || ''; R.helmet = d[15] || 0; R.shield = d[16] || '';
    R.last = d;
  }
  netTick(dt) {
    if (!this.net || !this.net.peer) return;
    this.netT -= dt; if (this.netT > 0) return; this.netT = 1 / 12;
    if (this.isHost) {
      const tr = this.tributes.map(t => { if (this.isSim(t) || !t.remote.last) return this.pack(t); const l = t.remote.last.slice(); l[12] = t.kills; return l; });
      const mu = []; for (const m of this.mutts.values()) mu.push([m.id, r2(m.pos.x), r2(m.pos.y), r2(m.pos.z), r3(m.yaw), m.alive ? 1 : 0, r3(m.attackT), BEASTS.indexOf(m.kind)]);
      this.net.broadcast({ type: 'snap', time: r3(this.time), tr, mu, fog: this.fog ? [r2(this.fog.x), r2(this.fog.z), this.fog.r] : 0 });
    } else this.net.toHost({ type: 'st', d: this.pack(this.me) });
  }
  playSnd(m) {
    if (m.p) { const pos = new THREE.Vector3(...m.p); if (m.k === 'howl') this.audio.howl(pos); else this.audio.play(m.k, pos); return; }
    const t = this.tmap.get(m.id); if (t && t !== this.me) this.audio.voice(m.k, t.pos, t.f0);
  }
  bindNet() {
    const N = this.net;
    if (this.isHost) {
      N.on('st', (m, from) => { const t = this.tmap.get(m.d[0]); if (t && t.owner === from) this.unpack(t, m.d); });
      N.on('hit', (m) => { const o = this.findTarget(m.target); if (!o) return; if (o.isMutt) this.damageMutt(o, m.d); else if (this.isSim(o)) this.applyDamage(o, m.d); else N.send(o.owner, { type: 'dmg', d: m.d }); });
      N.on('proj', (m, from) => { N.broadcast(m, from); this.remoteProj(m); });
      N.on('pick', (m, from) => { const t = this.tributes.find(x => x.owner === from); if (t) this.hostPickup(t, m.id); });
      N.on('crate', (m) => this.hostOpenCrate(m.id));
      N.on('drop', (m) => this.spawnItems(m.list.slice(0, 40)));
      N.on('fire', (m, from) => { N.broadcast(m, from); this.addFire(m.id, m.x, m.z); });
      N.on('nest', (m, from) => { N.broadcast(m, from); this.dropNest(m.i, m.by, false); });
      N.on('snd', (m, from) => { const t = this.tmap.get(m.id); if (!t || t.owner !== from) return; N.broadcast(m, from); this.playSnd(m); });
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
          if (!mm) mm = this.addMutt(d[0], d[1], d[3], BEASTS[d[7]] || 'wolf');
          mm.net = mm.net || { p: new THREE.Vector3(), yaw: 0 }; mm.net.p.set(d[1], d[2], d[3]); mm.net.yaw = d[4];
          if (!d[5] && mm.alive) { mm.alive = false; mm.deadT = 0; }
          if (d[6] > 0 && mm.attackT === 0) mm.attackT = 0.001;
        }
        for (const [id, mm] of this.mutts) if (!seen.has(id) && mm.alive) { this.group.remove(mm.model.obj); this.mutts.delete(id); }
        this.fog = m.fog ? { x: m.fog[0], z: m.fog[1], r: m.fog[2] } : null;
        // distance to nearest tribute for the isolation HUD
        this.me.dN = this.nearestTribute(this.me).d;
      });
      N.on('dmg', (m) => this.applyDamage(this.me, m.d));
      N.on('grant', (m) => this.grant(this.me, m.it));
      N.on('itemAdd', (m) => { for (const i of m.list) this.addItem(i.id, i.it, i.p[0], i.p[1], i.o); });
      N.on('crate', (m) => this.openCrate(m.id));
      N.on('itemDel', (m) => this.removeItem(m.id));
      N.on('proj', (m) => { if (m.o !== this.myId) this.remoteProj(m); });
      N.on('fire', (m) => this.addFire(m.id, m.x, m.z));
      N.on('nest', (m) => this.dropNest(m.i, m.by, false));
      N.on('snd', (m) => this.playSnd(m));
      N.on('ann', (m) => { this.hud.announce(m.a, m.b, 6); if (m.snd !== null) this.audio.play(m.snd || 'chime'); });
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
    for (const c of this.cacheCols || []) this.world.removeCollider(c);
    this.touch?.destroy(); this.scares?.dispose(); this.world.dreadFlash = 0;
    this.scene.remove(this.group);
    this.world.fireLight.intensity = 0;
    this.hud.destroy();
    U.zone.value = 9999; U.fadeR.value = 0;
    this.world.grass.visible = true; if (this.stage) this.scene.remove(this.stage.g);
    document.getElementById('trainHud')?.classList.add('hidden');
    document.getElementById('spectateBar').classList.add('hidden');
    document.getElementById('clickToPlay').classList.add('hidden');
    document.getElementById('chatInput').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

function blankCtrl() { return { mx: 0, mz: 0, f: 0, sprint: false, jump: false, crouch: false, attack: false, attackPressed: false, attackReleased: false, aim: false, block: false, throwPressed: false, throwAim: false, dodge: false, grab: false, instant: false, power: false, faceYaw: null, aimPoint: null }; }
function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtTime(s) { s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
const RING_GEO = new THREE.RingGeometry(0.42, 0.5, 32);
const RING_MAT = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
class Wisp {
  constructor() {
    this.obj = new THREE.Group(); this.mats = []; this.flash = 0; this.t = Math.random() * 10; this.parts = [];
    for (let i = 0; i < 9; i++) {
      const mat = new THREE.SpriteMaterial({ map: fogTexture(), color: 0x7fd43a, transparent: true, opacity: 0.42, depthWrite: false });
      const sp = new THREE.Sprite(mat); sp.userData.o = [(Math.random() - 0.5) * 4, Math.random() * 5, (Math.random() - 0.5) * 4, Math.random() * 6];
      sp.scale.setScalar(3 + Math.random() * 3); this.obj.add(sp); this.parts.push(sp);
    }
  }
  update(dt, s) {
    this.t += dt; const fade = Math.min(1, (s.life ?? 10) / 2.5);
    for (const p of this.parts) { const o = p.userData.o; p.position.set(o[0] + Math.sin(this.t * 0.7 + o[3]) * 0.8, o[1] + Math.sin(this.t * 0.5 + o[3]) * 0.6, o[2] + Math.cos(this.t * 0.6 + o[3]) * 0.8); p.material.opacity = 0.42 * fade; }
  }
}
let FOG_TEX = null;
function fogTexture() {
  if (FOG_TEX) return FOG_TEX;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(0.5, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); FOG_TEX = new THREE.CanvasTexture(c); return FOG_TEX;
}

class Particles {
  constructor(parent) {
    this.max = 400; this.list = [];
    this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), this.max);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.max * 3), 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false; parent.add(this.mesh);
    this.m = new THREE.Matrix4(); this.c = new THREE.Color();
  }
  emit(p, n, color, speed, size, life, grav) {
    for (let i = 0; i < n && this.list.length < this.max; i++) this.list.push({ p: p.clone(), v: new THREE.Vector3((Math.random() - 0.5) * speed, Math.random() * speed * 0.8, (Math.random() - 0.5) * speed), life, max: life, size: size * (0.6 + Math.random() * 0.8), color, grav });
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

let MARBLE = null;
function marbleTex() {
  if (MARBLE) return MARBLE;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  x.fillStyle = '#eeeae2'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    x.strokeStyle = `rgba(120,115,110,${0.08 + Math.random() * 0.15})`; x.lineWidth = 0.5 + Math.random() * 1.8; x.beginPath();
    let px = Math.random() * S, py = Math.random() * S; x.moveTo(px, py);
    for (let k = 0; k < 12; k++) { px += (Math.random() - 0.3) * 30; py += (Math.random() - 0.5) * 30; x.lineTo(px, py); } x.stroke();
  }
  MARBLE = new THREE.CanvasTexture(c); MARBLE.wrapS = MARBLE.wrapT = THREE.RepeatWrapping; MARBLE.repeat.set(4, 1); MARBLE.colorSpace = THREE.SRGBColorSpace;
  return MARBLE;
}

// sky projections: a seal and a painted portrait per fallen tribute
function sealTexture() {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 128, 10, 128, 128, 128); g.addColorStop(0, 'rgba(255,215,120,0.9)'); g.addColorStop(0.7, 'rgba(180,120,40,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.strokeStyle = '#ffe9a8'; x.lineWidth = 5; x.beginPath(); x.arc(128, 128, 90, 0, Math.PI * 2); x.stroke();
  x.fillStyle = '#ffe9a8'; x.beginPath(); x.moveTo(128, 60); x.lineTo(98, 120); x.lineTo(112, 120); x.lineTo(86, 165); x.lineTo(122, 165); x.lineTo(122, 190); x.lineTo(134, 190); x.lineTo(134, 165); x.lineTo(170, 165); x.lineTo(144, 120); x.lineTo(158, 120); x.closePath(); x.fill();
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; x.beginPath(); x.ellipse(128 + Math.cos(a) * 104, 128 + Math.sin(a) * 104, 10, 4, a + Math.PI / 2, 0, Math.PI * 2); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let PORTRAIT_RT = null;
function portraitTexture(t, renderer) {
  // a real render of the tribute's face, shown like the Capitol's projection
  if (renderer) {
    try {
      const S = 256, rt = PORTRAIT_RT || (PORTRAIT_RT = new THREE.WebGLRenderTarget(S, S)); rt.texture.colorSpace = THREE.SRGBColorSpace;
      const sc = new THREE.Scene(); sc.background = new THREE.Color(0x0b1830);
      const h = new Humanoid(t.look || {}); h.update(0.016, { speed: 0, grounded: true, pitch: 0 }); sc.add(h.obj);
      // portrait lighting: warm key from above-left, soft fill, cool rim from behind
      sc.add(new THREE.HemisphereLight(0xfff4ea, 0x4a3a32, 1.3)); const dl = new THREE.DirectionalLight(0xfff0e0, 3.0); dl.position.set(0.9, 2.4, 1.6); sc.add(dl);
      const fl = new THREE.DirectionalLight(0xffe8d8, 0.9); fl.position.set(-1.2, 1.8, 1.4); sc.add(fl);
      const rl = new THREE.DirectionalLight(0xbcd0ff, 1.8); rl.position.set(-0.8, 2.2, -1.2); sc.add(rl);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 10); cam.position.set(0.17, 1.69, 0.98); cam.lookAt(0, 1.61, 0); // head and shoulders, slight three-quarter view
      const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(prev);
      const px = new Uint8Array(S * S * 4); renderer.readRenderTargetPixels(rt, 0, 0, S, S, px);
      const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), img = x.createImageData(S, S);
      for (let y = 0; y < S; y++) img.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4);
      const tmp = document.createElement('canvas'); tmp.width = tmp.height = S; tmp.getContext('2d').putImageData(img, 0, 0);
      x.save(); x.beginPath(); x.arc(128, 120, 100, 0, Math.PI * 2); x.clip(); x.drawImage(tmp, 0, 0);
      x.globalCompositeOperation = 'soft-light'; x.fillStyle = 'rgba(110,150,255,0.22)'; x.fillRect(0, 0, S, S); x.restore();
      x.strokeStyle = 'rgba(255,233,168,0.9)'; x.lineWidth = 4; x.beginPath(); x.arc(128, 120, 102, 0, Math.PI * 2); x.stroke();
      x.fillStyle = 'rgba(255,240,200,0.95)'; x.font = 'bold 22px Georgia, serif'; x.textAlign = 'center'; x.fillText(String(t.name || '').toUpperCase(), 128, 248);
      h.mesh.geometry.dispose(); const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
    } catch (e) { }
  }
  const L = t.look || {}, S = 256, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
  const g = x.createRadialGradient(128, 110, 10, 128, 128, 128); g.addColorStop(0, 'rgba(70,110,170,0.85)'); g.addColorStop(0.75, 'rgba(20,35,70,0.7)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  x.save(); x.beginPath(); x.arc(128, 128, 96, 0, Math.PI * 2); x.clip();
  x.fillStyle = L.shirt || '#335'; x.beginPath(); x.ellipse(128, 236, 92, 62, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = L.skin || '#c68a5a'; x.fillRect(114, 150, 28, 34);
  x.beginPath(); x.ellipse(128, 118, 44, 52, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = L.hair || '#222'; x.beginPath(); x.ellipse(128, 92, 48, 34, 0, Math.PI, 0); x.fill();
  if (L.style === 'long') { x.fillRect(80, 92, 18, 70); x.fillRect(158, 92, 18, 70); }
  if (L.style === 'ponytail' || L.style === 'braid') { x.beginPath(); x.ellipse(176, 120, 10, 30, 0.3, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = '#1a1a1a'; x.beginPath(); x.arc(112, 118, 5, 0, Math.PI * 2); x.arc(144, 118, 5, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(80,30,30,0.7)'; x.lineWidth = 3; x.beginPath(); x.moveTo(116, 146); x.lineTo(140, 146); x.stroke();
  x.restore();
  x.strokeStyle = 'rgba(255,233,168,0.9)'; x.lineWidth = 4; x.beginPath(); x.arc(128, 128, 98, 0, Math.PI * 2); x.stroke();
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
}
