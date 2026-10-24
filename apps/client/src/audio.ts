/** Tiny procedural sound-effect engine (WebAudio, no asset files). */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = localStorage.getItem('forge-muted') === '1';

  /** Browsers only allow audio after a user gesture; call from input handlers. */
  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext ?? (window as any).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    localStorage.setItem('forge-muted', this.muted ? '1' : '0');
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slideTo?: number): void {
    const c = this.ctx;
    if (!c || !this.master || vol <= 0.01) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(dur: number, vol: number, filterFreq: number, delay = 0, filterTo?: number, q = 1): void {
    const c = this.ctx;
    if (!c || !this.master || !this.noiseBuf || vol <= 0.01) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = q;
    f.frequency.setValueAtTime(filterFreq, t);
    if (filterTo) f.frequency.exponentialRampToValueAtTime(filterTo, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  /** player jump */
  jump(): void {
    this.unlock();
    this.tone(140, 0.12, 'triangle', 0.22, 0, 260);
    this.noise(0.09, 0.14, 550, 0, 220, 0.9);
  }

  /** sword whoosh */
  swing(v = 1): void {
    this.noise(0.22, 0.35 * v, 600, 0, 2600, 0.8);
  }
  /** blade lands on an enemy */
  hit(v = 1): void {
    this.noise(0.08, 0.5 * v, 1800, 0, 500, 1.2);
    this.tone(180, 0.12, 'square', 0.25 * v, 0, 70);
  }
  /** weapon breaks */
  shatter(v = 1): void {
    this.noise(0.5, 0.55 * v, 5000, 0, 1500, 0.6);
    for (let i = 0; i < 5; i++) this.tone(1800 + Math.random() * 2500, 0.18, 'triangle', 0.14 * v, i * 0.04);
  }
  /** enemies chew on the cart (wood) */
  cartHit(v = 1): void {
    this.tone(110, 0.18, 'sawtooth', 0.3 * v, 0, 55);
    this.noise(0.12, 0.35 * v, 400, 0, 200, 1);
  }
  /** a player gets hurt */
  hurt(v = 1): void {
    this.tone(320, 0.2, 'square', 0.22 * v, 0, 140);
  }
  /** hammer on the anvil; `quality` (0..1) raises the pitch and ring */
  anvil(quality: number): void {
    const f = 700 + quality * 500;
    this.noise(0.04, 0.5, 3000, 0, 1500, 1);
    this.tone(f, 0.45, 'triangle', 0.4);
    this.tone(f * 2.76, 0.3, 'sine', 0.18 * (0.4 + quality));
    if (quality < 0.25) this.tone(120, 0.15, 'square', 0.2, 0, 80); // dull miss
  }
  /** forged item finished */
  forged(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.28, i * 0.08));
  }
  /** scrap collected */
  pickup(v = 1): void {
    this.tone(880, 0.09, 'square', 0.16 * v);
    this.tone(1320, 0.14, 'square', 0.16 * v, 0.07);
  }
  /** blade taken from the rack */
  grab(): void {
    this.noise(0.1, 0.4, 4000, 0, 2500, 3);
    this.tone(1500, 0.2, 'sine', 0.2, 0.03);
  }
  /** soft UI blip */
  click(): void {
    this.tone(660, 0.07, 'sine', 0.2);
  }
  error(): void {
    this.tone(200, 0.18, 'square', 0.2, 0, 140);
  }
  victory(): void {
    [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.3, i * 0.13));
  }
  defeat(): void {
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.45, 'sawtooth', 0.2, i * 0.22));
  }
}
