import { WEAPONS, CONSUMABLES, AMMO, ARMOR } from './weapons.js';
import { HALF, SIZE, PLAY } from './world.js';
import { smoothstep } from './noise.js';

const $ = (id) => document.getElementById(id);

export function makeMapCanvas(world, S = 640) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = -HALF + (i + 0.5) / S * SIZE, z = -HALF + (j + 0.5) / S * SIZE;
    const h = world.heightAt(x, z), f = world.forestDensity(x, z);
    let r, g, b;
    if (h < -0.35) { const d = Math.min(1, -h / 3); r = 40 - d * 20; g = 90 - d * 30; b = 110 - d * 20; }
    else {
      r = 78 - f * 40; g = 112 - f * 40; b = 48 - f * 20;
      const rk = smoothstep(32, 60, h); r += (128 - r) * rk; g += (124 - g) * rk; b += (116 - b) * rk;
      const shade = (world.heightAt(x - 2, z - 2) - h) * 6; r += shade; g += shade; b += shade;
    }
    const k = (j * S + i) * 4; img.data[k] = r; img.data[k + 1] = g; img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // cornucopia
  ctx.fillStyle = '#e8c36a'; ctx.beginPath(); ctx.arc(S / 2, S / 2, 4, 0, Math.PI * 2); ctx.fill();
  return cv;
}

