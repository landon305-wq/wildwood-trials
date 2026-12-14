// Phone / tablet controls (landscape). Only created on touch screens; the computer controls are untouched.
// Left half: a floating joystick (push to the edge to sprint). Right half: drag to look.
// Buttons on the right drive the same inputs the keyboard and mouse do.
export const isTouch = () => (window.matchMedia && matchMedia('(pointer: coarse)').matches) || (('ontouchstart' in window) && navigator.maxTouchPoints > 0 && !matchMedia('(pointer: fine)').matches);

const BUTTONS = [
  // id, label, right (px), bottom (px), size, action
  ['atk', 'Attack', 22, 28, 86, 'hold:attack'],
  ['blk', 'Block', 122, 20, 62, 'hold:block'],
  ['jmp', 'Jump', 20, 126, 56, 'tap:Space'],
  ['rol', 'Roll', 92, 104, 50, 'tap:Dodge'],
  ['use', 'E', 196, 18, 52, 'tap:KeyE'],
  ['cro', 'Crouch', 150, 90, 46, 'tap:KeyC'],
  ['thr', 'Throw', 80, 164, 44, 'hold:KeyR'],
  ['grb', 'Grab', 138, 146, 42, 'tap:KeyV'],
  ['lok', 'Lock', 22, 192, 42, 'tap:Lock'],
];
const SMALL = [ // top-right row
  ['heal', '✚', 'tap:KeyQ'], ['food', '🍖', 'tap:KeyF'], ['drnk', '💧', 'tap:KeyG'], ['fire', '🔥', 'tap:KeyB'], ['clmb', '🌲', 'tap:KeyT'],
  ['slp', 'Zz', 'tap:KeyZ'], ['emo', '♪', 'tap:KeyH'], ['bag', '🎒', 'bag'], ['map', '🗺', 'map'], ['pau', '❚❚', 'pause'],
];

