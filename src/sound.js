// Every sound in the game is made here from noise and simple tones. Only the music is a file.
const WIND = 0.4;
const LEVEL = 26;
const FULL = 0.55;
const MUSIC = 0.275;
const SONG = new URL('../music/lobby.mp3', import.meta.url).href;
// Ears hear steps in loudness more evenly when the numbers go up in a curve.
const curve = (volume) => volume ** 1.7;

export class Sound {
  constructor() {
    this.volume = this.tune = 1;
    this.ctx = this.song = null;
    this.wanted = this.playing = false;
  }

  // Browsers only allow audio after a click or key press.
  wake() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); this.play(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ctx = this.ctx = new AC();
      this.out = ctx.createGain();
      this.out.gain.value = this.gain;
      this.out.connect(ctx.destination);
      const buf = this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const layer = (type, freq, q) => {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = type; f.frequency.value = freq; f.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(f).connect(g).connect(this.out);
        src.start(0, Math.random() * 2);
        return { f, g };
      };
      this.wind = layer('lowpass', 900, 0.5);
      this.glide = layer('bandpass', 400, 0.7);
      this.edge = layer('bandpass', 2600, 0.6);
    } catch { this.ctx = null; }
    this.play();
  }

  // Whether there should be music now. It goes on from where it stopped. `slow` lets it fade out over a few
  // seconds, as a level starts.
  music(on, slow = false) {
    this.wanted = on;
    this.play(slow ? 1.1 : 0.3);
  }

  // Starts or stops the music, whichever it should be doing, with a fade that takes about four times as long
  // as given. Nothing is downloaded before it is first heard.
  play(fade = 0.05) {
    const { ctx } = this;
    if (!ctx) return;
    const on = this.wanted && this.tune > 0;
    if (on && !this.song) {
      this.song = new Audio(SONG);
      this.song.loop = true;
      this.level = ctx.createGain();
      this.level.gain.value = 0;
      ctx.createMediaElementSource(this.song).connect(this.level).connect(ctx.destination);
    }
    if (on && this.song.paused) this.song.play().catch(() => {}); // refused until the next click
    if (on === this.playing) return;
    this.playing = on;
    clearTimeout(this.stopping);
    this.fade(on ? 0.4 : fade);
    if (!on) this.stopping = setTimeout(() => this.song.pause(), fade * 5000);
  }

  // Takes the music to as loud as it should be.
  fade(time) { this.level.gain.setTargetAtTime(this.playing ? MUSIC * curve(this.tune) : 0, this.ctx.currentTime, time); }

  // How loud the effects and the music are, each from 0, silent, to 1.
  set(volume, tune) {
    this.volume = volume;
    this.tune = tune;
    if (this.ctx) this.out.gain.setTargetAtTime(this.gain, this.ctx.currentTime, 0.02);
    if (this.playing && tune > 0) this.fade(0.02);
    this.play();
  }

  get gain() { return FULL * curve(this.volume); }

  update(sim) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const live = sim && sim.mode !== 'wiped';
    const v = live ? Math.min(1, sim.speed / 46) : 0;
    const set = (p, x) => p.setTargetAtTime(x, t, 0.06);
    // The snow goes quiet the moment the skis leave it.
    const down = live && sim.grounded ? 1 : 0;
    const fade = (p, x) => p.setTargetAtTime(x, t, down ? 0.05 : 0.02);
    const snow = Math.min(0.6, v * 0.3 + v * v * 0.5);
    const soil = !!sim?.hit.soil;
    const pitch = soil ? 130 + v * 260 : 260 + v * 700; // skis hiss higher the faster they run, and grind over soil
    set(this.glide.f.frequency, pitch);
    fade(this.glide.g.gain, (down * LEVEL * snow * (soil ? 1.15 + 0.35 * Math.sin(t * (30 + v * 40)) : 1)) / Math.sqrt(pitch));
    // The wind is 40% as loud as skis on snow at the same speed, and carries on just the same in the air.
    // LEVEL makes up for the two filters letting through different amounts of noise.
    const gust = 1 + 0.12 * Math.sin(t * 1.7) + 0.08 * Math.sin(t * 4.3 + 1);
    set(this.wind.g.gain, WIND * snow * gust);
    const bite = Math.min(1, Math.abs(Math.sin(sim?.slip || 0)) * 1.5) * Math.min(1, v * 2.2);
    fade(this.edge.g.gain, down * (bite * 0.42 + (sim?.mode === 'tumble' ? 0.25 : 0) + (sim?.poling || 0) * Math.min(1, v * 2.2) * 0.16));
    this.engine(sim?.sled && live ? sim : null, t);
    set(this.edge.f.frequency, sim?.hit.ice ? 4300 : soil ? 900 + bite * 500 : 1700 + bite * 900);
  }

  // The snowmobile: a two-stroke buzz that climbs with the speed and the throttle. Made when first needed.
  engine(sim, t) {
    if (!sim && !this.motor) return;
    if (!this.motor) {
      const f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      f.type = 'lowpass';
      f.Q.value = 2;
      g.gain.value = 0;
      const tones = [['sawtooth', 1, 0.5], ['square', 0.5, 0.4], ['sawtooth', 1.012, 0.4]].map(([type, times, gain]) => {
        const o = this.ctx.createOscillator(), own = this.ctx.createGain();
        o.type = type;
        own.gain.value = gain;
        o.connect(own).connect(f);
        o.start();
        return { o, times };
      });
      f.connect(g).connect(this.out);
      this.motor = { f, g, tones };
    }
    const { f, g, tones } = this.motor;
    this.blaze(sim?.boosted, t);
    if (!sim) { g.gain.setTargetAtTime(0, t, 0.05); return; }
    const rev = Math.min(1, 0.08 + (Math.abs(sim.speed) / 62) * 0.6 + sim.gas * (sim.grounded ? 0.3 : 0.45) + (sim.boosted ? 0.12 : 0));
    for (const { o, times } of tones) o.frequency.setTargetAtTime((48 + rev * 175 + Math.sin(t * 31) * 2.5) * times, t, 0.09);
    f.frequency.setTargetAtTime(320 + rev * 1900, t, 0.08);
    g.gain.setTargetAtTime(0.09 + rev * 0.13 + sim.gas * 0.05, t, 0.06);
  }

  // Its fire: low noise that comes in with a thump. Made when first needed.
  blaze(on, t) {
    if (!on && !this.fire) return;
    if (!this.fire) {
      const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
      s.buffer = this.noise;
      s.loop = true;
      f.type = 'lowpass';
      g.gain.value = 0;
      s.connect(f).connect(g).connect(this.out);
      s.start();
      this.fire = { f, g, on: false };
    }
    const { f, g } = this.fire;
    if (on && !this.fire.on) { this.thump(0); f.frequency.setTargetAtTime(1400, t, 0.02); }
    else f.frequency.setTargetAtTime(on ? 620 + 90 * Math.sin(t * 23) : 160, t, 0.25);
    this.fire.on = !!on;
    g.gain.setTargetAtTime(on ? 0.1 : 0, t, on ? 0.08 : 0.12);
  }

  tone(freq, at = 0, len = 0.16, gain = 0.16, type = 'triangle') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + len + 0.02);
  }

  thump(power) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(260 + power * 700, t);
    f.frequency.exponentialRampToValueAtTime(90, t + 0.25);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(1, 0.25 + power), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22 + power * 0.25);
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random());
    s.stop(t + 0.6);
  }

  // A bear: a rough low growl that opens up and dies away.
  roar(len = 1.1, power = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(240, t);
    f.frequency.linearRampToValueAtTime(950, t + len * 0.3);
    f.frequency.exponentialRampToValueAtTime(180, t + len);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(power, t + 0.07);
    g.gain.setValueAtTime(power, t + len * 0.55);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    const shake = this.ctx.createOscillator(), depth = this.ctx.createGain();
    shake.frequency.value = 27;
    depth.gain.value = power * 0.45;
    shake.connect(depth).connect(g.gain);
    const breath = this.ctx.createBufferSource();
    breath.buffer = this.noise;
    breath.loop = true;
    breath.connect(f);
    for (const [tone, bend] of [[74, 1], [111, 1.03]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(tone, t);
      o.frequency.linearRampToValueAtTime(tone * 1.5 * bend, t + len * 0.3);
      o.frequency.linearRampToValueAtTime(tone * 0.7, t + len);
      o.connect(f);
      o.start(t);
      o.stop(t + len);
    }
    f.connect(g).connect(this.out);
    for (const s of [shake, breath]) { s.start(t); s.stop(t + len); }
  }

  // A boot pressing into snow or soil, or tapping on ice.
  crunch(ice, soil) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = (ice ? 3200 : soil ? 620 : 1300) + Math.random() * 400;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(ice ? 0.16 : 0.3, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + (ice ? 0.06 : 0.14));
    s.connect(f).connect(g).connect(this.out);
    s.start(t, Math.random());
    s.stop(t + 0.2);
  }

  // One shot of the laser. There are many a second, so each is short and soft.
  zap() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1250 + Math.random() * 120, t);
    o.frequency.exponentialRampToValueAtTime(210, t + 0.06);
    f.type = 'lowpass';
    f.frequency.value = 2200;
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    o.connect(f).connect(g).connect(this.out);
    o.start(t);
    o.stop(t + 0.07);
  }

  // A missile leaving: a rush of air that rises and fades.
  whoosh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain();
    s.buffer = this.noise;
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(420, t);
    f.frequency.exponentialRampToValueAtTime(1900, t + 0.35);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    s.connect(f).connect(g).connect(this.out);
    s.start(t);
    s.stop(t + 0.65);
  }

  event(e) {
    if (e.type === 'shot') return this.zap();
    if (e.type === 'missile') return this.whoosh();
    if (e.type === 'blast' && e.what === 'missile') { this.thump(0.7); return this.tone(52, 0, 0.45, 0.3, 'sine'); }
    if (e.type === 'blast') return this.thump(e.what === 'sign' || e.what === 'tree' ? 0.1 : 0.3);
    if (e.type === 'step') return this.crunch(e.ice, e.soil);
    if (e.type === 'land' && e.air > 0.25) this.thump(Math.min(0.8, e.impact / 18));
    else if (e.type === 'crash') this.thump(0.9);
    else if (e.type === 'wipe') { this.thump(1); this.tone(110, 0.02, 0.5, 0.2, 'sawtooth'); }
    else if (e.type === 'wall' && e.impact > 2) this.thump(Math.min(0.7, e.impact / 16));
    else if (e.type === 'bear') this.roar();
    else if (e.type === 'maul') { if (e.what === 'throw') this.roar(1.6, 0.6); else { this.thump(1); this.roar(0.4, 0.3); } }
    else if (e.type === 'cone') { this.thump(0.25); this.tone(190 + Math.random() * 60, 0, 0.09, 0.22, 'square'); }
    else if (e.type === 'rock' || e.type === 'tree' || e.type === 'sign') this.thump(Math.min(1, 0.4 + e.impact / 25));
    else if (e.type === 'mow') { this.thump(e.kind === 'sign' ? 0.5 : 1); if (e.kind !== 'rock') this.tone(e.kind === 'tree' ? 140 : 320, 0, 0.12, 0.2, 'square'); }
    else if (e.type === 'checkpoint') { this.tone(660); this.tone(990, 0.09); }
    else if (e.type === 'finish') [523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.1, 0.3, 0.18));
  }
}
