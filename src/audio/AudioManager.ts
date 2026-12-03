/**
 * All sound is synthesised with Web Audio (no sample files), so it works
 * offline in the APK and never repeats exactly: every hit gets a slightly
 * different pitch, length and level, and identical sounds are rate-limited.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private slideGain: GainNode | null = null;
  private slideFilter: BiquadFilterNode | null = null;
  private stretchOsc: OscillatorNode | null = null;
  private stretchGain: GainNode | null = null;
  private stretchFilter: BiquadFilterNode | null = null;
  private recent = new Map<string, number[]>();
  private musicTimer: number | null = null;
  private musicStep = 0;
  private nextNoteTime = 0;

  sfxOn = true;
  musicOn = true;
  sfxVolume = 0.8;
  musicVolume = 0.45;

  /** Must be called from a user gesture (browsers keep audio locked until then). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.sfxBus = this.ctx.createGain();
      this.musicBus = this.ctx.createGain();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.sfxBus.connect(comp);
      this.musicBus.connect(comp);
      comp.connect(this.ctx.destination);
      this.noise = this.makeNoise();
      this.setupLoops();
      this.applyVolumes();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    if (this.musicOn) this.startMusic();
  }

  suspend() {
    void this.ctx?.suspend();
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  applyVolumes() {
    if (!this.ctx || !this.sfxBus || !this.musicBus) return;
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(this.sfxOn ? this.sfxVolume : 0, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.musicOn ? this.musicVolume * 0.5 : 0, t, 0.2);
    if (this.musicOn) this.startMusic();
    else this.stopMusic();
  }

  private makeNoise(): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * 1.5;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  private setupLoops() {
    const ctx = this.ctx!;
    // Sliding: looped noise through a low band-pass, level follows puck speed.
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    this.slideFilter = ctx.createBiquadFilter();
    this.slideFilter.type = 'bandpass';
    this.slideFilter.frequency.value = 420;
    this.slideFilter.Q.value = 0.7;
    this.slideGain = ctx.createGain();
    this.slideGain.gain.value = 0;
    src.connect(this.slideFilter).connect(this.slideGain).connect(this.sfxBus!);
    src.start();
    // Elastic stretch: a soft creaking tone that rises with stretch.
    this.stretchOsc = ctx.createOscillator();
    this.stretchOsc.type = 'sawtooth';
    this.stretchOsc.frequency.value = 70;
    this.stretchFilter = ctx.createBiquadFilter();
    this.stretchFilter.type = 'bandpass';
    this.stretchFilter.frequency.value = 600;
    this.stretchFilter.Q.value = 6;
    this.stretchGain = ctx.createGain();
    this.stretchGain.gain.value = 0;
    this.stretchOsc.connect(this.stretchFilter).connect(this.stretchGain).connect(this.sfxBus!);
    this.stretchOsc.start();
  }

  /** Rate limit: at most `max` of one sound per 120 ms. */
  private allow(key: string, max: number): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    const list = (this.recent.get(key) ?? []).filter((t) => now - t < 0.12);
    if (list.length >= max) {
      this.recent.set(key, list);
      return false;
    }
    list.push(now);
    this.recent.set(key, list);
    return true;
  }

  private vary(v: number, amt: number) {
    return v * (1 + (Math.random() * 2 - 1) * amt);
  }

  private burst(freq: number, q: number, dur: number, gain: number, type: BiquadFilterType = 'bandpass', when = 0) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.sfxBus!);
    src.start(t, Math.random() * 1.2, dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', endFreq?: number, when = 0, bus?: GainNode) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus ?? this.sfxBus!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ───────── game sounds ─────────
  puckHit(strength: number) {
    if (!this.ctx || !this.sfxOn || !this.allow('puck', 4)) return;
    const v = Math.min(1, strength / 16);
    const g = 0.12 + v * 0.75;
    this.burst(this.vary(3200, 0.12), 3, this.vary(0.035, 0.2), g);
    this.tone(this.vary(1850, 0.07), 0.05, g * 0.5, 'triangle');
  }

  wallHit(strength: number, kind: 'wall' | 'divider' | 'peg') {
    if (!this.ctx || !this.sfxOn || !this.allow('wall', 3)) return;
    const v = Math.min(1, strength / 16);
    const g = 0.12 + v * 0.7;
    if (kind === 'peg') {
      this.tone(this.vary(2400, 0.05), 0.12, g * 0.35, 'sine');
      this.burst(4000, 4, 0.03, g * 0.4);
      return;
    }
    const base = kind === 'divider' ? 900 : 650;
    this.burst(this.vary(base, 0.12), 2.2, this.vary(0.07, 0.2), g);
    this.tone(this.vary(kind === 'divider' ? 240 : 180, 0.08), 0.09, g * 0.55, 'sine', 120);
  }

  bandTwang(strength: number) {
    if (!this.ctx || !this.sfxOn || !this.allow('twang', 1)) return;
    const g = Math.min(0.5, 0.1 + strength / 40);
    this.tone(this.vary(150, 0.08), 0.22, g, 'triangle', 90);
  }

  /** Continuous: total sliding speed of all pucks (units/s). */
  setSlide(speedSum: number) {
    if (!this.ctx || !this.slideGain || !this.slideFilter) return;
    const v = Math.min(1, speedSum / 40);
    const t = this.ctx.currentTime;
    this.slideGain.gain.setTargetAtTime(this.sfxOn ? v * 0.22 : 0, t, 0.06);
    this.slideFilter.frequency.setTargetAtTime(300 + v * 500, t, 0.1);
  }

  /** Continuous: band stretch 0..1 (0 = silent). */
  setStretch(amount: number) {
    if (!this.ctx || !this.stretchGain || !this.stretchOsc || !this.stretchFilter) return;
    const t = this.ctx.currentTime;
    const a = Math.max(0, Math.min(1, amount));
    this.stretchGain.gain.setTargetAtTime(this.sfxOn && a > 0.01 ? 0.04 + a * 0.07 : 0, t, 0.04);
    this.stretchOsc.frequency.setTargetAtTime(55 + a * 70, t, 0.05);
    this.stretchFilter.frequency.setTargetAtTime(400 + a * 900, t, 0.05);
  }

  release(power: number) {
    if (!this.ctx || !this.sfxOn) return;
    const g = 0.25 + power * 0.5;
    this.tone(this.vary(420, 0.06), 0.16, g, 'triangle', 80);
    this.burst(1800, 1.2, 0.06, g * 0.6);
  }

  grab() {
    if (!this.ctx || !this.sfxOn || !this.allow('grab', 2)) return;
    this.burst(2600, 2, 0.025, 0.18);
  }

  transfer() {
    if (!this.ctx || !this.sfxOn || !this.allow('transfer', 2)) return;
    this.tone(880, 0.22, 0.16, 'sine', undefined, 0);
    this.tone(1320, 0.3, 0.12, 'sine', undefined, 0.07);
  }

  click() {
    if (!this.ctx || !this.sfxOn || !this.allow('click', 2)) return;
    this.burst(this.vary(2200, 0.05), 3, 0.03, 0.3);
    this.tone(this.vary(1250, 0.03), 0.045, 0.14, 'triangle');
  }

  countdown(final: boolean) {
    if (!this.ctx || !this.sfxOn) return;
    this.tone(final ? 1046 : 660, final ? 0.35 : 0.14, 0.2, 'sine');
  }

  victory() {
    if (!this.ctx || !this.sfxOn) return;
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, i) => {
      this.marimba(n, i * 0.12, 0.35, this.sfxBus!);
    });
    [523.25, 659.25, 783.99].forEach((n) => this.marimba(n, 0.75, 0.25, this.sfxBus!, 1.6));
  }

  draw() {
    if (!this.ctx || !this.sfxOn) return;
    [392, 440, 392].forEach((n, i) => this.marimba(n, i * 0.16, 0.25, this.sfxBus!));
  }

  private marimba(freq: number, when: number, gain: number, bus: GainNode, len = 0.9) {
    this.tone(freq, len, gain, 'sine', undefined, when, bus);
    this.tone(freq * 4, len * 0.25, gain * 0.25, 'sine', undefined, when, bus);
  }

  // ───────── music: a slow, warm kalimba loop in D major pentatonic ─────────
  startMusic() {
    if (!this.ctx || this.musicTimer !== null) return;
    this.nextNoteTime = this.ctx.currentTime + 0.1;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 120);
  }

  stopMusic() {
    if (this.musicTimer !== null) window.clearInterval(this.musicTimer);
    this.musicTimer = null;
  }

  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx || !this.musicBus) return;
    const beat = 60 / 76 / 2; // eighth notes at 76 bpm
    const scale = [293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99];
    const chords = [
      [146.83, 220, 293.66],
      [123.47, 185, 246.94],
      [98, 146.83, 196],
      [110, 164.81, 220],
    ];
    const melody = [0, 2, 4, 3, 5, 4, 2, 1, 2, 4, 6, 5, 4, 2, 3, -1];
    while (this.nextNoteTime < ctx.currentTime + 0.4) {
      const step = this.musicStep;
      const when = this.nextNoteTime - ctx.currentTime;
      const bar = Math.floor(step / 16) % chords.length;
      if (step % 16 === 0) {
        for (const n of chords[bar]) this.pad(n, when, beat * 16);
      }
      const m = melody[(step + bar * 3) % melody.length];
      if (m >= 0 && (step % 2 === 0 || Math.random() < 0.25)) {
        const n = scale[(m + bar) % scale.length];
        this.marimba(n, when, 0.06 + Math.random() * 0.03, this.musicBus, 1.1);
      }
      this.nextNoteTime += beat;
      this.musicStep++;
    }
  }

  private pad(freq: number, when: number, dur: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.035, t + 1.2);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.musicBus!);
    o.start(t);
    o.stop(t + dur + 0.1);
  }
}