export class TouchControls {
  constructor(game) {
    this.g = game; this.move = { x: 0, y: 0, on: false, id: null, ox: 0, oy: 0 }; this.look = { id: null, x: 0, y: 0 }; this.sprint = false;
    const root = this.root = document.createElement('div'); root.id = 'touchUI';
    root.innerHTML = `<div id="tLayer"></div><div id="tStick" class="hidden"><i></i></div>
      ${BUTTONS.map(([id, l, x, y, s]) => `<button class="tb" data-id="${id}" style="right:${x}px;bottom:${y}px;width:${s}px;height:${s}px">${l}</button>`).join('')}
      <div id="tTop">${SMALL.map(([id, l]) => `<button class="tb sm" data-id="${id}">${l}</button>`).join('')}</div>`;
    document.body.appendChild(root);
    this.stick = root.querySelector('#tStick'); this.knob = this.stick.querySelector('i');
    const layer = root.querySelector('#tLayer');
    const opt = { passive: false };
    layer.addEventListener('touchstart', (e) => this.layerStart(e), opt);
    layer.addEventListener('touchmove', (e) => this.layerMove(e), opt);
    layer.addEventListener('touchend', (e) => this.layerEnd(e), opt); layer.addEventListener('touchcancel', (e) => this.layerEnd(e), opt);
    const defs = Object.fromEntries([...BUTTONS.map(b => [b[0], b[5]]), ...SMALL.map(b => [b[0], b[2]])]);
    for (const b of root.querySelectorAll('.tb')) {
      const act = defs[b.dataset.id];
      b.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('on'); this.down(act); }, opt);
      const up = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.remove('on'); this.up(act); };
      b.addEventListener('touchend', up, opt); b.addEventListener('touchcancel', up, opt);
    }
    // weapons: tap a hotbar slot
    this.onHotbar = (e) => { const s = e.target.closest('.slot'); if (!s) return; e.preventDefault(); const i = [...s.parentElement.children].indexOf(s), me = game.me; if (i >= 0 && i < me.inv.w.length && !me.action) { me.inv.sel = i; me.draw = 0; } };
    const hb = document.getElementById('hotbar'); hb.style.pointerEvents = 'auto'; hb.addEventListener('touchstart', this.onHotbar, opt);
    document.body.classList.add('touch');
  }
  down(act) {
    const g = this.g, [kind, code] = act.split(':');
    if (act === 'hold:attack') { if (g.spectating) { g.nextSpectate(); return; } g.mouse.l = true; g.pressed.M0 = true; return; }
    if (act === 'hold:block') { g.mouse.r = true; return; }
    if (act === 'bag') { g.toggleInventory(); return; }
    if (act === 'map') { g.mapOpen = !g.mapOpen; g.hud.toggleBig(g.mapOpen); return; }
    if (act === 'pause') { if (g.over) return; g.app.paused = true; document.getElementById('pauseNote').textContent = g.mode === 'solo' ? 'The arena holds its breath.' : 'The Trials continue while you\'re away.'; document.getElementById('pause').classList.add('show'); return; }
    if (kind === 'tap') { g.pressed[code] = true; return; }
    if (kind === 'hold') { g.keys[code] = true; g.pressed[code] = true; }
  }
  up(act) {
    const g = this.g, [kind, code] = act.split(':');
    if (act === 'hold:attack') { g.mouse.l = false; g.released.M0 = true; return; }
    if (act === 'hold:block') { g.mouse.r = false; return; }
    if (kind === 'hold') { g.keys[code] = false; g.released[code] = true; }
  }
  layerStart(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < window.innerWidth * 0.42 && this.move.id === null) {
        this.move = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: 0, y: 0, on: true };
        this.stick.classList.remove('hidden'); this.stick.style.left = t.clientX + 'px'; this.stick.style.top = t.clientY + 'px'; this.knob.style.transform = 'translate(-50%,-50%)';
      } else if (this.look.id === null) {
        this.look = { id: t.identifier, x: t.clientX, y: t.clientY, t0: performance.now(), sx: t.clientX, sy: t.clientY };
      }
    }
  }
  layerMove(e) {
    e.preventDefault(); const g = this.g;
    for (const t of e.changedTouches) {
      if (t.identifier === this.move.id) {
        const R = 60; let dx = t.clientX - this.move.ox, dy = t.clientY - this.move.oy; const d = Math.hypot(dx, dy);
        if (d > R) { dx *= R / d; dy *= R / d; }
        this.move.x = dx / R; this.move.y = dy / R; this.sprint = d > R * 1.25;
        this.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; this.stick.classList.toggle('run', this.sprint);
      } else if (t.identifier === this.look.id) {
        const s = (g.settings.sens || 1) * 0.0052 * (g.mouse.r ? 0.6 : 1);
        g.camYaw -= (t.clientX - this.look.x) * s; g.camPitch -= (t.clientY - this.look.y) * s * 0.8 * (g.settings.invertY ? -1 : 1);
        g.camPitch = Math.max(-1.2, Math.min(1.1, g.camPitch));
        this.look.x = t.clientX; this.look.y = t.clientY;
      }
    }
  }
  layerEnd(e) {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === this.move.id) { this.move = { id: null, x: 0, y: 0, on: false }; this.sprint = false; this.stick.classList.add('hidden'); }
      else if (t.identifier === this.look.id) {
        // a quick tap on the right side: next tribute while spectating
        if (this.g.spectating && performance.now() - this.look.t0 < 250 && Math.hypot(t.clientX - this.look.sx, t.clientY - this.look.sy) < 12) this.g.nextSpectate();
        this.look = { id: null };
      }
    }
  }
  // called every frame: hide the controls behind menus, light up the use button when there is something to use
  update() {
    const g = this.g, menu = g.inventoryOpen || g.mapOpen || g.app.paused || (g.over && !g.spectating);
    this.root.classList.toggle('hidden', !!menu);
    const use = this.root.querySelector('[data-id="use"]'); use.classList.toggle('ready', !!g.interactAction);
    document.getElementById('clickToPlay')?.classList.add('hidden');
  }
  destroy() { this.root.remove(); document.getElementById('hotbar')?.removeEventListener('touchstart', this.onHotbar); document.body.classList.remove('touch'); }
}
