import * as THREE from 'three';
import { World } from './world.js';
import { Humanoid, randomLook, SKIN_TONES, HAIR_COLORS, OUTFIT_COLORS, HAIR_STYLES, BEARD_STYLES, EYE_COLORS, faceParams, buildOf, renderFace } from './character.js';
import { setWeaponEnv } from './weapons.js';
import { AudioEngine } from './audio.js';
import { Net } from './net.js';
import { Game } from './game.js';
import { rng } from './noise.js';
import { isTouch } from './touch.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (id) => document.getElementById(id);
// Pointer-lock requests outside a user gesture reject; swallow those quietly.
const _rpl = HTMLCanvasElement.prototype.requestPointerLock;
HTMLCanvasElement.prototype.requestPointerLock = function (...a) { try { const p = _rpl.apply(this, a); if (p && p.catch) p.catch(() => { }); return p; } catch (e) { } };
const BOT_NAMES = ['Rowan', 'Wren', 'Juniper', 'Cass', 'Thorne', 'Briar', 'Lark', 'Hollis', 'Ember', 'Sage', 'Flint', 'Ivy', 'Reed', 'Maren', 'Quill', 'Fenn', 'Tamsin', 'Corin', 'Linnea', 'Bram', 'Isla', 'Dax', 'Nell', 'Orrin', 'Petra', 'Kestrel', 'Soren', 'Ada', 'Bastian', 'Mira', 'Ansel', 'Odette'];

// ---------- settings ----------
const DEFAULTS = { name: '', look: null, quality: isTouch() ? 0 : 1, music: 0.6, sfx: 0.8, sens: 1, invertY: false, fov: 72, difficulty: 'normal', textHints: false };
function loadSettings() { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem('wwt-settings') || '{}') }; } catch (e) { return { ...DEFAULTS }; } }
function saveSettings() { try { localStorage.setItem('wwt-settings', JSON.stringify(app.settings)); } catch (e) { } }

const app = { settings: loadSettings(), paused: false, game: null };
window.__wwtApp = app; // handy for debugging from the console
if (!app.settings.look) app.settings.look = randomLook();
if (!app.settings.name) app.settings.name = 'Tribute' + Math.floor(100 + Math.random() * 900);
const Q = app.settings.quality;

// ---------- renderer ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: Q > 0, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.25, 2][Q]));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.55;
renderer.shadowMap.enabled = Q > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(app.settings.fov, window.innerWidth / window.innerHeight, 0.15, 9000);
Object.assign(app, { renderer, scene, camera, audio: new AudioEngine(), net: null });
app.audio.setVolumes(app.settings.music, app.settings.sfx);
// post-processing: multisampled HDR target + subtle bloom (high quality only)
let composer = null;
if (Q === 2) {
  const rt = new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 });
  composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.35, 0.55, 3.5));
  composer.addPass(new OutputPass());
}
app.renderFrame = () => { if (composer && !app.noPost) composer.render(); else renderer.render(scene, camera); };
window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); composer?.setSize(window.innerWidth, window.innerHeight); });

// ---------- boot ----------
let preview = null;
(async function boot() {
  try {
    app.world = await World.create(renderer, scene, Q, (msg, f) => { $('loadText').textContent = msg; $('loadBar').style.width = (f * 100).toFixed(0) + '%'; });
  } catch (e) {
    console.error(e); $('loadText').textContent = 'Could not start the 3D engine: ' + e.message; return;
  }
  setWeaponEnv(app.world.envTex);
  buildPreview();
  $('loadText').textContent = 'The forest is ready.';
  $('enterBtn').classList.remove('hidden');
  requestAnimationFrame(loop);
})();

$('enterBtn').onclick = () => {
  if (isTouch()) { try { const d = document.documentElement; (d.requestFullscreen || d.webkitRequestFullscreen)?.call(d)?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => { })).catch(() => { }); } catch (e) { } }
  app.audio.init(); app.audio.setVolumes(app.settings.music, app.settings.sfx); app.audio.setMode('menu');
  $('splash').classList.remove('show'); $('menu').classList.add('show');
};

function buildPreview() {
  if (preview) scene.remove(preview.obj);
  preview = new Humanoid(app.settings.look);
  preview.setWeapon('spear');
  const p = app.world.plates[0];
  preview.obj.position.set(p.x, p.y, p.z);
  scene.add(preview.obj);
}

// ---------- background ticking ----------
// Browsers pause requestAnimationFrame in hidden tabs. In online matches that would freeze the
// whole lobby if the host tabs out, so a worker timer keeps the simulation running (no rendering).
let bgLast = performance.now(), rafLast = performance.now();
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' })));
  w.onmessage = () => {
    const now = performance.now();
    if (!app.game || !app.net || now - rafLast < 250) return; // frames are still rendering normally
    const dt = Math.min(0.1, (now - bgLast) / 1000);
    bgLast = now; app.game.update(dt); clock.getDelta();
  };
} catch (e) { }

