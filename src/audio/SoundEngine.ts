/** Procedural Web Audio foley: no samples, only filtered noise, sine bodies and glassy pops. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private lastDrop = 0;

  // continuous blade-scrape loop
  private bladeSrc: AudioBufferSourceNode | null = null;
  private bladeFilt: BiquadFilterNode | null = null;
  private bladeGain: GainNode | null = null;

  // continuous straw-slurp loop
  private slurpSrc: AudioBufferSourceNode | null = null;
  private slurpFilt: BiquadFilterNode | null = null;
  private slurpLfo: OscillatorNode | null = null;
  private slurpLfoGain: GainNode | null = null;
  private slurpGain: GainNode | null = null;
  private slurpBubbleTimer = 0;

  get isMuted() {
    return this.muted;
  }

  /** Must be called from a user gesture at least once. */
  ensure() {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.62;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 5;
      comp.attack.value = 0.004;
      comp.release.value = 0.2;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 1.2);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (m) {
      this.stopBladeLoop();
      this.stopSlurpLoop();
    }
    if (this.ctx && this.master) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.setTargetAtTime(m ? 0 : 0.62, this.ctx.currentTime, 0.03);
    }
  }

  toggle() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private noise(dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, gain: number, when = 0, attack = 0.008) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf || this.muted) return;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = type;
    filt.Q.value = q;
    filt.frequency.setValueAtTime(Math.max(20, f0), t);
    filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t, Math.random() * 0.4);
    src.stop(t + dur + 0.05);
  }

  private tone(
    dur: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    gain: number,
    when = 0,
    attack = 0.005,
    detune = 0,
  ) {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted) return;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(Math.max(20, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    o.detune.value = detune;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  ui() {
    this.tone(0.06, 'sine', 920, 640, 0.035, 0, 0.003);
  }

  slice() {
    // blade draw across leathery skin, metallic ring, low bite
    this.noise(0.46, 'bandpass', 5200, 900, 1.3, 0.24, 0, 0.02);
    this.noise(0.3, 'highpass', 3400, 1800, 0.8, 0.07, 0.02);
    this.tone(0.22, 'triangle', 2900, 2300, 0.028, 0.03, 0.004, 8);
    this.tone(0.16, 'triangle', 4300, 3700, 0.018, 0.1, 0.004, -6);
    this.tone(0.17, 'sine', 115, 52, 0.3, 0.15, 0.006);
    this.noise(0.14, 'lowpass', 700, 180, 0.8, 0.16, 0.15);
    this.tone(0.4, 'sine', 92, 60, 0.12, 0.42, 0.02);
  }

  peel() {
    this.noise(0.5, 'bandpass', 620, 1900, 0.9, 0.2, 0, 0.03);
    this.noise(0.32, 'bandpass', 1600, 460, 1.4, 0.12, 0.16, 0.02);
    this.tone(0.12, 'sine', 168, 82, 0.2, 0.06, 0.006);
    this.tone(0.05, 'triangle', 760, 420, 0.05, 0.1, 0.002);
  }

  snap() {
    this.tone(0.14, 'sine', 190, 74, 0.2, 0, 0.004);
    this.noise(0.12, 'bandpass', 1400, 500, 1.2, 0.09, 0, 0.003);
  }

  drop(volume = 1) {
    const ctx = this.ctx;
    if (!ctx || this.muted) return;
    const now = performance.now();
    if (now - this.lastDrop < 34) return;
    this.lastDrop = now;
    const f = 1350 + Math.random() * 2300;
    const d = 0.06 + Math.random() * 0.08;
    const g = (0.022 + Math.random() * 0.03) * volume;
    this.tone(d, 'sine', f, f * (0.72 + Math.random() * 0.14), g, 0, 0.003);
    if (Math.random() > 0.55) this.tone(d * 0.6, 'triangle', f * 1.9, f * 1.35, g * 0.35, 0.008, 0.002);
    if (Math.random() > 0.72) this.noise(0.045, 'bandpass', 2800, 1600, 1.5, 0.025, 0, 0.003);
  }

  splat(volume = 1) {
    this.noise(0.16, 'lowpass', 980, 170, 0.8, 0.07 * volume, 0, 0.004);
    this.tone(0.11, 'sine', 150, 62, 0.055 * volume, 0, 0.004);
  }

  shake() {
    this.noise(0.42, 'bandpass', 260, 700, 0.7, 0.12, 0, 0.04);
    this.tone(0.34, 'sine', 70, 46, 0.17, 0, 0.02);
  }

  explode() {
    this.tone(1.0, 'sine', 98, 27, 0.72, 0, 0.005);
    this.tone(0.42, 'triangle', 170, 46, 0.32, 0, 0.004);
    this.noise(0.95, 'lowpass', 4200, 110, 0.8, 0.42, 0, 0.004);
    this.noise(0.3, 'bandpass', 1700, 380, 0.9, 0.3, 0, 0.002);
    this.noise(0.22, 'highpass', 3000, 1200, 0.6, 0.12, 0.01, 0.002);
    // wet drips after the blast
    for (let i = 0; i < 9; i++) {
      const w = 0.35 + Math.random() * 1.15;
      const f = 900 + Math.random() * 1800;
      this.tone(0.08 + Math.random() * 0.1, 'sine', f, f * 0.56, 0.035, w, 0.003);
      this.noise(0.16, 'bandpass', 900 + Math.random() * 500, 260, 1.5, 0.035, w + 0.01, 0.01);
    }
  }

  disintegrate(on: boolean) {
    if (on) {
      this.noise(0.95, 'highpass', 1200, 5200, 0.7, 0.075, 0, 0.34);
      this.noise(0.7, 'bandpass', 450, 2400, 1.2, 0.065, 0.1, 0.28);
      const cluster = [1480, 1975, 2637, 3520, 4698, 5920];
      cluster.forEach((f, i) => {
        this.tone(0.9 + i * 0.07, 'sine', f, f * 1.9, 0.018, 0.08 + i * 0.045, 0.22, (i - 2.5) * 5);
      });
    } else {
      this.noise(0.85, 'highpass', 4200, 900, 0.8, 0.06, 0, 0.06);
      const cluster = [4210, 3120, 2480, 1870, 1390, 1040];
      cluster.forEach((f, i) => {
        this.tone(0.72 + i * 0.05, 'sine', f, f * 0.58, 0.016, i * 0.035, 0.05, (i - 2.5) * 3);
      });
      this.tone(0.5, 'sine', 120, 68, 0.13, 0.42, 0.05);
    }
  }

  wipe() {
    this.noise(0.5, 'bandpass', 2600, 420, 0.8, 0.1, 0, 0.03);
    this.tone(0.35, 'sine', 160, 64, 0.16, 0.05, 0.01);
  }

  /** Delicate wet pluck/plink when picking up a single ruby aril. */
  pick() {
    this.tone(0.085, 'sine', 640, 1280, 0.09, 0, 0.003);
    this.tone(0.055, 'triangle', 1420, 1980, 0.04, 0.01, 0.003);
    this.noise(0.055, 'bandpass', 2200, 1200, 2.2, 0.055, 0, 0.004);
  }

  /** Soft glassy flick scaled by throw speed when releasing a seed. */
  release(speed = 0.5) {
    const k = Math.min(1.3, Math.max(0.35, speed));
    this.tone(0.075, 'sine', 1120 * (0.85 + 0.25 * k), 520, 0.05 * k, 0, 0.003);
    this.noise(0.07, 'highpass', 2400, 4200, 0.9, 0.04 * k, 0, 0.004);
  }

  /** Continuous metallic-wet blade scrape modulated by swipe speed and rind contact. */
  startBladeLoop() {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf || this.muted || this.bladeSrc) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1800;
    filt.Q.value = 2.0;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start();
    this.bladeSrc = src;
    this.bladeFilt = filt;
    this.bladeGain = g;
  }

  updateBladeLoop(speed: number, cuttingRind: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.bladeFilt || !this.bladeGain || this.muted) return;
    const sp = Math.min(1, Math.max(0, speed));
    const freq = cuttingRind ? 1100 + sp * 2800 : 2800 + sp * 2200;
    const q = cuttingRind ? 1.5 : 3.2;
    const gain = cuttingRind ? 0.05 + sp * 0.24 : 0.008 + sp * 0.05;
    const t = ctx.currentTime;
    this.bladeFilt.frequency.setTargetAtTime(freq, t, 0.03);
    this.bladeFilt.Q.setTargetAtTime(q, t, 0.04);
    this.bladeGain.gain.setTargetAtTime(gain, t, 0.025);
  }

  stopBladeLoop() {
    if (this.bladeGain && this.ctx) {
      try {
        this.bladeGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.bladeGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.02);
      } catch {
        /* ignore */
      }
    }
    if (this.bladeSrc) {
      const src = this.bladeSrc;
      setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          /* ignore */
        }
      }, 90);
      this.bladeSrc = null;
      this.bladeFilt = null;
      this.bladeGain = null;
    }
  }

  /** Crisp resonant sever + metallic ring when a manual cut splits the fruit. */
  cutComplete() {
    this.noise(0.28, 'bandpass', 3800, 680, 1.1, 0.26, 0, 0.008);
    this.tone(0.24, 'triangle', 3100, 2480, 0.045, 0, 0.004, 6);
    this.tone(0.16, 'sine', 132, 54, 0.34, 0.02, 0.005);
    this.noise(0.18, 'lowpass', 920, 180, 0.9, 0.16, 0.03, 0.005);
    this.tone(0.32, 'sine', 88, 56, 0.14, 0.18, 0.015);
  }

  /** Vintage camera flash-bulb pop + crisp newsprint slam/rustle. */
  newspaperSlap() {
    // flash capacitor ping + shutter click
    this.tone(0.26, 'sine', 3400, 2100, 0.03, 0, 0.003);
    this.noise(0.045, 'highpass', 3200, 1400, 1.0, 0.22, 0, 0.002);
    // heavy paper slap against the lens
    this.tone(0.13, 'sine', 165, 58, 0.26, 0.07, 0.004);
    this.noise(0.19, 'bandpass', 1900, 640, 0.85, 0.26, 0.07, 0.004);
    // crisp secondary newsprint crinkle/rustle
    this.noise(0.14, 'highpass', 2200, 4600, 0.7, 0.09, 0.15, 0.02);
    this.noise(0.11, 'bandpass', 3100, 1400, 1.2, 0.075, 0.24, 0.015);
  }

  /** Tactile procedural straw-slurp & bubbly gurgle loop. */
  startSlurpLoop() {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf || this.muted || this.slurpSrc) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 820;
    filt.Q.value = 3.2;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 8.5;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 420;
    lfo.connect(lfoGain);
    lfoGain.connect(filt.frequency);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 0.06);

    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start();
    lfo.start();

    this.slurpSrc = src;
    this.slurpFilt = filt;
    this.slurpLfo = lfo;
    this.slurpLfoGain = lfoGain;
    this.slurpGain = g;

    if (!this.slurpBubbleTimer) {
      this.slurpBubbleTimer = window.setInterval(() => {
        if (!this.slurpSrc || this.muted) return;
        const f = 320 + Math.random() * 580;
        this.tone(0.055 + Math.random() * 0.04, 'sine', f, f * (1.55 + Math.random() * 0.5), 0.045, 0, 0.004);
      }, 95);
    }
  }

  stopSlurpLoop() {
    if (this.slurpBubbleTimer) {
      window.clearInterval(this.slurpBubbleTimer);
      this.slurpBubbleTimer = 0;
    }
    if (this.slurpGain && this.ctx) {
      try {
        this.slurpGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.slurpGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.025);
      } catch {
        /* ignore */
      }
    }
    const src = this.slurpSrc;
    const lfo = this.slurpLfo;
    if (src || lfo) {
      setTimeout(() => {
        try {
          src?.stop();
          src?.disconnect();
          lfo?.stop();
          lfo?.disconnect();
        } catch {
          /* ignore */
        }
      }, 100);
    }
    this.slurpSrc = null;
    this.slurpFilt = null;
    this.slurpLfo = null;
    this.slurpLfoGain = null;
    this.slurpGain = null;
  }

  /** Punchy gulp + rising bubble pop for discrete sip clicks/taps. */
  sipPop() {
    this.noise(0.14, 'bandpass', 620, 1850, 2.8, 0.14, 0, 0.01);
    this.tone(0.11, 'sine', 260, 680, 0.09, 0.02, 0.006);
    this.tone(0.06, 'sine', 540, 1240, 0.055, 0.085, 0.004);
  }

  /** Comedic finishing slurp-SCHLUP-pop when the glass hits 0%. */
  slurpFinish() {
    this.stopSlurpLoop();
    this.noise(0.28, 'bandpass', 1200, 3600, 3.8, 0.2, 0, 0.015);
    this.tone(0.16, 'sine', 420, 1180, 0.11, 0.06, 0.01);
    this.tone(0.09, 'sine', 920, 1720, 0.09, 0.26, 0.004);
    this.tone(0.12, 'triangle', 1480, 980, 0.05, 0.34, 0.005);
  }

  dispose() {
    this.stopBladeLoop();
    this.stopSlurpLoop();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
  }
}