export class Hud {
  constructor(game) {
    this.g = game;
    this.el = {
      hud: $('hud'), alive: $('aliveCount'), kills: $('killCount'), clock: $('clockPill'), feed: $('killfeed'), ann: $('announce'), sub: $('subAnnounce'),
      count: $('countdown'), prompt: $('prompt'), channel: $('channel'), channelText: $('channelText'), ring: document.querySelector('#channel circle'),
      inj: $('injuries'), hotbar: $('hotbar'), pouch: $('pouch'), mini: $('minimap'), zone: $('zoneInfo'), strip: $('compassStrip'),
      hit: $('hitmark'), fx: $('fxOverlay'), inv: $('inventory'), big: $('bigmap'), bigc: $('bigmapCanvas'), chat: $('chatLog'), cross: $('crosshair'),
    };
    this.bars = ['hp', 'st', 'hu', 'th', 'en'].map(k => document.querySelector(`#stats .${k}`));
    this.map = makeMapCanvas(game.world, 640);
    this.annT = 0; this.subT = 0; this.slow = 0; this.flashA = 0; this.flashC = '255,0,0';
    // compass strip
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    let html = '';
    for (let rep = 0; rep < 3; rep++) for (let d = 0; d < 360; d += 15) html += d % 45 === 0 ? `<span>${dirs[d / 45]}</span>` : `<span class="minor">${d % 30 === 0 ? '|' : '·'}</span>`;
    this.el.strip.innerHTML = html;
    this.el.hud.classList.remove('hidden');
    this.el.feed.innerHTML = ''; this.el.chat.innerHTML = '';
  }
  announce(a, b = '', dur = 4.5, force = false) {
    if (!force && !this.g.settings.textHints) return; // in-match info is conveyed by sound unless text hints are on
    this.el.ann.textContent = a; this.el.ann.classList.add('show'); this.annT = dur;
    this.el.sub.textContent = b; this.el.sub.classList.toggle('show', !!b); this.subT = dur;
  }
  feed(html) {
    if (!this.g.settings.textHints) return;
    const d = document.createElement('div'); d.innerHTML = html; this.el.feed.prepend(d);
    while (this.el.feed.children.length > 6) this.el.feed.lastChild.remove();
    setTimeout(() => d.remove(), 9000);
  }
  chat(name, text) {
    const d = document.createElement('div'); d.textContent = `${name}: ${text}`; this.el.chat.append(d);
    while (this.el.chat.children.length > 6) this.el.chat.firstChild.remove();
    setTimeout(() => d.remove(), 15000);
  }
  hitmark(kill) { const h = this.el.hit; h.classList.add('show'); h.classList.toggle('kill', !!kill); clearTimeout(this.hmT); this.hmT = setTimeout(() => h.classList.remove('show'), 160); }
  flash(color, a) { this.flashC = color; this.flashA = Math.max(this.flashA, a); }
  heading(yaw) { return Math.atan2(Math.sin(yaw), -Math.cos(yaw)); }
  update(dt) {
    const g = this.g, me = g.viewTarget(), self = g.me;
    if (this.annT > 0 && (this.annT -= dt) <= 0) this.el.ann.classList.remove('show');
    if (this.subT > 0 && (this.subT -= dt) <= 0) this.el.sub.classList.remove('show');
    // countdown
    const cdTxt = g.time < 0 ? String(Math.ceil(-g.time)) : '';
    if (cdTxt !== this.el.count.textContent) { this.el.count.textContent = cdTxt; this.el.count.classList.remove('pop'); void this.el.count.offsetWidth; if (cdTxt) this.el.count.classList.add('pop'); }
    // overlay effects (damage flash, poison, bleeding, burn)
    this.flashA = Math.max(0, this.flashA - dt * 2.2);
    let ov = '';
    if (self.alive) {
      const low = self.hp < 30 ? (30 - self.hp) / 30 * 0.45 : 0;
      const poison = self.inj.poison > 0 ? 0.22 : 0;
      ov = `radial-gradient(ellipse at center, transparent 45%, rgba(${this.flashC},${Math.min(0.7, this.flashA + low)}) 100%)`;
      if (poison) ov += `, radial-gradient(ellipse at center, rgba(80,160,40,${poison * 0.5}) 0%, rgba(60,140,20,${poison}) 100%)`;
      if (g.zonePhases && g.outsideZone(self)) ov += `, radial-gradient(ellipse at center, transparent 30%, rgba(90,0,60,${0.35 + Math.sin(performance.now() / 300) * 0.1}) 100%)`;
      if (self.sleeping) ov = `radial-gradient(ellipse at center, rgba(0,0,8,.72) 0%, rgba(0,0,8,.95) 100%), ` + ov;
      else if (self.energy < 25) ov += `, radial-gradient(ellipse at center, transparent 35%, rgba(0,0,10,${(25 - self.energy) / 25 * 0.6}) 100%)`;
    }
    this.el.fx.style.background = ov; this.el.fx.style.opacity = ov ? 1 : 0;
    const blur = self.alive ? (self.inj.conc > 0 ? 1.6 : 0) + (self.thirst < 12 ? 0.8 : 0) + (self.inj.infect > 0.5 ? 0.6 : 0) : 0;
    let filt = blur ? `blur(${blur.toFixed(1)}px)` : (self.inj.poison > 0 && self.alive ? 'saturate(0.6) hue-rotate(20deg)' : '');
    if (self.alive && self.venom > 0) { const k = Math.min(1, self.venom / 20), tt = performance.now() / 1000; filt += ` hue-rotate(${Math.round(Math.sin(tt * 0.9) * 140 * k)}deg) saturate(${(1 + k).toFixed(2)}) blur(${(Math.abs(Math.sin(tt * 1.7)) * 1.5 * k).toFixed(2)}px)`; }
    g.app.renderer.domElement.style.filter = filt;
    // lock-on marker over the target
    const lm = document.getElementById('lockMark');
    if (lm) { if (g.lock && g.lock.alive) { const v = g.lock.pos.clone().setY(g.lock.pos.y + (g.lock.isMutt ? 1.3 : 2.1)).project(g.camera); lm.style.display = v.z < 1 ? 'block' : 'none'; lm.style.left = ((v.x + 1) / 2 * innerWidth) + 'px'; lm.style.top = ((1 - v.y) / 2 * innerHeight) + 'px'; } else lm.style.display = 'none'; }
    // compass
    const hd = this.heading(g.camYaw) * 180 / Math.PI, w = this.el.strip.parentElement.clientWidth;
    this.el.strip.style.transform = `translateX(${w / 2 - ((hd + 360) % 360 + 360) / 15 * 30 - 15}px)`;
    this.slow -= dt; if (this.slow > 0) return; this.slow = 0.1;
    // top right
    this.el.alive.textContent = g.aliveCount(); this.el.kills.textContent = self.kills;
    const day = Math.floor(g.tod()) + 1, isNight = g.world.dayFactor < 0.3;
    this.el.clock.textContent = `${isNight ? '☾ Night' : '☀ Day'} ${day}`;
    // bars
    const v = [me.hp, me.stam, me.hunger, me.thirst, me.energy];
    const br = document.querySelector('#stats .br'); if (br) { br.style.display = me.breath < 99.5 ? '' : 'none'; br.querySelector('.sbar div').style.width = Math.max(0, me.breath) + '%'; br.classList.toggle('low', me.breath < 30); }
    this.bars.forEach((b, i) => { b.querySelector('.sbar div').style.width = Math.max(0, v[i]) + '%'; b.classList.toggle('low', v[i] < 25); });
    // injuries
    const I = me.inj, tags = [];
    if (I.bleed > 0) tags.push(`Bleeding${I.bleed > 1 ? ' ×' + I.bleed : ''}`);
    if (I.leg) tags.push('Broken leg');
    if (I.arm) tags.push('Arm wound');
    if (I.conc > 0) tags.push('Concussed');
    if (I.infect > 0.05) tags.push(`Infection ${Math.round(I.infect * 100)}%`);
    if (me.burning) tags.push('Burning');
    let html = tags.map(t => `<span>${t}</span>`).join('');
    if (I.poison > 0) html += `<span class="p">Poisoned</span>`;
    if (me.inFog) html += `<span class="p">Toxic fog</span>`;
    if (me.energy < 25) html += `<span class="p">Exhausted</span>`;
    for (const s of ['body', 'head']) { const A = me.armor[s]; if (A) html += `<span class="a">${ARMOR[A.t].name} ${Math.max(0, Math.round(A.dur / ARMOR[A.t].dur * 100))}%</span>`; }
    this.el.inj.innerHTML = html;
    // hotbar
    const ws = document.getElementById('wstats'); if (ws) ws.innerHTML = weaponStats(me.wdef, me.weapon, me.strength || 1, me.inv.ammo);
    this.el.hotbar.innerHTML = me.inv.w.map((w, i) => {
      const d = WEAPONS[w.t]; let a = '';
      if (d.ammo) a = me.inv.ammo[d.ammo] + (d.kind === 'crossbow' ? (me.loaded ? '+1' : '') : '');
      if (w.t === 'tknife') a = '×' + w.n;
      if (w.t === 'arrow') a = '×' + me.inv.ammo.arrow;
      return `<div class="slot ${i === me.inv.sel ? 'sel' : ''}"><span class="k">${i + 1}</span><span class="a">${a}</span><span class="n">${d.name}</span></div>`;
    }).join('');
    const c = me.inv.c;
    this.el.pouch.innerHTML = [
      ['Q', 'Bandages', c.bandage], ['Q', 'Splints', c.splint], ['Q', 'Medkits', c.medkit],
      ['F', 'Food', c.bread + c.jerky + c.apple + c.meat + c.cooked], ['G', 'Canteen', me.inv.canteen < 0 ? '—' : me.inv.canteen + '/3'], ['', 'Iodine', c.iodine],
      ['B', 'Campfire', ''], ['Z', 'Sleep', ''],
    ].map(([k, n, v]) => `<div>${k ? `<kbd>${k}</kbd>` : ''}${n} <b>${v}</b></div>`).join('');
    // channel
    const ch = me.channel;
    if (ch) { this.el.channel.style.display = 'flex'; this.el.channelText.textContent = ch.label; this.el.ring.style.strokeDashoffset = 107 * (1 - ch.t / ch.dur); }
    else this.el.channel.style.display = 'none';
    // crosshair
    this.el.cross.style.opacity = me === self && self.alive ? 1 : 0;
    // prompt
    const p = self.alive ? g.interactPrompt : null;
    if (p) { const o = typeof p === 'string' ? { k: 'E', text: p } : p; this.el.prompt.style.display = 'block'; this.el.prompt.innerHTML = `<kbd>${o.k}</kbd>${o.text}`; } else this.el.prompt.style.display = 'none';
    // isolation (the woods send a herder after tributes who stray too far from everyone)
    let zt = '';
    if (g.time > 0 && me.alive && g.settings.textHints) {
      const lim = g.isoLimit(), dN = me.dN || 0;
      zt = dN > lim ? `⚠ Too far from others (${Math.round(dN)}m). Move within ${Math.round(lim)}m` : `Nearest tribute ~${Math.round(dN / 10) * 10}m · limit ${Math.round(lim)}m`;
      if (me.herder) zt = '🐺 A herder hunts you. Run toward the others!';
    }
    this.el.zone.innerHTML = zt;
    this.el.zone.style.color = me.dN > g.isoLimit() ? '#ff9a6a' : '#cfd8c8';
    this.drawMini(me);
    if (!this.el.big.classList.contains('hidden')) this.drawBig(me);
  }
  drawMini(me) {
    const c = this.el.mini, ctx = c.getContext('2d'), S = c.width, scale = 640 / SIZE, zoom = 1.6;
    const px = (me.pos.x + HALF) * scale, pz = (me.pos.z + HALF) * scale, hd = this.heading(this.g.camYaw);
    ctx.save(); ctx.clearRect(0, 0, S, S);
    ctx.beginPath(); ctx.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2); ctx.rotate(-hd); ctx.scale(zoom, zoom); ctx.translate(-px, -pz);
    ctx.drawImage(this.map, 0, 0);
    this.drawOverlays(ctx, scale, 1 / zoom);
    ctx.restore();
    // player arrow
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(S / 2, S / 2 - 7); ctx.lineTo(S / 2 + 5, S / 2 + 5); ctx.lineTo(S / 2, S / 2 + 2); ctx.lineTo(S / 2 - 5, S / 2 + 5); ctx.fill();
  }
  drawOverlays(ctx, scale, lw) {
    const g = this.g;
    if (g.zone && g.zone.r < 690) {
      const Z = g.zone, N = g.nextZoneC(), C = (v) => (v + HALF) * scale;
      ctx.fillStyle = 'rgba(70,10,40,.45)'; ctx.beginPath(); ctx.rect(-50, -50, 800, 800); ctx.arc(C(Z.x), C(Z.z), Z.r * scale, 0, Math.PI * 2, true); ctx.fill();
      ctx.strokeStyle = 'rgba(255,120,170,.95)'; ctx.lineWidth = 2.5 * lw; ctx.beginPath(); ctx.arc(C(Z.x), C(Z.z), Z.r * scale, 0, Math.PI * 2); ctx.stroke();
    }
    if (g.zonePhases) { const N = g.nextZoneC(); if (N.r < (g.zone?.r ?? 999) - 1 || g.timeToShrink() < 999) { ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.setLineDash([4 * lw, 4 * lw]); ctx.lineWidth = 1.5 * lw; ctx.beginPath(); ctx.arc((N.x + HALF) * scale, (N.z + HALF) * scale, N.r * scale, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); } }
    for (const f of g.fires.values()) { ctx.fillStyle = '#ff9a3a'; ctx.beginPath(); ctx.arc((f.x + HALF) * scale, (f.z + HALF) * scale, 2.5 * lw, 0, Math.PI * 2); ctx.fill(); }
    if (g.fog) { ctx.fillStyle = 'rgba(120,200,60,.35)'; ctx.beginPath(); ctx.arc((g.fog.x + HALF) * scale, (g.fog.z + HALF) * scale, g.fog.r * scale, 0, Math.PI * 2); ctx.fill(); }
    if (g.trackPing && g.time < g.trackPing.until && g.me.tracker) { const k = (g.trackPing.until - g.time) / 2.5; ctx.fillStyle = `rgba(255,80,40,${k})`; ctx.beginPath(); ctx.arc((g.trackPing.x + HALF) * scale, (g.trackPing.z + HALF) * scale, (3 + (1 - k) * 6) * lw, 0, Math.PI * 2); ctx.fill(); }
    for (const p of g.paras) { ctx.fillStyle = '#dfe5ea'; ctx.beginPath(); ctx.arc((p.x + HALF) * scale, (p.z + HALF) * scale, 3.5 * lw, 0, Math.PI * 2); ctx.fill(); }
  }
  drawBig(me) {
    const c = this.el.bigc, ctx = c.getContext('2d'), S = c.width, scale = S / SIZE;
    ctx.drawImage(this.map, 0, 0, S, S);
    this.drawOverlays(ctx, scale, 1);
    const x = (me.pos.x + HALF) * scale, z = (me.pos.z + HALF) * scale, hd = this.heading(this.g.camYaw);
    ctx.save(); ctx.translate(x, z); ctx.rotate(hd); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000';
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  toggleBig(on) { this.el.big.classList.toggle('hidden', !on); }
  showInventory(on) {
    const g = this.g, me = g.me, el = this.el.inv;
    el.classList.toggle('hidden', !on); if (!on) return;
    const c = me.inv.c;
    const weap = me.inv.w.map((w, i) => `<div class="inv-item" data-sel="${i}"><b>${i + 1}. ${WEAPONS[w.t].name}${w.t === 'tknife' ? ' ×' + w.n : ''}</b><small>${WEAPONS[w.t].desc || 'Bare hands'}</small><small class="wst">${weaponStats(WEAPONS[w.t], w, me.strength || 1, me.inv.ammo, true)}</small>${i > 0 ? `<small><a href="#" data-drop="${i}" style="color:#ffb0a0">Drop</a></small>` : ''}</div>`).join('');
    const cons = Object.entries(c).filter(([k, v]) => v > 0 && k !== 'iodine').map(([k, v]) => `<div class="inv-item" data-use="${k}"><b>${CONSUMABLES[k].name} ×${v}</b><small>${CONSUMABLES[k].desc}</small></div>`).join('');
    const can = me.inv.canteen >= 0 ? `<div class="inv-item" data-use="canteen"><b>Canteen ${me.inv.canteen}/3</b><small>Click to drink</small></div>` : '';
    const ammo = Object.entries(me.inv.ammo).filter(([, v]) => v > 0).map(([k, v]) => `${AMMO[k]}: <b>${v}</b>`).join(' · ')
      + ['body', 'head'].filter(s => me.armor[s]).map(s => ` · ${ARMOR[me.armor[s].t].name} ${Math.round(me.armor[s].dur / ARMOR[me.armor[s].t].dur * 100)}%`).join('');
    el.innerHTML = `<button class="close" data-close aria-label="Close">×</button><h3>Backpack</h3><div class="inv-grid">${weap}</div><h3 style="margin-top:14px">Supplies</h3><div class="inv-grid">${cons}${can}${c.iodine ? `<div class="inv-item"><b>Iodine ×${c.iodine}</b><small>Purifies drinking water automatically</small></div>` : ''}</div>
      <p class="muted" style="margin:12px 0 0;font-size:13px">${ammo || 'No ammunition'} · Tab to close</p>`;
    el.onclick = (e) => {
      if (e.target.closest('[data-close]')) { g.toggleInventory(); return; }
      const d = e.target.closest('[data-drop]'); if (d) { e.preventDefault(); g.dropWeapon(g.me, +d.dataset.drop); this.showInventory(true); return; }
      const s = e.target.closest('[data-sel]'); if (s) { me.inv.sel = +s.dataset.sel; this.showInventory(true); return; }
      const u = e.target.closest('[data-use]'); if (u) { g.useItem(g.me, u.dataset.use); this.showInventory(false); g.inventoryOpen = false; }
    };
  }
  destroy() { this.el.hud.classList.add('hidden'); this.el.inv.classList.add('hidden'); this.el.big.classList.add('hidden'); this.g.app.renderer.domElement.style.filter = ''; this.el.fx.style.opacity = 0; }
}