// ---------- loop ----------
const clock = new THREE.Clock();
let menuT = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(clock.getDelta(), 0.05);
  bgLast = rafLast = performance.now();
  if (app.game) {
    if (!(app.paused && app.game.mode === 'solo')) app.game.update(dt);
  } else {
    menuT += dt;
    const p = app.world.plates[0];
    // menu camera: slow orbit framing the tribute and the cornucopia
    const a = Math.atan2(p.z, p.x) + 0.55 + Math.sin(menuT * 0.05) * 0.12;
    const cx = p.x + Math.cos(a) * 4.2, cz = p.z + Math.sin(a) * 4.2;
    camera.position.set(cx, p.y + 1.7, cz);
    camera.lookAt(p.x * 0.55, p.y + 2.2, p.z * 0.55);
    preview.obj.rotation.y = Math.atan2(cx - p.x, cz - p.z) + Math.sin(menuT * 0.6) * 0.4 - 0.3;
    preview.update(dt, { speed: 0, grounded: true, pitch: 0 });
    app.world.setTime(0.36 + Math.sin(menuT * 0.02) * 0.04, preview.obj.position);
    app.world.update(dt, camera.position);
    app.world.updateFire(9999, camera.position);
    window.__wwt = { t: menuT };
  }
  if (composer && !app.noPost) composer.render(); else renderer.render(scene, camera);
}

// ---------- panels ----------
function panel(html, onClose) {
  $('panelBody').innerHTML = html; $('panel').classList.remove('hidden');
  $('panelClose').onclick = () => { closePanel(); onClose && onClose(); };
}
function closePanel() { $('panel').classList.add('hidden'); }

document.querySelector('.menu-buttons').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  app.audio.init(); app.audio.play('click');
  ({ solo: startSolo, quick: quickMatch, host: () => hostLobby(), join: joinLobby, custom: customize, settings: settingsPanel, howto: howTo, train: startTraining })[b.dataset.act]();
});

