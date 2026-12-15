/**
 * All sound is generated live with the Web Audio API: no audio files needed.
 * Wind, wind chimes, birds by day, crickets and frogs at night, the trickle of
 * the water basin, the swish of the rake and stones clacking.
 */
export class GardenAudio {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.night = 0;
    this.water = 0;
  }

  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? 0.9 : 0;
    this.master.connect(ctx.destination);

    // White noise, the raw material for wind, rake and impacts
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Reverb, so everything sounds like it's outdoors in a quiet space
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(3.5);
    const wet = ctx.createGain();
    wet.gain.value = 0.45;
    this.reverb.connect(wet).connect(this.master);

    // Wind
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 450;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.04;
    this.loopNoise().connect(this.windFilter).connect(this.windGain).connect(this.master);

    // Rake swish
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2400;
    bp.Q.value = 0.6;
    this.rakeGain = ctx.createGain();
    this.rakeGain.gain.value = 0;
    this.loopNoise().connect(bp).connect(this.rakeGain).connect(this.master);

    // Pouring / digging sand: a soft, grainy hiss
    const pf = ctx.createBiquadFilter();
    pf.type = 'bandpass';
    pf.frequency.value = 1100;
    pf.Q.value = 0.5;
    this.pourGain = ctx.createGain();
    this.pourGain.gain.value = 0;
    const pourLfo = ctx.createOscillator();
    const pourLfoGain = ctx.createGain();
    pourLfo.frequency.value = 7;
    pourLfoGain.gain.value = 200;
    pourLfo.connect(pourLfoGain).connect(pf.frequency);
    pourLfo.start();
    this.loopNoise().connect(pf).connect(this.pourGain).connect(this.master);

    // Water trickling from the bamboo spout into the stone basin: bright, bubbling noise
    const wf = ctx.createBiquadFilter();
    wf.type = 'bandpass';
    wf.frequency.value = 2600;
    wf.Q.value = 0.8;
    this.waterGain = ctx.createGain();
    this.waterGain.gain.value = 0;
    const bubble = ctx.createGain(); // wobbles the level so it sounds like running water, not hiss
    bubble.gain.value = 0.5;
    const wob = ctx.createBiquadFilter();
    wob.type = 'lowpass';
    wob.frequency.value = 22;
    const wobAmt = ctx.createGain();
    wobAmt.gain.value = 3;
    this.loopNoise().connect(wob).connect(wobAmt).connect(bubble.gain);
    this.loopNoise().connect(wf).connect(bubble).connect(this.waterGain).connect(this.master);
    this.waterGain.connect(this.reverb);

    this.nextChime = ctx.currentTime + 2.5;
    this.nextBird = ctx.currentTime + 6;
    this.nextCricket = ctx.currentTime + 1;
    this.nextFrog = ctx.currentTime + 2;
    this.nextDrip = ctx.currentTime + 1;
  }

  /** 0 by day, 1 at night: birds give way to crickets and frogs. */
  setNight(n) {
    this.night = n;
  }

  /** 0..1: how close you are to the water basin. */
  setWater(level) {
    this.water = level;
    if (this.ctx) this.waterGain.gain.setTargetAtTime(level * 0.05, this.ctx.currentTime, 0.3);
  }

  loopNoise() {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(0, Math.random() * 2);
    return src;
  }

  makeImpulse(seconds) {
    const ctx = this.ctx, len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    return buf;
  }

  update() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const breeze = 0.5 + 0.5 * Math.sin(t * 0.13) * Math.sin(t * 0.051 + 1);
    this.windGain.gain.setTargetAtTime(0.025 + 0.045 * breeze, t, 0.5);
    this.windFilter.frequency.setTargetAtTime(300 + 400 * breeze, t, 0.5);

    if (t > this.nextChime) {
      this.chime(breeze);
      this.nextChime = t + 4 + Math.random() * (10 - breeze * 5);
    }
    if (t > this.nextBird) {
      if (Math.random() > this.night) this.bird();
      this.nextBird = t + 9 + Math.random() * 18;
    }
    if (t > this.nextCricket) {
      if (this.night > 0.05) this.cricket(this.night);
      this.nextCricket = t + 0.25 + Math.random() * 0.7;
    }
    if (t > this.nextFrog) {
      if (this.night > 0.05) this.frog(this.night);
      this.nextFrog = t + 0.6 + Math.random() * 2.4;
    }
    if (t > this.nextDrip) {
      if (this.water > 0.02) this.drip(this.water);
      this.nextDrip = t + 0.4 + Math.random() * 1.6;
    }
  }

  /** A short silvery trill, somewhere in the grass. */
  cricket(amount) {
    const ctx = this.ctx;
    let t = ctx.currentTime;
    const f = 4200 + Math.random() * 700;
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 2 - 1;
    pan.connect(this.master);
    for (let i = 0, n = 3 + Math.floor(Math.random() * 3); i < n; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.0045 * amount, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
      o.connect(g).connect(pan);
      o.start(t);
      o.stop(t + 0.04);
      t += 0.045;
    }
  }

  /** Frogs croaking in the distant rice paddies. */
  frog(amount) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 330 + Math.random() * 260;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900 + Math.random() * 400;
    bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.value = 0;
    const pulses = 3 + Math.floor(Math.random() * 5), rate = 11 + Math.random() * 6, vol = 0.009 * amount * (0.4 + Math.random() * 0.6);
    for (let i = 0; i < pulses; i++) {
      const p = t + i / rate;
      g.gain.setValueAtTime(0, p);
      g.gain.linearRampToValueAtTime(vol, p + 0.012);
      g.gain.linearRampToValueAtTime(0, p + 0.6 / rate);
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = Math.random() * 1.6 - 0.8;
    o.connect(bp).connect(g).connect(pan);
    pan.connect(this.master);
    pan.connect(this.reverb);
    o.start(t);
    o.stop(t + pulses / rate + 0.1);
  }

  /** A single drop falling into the basin. */
  drip(level) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const o = ctx.createOscillator(), g = ctx.createGain();
    const f = 900 + Math.random() * 700;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * 1.9, t + 0.05);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.02 * level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    o.connect(g);
    g.connect(this.master);
    g.connect(this.reverb);
    o.start(t);
    o.stop(t + 0.16);
  }

  chime(breeze) {
    const ctx = this.ctx, t0 = ctx.currentTime;
    const notes = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66];
    const n = 1 + Math.floor(Math.random() * (1 + breeze * 3));
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (0.12 + Math.random() * 0.35);
      const f = notes[Math.floor(Math.random() * notes.length)];
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
      for (const [mult, amp] of [[1, 1], [2.76, 0.35], [5.4, 0.12]]) {
        const o = ctx.createOscillator();
        const og = ctx.createGain();
        o.frequency.value = f * mult;
        og.gain.value = amp;
        o.connect(og).connect(g);
        o.start(t);
        o.stop(t + 4.6);
      }
      g.connect(this.master);
      g.connect(this.reverb);
    }
  }

  bird() {
    const ctx = this.ctx;
    let t = ctx.currentTime;
    const base = 2600 + Math.random() * 1400;
    const chirps = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < chirps; i++) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * 1.5, t + 0.05);
      o.frequency.exponentialRampToValueAtTime(base * 0.9, t + 0.11);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g);
      g.connect(this.master);
      g.connect(this.reverb);
      o.start(t);
      o.stop(t + 0.15);
      t += 0.13 + Math.random() * 0.12;
    }
  }

  /** amount 0..1, how fast the rake is moving */
  setRake(amount) {
    if (!this.ctx) return;
    this.rakeGain.gain.setTargetAtTime(Math.min(1, amount) * 0.14, this.ctx.currentTime, 0.04);
  }

  setPour(amount) {
    if (!this.ctx) return;
    this.pourGain.gain.setTargetAtTime(Math.min(1, amount) * 0.1, this.ctx.currentTime, 0.08);
  }

  clack(strength, stoneOnStone) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    // Gritty crunch / click
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = stoneOnStone ? 2800 + strength * 1500 : 700 + strength * 600;
    f.Q.value = stoneOnStone ? 4 : 0.8;
    const g = ctx.createGain();
    const vol = (stoneOnStone ? 0.55 : 0.35) * strength;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (stoneOnStone ? 0.12 : 0.25));
    src.connect(f).connect(g);
    g.connect(this.master);
    g.connect(this.reverb);
    src.start(t, Math.random() * 2, 0.3);
    // Low thud
    const o = ctx.createOscillator(), og = ctx.createGain();
    o.frequency.setValueAtTime(stoneOnStone ? 420 : 130, t);
    o.frequency.exponentialRampToValueAtTime(stoneOnStone ? 300 : 60, t + 0.15);
    og.gain.setValueAtTime(0.3 * strength, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(og).connect(this.master);
    o.start(t);
    o.stop(t + 0.22);
  }

  lift() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 2, 0.35);
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.ctx) this.master.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.1);
  }
}
