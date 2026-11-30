import type { SurfaceType } from './stages';

export interface AudioFrameState {
  rpm: number;
  throttle: number;
  speedKmh: number;
  gear: number;
  boost: number;
  slip: number;
  surface: SurfaceType;
  airborne: boolean;
  throttleDrop: boolean;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  public muted = false;
  private initialized = false;
  private lastBackfire = 0;
  private lastGravelTick = 0;
  private lastBoost = 0;

  private master: GainNode | null = null;
  private engOsc1: OscillatorNode | null = null;
  private engOsc2: OscillatorNode | null = null;
  private engFilter: BiquadFilterNode | null = null;
  private engGain: GainNode | null = null;
  private gbOsc: OscillatorNode | null = null;
  private gbFilter: BiquadFilterNode | null = null;
  private gbGain: GainNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;

    const ctx = new AC();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.45;
    this.master = master;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    master.connect(comp);
    comp.connect(ctx.destination);

    // Engine oscillator pair + waveshaper
    const engOsc1 = ctx.createOscillator();
    const engOsc2 = ctx.createOscillator();
    engOsc1.type = 'sawtooth';
    engOsc2.type = 'triangle';

    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 340;

    const engGain = ctx.createGain();
    engGain.gain.value = 0;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = ((3 + 12) * x * 20 * (Math.PI / 180)) / (Math.PI + 12 * Math.abs(x));
    }
    shaper.curve = curve;

    engOsc1.connect(shaper);
    engOsc2.connect(shaper);
    shaper.connect(engFilter);
    engFilter.connect(engGain);
    engGain.connect(master);
    engOsc1.start();
    engOsc2.start();

    this.engOsc1 = engOsc1;
    this.engOsc2 = engOsc2;
    this.engFilter = engFilter;
    this.engGain = engGain;

    // Straight-cut sequential gearbox whine
    const gbOsc = ctx.createOscillator();
    gbOsc.type = 'triangle';
    const gbFilter = ctx.createBiquadFilter();
    gbFilter.type = 'bandpass';
    gbFilter.Q.value = 5.5;
    const gbGain = ctx.createGain();
    gbGain.gain.value = 0;
    gbOsc.connect(gbFilter);
    gbFilter.connect(gbGain);
    gbGain.connect(master);
    gbOsc.start();

    this.gbOsc = gbOsc;
    this.gbFilter = gbFilter;
    this.gbGain = gbGain;

    // Shared noise buffer
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuf = noiseBuf;

    // Turbo spool
    const turboOsc = ctx.createOscillator();
    turboOsc.type = 'sine';
    const turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turboOsc.connect(turboGain);
    turboGain.connect(master);
    turboOsc.start();

    this.turboOsc = turboOsc;
    this.turboGain = turboGain;

    // Surface gravel/tire loop
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseBuf;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'bandpass';
    surfFilter.frequency.value = 900;
    surfFilter.Q.value = 1.2;
    const surfGain = ctx.createGain();
    surfGain.gain.value = 0;
    surfSrc.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(master);
    surfSrc.start();

    this.surfFilter = surfFilter;
    this.surfGain = surfGain;
    this.initialized = true;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(m ? 0 : 0.45, this.ctx.currentTime, 0.04);
    }
  }

  public silenceLoops(): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.engGain?.gain.setTargetAtTime(0, now, 0.03);
    this.gbGain?.gain.setTargetAtTime(0, now, 0.03);
    this.turboGain?.gain.setTargetAtTime(0, now, 0.03);
    this.surfGain?.gain.setTargetAtTime(0, now, 0.03);
  }

  public update(state: AudioFrameState): void {
    if (!this.initialized || this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const { rpm, throttle, speedKmh, gear, boost, slip, surface, airborne, throttleDrop } = state;

    const baseFreq = 26 + (rpm / 7800) * 145;
    this.engOsc1?.frequency.setTargetAtTime(baseFreq, now, 0.02);
    this.engOsc2?.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.02);
    this.engFilter?.frequency.setTargetAtTime(220 + throttle * 1150 + (rpm / 7800) * 900, now, 0.03);
    this.engGain?.gain.setTargetAtTime(0.12 + throttle * 0.16, now, 0.03);

    const gearFactor = gear === 0 ? 0.2 : Math.abs(gear);
    const transFreq = 180 + speedKmh * (4.2 + gearFactor * 0.8);
    this.gbOsc?.frequency.setTargetAtTime(transFreq, now, 0.02);
    this.gbFilter?.frequency.setTargetAtTime(transFreq * 1.15, now, 0.02);
    const gbVol = gear === 0 ? 0 : Math.min(0.11, (speedKmh / 140) * 0.09 * (0.4 + throttle * 0.6));
    this.gbGain?.gain.setTargetAtTime(gbVol, now, 0.04);

    this.turboOsc?.frequency.setTargetAtTime(1600 + boost * 3600, now, 0.04);
    this.turboGain?.gain.setTargetAtTime(Math.max(0, boost - 0.15) * 0.035, now, 0.04);

    if (throttleDrop && this.lastBoost > 0.35) {
      this.triggerFlutter(this.lastBoost);
    }
    this.lastBoost = boost;

    if (throttle < 0.15 && rpm > 4200 && now - this.lastBackfire > 0.14 + Math.random() * 0.25) {
      this.triggerBackfire();
      this.lastBackfire = now;
    }

    if (airborne) {
      this.surfGain?.gain.setTargetAtTime(0, now, 0.03);
    } else {
      const slipAmt = Math.min(1, slip);
      if (surface === 'tarmac') {
        this.surfFilter?.frequency.setTargetAtTime(1750, now, 0.05);
        this.surfFilter?.Q.setTargetAtTime(4.5, now, 0.05);
        this.surfGain?.gain.setTargetAtTime(slipAmt > 0.22 ? (slipAmt - 0.2) * 0.16 : 0.01, now, 0.03);
      } else {
        this.surfFilter?.frequency.setTargetAtTime(surface === 'mud' ? 460 : 880, now, 0.05);
        this.surfFilter?.Q.setTargetAtTime(1.1, now, 0.05);
        this.surfGain?.gain.setTargetAtTime(Math.min(0.22, (speedKmh / 110) * 0.1 + slipAmt * 0.14), now, 0.04);

        if (speedKmh > 18 && now - this.lastGravelTick > 0.045 + Math.random() * 0.07) {
          this.triggerGravelHit(Math.min(1, speedKmh / 120 + slipAmt * 0.5));
          this.lastGravelTick = now;
        }
      }
    }
  }

  public triggerFlutter(level: number): void {
    if (!this.initialized || this.muted || !this.ctx || !this.noiseBuf || !this.master) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 4; i++) {
      const t = now + i * 0.065;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 2200 - i * 240;
      f.Q.value = 6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.08 * level * (1 - i * 0.18), t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      src.connect(f);
      f.connect(g);
      g.connect(this.master);
      src.start(t);
      src.stop(t + 0.06);
    }
  }

  public triggerBackfire(): void {
    if (!this.initialized || this.muted || !this.ctx || !this.noiseBuf || !this.master) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 950;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.1);
  }

  public triggerGravelHit(intensity: number): void {
    if (!this.initialized || this.muted || !this.ctx || !this.noiseBuf || !this.master) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1400 + Math.random() * 2400;
    f.Q.value = 3;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.05 * intensity, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.035);
  }

  public triggerImpact(strength: number): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.min(0.45, 0.15 + strength * 0.35), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.24);
  }

  public triggerBeep(freq = 880, dur = 0.09): void {
    if (!this.initialized || this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.01);
  }

  public triggerWiper(): void {
    if (!this.initialized || this.muted || !this.ctx || !this.noiseBuf || !this.master) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(520, now);
    f.frequency.linearRampToValueAtTime(980, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.055, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.24);
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
