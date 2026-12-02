// Áudio 100% procedural (Web Audio API), sem arquivos externos.

class AudioSys {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = localStorage.getItem('wnt-muted') === '1';

  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(this.ctx.destination);
    this.ambient();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    localStorage.setItem('wnt-muted', m ? '1' : '0');
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.1);
  }

  private ambient(): void {
    const ctx = this.ctx!;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    filter.Q.value = 6;
    const g = ctx.createGain();
    g.gain.value = 0.05;
    filter.connect(g).connect(this.master!);
    for (const f of [55, 55.35, 82.4]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      o.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.04;
    const lg = ctx.createGain();
    lg.gain.value = 140;
    lfo.connect(lg).connect(filter.frequency);
    lfo.start();

    const shimmer = ctx.createOscillator();
    shimmer.type = 'sine';
    shimmer.frequency.value = 1318.5;
    const sg = ctx.createGain();
    sg.gain.value = 0;
    const trem = ctx.createOscillator();
    trem.frequency.value = 0.09;
    const tg = ctx.createGain();
    tg.gain.value = 0.006;
    trem.connect(tg).connect(sg.gain);
    shimmer.connect(sg).connect(this.master!);
    shimmer.start();
    trem.start();
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, delay = 0, slideTo?: number): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  click(): void {
    this.tone(1200, 0.05, 'square', 0.03);
  }
  blip(): void {
    this.tone(880, 0.09, 'sine', 0.08);
    this.tone(1320, 0.09, 'sine', 0.05, 0.06);
  }
  scan(): void {
    this.tone(400, 0.6, 'sine', 0.07, 0, 1600);
    this.tone(600, 0.6, 'triangle', 0.04, 0.1, 2000);
  }
  success(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.08, i * 0.09));
  }
  alert(): void {
    this.tone(330, 0.18, 'square', 0.05);
    this.tone(247, 0.25, 'square', 0.05, 0.2);
  }
  message(): void {
    [988, 1319, 988, 1568].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.06, i * 0.1));
  }

  jump(duration: number): void {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(200, t);
    bp.frequency.exponentialRampToValueAtTime(4000, t + duration * 0.7);
    bp.frequency.exponentialRampToValueAtTime(300, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.35, t + duration * 0.3);
    g.gain.linearRampToValueAtTime(0.2, t + duration * 0.8);
    g.gain.linearRampToValueAtTime(0, t + duration);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    this.tone(60, duration, 'sawtooth', 0.08, 0, 240);
    this.tone(1800, 0.8, 'sine', 0.06, duration - 0.6, 300);
  }
}

export const audio = new AudioSys();