const howToHtml = `<h2>How to Play</h2>
<p class="muted">24 tributes enter a vast forest arena. Grab gear at the Cornucopia — or run. Survive hunger, thirst, wounds, fire and the other tributes. Last one standing wins.</p>
<h3>Controls</h3>
<div class="keys">
<kbd>W A S D</kbd><span>Move · <kbd>Shift</kbd> sprint · <kbd>Space</kbd> jump · <kbd>C</kbd> crouch (stealth) · <kbd>Alt</kbd> / mouse side button: dodge roll</span>
<kbd>Mouse</kbd><span>Look around (click the game to capture the mouse)</span>
<kbd>Left click</kbd><span>Tap: quick attack (varies each swing). Hold &amp; release: power attack that breaks blocks. Bows: hold to draw</span>
<kbd>Right click</kbd><span><b>Tap:</b> lock on to the tribute or mutt you're facing (tap again to release). <b>Hold:</b> block (melee or fists), or aim ranged weapons. Block right as a hit lands to <b>parry</b> and stagger the attacker</span>
<kbd>Right + left mouse</kbd><span>Stab (sword, spear or knife): hold your guard and click. With a shield and any other weapon: shield bash (staggers them)</span>
<kbd>C in water</kbd><span>Dive; swim toward where you look, Space kicks up</span>
<kbd>Middle mouse</kbd><span>Also locks on; the camera keeps your target in view</span>
<kbd>Combos</kbd><span>Click again as a swing lands to chain up to 3 hits; the third is a heavy finisher. Attack while sprinting for a lunging strike</span>
<kbd>V</kbd><span>Grab and throw an enemy to the ground. Goes straight through a block; downed enemies take extra damage</span>
<kbd>1–5 / Wheel</kbd><span>Switch weapon</span>
<kbd>R</kbd><span>Hold to aim a throw with your knife, hatchet, spear or trident (longer = stronger), release to throw. Click to use them in melee</span>
<kbd>E</kbd><span>Pick up · pry open supply crates at the Cornucopia · eat berries · drink & fill canteen · gather stones · take rabbit meat</span>
<kbd>Q</kbd><span>Quick-heal (bandage → splint → medkit)</span>
<kbd>F / G</kbd><span>Eat food / drink from canteen</span>
<kbd>T</kbd><span>Climb a tree (stand at the trunk). <kbd>W/S</kbd> climb up/down, <kbd>T</kbd> let go. Perched tributes are hard to spot and mutts can't reach them</span>
<kbd>H</kbd><span>Emote: twerk (moving, attacking or jumping stops it)</span>
<kbd>Z</kbd><span>Sleep / wake. Restores your Rest bar. Safer up a tree or next to a campfire</span>
<kbd>C</kbd><span>In deep water: dive under (arrows can't reach you, but watch your Breath). <kbd>V</kbd> on a swimmer holds them under</span>
<kbd>Attack a tree</kbd><span>Shakes anyone climbing it. Axes shake hardest; enough shaking knocks a perched tribute down</span>
<kbd>B</kbd><span>Build a campfire (cook raw meat with <kbd>E</kbd>, sleep better). Its smoke can give you away</span>
<kbd>X</kbd><span>Drop weapon · <kbd>Tab</kbd> backpack · <kbd>M</kbd> map · <kbd>Enter</kbd> chat · <kbd>Esc</kbd> pause</span>
</div>
<h3>Survival</h3>
<p class="muted">Hunger and thirst drain constantly (faster when sprinting); at zero they hurt you. Low hunger or thirst shrinks your stamina. Eat and drink above 55 to slowly heal.</p>
<p class="muted"><b>Injuries:</b> blades cause <b>bleeding</b> (bandage it, or it turns into <b>infection</b>). Blunt hits and long falls can <b>break legs</b> (you limp, can't sprint — use a splint). Head hits cause <b>concussion</b> (blurred vision). Arm wounds slow your attacks. Medicine kits cure almost anything.</p>
<p class="muted"><b>Rest:</b> your Rest bar drains over time (faster at night away from a fire). When it's low your stamina shrinks and your aim wavers. Sleep to recover, but sleeping tributes are easy prey.</p>
<p class="muted"><b>Food:</b> red and blue berries are safe. <b>Dark purple berries are deadly.</b> <b>Hunt</b> rabbits, deer and boars (boars fight back!) and butcher them with <kbd>E</kbd>. Raw meat can make you sick, so cook it at a campfire. Lakes and rivers are safe to drink from.</p>
<p class="muted"><b>Combat:</b> head hits deal extra damage, hits from behind deal 35% more, sleeping targets take 50% more. Blocking frontal melee costs stamina. Arrows can be recovered from trees and the ground.</p>
<p class="muted"><b>Armor:</b> leather armor, scale mail and iron helmets absorb part of each hit and reduce bleeding, until they break. Scale mail slows you a little.</p>
<p class="muted"><b>Shields:</b> wooden and iron shields ride on your left arm with any one-handed weapon. Block to raise it: it stops almost all of a hit, survives power attacks and catches arrows from the front. Even lowered it sometimes deflects an arrow. It splinters after enough punishment. Two-handers and bows sling it on your back.</p>
<p class="muted"><b>Phones:</b> play sideways. Left thumb: joystick (push to the edge to sprint). Right thumb: drag to look. Buttons for attack, block, jump, roll and the rest; tap a weapon in the bar to switch.</p>
<h3>The Arena</h3>
<p class="muted">All supplies start at the <b>Cornucopia</b>: the best weapons and shields stand on weapon racks, and sealed crates hold more. There are no crates in the woods. Three arenas: the <b>Wildwood</b>, the <b>Sunken Sands</b> and <b>The Hollow</b>, a dead forest under a blood moon where night never ends. The arena won't let you hide forever: <b>stray too far from every other tribute and from the Cornucopia and a herder mutt comes for you</b>, driving you back toward them. Listen for crows gathering overhead; that's your warning. You can fight it, but it's big and it bites hard. Packs of <b>mutts</b> are also released over time, a <b>toxic fog</b> rolls through the woods, and a <b>feast</b> lures everyone to the center. Sponsors drop silver parachutes to tributes who impress them. Listen closely: wounded tributes scream, and everyone nearby can hear it.</p>`;
function howTo() { panel(howToHtml); }

