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
    this.sfx = ctx.createGain(); this.sfx.gain.value = this.sfxVol;
    this.uw = ctx.createBiquadFilter(); this.uw.type = 'lowpass'; this.uw.frequency.value = 22000; this.uw.Q.value = 0.7; this.sfx.connect(this.uw); this.uw.connect(this.master);
    this.amb = ctx.createGain(); this.amb.gain.value = 0; this.amb.connect(this.sfx);
    // reverb
    this.verb = ctx.createConvolver(); this.verb.buffer = this.impulse(3.2, 2.2);
    this.verbIn = ctx.createGain(); this.verbIn.gain.value = 0.6; this.verbIn.connect(this.verb); this.verb.connect(this.master);
    // noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    this.sched = setInterval(() => this.tick(), 60);
    this.loadCustom();
    this.nextBeat = 0; this.beat = 0; this.loop = 0;
  }
  // Custom sounds: list files in sounds/sounds.json, e.g. { "cannon": "cannon.mp3", "voice_scream": ["s1.wav", "s2.wav"] }.
  // Any listed key replaces the synthesized sound of the same name (one file is picked at random if several).
  async loadCustom(base = 'sounds/') {
    this.custom = {};
    try {
      const r = await fetch(base + 'sounds.json', { cache: 'no-cache' }); if (!r.ok) return;
      const man = await r.json();
      const cache = {};
      for (const [k, v] of Object.entries(man)) {
        if (k.startsWith('_')) continue;
        this.custom[k] = [];
        // entry: "file.mp3" | { file, start, dur, split, maxDur, gain, rate } | [ ...entries ]
        for (let e of (Array.isArray(v) ? v : [v])) {
          if (typeof e === 'string') e = { file: e };
          try {
            if (!cache[e.file]) cache[e.file] = this.ctx.decodeAudioData(await (await fetch(base + e.file)).arrayBuffer());
            let buf = await cache[e.file];
            if (e.start != null || e.dur != null) buf = this.sliceBuf(buf, e.start || 0, e.dur ?? buf.duration);
            const parts = e.split ? this.splitBuf(buf, e.maxDur || 1.2) : [this.trimBuf(buf)];
            for (const p of parts) { this.finishBuf(p, e.gain ?? 1); p.rate = e.rate || 1; this.custom[k].push(p); }
          } catch (err) { console.warn('Could not load sound', e.file, err); }
        }
      }
    } catch (e) { }
  }
  // --- buffer helpers: slice, trim silence, split into separate events, normalize + fade ---
  sliceBuf(buf, start, dur) {
    const sr = buf.sampleRate, s0 = Math.max(0, Math.floor(start * sr)), n = Math.max(1, Math.min(buf.length - s0, Math.floor(dur * sr)));
    const out = this.ctx.createBuffer(buf.numberOfChannels, n, sr);
    for (let c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(s0, s0 + n), c);
    return out;
  }
  envelope(buf, win) {
    const d = buf.getChannelData(0), n = Math.floor(buf.length / win), env = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let j = i * win; j < (i + 1) * win; j++) s += d[j] * d[j]; env[i] = Math.sqrt(s / win); }
    return env;
  }
  trimBuf(buf) {
    const win = Math.floor(buf.sampleRate * 0.01), env = this.envelope(buf, win), peak = Math.max(...env), thr = peak * 0.015; // gentle: never clip quiet last words
    let a = env.findIndex(v => v > thr), b = env.length - 1; while (b > a && env[b] < thr) b--;
    if (a < 0) return buf;
    a = Math.max(0, a - 4); b = Math.min(env.length - 1, b + 35);
    return this.sliceBuf(buf, a * win / buf.sampleRate, (b - a + 1) * win / buf.sampleRate);
  }
  splitBuf(buf, maxDur) {
    const win = Math.floor(buf.sampleRate * 0.01), env = this.envelope(buf, win), peak = Math.max(...env), thr = peak * 0.12, out = [];
    let i = 0;
    while (i < env.length) {
      if (env[i] > thr) {
        let j = i, quiet = 0;
        while (j < env.length && quiet < 12 && (j - i) * 0.01 < maxDur) { quiet = env[j] > thr ? 0 : quiet + 1; j++; }
        const segPeak = Math.max(...env.subarray(i, j));
        if ((j - i) * 0.01 > 0.08 && segPeak > peak * 0.3) out.push(this.sliceBuf(buf, Math.max(0, i - 2) * win / buf.sampleRate, (j - i + 6) * win / buf.sampleRate));
        i = j;
      } else i++;
    }
    return out.length ? out : [this.trimBuf(buf)];
  }
  finishBuf(buf, gain) {
    let peak = 0; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); }
    const k = peak > 0 ? 0.85 / peak * gain : 1, fi = Math.min(buf.length, Math.floor(buf.sampleRate * 0.005)), fo = Math.min(buf.length, Math.floor(buf.sampleRate * (buf.duration > 2 ? 0.25 : 0.06)));
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { let g = k; if (i < fi) g *= i / fi; if (i > d.length - fo) g *= (d.length - i) / fo; d[i] *= g; }
    }
  }
  playCustom(key, sp, vol = 1, rate = 1) {
    const l = this.custom && this.custom[key]; if (!l || !l.length || !sp) return false;
    const buf = l[Math.floor(Math.random() * l.length)];
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    src.playbackRate.value = rate * (buf.rate || 1) * (buf.duration > 2.5 ? 1 : 0.96 + Math.random() * 0.08); // long recorded lines play exactly as recorded
    src.connect(this.out({ gain: sp.gain * vol, pan: sp.pan })); src.start(); return true;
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
  setUnderwater(on) { if (!this.ctx) return; this.uw.frequency.setTargetAtTime(on ? 420 : 22000, this.ctx.currentTime, 0.08); if (on) this.play('dunk', null, 0.5); }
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
    if (this.mode !== 'menu') { if (this.musicSrc) { try { this.musicSrc.stop(); } catch (e) { } this.musicSrc = null; } return; } // in-match: no music
    if (this.custom?.menu_music?.length) { if (!this.musicSrc) { const s = this.ctx.createBufferSource(); s.buffer = this.custom.menu_music[0]; s.loop = true; s.connect(this.music); s.start(); this.musicSrc = s; } return; }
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
    if (this.biome === 'dread') this.startDread();
  }
  stopAmbience() {
    if (!this.windSrc) return;
    try { this.windSrc.stop(); this.windLfo.stop(); this.fireSrc.stop(); } catch (e) { }
    for (const s of this.dreadSrc || []) { try { s.stop(); } catch (e) { } } this.dreadSrc = null;
    this.windSrc = null; this.amb.gain.value = 0;
  }
  setFire(level) { if (this.fireGain) this.fireGain.gain.setTargetAtTime(Math.min(0.5, level * 0.5), this.ctx.currentTime, 0.3); if (level > 0.3 && Math.random() < level * 0.3) this.crackle(); }
  ambienceTick() {
    if (this.mode !== 'game' || !this.windSrc) return;
    const t = this.ctx.currentTime;
    if (t > this.nextBird) {
      if (this.dreadSrc) { this.nextBird = t + 7 + Math.random() * 12; this.dreadEvent(); return; }
      this.nextBird = t + 3.5 + Math.random() * 7;
      if (this.day > 0.4) this.bird(); else this.cricket();
    }
  }
  // The Hollow: a low, breathing drone under howling wind; now and then something moves in the dark
  startDread() {
    const ctx = this.ctx, t = ctx.currentTime, srcs = [];
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; const g = ctx.createGain(); g.gain.value = 0.0001; g.gain.setTargetAtTime(0.09, t, 3);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 0.04; lfo.connect(lg); lg.connect(g.gain); lfo.start(); srcs.push(lfo);
    for (const [f, d] of [[43.65, -9], [43.65, 9], [65.4, 0], [87.3, 4]]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(lp); o.start(); srcs.push(o); }
    lp.connect(g); g.connect(this.amb); g.connect(this.verbIn);
    const wind = this.custom?.dread_wind?.[0];
    if (wind) { const s = ctx.createBufferSource(); s.buffer = wind; s.loop = true; const wg = ctx.createGain(); wg.gain.value = 0.22; s.connect(wg); wg.connect(this.amb); s.start(); srcs.push(s); }
    if (this.windSrc) this.windSrc.playbackRate.value = 0.7;
    this.dreadSrc = srcs;
  }
  dreadEvent() {
    const ctx = this.ctx, sp = { gain: 0.35 + Math.random() * 0.35, pan: Math.random() * 1.8 - 0.9 };
    if (Math.random() < 0.8 && this.playCustom('dread_event', sp, 1, 0.85 + Math.random() * 0.2)) return;
    const t = ctx.currentTime, o = this.out(sp); o.connect(this.verbIn);
    if (Math.random() < 0.5) for (let i = 0; i < 3; i++) { this.tone(t + i * 0.42, 'sine', 70, 40, 0.25, 0.5, o); this.noise(t + i * 0.42, 0.12, 'lowpass', 300, 0.5, o); } // knocking
    else { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = 'sawtooth'; s.frequency.setValueAtTime(900, t); s.frequency.exponentialRampToValueAtTime(380, t + 2.2); const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 6; s.connect(bp); bp.connect(g); g.connect(o); this.env(g, t, 0.6, 0.06, 0.8, 1.2); s.start(t); s.stop(t + 3); } // distant shriek
  }
  // jump-scare and dread sounds, not spatial: they are meant for you alone
  scare(kind, v = 1) {
    const ctx = this.ctx; if (!ctx || !this.windSrc) return;
    const t = ctx.currentTime, front = { gain: 1, pan: 0 };
    if (kind === 'hit') {
      this.playCustom('scare_hit', { gain: 1.25, pan: 0 });
      const o = this.out({ gain: 0.9, pan: 0 }); o.connect(this.verbIn);
      for (const f of [466, 494, 523, 554, 1046, 1108]) { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f, t); s.frequency.exponentialRampToValueAtTime(f * 0.82, t + 1.1); s.connect(g); g.connect(o); this.env(g, t, 0.005, 0.07, 0.25, 0.9); s.start(t); s.stop(t + 1.3); }
      this.noise(t, 0.5, 'highpass', 1800, 0.7, o); this.tone(t, 'sine', 70, 30, 0.9, 1.2, o);
    } else if (kind === 'rise') {
      this.playCustom('scare_rise', { gain: 0.9, pan: 0 });
      const o = this.out({ gain: 0.6, pan: 0 }); o.connect(this.verbIn);
      for (const f of [180, 191, 360]) { const s = ctx.createOscillator(), g = ctx.createGain(); s.type = 'sawtooth'; s.frequency.setValueAtTime(f, t); s.frequency.exponentialRampToValueAtTime(f * 4.5, t + 1.4); s.connect(g); g.connect(o); this.env(g, t, 0.9, 0.08, 0.3, 0.1); s.start(t); s.stop(t + 1.5); }
    } else if (kind === 'thunder') {
      const o = this.out({ gain: 1, pan: Math.random() - 0.5 }); o.connect(this.verbIn);
      this.noise(t, 0.12, 'highpass', 900, 0.6, o); this.noise(t + 0.05, 2.8, 'lowpass', 160, 1.1, o, 0.7); this.tone(t, 'sine', 55, 28, 2.5, 0.8, o);
    } else if (kind === 'steps') { // three slow steps, close behind you
      const o = this.out({ gain: 0.85, pan: (Math.random() - 0.5) * 0.4 }); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      for (let i = 0; i < 3; i++) { this.noise(t + i * 0.62, 0.12, 'lowpass', 420, 0.55, o); this.tone(t + i * 0.62, 'sine', 90, 50, 0.12, 0.35, o); }
    } else if (kind === 'whisper') {
      const pan = Math.random() < 0.5 ? -1 : 1;
      if (Math.random() < 0.4 && this.playCustom('dread_event', { gain: 0.9, pan })) return;
      const o = this.out({ gain: 0.75, pan }); o.connect(this.verbIn);
      for (let i = 0; i < 7; i++) { const s0 = t + i * 0.16 + Math.random() * 0.05; const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = this.noiseBuf; bp.type = 'bandpass'; bp.Q.value = 5; bp.frequency.setValueAtTime(1500 + Math.random() * 2200, s0); bp.frequency.linearRampToValueAtTime(900 + Math.random() * 1500, s0 + 0.14); n.connect(bp); bp.connect(g); g.connect(o); this.env(g, s0, 0.03, 0.35, 0.05, 0.08); n.start(s0, Math.random()); n.stop(s0 + 0.2); }
    } else if (kind === 'gone') {
      const o = this.out({ gain: 0.4, pan: Math.random() - 0.5 }); o.connect(this.verbIn); this.noise(t, 0.6, 'bandpass', 600, 0.25, o, 0.8, 200);
    } else if (kind === 'heart') {
      const o = this.out({ gain: 0.35 + v * 0.45, pan: 0 }); this.tone(t, 'sine', 62, 40, 0.14, 0.9, o); this.tone(t + 0.22, 'sine', 55, 36, 0.16, 0.7, o);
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
  // Human voice: glottal-pulse source -> slight saturation -> 4 vowel formants, with breath, vibrato and jitter.
  // kind: grunt | pain | scream | breath. f0 = the speaker's base pitch in Hz (men ~100-135, women ~185-235).
  glottal() {
    if (this._glot) return this._glot;
    const n = 64, re = new Float32Array(n), im = new Float32Array(n);
    for (let k = 1; k < n; k++) im[k] = -Math.pow(k, -1.35) / (1 + Math.pow(k / 28, 2));
    return (this._glot = this.ctx.createPeriodicWave(re, im));
  }
  shaper(k) {
    this._sh = this._sh || {}; const key = k.toFixed(2); if (this._sh[key]) return this._sh[key];
    const n = 1024, c = new Float32Array(n), a = 1 + k * 5;
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * a) / Math.tanh(a); }
    return (this._sh[key] = c);
  }
  voice(kind, pos, f0 = 125) {
    const ctx = this.ctx; if (!ctx) return;
    if (f0 < 20) f0 *= 125;
    const range = { grunt: 30, pain: 55, scream: 115, breath: 10, chase: 70 }[kind] || 60;
    const sp = this.spatial(pos, range); if (!sp) return;
    { const now = this.now ?? ctx.currentTime, own = pos && Math.hypot(pos.x - this.listener.x, pos.z - this.listener.z) < 1.5;
      const gap = { grunt: 0.45, pain: 0.7, scream: 3.5, breath: 1.2, chase: 5 }[kind] || 0.5;
      this.vLast ||= {}; this.vRecent = (this.vRecent || []).filter(x => now - x < 1.2);
      if (!own && (now - (this.vLast[kind] ?? -99) < gap || this.vRecent.length >= 3)) return;
      this.vLast[kind] = now; this.vRecent.push(now); }
    if (this.playCustom('voice_' + kind + (f0 > 165 ? '_high' : '_low'), sp) || this.playCustom('voice_' + kind, sp, 1, f0 > 165 ? 1.12 : 0.9)) return;
    if (kind === 'chase') return; // only exists as a recorded sound
    const o = this.out(sp), t = ctx.currentTime + 0.005, r = Math.random, pick = (a) => a[Math.floor(r() * a.length)];
    if (kind === 'breath') { this.noise(t, 0.35, 'bandpass', 1100, 0.12, o, 1.5); this.noise(t + 0.45, 0.4, 'bandpass', 800, 0.1, o, 1.5); return; }
    const VOW = {
      a: [[800, 80, 1], [1200, 90, 0.5], [2500, 120, 0.18], [3500, 160, 0.08]], u: [[580, 70, 1], [1050, 80, 0.4], [2400, 110, 0.12], [3300, 160, 0.05]],
      e: [[560, 60, 1], [1800, 90, 0.4], [2550, 120, 0.2], [3400, 160, 0.08]], ae: [[720, 80, 1], [1700, 90, 0.5], [2450, 120, 0.22], [3500, 160, 0.09]],
      o: [[480, 70, 1], [820, 80, 0.45], [2450, 110, 0.1], [3300, 160, 0.05]],
    };
    const fem = f0 > 165, fs = fem ? 1.16 : 1;
    let P;
    if (kind === 'grunt') P = { dur: 0.13 + r() * 0.08, v: [pick(['u', 'a', 'o']), 'u'], pc: [[0, 1.05], [0.25, 1.18], [1, 0.82]], vol: 0.5, h: 0.6, rough: 0.35, vib: 0 };
    else if (kind === 'pain') P = { dur: 0.3 + r() * 0.18, v: [pick(['a', 'ae', 'o']), pick(['u', 'o'])], pc: [[0, 1.3], [0.12, 1.7 + r() * 0.3], [1, 1.0]], vol: 0.6, h: 0.35, rough: 0.6, vib: 14 };
    else P = { dur: 1.0 + r() * 0.5, v: [pick(['a', 'ae', 'e']), 'a'], pc: [[0, 1.7], [0.12, 2.5 + r() * 0.4], [0.65, 2.4], [1, 1.6]], vol: 0.75, h: 0.18, rough: 0.9, vib: 30 };
    const D = P.dur;
    const src = ctx.createOscillator(); src.setPeriodicWave(this.glottal());
    src.frequency.setValueAtTime(f0 * P.pc[0][1], t);
    for (let i = 1; i < P.pc.length; i++) src.frequency.linearRampToValueAtTime(f0 * P.pc[i][1] * (0.97 + r() * 0.06), t + D * P.pc[i][0]);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 5 + r() * 2; lg.gain.value = P.vib + 5; lfo.connect(lg); lg.connect(src.detune);
    const jit = ctx.createOscillator(), jg = ctx.createGain(); jit.type = 'triangle'; jit.frequency.value = 23 + r() * 9; jg.gain.value = 12; jit.connect(jg); jg.connect(src.detune);
    const drive = ctx.createGain(); drive.gain.value = 0.8 + P.rough; const ws = ctx.createWaveShaper(); ws.curve = this.shaper(P.rough); src.connect(drive); drive.connect(ws);
    const nz = ctx.createBufferSource(); nz.buffer = this.noiseBuf; const nh = ctx.createBiquadFilter(); nh.type = 'highpass'; nh.frequency.value = 600; const ng = ctx.createGain();
    ng.gain.setValueAtTime(P.h * 1.4, t); ng.gain.linearRampToValueAtTime(P.h * 0.35, t + Math.min(0.07, D * 0.3)); ng.gain.linearRampToValueAtTime(P.h * 0.25, t + D);
    nz.connect(nh); nh.connect(ng);
    const out = ctx.createGain(); this.env(out, t, kind === 'scream' ? 0.06 : 0.02, P.vol, D * 0.55, D * 0.45);
    const V0 = VOW[P.v[0]], V1 = VOW[P.v[1]];
    for (let i = 0; i < 4; i++) {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.setValueAtTime(V0[i][0] * fs, t); bp.frequency.linearRampToValueAtTime(V1[i][0] * fs, t + D * 0.8);
      bp.Q.value = V0[i][0] / V0[i][1];
      const fg = ctx.createGain(); fg.gain.value = V0[i][2] * (i === 0 ? 2.2 : 2.6);
      ws.connect(bp); ng.connect(bp); bp.connect(fg); fg.connect(out);
    }
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = fem ? 5200 : 4200; out.connect(lp); lp.connect(o);
    if (kind === 'scream') lp.connect(this.verbIn);
    for (const n of [src, lfo, jit]) { n.start(t); n.stop(t + D + 0.1); }
    nz.start(t, r() * 1.5); nz.stop(t + D + 0.1);
  }
  // countdown end: an eerie wailing siren (two detuned sweeping saws, partly ring-modulated)
  // A loud output path that skips the master compressor (so the cannon can really boom), with a soft limiter against clipping.
  loudBus(level) {
    // clean, fast limiter instead of a clipping waveshaper: loud without distortion
    const ctx = this.ctx, g = ctx.createGain(), lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -3; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.25;
    g.gain.value = level * this.sfxVol; g.connect(lim); lim.connect(ctx.destination); return g;
  }
  // Start of the Trials: an air-raid siren winding up, holding and winding down, over a deep horn blast.
  siren() {
    const ctx = this.ctx; if (!ctx) return;
    if (this.playCustom('siren', { gain: 1, pan: 0 })) return;
    const t = ctx.currentTime, bus = this.loudBus(0.9);
    const env = ctx.createGain(); env.connect(bus); env.connect(this.verbIn);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.5, t + 0.6);
    env.gain.setValueAtTime(0.5, t + 4.2); env.gain.exponentialRampToValueAtTime(0.0001, t + 6.6);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; lp.Q.value = 0.7; lp.connect(env);
    // siren rotor tone: rises 140 -> 640 Hz, holds with a slight waver, then winds down
    const pitch = (o, mul) => {
      o.frequency.setValueAtTime(140 * mul, t);
      o.frequency.exponentialRampToValueAtTime(640 * mul, t + 2.2);
      o.frequency.setValueAtTime(640 * mul, t + 3.9);
      o.frequency.exponentialRampToValueAtTime(120 * mul, t + 6.6);
    };
    for (const [type, mul, v] of [['sawtooth', 1, 0.28], ['square', 1.003, 0.12], ['sine', 2, 0.18], ['sine', 1, 0.35]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; pitch(o, mul); g.gain.value = v;
      const wob = ctx.createOscillator(), wg = ctx.createGain(); wob.frequency.value = 4.5; wg.gain.value = 9; wob.connect(wg); wg.connect(o.detune);
      o.connect(g); g.connect(lp); o.start(t); o.stop(t + 6.8); wob.start(t); wob.stop(t + 6.8);
    }
    // deep horn blast underneath for the first seconds
    const hg = ctx.createGain(), hl = ctx.createBiquadFilter(); hl.type = 'lowpass'; hl.frequency.value = 700; hl.connect(hg); hg.connect(bus); hg.connect(this.verbIn);
    hg.gain.setValueAtTime(0.0001, t); hg.gain.exponentialRampToValueAtTime(0.55, t + 0.15); hg.gain.setValueAtTime(0.55, t + 1.9); hg.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    for (const [f, d] of [[73.4, 0], [73.4, 8], [110, -5], [146.8, 4]]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = d; o.connect(hl); o.start(t); o.stop(t + 3.3); }
  }
  // Cannon: sharp crack, punchy mid-range boom and a rolling (not muddy) tail. Uses its own clean limiter.
  cannon() {
    const ctx = this.ctx; if (!ctx) return;
    if (this.playCustom('cannon', { gain: 1.4, pan: 0 })) return;
    const t = ctx.currentTime, bus = this.loudBus(1.15);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 55; hp.connect(bus);
    const send = ctx.createGain(); send.gain.value = 0.5; hp.connect(send); send.connect(this.verbIn);
    this.noise(t, 0.1, 'highpass', 900, 0.9, hp);              // crack
    this.noise(t, 0.6, 'bandpass', 320, 1.0, hp, 0.8, 140);   // punchy body
    this.tone(t, 'triangle', 150, 60, 0.45, 0.7, hp);           // thump
    this.noise(t, 2.6, 'lowpass', 420, 0.55, hp, 0.7, 120);   // rolling echo
    this.tone(t, 'sine', 75, 45, 1.2, 0.35, hp);                // light low end
  }
  // Victory fanfare for the crowning cutscene (or sounds.json 'victory_music' if provided)
  victory() {
    const ctx = this.ctx; if (!ctx) return;
    this.setMode('victory');
    if (this.custom?.victory_music?.length) { const s = ctx.createBufferSource(); s.buffer = this.custom.victory_music[0]; s.connect(this.music); s.start(); this.musicSrc = s; return; }
    const t0 = ctx.currentTime + 0.3, spb = 60 / 84;
    const CH = [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67], [57, 60, 64], [65, 69, 72], [67, 71, 74], [60, 64, 67, 72]];
    const BASS = [48, 53, 55, 48, 45, 53, 55, 36];
    const MEL = [[0, 72, 1], [1, 76, 1], [2, 79, 2], [4, 77, 1], [5, 76, 1], [6, 74, 2], [8, 76, 1.5], [9.5, 77, 0.5], [10, 79, 2], [12, 81, 2], [14, 79, 2],
      [16, 76, 1], [17, 77, 1], [18, 79, 2], [20, 84, 2], [22, 83, 2], [24, 81, 1], [25, 79, 1], [26, 77, 1], [27, 74, 1], [28, 72, 4]];
    for (let bar = 0; bar < 8; bar++) {
      const tb = t0 + bar * 4 * spb;
      for (const n of CH[bar]) this.pad(mtof(n), tb, spb * (bar === 7 ? 8 : 4), 0.07);
      this.bass(mtof(BASS[bar]), tb, spb * 4, 0.18);
      this.taiko(tb, 0.9); this.taiko(tb + spb * 2, 0.6);
      for (let h = 0; h < 8; h++) this.pluck(mtof(CH[bar][h % 3] + 12), tb + h * spb / 2, 0.035);
      if (bar === 6) for (let k = 0; k < 8; k++) this.taiko(tb + spb * 3 + k * spb / 8, 0.25 + k * 0.06);
    }
    for (const [at, n, dur] of MEL) { this.horn(mtof(n), t0 + at * spb, dur * spb, 0.1); this.horn(mtof(n - 12), t0 + at * spb, dur * spb, 0.05); }
  }
  // a slow, solemn anthem played while the fallen are shown in the sky
  // the Capitol's feast call: a brass fanfare over rolling timpani, ending on a held chord and a cymbal swell
  feastFanfare() {
    const ctx = this.ctx; if (!ctx) return;
    const t0 = ctx.currentTime + 0.1, b = 0.16;
    // timpani roll building up
    for (let i = 0; i < 14; i++) this.taiko(t0 + i * 0.07, 0.15 + i * 0.03, 95);
    const start = t0 + 1.0;
    // fanfare: G4 G4 G4 C5 . E5 G5 . E5 C5 G5 (held)
    const N = [[67, 0, 1], [67, 1, 1], [67, 2, 1], [72, 3, 2], [76, 5, 1], [79, 6, 2], [76, 8, 1], [72, 9, 1], [79, 10, 6]];
    for (const [m, at, len] of N) { const t = start + at * b, d = len * b * 0.95; this.horn(mtof(m), t, d, 0.11); this.horn(mtof(m - 12), t, d, 0.05); }
    // harmony on the final chord and a low brass pedal
    const fin = start + 10 * b; for (const m of [64, 67, 72]) this.horn(mtof(m), fin, 6 * b, 0.06); this.horn(mtof(48), fin, 6 * b, 0.07);
    this.taiko(start, 0.9, 80); this.taiko(start + 3 * b, 0.7, 90); this.taiko(start + 6 * b, 0.7, 90); this.taiko(fin, 1.0, 70);
    // cymbal swell into the last chord
    { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = this.noiseBuf; f.type = 'highpass'; f.frequency.value = 5000;
      n.connect(f); f.connect(g); g.connect(this.music); g.connect(this.verbIn); g.gain.setValueAtTime(0.0001, fin - 0.6); g.gain.exponentialRampToValueAtTime(0.18, fin + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, fin + 2.4); n.start(fin - 0.6); n.stop(fin + 2.5); }
  }
  anthem(dur) {
    const ctx = this.ctx; if (!ctx) return;
    if (this.playCustom('anthem', { gain: 1, pan: 0 })) return;
    const t0 = ctx.currentTime + 0.5, spb = 60 / 54, MEL = [62, 65, 69, 67, 65, 64, 62, 60, 62, 65, 64, 62];
    const n = Math.max(6, Math.min(MEL.length * 2, Math.round(dur / spb)));
    const out = this.music; const save = this.music.gain.value;
    for (let k = 0; k < n; k++) {
      const m = MEL[k % MEL.length], t = t0 + k * spb;
      this.horn(mtof(m), t, spb * 0.95, 0.09); this.horn(mtof(m - 12), t, spb * 0.95, 0.05);
      if (k % 4 === 0) { this.pad(mtof(m - 12), t, spb * 4, 0.05); this.pad(mtof(m - 5), t, spb * 4, 0.04); this.taiko(t, 0.5); }
    }
  }
  howl(pos) {
    const ctx = this.ctx; if (!ctx) return;
    const sp = this.spatial(pos, 260); if (!sp) return;
    if (this.playCustom('howl', sp)) return;
    const o = this.out(sp), t = ctx.currentTime;
    for (const [f, d] of [[1, 0], [1.5, 0.02]]) {
      const s = ctx.createOscillator(), g = ctx.createGain(), lp = ctx.createBiquadFilter(); s.type = 'sawtooth'; lp.type = 'lowpass'; lp.frequency.value = 1400;
      s.frequency.setValueAtTime(260 * f, t + d); s.frequency.linearRampToValueAtTime(560 * f, t + 0.6); s.frequency.linearRampToValueAtTime(520 * f, t + 1.8); s.frequency.exponentialRampToValueAtTime(300 * f, t + 2.6);
      s.connect(lp); lp.connect(g); g.connect(o); g.connect(this.verbIn); this.env(g, t, 0.3, f === 1 ? 0.22 : 0.06, 1.5, 0.8); s.start(t); s.stop(t + 2.8);
    }
  }
  play(name, pos = null, vol = 1) {
    const ctx = this.ctx; if (!ctx) return;
    if (name === 'feast') { this.feastFanfare(); return; }
    const global = ['cannon', 'gong', 'thud', 'bell'].includes(name);
    const sp = this.spatial(pos, global ? 1e9 : { step: 28, parry: 45, bow: 80, bark: 110, caw: 90, howl: 200, growl: 60, mutt_approach: 90, buzz: 40 }[name] || 55); if (!sp) return;
    if (global) { sp.gain = 1; sp.pan = 0; }
    sp.gain *= vol;
    if (name !== 'cannon' && this.playCustom(name, sp)) return;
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
      case 'cannon': this.cannon(); break;
      case 'thud': this.tone(t, 'sine', 95, 36, 0.9, 1.3, o); this.tone(t, 'triangle', 60, 30, 1.1, 0.6, o); this.noise(t, 0.22, 'lowpass', 240, 0.9, o); o.connect(this.verbIn); break;
      case 'gong': for (const [f, v] of [[110, .4], [167, .3], [231, .25], [298, .2], [412, .12]]) this.tone(t, 'sine', f, f * 0.995, 5, v, o, 0.01); o.connect(this.verbIn); break;
      case 'pickup': this.noise(t, 0.16, 'bandpass', 1800, 0.16, o, 0.8, 900); this.noise(t + 0.09, 0.12, 'bandpass', 1200, 0.1, o, 0.8, 700); break;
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
      case 'crateOpen': for (let i = 0; i < 4; i++) this.tone(t + i * 0.07, 'sawtooth', 160 + i * 25, 120, 0.09, 0.06, o); this.noise(t + 0.25, 0.25, 'lowpass', 600, 0.45, o); break;
      case 'shieldWood': this.tone(t, 'sine', 150, 70, 0.16, 0.8, o); this.noise(t, 0.12, 'lowpass', 1100, 0.6, o); this.noise(t, 0.05, 'bandpass', 2400, 0.25, o, 2); break;
      case 'shieldIron': for (const [f, v] of [[520, .3], [790, .22], [1180, .14]]) this.tone(t, 'sine', f, f * 0.98, 0.45, v, o); this.tone(t, 'sine', 140, 60, 0.12, 0.6, o); this.noise(t, 0.06, 'highpass', 2500, 0.35, o); o.connect(this.verbIn); break;
      case 'break': this.noise(t, 0.12, 'highpass', 1500, 0.6, o); this.tone(t, 'square', 300, 120, 0.12, 0.2, o); break;
      case 'bark': for (let i = 0; i < 2; i++) { const s = t + i * (0.2 + Math.random() * 0.08); this.tone(s, 'sawtooth', 300, 150, 0.13, 0.4, o); this.noise(s, 0.12, 'bandpass', 750, 0.45, o, 2.5); } o.connect(this.verbIn); break;
      case 'caw': for (let i = 0; i < 3; i++) { const s = t + i * (0.32 + Math.random() * 0.1); this.tone(s, 'sawtooth', 900, 560, 0.24, 0.22, o); this.noise(s, 0.22, 'bandpass', 1500, 0.3, o, 3, 1100); } o.connect(this.verbIn); break;
      case 'roll': this.noise(t, 0.4, 'bandpass', 350, 0.35, o, 1, 900); this.tone(t + 0.25, 'sine', 120, 60, 0.12, 0.3, o); break;
      case 'grab': this.tone(t, 'sine', 140, 55, 0.25, 0.7, o); this.noise(t, 0.18, 'lowpass', 600, 0.6, o); this.noise(t + 0.3, 0.2, 'lowpass', 300, 0.7, o); break;
      case 'parry': for (const [f, v] of [[1350, .35], [1980, .25], [2760, .18], [3900, .1]]) this.tone(t, 'sine', f, f * 0.98, 0.7, v, o); this.noise(t, 0.04, 'highpass', 4000, 0.6, o); o.connect(this.verbIn); break;
      case 'bell': for (let i = 0; i < 3; i++) for (const [f, v] of [[392, .3], [784, .18], [1176, .1], [1568, .06]]) this.tone(t + i * 1.1, 'sine', f, f, 2.6, v, o, 0.005); o.connect(this.verbIn); break;
      case 'hiss': this.noise(t, 3.5, 'highpass', 2500, 0.25, o, 0.5); break;
      case 'chop': this.tone(t, 'triangle', 210, 95, 0.16, 0.55, o); this.noise(t, 0.12, 'bandpass', 1300, 0.5, o, 1.5); this.noise(t + 0.05, 0.5, 'highpass', 3000, 0.12, o, 0.5); break;
      case 'dunk': this.noise(t, 0.5, 'bandpass', 900, 0.5, o, 0.8, 300); for (let i = 0; i < 5; i++) this.tone(t + 0.15 + i * 0.09, 'sine', 300 + Math.random() * 300, 700, 0.06, 0.15, o); break;
      case 'gasp': this.noise(t, 0.35, 'bandpass', 1400, 0.3, o, 1.2, 700); break;
      case 'ping': this.tone(t, 'sine', 1480, 1420, 0.5, 0.18, o); this.tone(t + 0.18, 'sine', 1480, 1420, 0.6, 0.07, o); o.connect(this.verbIn); break;
      case 'buzz': for (const f of [210, 216, 431]) this.tone(t, 'sawtooth', f, f * 1.02, 1.1, 0.05, o); this.noise(t, 1.1, 'bandpass', 900, 0.08, o, 3); break;
      case 'armor': this.tone(t, 'square', 420, 300, 0.08, 0.15, o); this.noise(t, 0.08, 'bandpass', 2500, 0.3, o, 2); break;
      case 'climb': this.noise(t, 0.12, 'bandpass', 900, 0.15, o, 1.2); break;
      case 'ignite': this.noise(t, 0.6, 'bandpass', 600, 0.3, o, 0.8, 2000); break;
      case 'deer': this.tone(t, 'sawtooth', 500, 300, 0.3, 0.08, o); break;
      case 'boar': this.tone(t, 'sawtooth', 120, 90, 0.4, 0.18, o); this.noise(t, 0.4, 'lowpass', 400, 0.3, o); break;
    }
  }
}
