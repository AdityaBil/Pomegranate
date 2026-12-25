/** Procedural Web Audio foley: no samples, only filtered noise, sine bodies and glassy pops. */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private muted = false;
  private lastDrop = 0;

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

  dispose() {
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
  }
}