function settingsPanel(onClose) {
  const s = app.settings;
  panel(`<h2>Settings</h2>
  <div class="row"><label>Graphics quality</label><div class="chips" id="qChips">${['Low', 'Medium', 'High'].map((n, i) => `<button class="chip ${s.quality === i ? 'on' : ''}" data-q="${i}">${n}</button>`).join('')}</div></div>
  <p class="muted" id="qNote" style="font-size:12px;margin:-4px 0 8px;text-align:right">${''}</p>
  <div class="row"><label>Bot difficulty</label><div class="chips" id="dChips">${['easy', 'normal', 'hard'].map(d => `<button class="chip ${s.difficulty === d ? 'on' : ''}" data-d="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}</div></div>
  <div class="row"><label>Music volume</label><input type="range" id="sMusic" min="0" max="1" step="0.05" value="${s.music}"></div>
  <div class="row"><label>Effects volume</label><input type="range" id="sSfx" min="0" max="1" step="0.05" value="${s.sfx}"></div>
  <div class="row"><label>Mouse sensitivity</label><input type="range" id="sSens" min="0.2" max="3" step="0.05" value="${s.sens}"></div>
  <div class="row"><label>Field of view</label><input type="range" id="sFov" min="55" max="95" step="1" value="${s.fov}"></div>
  <div class="row"><label>Invert mouse Y</label><div class="chips"><button class="chip ${s.invertY ? 'on' : ''}" id="sInv">${s.invertY ? 'On' : 'Off'}</button></div></div>
  <div class="row"><label>On-screen messages<br><small class="muted">Off: events are told only through sound</small></label><div class="chips"><button class="chip ${s.textHints ? 'on' : ''}" id="sTxt">${s.textHints ? 'On' : 'Off'}</button></div></div>`, onClose);
  $('qChips').onclick = (e) => { const b = e.target.closest('[data-q]'); if (!b) return; s.quality = +b.dataset.q; saveSettings(); [...$('qChips').children].forEach(c => c.classList.toggle('on', c === b)); $('qNote').textContent = s.quality !== Q ? 'Reload the page to apply graphics changes.' : ''; };
  $('dChips').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; s.difficulty = b.dataset.d; saveSettings(); [...$('dChips').children].forEach(c => c.classList.toggle('on', c === b)); };
  $('sMusic').oninput = (e) => { s.music = +e.target.value; app.audio.setVolumes(s.music, s.sfx); saveSettings(); };
  $('sSfx').oninput = (e) => { s.sfx = +e.target.value; app.audio.setVolumes(s.music, s.sfx); saveSettings(); };
  $('sSens').oninput = (e) => { s.sens = +e.target.value; saveSettings(); };
  $('sFov').oninput = (e) => { s.fov = +e.target.value; camera.fov = s.fov; camera.updateProjectionMatrix(); saveSettings(); };
  $('sTxt').onclick = (e) => { s.textHints = !s.textHints; e.target.classList.toggle('on', s.textHints); e.target.textContent = s.textHints ? 'On' : 'Off'; saveSettings(); };
  $('sInv').onclick = (e) => { s.invertY = !s.invertY; e.target.classList.toggle('on', s.invertY); e.target.textContent = s.invertY ? 'On' : 'Off'; saveSettings(); };
}

function customize() {
  const s = app.settings, L = s.look;
  const sw = (key, list) => `<div class="swatches" data-key="${key}">${list.map(c => `<button class="swatch ${L[key] === c ? 'on' : ''}" style="background:${c}" data-v="${c}" aria-label="${c}"></button>`).join('')}</div>`;
  const E = faceParams(L, buildOf(L)), FV = (k) => (L.face && typeof L.face[k] === 'number') ? L.face[k] : E[k];
  const SL = [['wid', 'Face width', 0.92, 1.08], ['jawW', 'Jaw', 0.78, 1.3], ['noseL', 'Nose length', 0.84, 1.2], ['noseW', 'Nose width', 0.75, 1.35], ['lipF', 'Lips', 0.7, 1.5], ['ex', 'Eye spacing', 0.029, 0.0355]];
  panel(`<h2>Customize Tribute</h2>
  <div class="faceRow"><canvas id="facePrev" width="256" height="256"></canvas><div class="faceCtl">
    ${SL.map(([k, n, a, b]) => `<label class="fs"><span>${n}</span><input type="range" data-face="${k}" min="${a}" max="${b}" step="${(b - a) / 100}" value="${FV(k)}"></label>`).join('')}
    <button class="btn ghost" id="cFace">New face</button>
  </div></div>
  <div class="row"><label>Eyes</label><div class="swatches" data-key="eyeColor">${EYE_COLORS.map(c => `<button class="swatch ${L.eyeColor === c ? 'on' : ''}" style="background:${c}" data-v="${c}" aria-label="eye colour ${c}"></button>`).join('')}</div></div>
  <div class="row"><label>Name</label><input type="text" id="cName" maxlength="16" value="${escAttr(s.name)}"></div>
  <div class="row"><label>Build</label><div class="chips" data-key="body"><button class="chip ${L.body !== 'f' ? 'on' : ''}" data-v="m">Broad</button><button class="chip ${L.body === 'f' ? 'on' : ''}" data-v="f">Slim</button></div></div>
  <div class="row"><label>Skin</label>${sw('skin', SKIN_TONES)}</div>
  <div class="row"><label>Hair color</label>${sw('hair', HAIR_COLORS)}</div>
  <div class="row"><label>Hair style</label><div class="chips" data-key="style">${HAIR_STYLES.map(h => `<button class="chip ${L.style === h ? 'on' : ''}" data-v="${h}">${h}</button>`).join('')}</div></div>
  <div class="row"><label>Facial hair</label><div class="chips" data-key="beard">${BEARD_STYLES.map(h => `<button class="chip ${(L.beard || 'none') === h ? 'on' : ''}" data-v="${h}">${h}</button>`).join('')}</div></div>
  <div class="row"><label>Jacket</label>${sw('shirt', OUTFIT_COLORS)}</div>
  <div class="row"><label>Trousers</label>${sw('pants', ['#3b3326', '#2a2e33', '#4a3b2a', '#30362b', '#232323', '#4a4038'])}</div>
  <div class="row"><label>Sleeves</label><div class="chips" data-key="sleeves"><button class="chip ${L.sleeves ? 'on' : ''}" data-v="1">Long</button><button class="chip ${!L.sleeves ? 'on' : ''}" data-v="0">Short</button></div></div>
  <div class="actions"><button class="btn ghost" id="cRand">Randomize</button><button class="btn" id="cDone">Done</button></div>`);
  $('panelBody').onclick = (e) => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const key = b.parentElement.dataset.key; if (!key) return;
    L[key] = key === 'sleeves' ? b.dataset.v === '1' : b.dataset.v;
    [...b.parentElement.children].forEach(c => c.classList.toggle('on', c === b));
    saveSettings(); buildPreview(); drawFace();
  };
  // live face preview
  let pend = false;
  const drawFace = () => { if (pend) return; pend = true; requestAnimationFrame(() => { pend = false; try { const c = renderFace(L, renderer, 256, 0x16201a, true); $('facePrev')?.getContext('2d').drawImage(c, 0, 0); } catch (e) { console.warn(e); } }); };
  drawFace();
  $('panelBody').oninput = (e) => { const k = e.target.dataset && e.target.dataset.face; if (!k) return; L.face = L.face || {}; L.face[k] = +e.target.value; saveSettings(); drawFace(); clearTimeout(customize.pt); customize.pt = setTimeout(buildPreview, 250); };
  $('cFace').onclick = () => { L.seed = Math.random(); delete L.face; saveSettings(); buildPreview(); customize(); };
  $('cName').oninput = (e) => { s.name = e.target.value.trim().slice(0, 16) || 'Tribute'; saveSettings(); };
  $('cRand').onclick = () => { s.look = randomLook(); saveSettings(); buildPreview(); customize(); };
  $('cDone').onclick = closePanel;
}
function escAttr(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

// ---------- matches ----------
function makeRoster(humans, seed) {
  const r = rng(seed), roster = humans.map((h, i) => ({ id: 't' + i, name: h.name, look: h.look, owner: h.owner, bot: false, strength: h.strength || 1 }));
  const names = BOT_NAMES.filter(n => !humans.some(h => h.name === n)).sort(() => r() - 0.5);
  for (let i = roster.length; i < 24; i++) roster.push({ id: 't' + i, name: names[i % names.length], look: randomLook(r), owner: 'host', bot: true, strength: strengthOf(3 + Math.floor(r() * 8)) });
  // shuffle plate order
  for (let i = roster.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [roster[i], roster[j]] = [roster[j], roster[i]]; }
  return roster;
}
// training score (1-12) sets strength: every point is worth a little damage
function strengthOf(rating) { return 0.85 + (Math.max(1, Math.min(12, rating)) - 1) / 11 * 0.4; }
function myStrength() { return strengthOf(app.settings.training || 5); }
function showTrainScore() { const el = $('trainScore'); if (el) el.textContent = app.settings.training ? `score ${app.settings.training}/12` : 'not trained'; }
showTrainScore();
function startTraining() {
  const seed = Math.floor(Math.random() * 1e9);
  panel(`<h2>Training Center</h2><p class="muted">You have <b>2 minutes</b>. Grab weapons from the rack, then score points by hitting the straw dummies (the moving one is worth more, head hits more again) and by shooting the archery targets at 15, 25 and 35 m (bullseye = 50).</p><p class="muted">Your result becomes a <b>training score from 1 to 12</b>, and that score sets your <b>strength</b>: how much damage you deal in every game, from −15% at 1 to +25% at 12.</p><div class="actions"><button class="btn" id="tGo">Begin training</button></div>`);
  $('tGo').onclick = () => startGame({ mode: 'training', seed, myId: 't0', difficulty: 'normal', roster: [{ id: 't0', name: app.settings.name, look: app.settings.look, owner: 'host', bot: false, strength: 1 }] });
}
app.trainingDone = (score) => {
  const rating = Math.max(1, Math.min(12, 1 + Math.floor(score / 140)));
  const prev = app.settings.training || 0; app.settings.training = rating; saveSettings(); showTrainScore();
  const pct = Math.round((strengthOf(rating) - 1) * 100);
  setTimeout(() => { app.toMenu(); panel(`<h2>Training complete</h2><div class="code">${rating}</div><p class="muted" style="text-align:center">Points: ${score}${prev ? ` · previous score ${prev}` : ''}</p><p class="muted" style="text-align:center">Strength in the arena: <b>${pct >= 0 ? '+' : ''}${pct}% damage</b></p><div class="actions"><button class="btn ghost" id="tAgain">Train again</button><button class="btn" id="tDone">Done</button></div>`); $('tAgain').onclick = startTraining; $('tDone').onclick = closePanel; }, 1500);
};
// rebuild the arena when the next match is on the other map
async function ensureWorld(biome) {
  if (!biome || app.world.biome === biome) return;
  $('splash').classList.add('show'); $('enterBtn').classList.add('hidden'); $('loadBar').style.width = '0%';
  const old = app.world;
  const nw = await World.create(renderer, scene, Q, (msg, f) => { $('loadText').textContent = msg; $('loadBar').style.width = (f * 100).toFixed(0) + '%'; }, biome);
  old.dispose(); app.world = nw; setWeaponEnv(nw.envTex); buildPreview();
  $('splash').classList.remove('show');
}
export const MAPS = { forest: 'Wildwood', desert: 'Sunken Sands', dread: 'The Hollow' };
const pickMap = (m) => MAPS[m] ? m : ['forest', 'desert', 'dread'][Math.floor(Math.random() * 3)];
app.ensureWorld = ensureWorld; // handy for debugging from the console
app.startSoloOn = (map) => { const seed = Math.floor(Math.random() * 1e9); startGame({ mode: 'solo', seed, myId: 't0', map, difficulty: app.settings.difficulty, roster: makeRoster([{ name: app.settings.name, look: app.settings.look, owner: 'host', strength: myStrength() }], seed) }); };
async function startGame(opts) {
  closePanel();
  if (opts.mode === 'training') opts.map = 'forest';
  opts.map = pickMap(opts.map);
  $('menu').classList.remove('show');
  await ensureWorld(opts.map);
  $('menu').classList.remove('show');
  if (preview) preview.obj.visible = false;
  app.paused = false;
  app.game = new Game(app, opts);
}
function startSolo() {
  const seed = Math.floor(Math.random() * 1e9);
  startGame({ mode: 'solo', seed, myId: 't0', difficulty: app.settings.difficulty, roster: makeRoster([{ name: app.settings.name, look: app.settings.look, owner: 'host', strength: myStrength() }], seed).map(x => x) });
  // ensure my id is right after shuffle
}
app.toMenu = () => {
  if (app.game) { app.game.destroy(); app.game = null; }
  if (app.net) { app.net.close(); app.net = null; }
  $('endScreen').classList.remove('show'); $('pause').classList.remove('show');
  $('menu').classList.add('show'); preview.obj.visible = true;
  app.audio.setMode('menu'); app.paused = false;
};
app.hostLeft = () => { app.toMenu(); panel(`<h2>Lobby closed</h2><p class="muted">The host left the match.</p>`); };

// ---------- private lobbies ----------
const QM_SLOTS = 6, qmCode = (i) => 'QUICK' + i;
async function hostLobby(quick = null) {
  const title = quick ? 'Quick Match' : 'Private Lobby';
  let net = quick?.net, code = quick?.code;
  if (!net) {
    panel(`<h2>${title}</h2><p class="muted">Creating lobby…</p>`, () => { if (!app.game && app.net) { app.net.close(); app.net = null; } });
    net = app.net = new Net();
    try { code = await net.host(); } catch (e) { panel(`<h2>${title}</h2><p class="err">${e.message}</p>`); app.net = null; return; }
  }
  app.net = net;
  const players = [{ peer: 'host', name: app.settings.name, look: app.settings.look, strength: myStrength() }];
  let map = quick ? 'random' : (app.settings.lobbyMap || 'random'), startAt = quick ? performance.now() + 45000 : 0, tick = null;
  const left = () => Math.max(0, Math.ceil((startAt - performance.now()) / 1000));
  const begin = () => {
    clearInterval(tick); if (app.game || app.net !== net) return;
    const seed = Math.floor(Math.random() * 1e9), m = pickMap(map === 'random' ? null : map);
    const roster = makeRoster(players.map(p => ({ name: p.name, look: p.look, owner: p.peer, strength: p.strength })), seed);
    for (const p of players) if (p.peer !== 'host') {
      const mine = roster.find(r => r.owner === p.peer && !r.bot);
      net.send(p.peer, { type: 'start', roster, seed, map: m, difficulty: app.settings.difficulty, myId: mine.id });
    }
    net.on('hello', (msg, from) => net.send(from, { type: 'reject', reason: 'That match has already started.' }));
    startGame({ mode: 'host', seed, map: m, roster, difficulty: app.settings.difficulty, myId: roster.find(r => r.owner === 'host' && !r.bot).id });
  };
  const mapChips = () => `<div class="row"><label>Map</label><div class="chips" id="lMap">${[['random', 'Random'], ...Object.entries(MAPS)].map(([k, n]) => `<button class="chip ${map === k ? 'on' : ''}" data-m="${k}">${n}</button>`).join('')}</div></div>`;
  const render = () => {
    if (app.game || app.net !== net) return;
    if (quick) {
      panel(`<h2>Quick Match</h2><p class="muted">You're hosting an open lobby. Anyone who picks Quick Match joins you; empty spots are filled with bots.</p>
        <div class="code" id="qmLeft">${left()}</div><p class="muted" style="text-align:center;font-size:13px">seconds until the Trials begin · ${players.length} / 24 players</p>
        <ul class="plist">${players.map(p => `<li>${escAttr(p.name)}<span class="muted">${p.peer === 'host' ? 'host' : 'player'}</span></li>`).join('')}</ul>
        <div class="actions"><button class="btn" id="lStart">Start now</button></div>`, () => { clearInterval(tick); net.close(); app.net = null; });
      $('lStart').onclick = begin; return;
    }
    panel(`<h2>Private Lobby</h2><p class="muted">Share this code with friends. Empty spots are filled with bots.</p>
      <div class="code">${code}</div>
      <p class="muted" style="text-align:center;font-size:13px">${players.length} / 24 players · ${24 - players.length} bots</p>
      <ul class="plist">${players.map(p => `<li>${escAttr(p.name)}<span class="muted">${p.peer === 'host' ? 'host' : 'player'}</span></li>`).join('')}</ul>
      ${mapChips()}
      <div class="row"><label>Bot difficulty</label><div class="chips" id="lDiff">${['easy', 'normal', 'hard'].map(d => `<button class="chip ${app.settings.difficulty === d ? 'on' : ''}" data-d="${d}">${d}</button>`).join('')}</div></div>
      <div class="actions"><button class="btn ghost" id="copyCode">Copy code</button><button class="btn" id="lStart">Start the Trials</button></div>`, () => { net.close(); app.net = null; });
    $('lMap').onclick = (e) => { const b = e.target.closest('[data-m]'); if (!b) return; map = b.dataset.m; app.settings.lobbyMap = map; saveSettings(); broadcastLobby(); render(); };
    $('lDiff').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; app.settings.difficulty = b.dataset.d; saveSettings(); render(); };
    $('copyCode').onclick = () => { navigator.clipboard?.writeText(code).catch(() => { }); $('copyCode').textContent = 'Copied'; };
    $('lStart').onclick = begin;
  };
  const broadcastLobby = () => net.broadcast({ type: 'lobby', code: quick ? 'Quick Match' : code, quick: !!quick, left: quick ? left() : 0, map: MAPS[map] || 'Random map', players: players.map(p => ({ name: p.name, host: p.peer === 'host' })) });
  net.on('hello', (m, from) => {
    if (players.length >= 24 || (quick && left() < 3)) { net.send(from, { type: 'reject', reason: 'Lobby is full.' }); return; }
    if (!!m.quick !== !!quick) { net.send(from, { type: 'reject', reason: 'Not a quick match.' }); return; }
    if (quick) startAt = Math.max(startAt, performance.now() + 15000); // give newcomers a moment
    if (!players.some(p => p.peer === from)) players.push({ peer: from, name: String(m.name || 'Tribute').slice(0, 16), look: sanitizeLook(m.look), strength: Math.max(0.85, Math.min(1.25, +m.strength || 1)) });
    broadcastLobby(); render();
  });
  net.on('_leave', (m, from) => { const i = players.findIndex(p => p.peer === from); if (i > 0) { players.splice(i, 1); broadcastLobby(); render(); } });
  if (quick) {
    let lastMerge = performance.now();
    tick = setInterval(async () => {
      if (app.game || app.net !== net) { clearInterval(tick); return; }
      const el = $('qmLeft'); if (el) el.textContent = left(); broadcastLobby();
      // alone in a higher slot? fold into an earlier open lobby so players don't end up split
      if (players.length === 1 && quick.slot > 0 && performance.now() - lastMerge > 7000 && left() > 8) {
        lastMerge = performance.now();
        const found = await findQuick(quick.slot);
        if (found && app.net === net && players.length === 1 && !app.game) { clearInterval(tick); net.close(); clientLobby(found.net, found.m); return; }
      }
      if (left() <= 0) begin();
    }, 1000);
  }
  render();
}
// ---------- quick match: join the first open public lobby, or open one ----------
function tryQuick(i) {
  return new Promise((res) => {
    const net = new Net(); let done = false;
    const fail = () => { if (done) return; done = true; net.close(); res(null); };
    net.join(qmCode(i), true, 6000).then(() => {
      net.on('lobby', (m) => { if (done) return; done = true; res({ net, m, slot: i }); });
      net.on('reject', fail); net.on('_hostLeft', fail);
      net.toHost({ type: 'hello', quick: true, name: app.settings.name, look: app.settings.look, strength: myStrength() });
      setTimeout(fail, 4000);
    }).catch(fail);
  });
}
async function findQuick(below = QM_SLOTS) {
  const res = await Promise.all(Array.from({ length: below }, (_, i) => tryQuick(i)));
  const best = res.find(Boolean);
  for (const r of res) if (r && r !== best) r.net.close();
  return best || null;
}
async function quickMatch() {
  let cancelled = false;
  panel(`<h2>Quick Match</h2><p class="muted">Looking for an open match…</p>`, () => { cancelled = true; if (!app.game && app.net) { app.net.close(); app.net = null; } });
  if (typeof window.Peer !== 'function') { panel(`<h2>Quick Match</h2><p class="err">Networking library failed to load. Check your connection.</p>`); return; }
  const found = await findQuick();
  if (cancelled) { found?.net.close(); return; }
  if (found) { clientLobby(found.net, found.m); return; }
  // nobody is waiting: open the first free slot and wait for others
  for (let i = 0; i < QM_SLOTS; i++) {
    const net = new Net();
    try { await net.host(qmCode(i)); } catch (e) { net.close(); continue; }
    if (cancelled) { net.close(); return; }
    hostLobby({ net, code: qmCode(i), slot: i }); return;
  }
  panel(`<h2>Quick Match</h2><p class="err">Every quick-match lobby is busy right now. Try again in a minute, or create a private lobby.</p>`);
}
function sanitizeLook(l) {
  const ok = (v, list) => list.includes(v) ? v : list[0];
  l = l || {};
  const face = {}; if (l.face && typeof l.face === 'object') for (const k of ['wid', 'jawW', 'noseL', 'noseW', 'lipF', 'ex']) { const v = +l.face[k]; if (Number.isFinite(v)) face[k] = Math.max(0.02, Math.min(1.6, v)); }
  return { skin: ok(l.skin, SKIN_TONES), hair: ok(l.hair, HAIR_COLORS), shirt: ok(l.shirt, OUTFIT_COLORS), pants: /^#[0-9a-f]{6}$/i.test(l.pants) ? l.pants : '#3b3326', style: ok(l.style, HAIR_STYLES), sleeves: !!l.sleeves,
    body: l.body === 'f' ? 'f' : 'm', seed: Number.isFinite(+l.seed) ? +l.seed % 1 : 0.5, eyeColor: EYE_COLORS.includes(l.eyeColor) ? l.eyeColor : undefined, beard: BEARD_STYLES.includes(l.beard) ? l.beard : 'none', face };
}
function joinLobby() {
  panel(`<h2>Join Private Lobby</h2><p class="muted">Enter the 5-character code from your host.</p>
    <div class="row"><input type="text" id="jCode" maxlength="5" placeholder="ABCDE" style="flex:1;text-transform:uppercase;font-size:22px;letter-spacing:.3em;text-align:center"></div>
    <p class="err" id="jErr"></p>
    <div class="actions"><button class="btn" id="jGo">Join</button></div>`);
  const go = async () => {
    const code = $('jCode').value; $('jErr').textContent = 'Connecting…'; $('jGo').disabled = true;
    const net = new Net();
    try { await net.join(code); } catch (e) { $('jErr').textContent = e.message; $('jGo').disabled = false; return; }
    clientLobby(net, null);
    net.toHost({ type: 'hello', name: app.settings.name, look: app.settings.look, strength: myStrength() });
  };
  $('jGo').onclick = go;
  $('jCode').onkeydown = (e) => { if (e.key === 'Enter') go(); };
  setTimeout(() => $('jCode').focus(), 50);
}

function clientLobby(net, first) {
  app.net = net;
  const show = (m) => {
    if (app.game || app.net !== net) return;
    panel(`<h2>${m.quick ? 'Quick Match' : 'Lobby ' + escAttr(m.code)}</h2><p class="muted">${m.quick ? `Starting in <b>${m.left}</b> s` : 'Waiting for the host to start…'} · ${escAttr(m.map || 'Random map')}</p>
      <ul class="plist">${m.players.map(p => `<li>${escAttr(p.name)}<span class="muted">${p.host ? 'host' : 'player'}</span></li>`).join('')}</ul>
      <p class="muted" style="font-size:13px">${24 - m.players.length} spots will be filled by bots.</p>`, () => { net.close(); app.net = null; });
  };
  net.on('lobby', show);
  net.on('reject', (m) => { net.close(); app.net = null; panel(`<h2>Can't join</h2><p class="err">${escAttr(m.reason)}</p>`); });
  net.on('start', (m) => startGame({ mode: 'client', seed: m.seed, map: m.map || 'forest', roster: m.roster, myId: m.myId, difficulty: m.difficulty }));
  net.on('_hostLeft', () => { if (!app.game) { app.net = null; panel(`<h2>Lobby closed</h2><p class="muted">The host closed the lobby.</p>`); } });
  if (first) show(first);
}

// ---------- pause / end ----------
document.addEventListener('pointerlockchange', () => {
  const g = app.game;
  if (!g || document.pointerLockElement) return;
  if (!g.over && !g.inventoryOpen && !g.chatOpen && g.me.alive && !g.mapOpen) { app.paused = true; $('pauseNote').textContent = g.mode === 'solo' ? 'The arena holds its breath.' : 'The Trials continue while you\'re away.'; $('pause').classList.add('show'); }
});
$('resumeBtn').onclick = () => { $('pause').classList.remove('show'); app.paused = false; renderer.domElement.requestPointerLock(); };
$('pauseSettings').onclick = () => settingsPanel();
$('pauseHowto').onclick = () => howTo();
$('quitBtn').onclick = () => app.toMenu();
$('menuBtn').onclick = () => app.toMenu();
$('specMenu').onclick = (e) => { e.preventDefault(); app.toMenu(); };
$('spectateBtn').onclick = () => app.game && app.game.startSpectate();
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && app.paused && app.game) { $('resumeBtn').click(); }
});