// damage (with your training strength), attack speed and range of a weapon
export function weaponStats(d, w, strength = 1, ammo = {}, short = false) {
  const dmg = (x) => Math.round(x * strength);
  let parts;
  if (d.kind === 'melee') {
    parts = [`<b>${dmg(d.dmg)}</b> dmg`, `<b>${(1 / d.cd).toFixed(1)}</b> hits/s`, `<b>${d.reach}</b> m reach`];
    if (d.throwable) parts.push(`throw <b>${dmg(d.throwDmg)}</b> dmg`);
  } else if (d.kind === 'bow' || d.kind === 'crossbow' || d.kind === 'blow') {
    const range = Math.min(160, Math.round(d.speed * d.speed / 9.8 * 0.55));
    parts = [`<b>${dmg(d.dmg)}</b> dmg`, d.kind === 'bow' ? `<b>${d.draw}</b> s draw` : d.kind === 'crossbow' ? `<b>${d.reload}</b> s reload` : `<b>${(1 / d.cd).toFixed(1)}</b> shots/s`, `~<b>${range}</b> m range`];
    if (d.poison) parts.push(`+poison`);
    if (d.ammo && !short) parts.push(`${ammo[d.ammo] || 0} ${d.ammo}s`);
  } else {
    const range = Math.round(d.speed * d.speed / 9.8 * 0.55);
    parts = [`<b>${dmg(d.dmg)}</b> dmg`, `<b>${(1 / d.cd).toFixed(1)}</b> throws/s`, `~<b>${range}</b> m range`];
  }
  return (short ? '' : `<span class="wn">${d.name}</span>`) + parts.join(' · ');
}
