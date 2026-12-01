// Procedural music + sound effects (Web Audio). Everything is synthesized; no audio files.
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() { this.ctx = null; this.musicVol = 0.6; this.sfxVol = 0.8; this.mode = null; this.listener = { x: 0, z: 0, yaw: 0 }; this.intensity = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const ctx = this.ctx = new C();
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.music = ctx.createGain(); this.music.gain.value = this.musicVol * 0.5; this.music.connect(this.master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.sfxVol; this.sfx.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0; this.amb.connect(this.sfx);
    // reverb
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(3.2, 2.2);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.6; this.verbIn.connect(this.verb); this.verb.connect(this.master);
    // noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    this.sched = setInterval(() => this.tick(), 60);
    this.nextBeat = 0; this.beat = 0; this.loop = 0;
  }
  impulse(sec, decay) {
    const ctx = this.ctx, n = ctx.sampleRate * sec, b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  setVolumes(m, s) {
    this.musicVol = m; this.sfxVol = s;
    if (!this.ctx) return;
    this.music.gain.setTargetAtTime(m * 0.5, this.ctx.currentTime, 0.2);
    this.sfx.gain.setTargetAtTime(s, this.ctx.currentTime, 0.2);
  }
  setMode(mode) {
    if (!this.ctx) { this.mode = mode; return; }
    if (this.mode === mode) return;
    this.mode = mode; this.beat = 0; this.loop = 0; this.nextBeat = this.ctx.currentTime + 0.15;
    if (mode === 'game') this.startAmbience(); else this.stopAmbience();
  }
  // ---------------- music ----------------
  tick() {
    const ctx = this.ctx; if (!ctx || !this.mode) return;
    const bpm = this.mode === 'menu' ? 76 : 70, spb = 60 / bpm;
    if (this.nextBeat < ctx.currentTime) this.nextBeat = ctx.currentTime + 0.05;
    while (this.nextBeat < ctx.currentTime + 0.25) { this.playBeat(this.beat, this.nextBeat, spb); this.nextBeat += spb; this.beat++; if (this.beat % 32 === 0) this.loop++; }
    this.ambienceTick();
  }
  playBeat(b, t, spb) {
    if (this.mode !== 'menu') return; // in-match: no music, only the sounds of the arena
    const bar = Math.floor(b / 4) % 8, beat = b % 4;
    const CH = [[50, 53, 57], [46, 50, 53], [53, 57, 60], [48, 52, 55], [50, 53, 57], [46, 50, 53], [55, 58, 62], [57, 61, 64]];
    const BASS = [38, 34, 41, 36, 38, 34, 43, 45];
    const menu = this.mode === 'menu';
    const tense = this.intensity;
    if (beat === 0) {
      const padVol = menu ? 0.06 : 0.035 + tense * 0.02;
      for (const n of CH[bar]) this.pad(mtof(n), t, spb * 4, padVol);
      this.bass(mtof(BASS[bar]), t, spb * 4, menu ? 0.16 : 0.1);
    }
    // ostinato (menu or tense)
    if (menu ? this.loop >= 0 : tense > 0.4) {
      const tones = CH[bar].map(n => n + 12);
      const pat = [0, 1, 2, 1];
      for (let h = 0; h < 2; h++) this.pluck(mtof(tones[pat[(beat * 2 + h) % 4]]), t + h * spb / 2, menu ? 0.05 : 0.035);
    }
    // drums
    const drumOn = menu ? (this.loop > 0 || bar >= 4) : tense > 0.25;
    if (drumOn) {
      if (beat === 0) this.taiko(t, 0.9);
      if (beat === 2) this.taiko(t, 0.6);
      if (beat === 3) { this.taiko(t + spb * 0.5, 0.45); this.taiko(t + spb * 0.75, 0.35); }
      if (beat === 1 && bar % 2 === 1) this.taiko(t, 0.3, 220);
    }
    // melody (menu only, from second loop)
    if (menu && this.loop % 2 === 1) {
      const MEL = [
        [0, 69, 2], [2, 65, 1], [3, 67, 1], [4, 65, 1.5], [5.5, 62, 0.5], [6, 62, 2], [8, 72, 2], [10, 69, 1], [11, 70, 1], [12, 67, 3], [15, 64, 1],
        [16, 74, 2], [18, 72, 1], [19, 69, 1], [20, 70, 1.5], [21.5, 69, 0.5], [22, 65, 2], [24, 67, 1], [25, 70, 1], [26, 74, 1], [27, 72, 1], [28, 73, 3], [31, 69, 1],
      ];
      const lb = b % 32;
      for (const [at, n, dur] of MEL) if (at >= lb && at < lb + 1) this.horn(mtof(n), t + (at - lb) * spb, dur * spb, 0.07);
    }
  }
  env(g, t, a, peak, hold, rel) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel); }
  pad(f, t, dur, vol) {
    const ctx = this.ctx, g = ctx.createGain(), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.5;
    g.connect(this.music); g.connect(this.verbIn); lp.connect(g);
    this.env(g, t, 0.9, vol, Math.max(0, dur - 1.2), 1.6);
    for (const d of [-7, 7, 0]) { const o = ctx.createOscillator(); o.type = d === 0 ? 'triangle' : 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(t); o.stop(t + dur + 2); }
  }
  bass(f, t, dur, vol) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.value = 300;
    o.connect(lp); lp.connect(g); g.connect(this.music); this.env(g, t, 0.1, vol, dur * 0.6, dur * 0.4); o.start(t); o.stop(t + dur + 0.2);
  }
  pluck(f, t, vol) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter();
    o.type = 'sawtooth'; o.frequency.value = f; lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(400, t + 0.25);
    o.connect(lp); lp.connect(g); g.connect(this.music); g.connect(this.verbIn); this.env(g, t, 0.005, vol, 0.02, 0.3); o.start(t); o.stop(t + 0.4);
  }
  horn(f, t, dur, vol) {
    const ctx = this.ctx, g = ctx.createGain(), lp = ctx.createBiquadFilter(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    lp.type = 'lowpass'; lp.frequency.value = 1500; lp.connect(g); g.connect(this.music); g.connect(this.verbIn);
    lfo.frequency.value = 5; lg.gain.value = 6; lfo.connect(lg);
    this.env(g, t, 0.12, vol, Math.max(0.05, dur - 0.3), 0.5);
    for (const [type, mul, d] of [['sawtooth', 1, 0], ['triangle', 1, 4], ['sine', 2, 0]]) { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * mul; o.detune.value = d; lg.connect(o.detune); o.connect(lp); o.start(t); o.stop(t + dur + 0.8); }
    lfo.start(t); lfo.stop(t + dur + 0.8);
  }
  taiko(t, vol, f0 = 140) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(48, t + 0.3);
    o.connect(g); g.connect(this.music); g.connect(this.verbIn); this.env(g, t, 0.004, vol * 0.5, 0.02, 0.7); o.start(t); o.stop(t + 1);
    const n = ctx.createBufferSource(), ng = ctx.createGain(), bp = ctx.createBiquadFilter();
    n.buffer = this.noiseBuf; bp.type = 'bandpass'; bp.frequency.value = 180; bp.Q.value = 1;
    n.connect(bp); bp.connect(ng); ng.connect(this.music); this.env(ng, t, 0.002, vol * 0.35, 0.01, 0.12); n.start(t, Math.random()); n.stop(t + 0.2);
  }
  // ---------------- ambience ----------------
  startAmbience() {
    const ctx = this.ctx; if (this.windSrc) return;
    const n = ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.value = 500;
    const g = ctx.createGain(); g.gain.value = 0.05;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.09; lg.gain.value = 0.035; lfo.connect(lg); lg.connect(g.gain);
    n.connect(bp); bp.connect(g); g.connect(this.amb); n.start(); lfo.start();
    this.windSrc = n; this.windLfo = lfo;
    // fire loop
    const f = ctx.createBufferSource(); f.buffer = this.noiseBuf; f.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 900;
    this.fireGain = ctx.createGain(); this.fireGain.gain.value = 0; f.connect(fl); fl.connect(this.fireGain); this.fireGain.connect(this.sfx); f.start();
    this.fireSrc = f;
    this.amb.gain.setTargetAtTime(1, ctx.currentTime, 1);
    this.day = 1; this.nextBird = 0;
  }
  stopAmbience() {
    if (!this.windSrc) return;
    try { this.windSrc.stop(); this.windLfo.stop(); this.fireSrc.stop(); } catch (e) { }
    this.windSrc = null; this.amb.gain.value = 0;
  }
  setFire(level) { if (this.fireGain) this.fireGain.gain.setTargetAtTime(Math.min(0.5, level * 0.5), this.ctx.currentTime, 0.3); if (level > 0.3 && Math.random() < level * 0.3) this.crackle(); }
  ambienceTick() {
    if (this.mode !== 'game' || !this.windSrc) return;
    const t = this.ctx.currentTime;
    if (t > this.nextBird) {
      this.nextBird = t + 1.5 + Math.random() * 5;
      if (this.day > 0.4) this.bird(); else this.cricket();
    }
  }
  bird() {
    const ctx = this.ctx, t = ctx.currentTime, base = 2200 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4), pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1; pan.connect(this.amb);
    for (let i = 0; i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * (0.09 + Math.random() * 0.06);
      o.type = 'sine'; o.frequency.setValueAtTime(base, s); o.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.4), s + 0.06);
      o.connect(g); g.connect(pan); g.connect(this.verbIn); this.env(g, s, 0.01, 0.025, 0.03, 0.04); o.start(s); o.stop(s + 0.12);
    }
  }
  cricket() {
    const ctx = this.ctx, t = ctx.currentTime, pan = ctx.createStereoPanner(); pan.pan.value = Math.random() * 2 - 1; pan.connect(this.amb);
    for (let i = 0; i < 6; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain(), s = t + i * 0.07;
      o.type = 'square'; o.frequency.value = 4400; o.connect(g); g.connect(pan); this.env(g, s, 0.005, 0.006, 0.02, 0.02); o.start(s); o.stop(s + 0.06);
    }
  }
  crackle() {
    const ctx = this.ctx, t = ctx.currentTime, n = ctx.createBufferSource(), g = ctx.createGain(), hp = ctx.createBiquadFilter();
    n.buffer = this.noiseBuf; hp.type = 'highpass'; hp.frequency.value = 1800; n.connect(hp); hp.connect(g); g.connect(this.sfx);
    this.env(g, t, 0.001, 0.12 * Math.random(), 0.005, 0.03); n.start(t, Math.random() * 1.5); n.stop(t + 0.05);
  }
  // ---------------- sfx ----------------
  spatial(pos, maxD = 60) {
    if (!pos) return { gain: 1, pan: 0 };
    const L = this.listener, dx = pos.x - L.x, dz = pos.z - L.z, d = Math.hypot(dx, dz);
    if (d > maxD) return null;
    const k = 1 - d / maxD, rx = -Math.cos(L.yaw), rz = Math.sin(L.yaw);
    return { gain: k * k, pan: d > 0.5 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) * 0.8 : 0 };
  }
  out(sp) { const ctx = this.ctx, g = ctx.createGain(), p = ctx.createStereoPanner(); g.gain.value = sp.gain; p.pan.value = sp.pan; g.connect(p); p.connect(this.sfx); return g; }
  noise(t, dur, type, freq, vol, dest, q = 1, f2) {
    const ctx = this.ctx, n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = this.noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t); if (f2) f.frequency.exponentialRampToValueAtTime(f2, t + dur); f.Q.value = q;
    n.connect(f); f.connect(g); g.connect(dest); this.env(g, t, 0.005, vol, dur * 0.3, dur * 0.7); n.start(t, Math.random()); n.stop(t + dur + 0.05);
  }
  tone(t, type, f1, f2, dur, vol, dest, a = 0.005) {
    const ctx = this.ctx, o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f1, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    o.connect(g); g.connect(dest); this.env(g, t, a, vol, dur * 0.2, dur * 0.8); o.start(t); o.stop(t + dur + 0.05);
  }
  // Formant-synthesized human voice. kind: grunt | pain | scream | death | breath. pitch ~0.7 (deep) .. 1.5 (high)
  voice(kind, pos, pitch = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const range = { grunt: 30, pain: 50, scream: 110, death: 90, breath: 14 }[kind] || 40;
    const sp = this.spatial(pos, range); if (!sp) return;
    const o = this.out(sp), t = ctx.currentTime, f0 = 125 * pitch;
    if (kind === 'breath') { this.noise(t, 0.35, 'bandpass', 1100, 0.12, o, 1.5); this.noise(t + 0.45, 0.4, 'bandpass', 800, 0.1, o, 1.5); return; }
    const P = {
      grunt: { dur: 0.16, f: [f0 * 1.05, f0 * 0.8], form: [520, 1050, 2400], vol: 0.22, vib: 0 },
      pain: { dur: 0.38, f: [f0 * 1.6, f0 * 1.0], form: [760, 1200, 2700], vol: 0.3, vib: 4 },
      scream: { dur: 1.25, f: [f0 * 2.3, f0 * 2.9, f0 * 1.9], form: [900, 1400, 3000], vol: 0.42, vib: 12 },
      death: { dur: 1.1, f: [f0 * 2.0, f0 * 0.7], form: [700, 1150, 2600], vol: 0.38, vib: 8 },
    }[kind];
    const src = ctx.createOscillator(); src.type = 'sawtooth';
    src.frequency.setValueAtTime(P.f[0], t);
    if (P.f.length === 3) { src.frequency.linearRampToValueAtTime(P.f[1], t + P.dur * 0.35); src.frequency.exponentialRampToValueAtTime(P.f[2], t + P.dur); }
    else src.frequency.exponentialRampToValueAtTime(P.f[1], t + P.dur);
    if (P.vib) { const l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 5.5 + Math.random() * 2; lg.gain.value = P.vib; l.connect(lg); lg.connect(src.detune); l.start(t); l.stop(t + P.dur + 0.1); }
    const g = ctx.createGain(); this.env(g, t, 0.03, P.vol, P.dur * 0.55, P.dur * 0.45);
    const breathy = ctx.createBufferSource(); breathy.buffer = this.noiseBuf; const bg = ctx.createGain(); bg.gain.value = 0.25; breathy.connect(bg);
    for (const [i, f] of P.form.entries()) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * (0.9 + pitch * 0.1); bp.Q.value = 6 + i * 2;
      const fg = ctx.createGain(); fg.gain.value = [1, 0.6, 0.25][i];
      src.connect(bp); bg.connect(bp); bp.connect(fg); fg.connect(g);
    }
    g.connect(o); if (kind === 'scream' || kind === 'death') g.connect(this.verbIn);
    src.start(t); src.stop(t + P.dur + 0.1); breathy.start(t, Math.random()); breathy.stop(t + P.dur + 0.1);
  }
  howl(pos) {
    const ctx = this.ctx; if (!ctx) return;
    const sp = this.spatial(pos, 260); if (!sp) return;
    const o = this.out(sp), t = ctx.currentTime;
    for (const [f, d] of [[1, 0], [1.5, 0.02]]) {
      const s = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(); s.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 1400;
      s.frequency.setValueAtTime(260 * f, t + d); s.frequency.linearRampToValueAtTime(560 * f, t + 0.6); s.frequency.linearRampToValueAtTime(520 * f, t + 1.8); s.frequency.exponentialRampToValueAtTime(300 * f, t + 2.6);
      s.connect(lp); lp.connect(g); g.connect(o); g.connect(this.verbIn); this.env(g, t, 0.3, f === 1 ? 0.22 : 0.06, 1.5, 0.8); s.start(t); s.stop(t + 2.8);
    }
  }
  play(name, pos = null, vol = 1) {
    const ctx = this.ctx; if (!ctx) return;
    const sp = this.spatial(pos, name === 'cannon' || name === 'gong' ? 1e9 : name === 'bow' ? 80 : 55); if (!sp) return;
    if (name === 'cannon' || name === 'gong') { sp.gain = 1; sp.pan = 0; }
    sp.gain *= vol;
    const o = this.out(sp), t = ctx.currentTime;
    switch (name) {
      case 'swing': this.noise(t, 0.2, 'bandpass', 500, 0.35, o, 1.5, 2400); break;
      case 'heavySwing': this.noise(t, 0.35, 'bandpass', 300, 0.45, o, 1.2, 1400); break;
      case 'hit': this.tone(t, 'sine', 160, 55, 0.18, 0.6, o); this.noise(t, 0.1, 'lowpass', 1400, 0.5, o); break;
      case 'slashHit': this.tone(t, 'sine', 140, 60, 0.15, 0.45, o); this.noise(t, 0.16, 'bandpass', 2200, 0.35, o, 2, 800); break;
      case 'clang': for (const [f, v] of [[820, .3], [1240, .2], [1770, .15], [2630, .1]]) this.tone(t, 'sine', f, f * 0.99, 0.6, v, o); this.noise(t, 0.05, 'highpass', 3000, 0.4, o); o.connect(this.verbIn); break;
      case 'bow': this.tone(t, 'triangle', 190, 120, 0.15, 0.4, o); this.noise(t, 0.12, 'bandpass', 1500, 0.2, o, 1, 600); break;
      case 'throw': this.noise(t, 0.25, 'bandpass', 700, 0.3, o, 2, 2000); break;
      case 'thunk': this.tone(t, 'sine', 220, 90, 0.08, 0.4, o); this.noise(t, 0.06, 'lowpass', 900, 0.4, o); break;
      case 'cannon': this.noise(t, 2.8, 'lowpass', 180, 1.0, o, 0.7, 40); this.tone(t, 'sine', 70, 30, 1.2, 0.8, o); o.connect(this.verbIn); break;
      case 'gong': for (const [f, v] of [[110, .4], [167, .3], [231, .25], [298, .2], [412, .12]]) this.tone(t, 'sine', f, f * 0.995, 5, v, o, 0.01); o.connect(this.verbIn); break;
      case 'pickup': this.tone(t, 'sine', 660, 660, 0.08, 0.25, o); this.tone(t + 0.07, 'sine', 990, 990, 0.12, 0.25, o); break;
      case 'eat': for (let i = 0; i < 3; i++) this.noise(t + i * 0.18, 0.08, 'bandpass', 1800, 0.35, o, 1); break;
      case 'drink': for (let i = 0; i < 3; i++) this.tone(t + i * 0.25, 'sine', 260, 380, 0.12, 0.3, o); break;
      case 'step': this.noise(t, 0.07, 'lowpass', 500 + Math.random() * 300, 0.12, o); break;
      case 'splash': this.noise(t, 0.4, 'bandpass', 1200, 0.3, o, 0.8, 400); break;
      case 'hurt': this.tone(t, 'sawtooth', 170, 105, 0.22, 0.2, o); this.noise(t, 0.08, 'lowpass', 900, 0.25, o); break;
      case 'death': this.tone(t, 'sawtooth', 150, 70, 0.6, 0.25, o); break;
      case 'growl': this.tone(t, 'sawtooth', 75, 60, 0.9, 0.25, o); this.noise(t, 0.9, 'lowpass', 300, 0.3, o); break;
      case 'bite': this.noise(t, 0.08, 'bandpass', 1500, 0.5, o, 2); this.tone(t, 'square', 200, 80, 0.1, 0.15, o); break;
      case 'beep': this.tone(t, 'sine', 880, 880, 0.18, 0.3, o); break;
      case 'go': this.tone(t, 'sine', 1320, 1320, 0.5, 0.35, o); break;
      case 'chime': for (const [f, d] of [[1046, 0], [1318, 0.12], [1568, 0.24]]) this.tone(t + d, 'sine', f, f, 0.6, 0.18, o); o.connect(this.verbIn); break;
      case 'click': this.tone(t, 'square', 1200, 900, 0.03, 0.08, o); break;
      case 'bandage': this.noise(t, 0.5, 'bandpass', 3000, 0.15, o, 0.5); break;
      case 'crate': this.tone(t, 'triangle', 140, 90, 0.2, 0.3, o); this.noise(t, 0.2, 'lowpass', 700, 0.4, o); break;
      case 'break': this.noise(t, 0.12, 'highpass', 1500, 0.6, o); this.tone(t, 'square', 300, 120, 0.12, 0.2, o); break;
      case 'armor': this.tone(t, 'square', 420, 300, 0.08, 0.15, o); this.noise(t, 0.08, 'bandpass', 2500, 0.3, o, 2); break;
      case 'climb': this.noise(t, 0.12, 'bandpass', 900, 0.15, o, 1.2); break;
      case 'ignite': this.noise(t, 0.6, 'bandpass', 600, 0.3, o, 0.8, 2000); break;
      case 'deer': this.tone(t, 'sawtooth', 500, 300, 0.3, 0.08, o); break;
      case 'boar': this.tone(t, 'sawtooth', 120, 90, 0.4, 0.18, o); this.noise(t, 0.4, 'lowpass', 400, 0.3, o); break;
    }
  }
}
