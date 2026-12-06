// Procedural sound (no audio files to download): foley, ambience and a lo-fi score that
// shifts with the hour. Everything is synthesised with Web Audio nodes on demand.
import * as THREE from 'three/webgpu';

type Loop = { gain: GainNode; nodes: AudioScheduledSourceNode[] };

const CHORDS: Record<string, number[][]> = {
  // MIDI notes; each bar plays one chord
  morning: [[60, 64, 67, 71], [53, 57, 60, 64], [57, 60, 64, 67], [55, 59, 62, 67]],
  afternoon: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]],
  golden: [[50, 54, 57, 62], [47, 50, 54, 59], [55, 59, 62, 66], [57, 61, 64, 67]],
  evening: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 60], [52, 55, 59, 64]],
};
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

export class Sfx {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private ambBus!: GainNode;
  private wet!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private noiseBuf!: AudioBuffer;
  private purr: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private last = new Map<string, number>();
  private loops = new Map<string, Loop>();
  private nextBar = 0;
  private bar = 0;
  listener = new THREE.Vector3();
  echo = false; // the cat is in the bathroom
  musicVolume = 0.7;
  sfxVolume = 1;

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    this.master = c.createGain(); this.master.gain.value = 0.55; this.master.connect(c.destination);
    this.sfxBus = c.createGain(); this.sfxBus.connect(this.master);
    this.ambBus = c.createGain(); this.ambBus.connect(this.master);
    this.musicFilter = c.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 2400;
    this.musicBus = c.createGain(); this.musicBus.gain.value = 0.7; this.musicBus.connect(this.musicFilter).connect(this.master);
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // bathroom reverb: a generated decaying impulse
    const conv = c.createConvolver();
    const ir = c.createBuffer(2, c.sampleRate * 1.6, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const a = ir.getChannelData(ch); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 3.2); }
    conv.buffer = ir;
    this.wet = c.createGain(); this.wet.gain.value = 0; this.sfxBus.connect(conv); conv.connect(this.wet).connect(this.master);
    // a soft delay so plucks shimmer
    this.nextBar = c.currentTime + 0.5;
    this.startAmbience();
  }

  setVolumes(music: number, sfx: number) {
    this.musicVolume = music; this.sfxVolume = sfx;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(music * 0.7, this.ctx.currentTime, 0.2);
    this.sfxBus.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.1);
    this.ambBus.gain.setTargetAtTime(sfx, this.ctx.currentTime, 0.1);
  }

  private throttle(key: string, ms: number) {
    const now = performance.now(); if ((this.last.get(key) ?? 0) + ms > now) return false; this.last.set(key, now); return true;
  }
  /** distance attenuation from the cat's ears */
  private att(pos?: THREE.Vector3) { if (!pos) return 1; const d = pos.distanceTo(this.listener); return 1 / (1 + Math.max(0, d - 0.8) * 0.55); }

  private noise(dur: number, freq: number, q: number, vol: number, type: BiquadFilterType = 'lowpass', when = 0, bus?: AudioNode) {
    const c = this.ctx!; const t = c.currentTime + when;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); g.gain.setValueAtTime(Math.max(0.0001, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(bus ?? this.sfxBus); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.02);
  }

  private tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine', when = 0, bus?: AudioNode, attack = 0.015) {
    const c = this.ctx!; const t = c.currentTime + when;
    const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus ?? this.sfxBus); o.start(t); o.stop(t + dur + 0.02);
  }

  // --- foley ------------------------------------------------------------------------------
  impact(kind: string, force: number, pos?: THREE.Vector3) {
    if (!this.ctx || !this.throttle(kind, 70)) return;
    const v = Math.min(1, force / 40) * this.att(pos);
    if (v < 0.04) return;
    if (kind === 'glass') { this.tone(2400 + Math.random() * 600, 1800, 0.25, 0.25 * v, 'triangle'); this.noise(0.05, 5000, 1, 0.15 * v, 'highpass'); }
    else if (kind === 'paper') this.noise(0.12, 1400, 0.7, 0.35 * v, 'bandpass');
    else if (kind === 'soft') this.noise(0.08, 500, 0.7, 0.4 * v);
    else { this.noise(0.1, 700, 1, 0.5 * v); this.tone(180, 90, 0.12, 0.2 * v); }
  }
  shatter(pos?: THREE.Vector3) {
    if (!this.ctx) return; const a = this.att(pos);
    for (let i = 0; i < 7; i++) this.tone(2000 + Math.random() * 2600, 1500, 0.2 + Math.random() * 0.2, 0.12 * a, 'triangle', i * 0.025);
    this.noise(0.3, 4000, 0.8, 0.3 * a, 'highpass');
  }
  swat(hit: boolean) { if (this.ctx) this.noise(0.06, hit ? 1800 : 3000, 1.2, hit ? 0.25 : 0.12, 'bandpass'); }
  jump(c: number) { if (this.ctx) this.noise(0.08, 900 + c * 600, 1, 0.12); }
  land(v: number) { if (this.ctx && this.throttle('land', 120)) this.noise(0.09, 260, 0.8, Math.min(0.5, v * 0.08)); }
  skid() { if (this.ctx) this.noise(0.35, 2600, 3, 0.18, 'bandpass'); }
  scramble() { if (!this.ctx) return; for (let i = 0; i < 4; i++) this.noise(0.05, 2200, 2, 0.12, 'bandpass', i * 0.06); }
  bell() { if (this.ctx && this.throttle('bell', 380)) this.tone(2800 + Math.random() * 300, 2600, 0.25, 0.05, 'triangle'); }

  meow(kind: 'meow' | 'chirp' | 'mrrp' = 'meow') {
    if (!this.ctx) return;
    this.wet.gain.setTargetAtTime(this.echo ? 0.55 : 0, this.ctx.currentTime, 0.02);
    if (kind === 'chirp') { this.tone(700, 1150, 0.12, 0.2, 'triangle'); this.tone(900, 1300, 0.1, 0.15, 'triangle', 0.14); return; }
    const c = this.ctx, t = c.currentTime, dur = kind === 'mrrp' ? 0.3 : 0.55;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(kind === 'mrrp' ? 380 : 520, t); o.frequency.linearRampToValueAtTime(kind === 'mrrp' ? 560 : 820, t + 0.18); o.frequency.exponentialRampToValueAtTime(430, t + dur);
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 4;
    f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1800, t + 0.2); f.frequency.linearRampToValueAtTime(700, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + dur);
  }
  chatter() { if (!this.ctx) return; for (let i = 0; i < 7; i++) this.tone(950 + (i % 2) * 120, 900, 0.035, 0.12, 'triangle', i * 0.05, undefined, 0.004); }

  setPurr(on: boolean) {
    if (!this.ctx) return;
    if (on && !this.purr) {
      const c = this.ctx;
      const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 160;
      const g = c.createGain(); g.gain.value = 0;
      const lfo = c.createOscillator(); lfo.frequency.value = 26; const lg = c.createGain(); lg.gain.value = 0.25;
      lfo.connect(lg).connect(g.gain); lfo.start();
      s.connect(f).connect(g).connect(this.sfxBus); s.start();
      g.gain.setTargetAtTime(0.3, c.currentTime, 0.5);
      this.purr = { src: s, gain: g };
    } else if (!on && this.purr) {
      const p = this.purr; this.purr = null;
      p.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      setTimeout(() => p.src.stop(), 800);
    }
  }

  knead() { if (this.ctx && this.throttle('knead', 230)) this.noise(0.1, 320, 0.6, 0.12); }
  crunch() { if (!this.ctx) return; for (let i = 0; i < 3; i++) this.noise(0.05, 2600, 1.5, 0.18, 'bandpass', i * 0.09); }
  lap() { if (!this.ctx) return; for (let i = 0; i < 4; i++) this.tone(1300, 800, 0.05, 0.08, 'sine', i * 0.16); }
  scratch() { if (!this.ctx) return; for (let i = 0; i < 6; i++) this.noise(0.08, 3600, 1, 0.14, 'bandpass', i * 0.1); }
  dig() { if (!this.ctx) return; for (let i = 0; i < 5; i++) this.noise(0.07, 1100, 0.8, 0.14, 'lowpass', i * 0.11); }
  typing() { if (!this.ctx || !this.throttle('type', 70)) return; this.noise(0.025, 3500 + Math.random() * 2000, 2, 0.12, 'bandpass'); }
  drip(pos?: THREE.Vector3) { if (this.ctx) this.tone(1600, 900, 0.07, 0.07 * this.att(pos), 'sine'); }
  shutter() { if (!this.ctx) return; this.noise(0.04, 5000, 1, 0.3, 'highpass'); this.noise(0.05, 2500, 1, 0.2, 'bandpass', 0.07); }
  sparkle() { if (!this.ctx) return; [0, 4, 7, 12].forEach((s, i) => this.tone(midi(84 + s), midi(84 + s), 0.3, 0.06, 'sine', i * 0.06)); }
  thunder() { if (!this.ctx) return; this.noise(3.2, 110, 0.5, 0.5, 'lowpass', 0.4); this.noise(1.2, 300, 0.5, 0.2, 'lowpass', 0.3); }
  /** toy piano key (MIDI note) */
  note(n: number, pos?: THREE.Vector3) { if (!this.ctx) return; const a = this.att(pos); this.tone(midi(n), midi(n), 0.55, 0.11 * a, 'triangle', 0, undefined, 0.004); this.tone(midi(n + 12), midi(n + 12), 0.25, 0.03 * a, 'sine', 0, undefined, 0.004); }
  buzz(pos?: THREE.Vector3) { if (this.ctx && this.throttle('buzz', 140)) this.tone(210 + Math.random() * 40, 230, 0.16, 0.035 * this.att(pos), 'sawtooth', 0, undefined, 0.03); }
  tapGlass(pos?: THREE.Vector3) { if (!this.ctx) return; const a = this.att(pos); this.tone(1700, 1500, 0.12, 0.12 * a, 'triangle', 0, undefined, 0.002); this.tone(1700, 1500, 0.1, 0.08 * a, 'triangle', 0.09, undefined, 0.002); }
  bubble(pos?: THREE.Vector3) { if (this.ctx && this.throttle('bubble', 300)) this.tone(500 + Math.random() * 300, 1200, 0.07, 0.03 * this.att(pos), 'sine'); }
  squeak(pos?: THREE.Vector3) { if (this.ctx && this.throttle('squeak', 260)) this.tone(2400, 3200, 0.09, 0.07 * this.att(pos), 'sine'); }
  whirr(pos?: THREE.Vector3) { if (this.ctx && this.throttle('whirr', 180)) this.noise(0.18, 3200, 4, 0.05 * this.att(pos), 'bandpass'); }
  pop() { if (this.ctx) this.tone(500, 900, 0.08, 0.15, 'sine'); }
  poof() { if (this.ctx) this.noise(0.5, 900, 0.5, 0.3, 'lowpass'); }
  paper() { if (this.ctx) this.noise(0.25, 2000, 0.8, 0.25, 'bandpass'); }
  coo(pos?: THREE.Vector3) {
    if (!this.ctx) return; const a = this.att(pos);
    this.tone(330, 270, 0.22, 0.12 * a, 'sine'); this.tone(300, 250, 0.3, 0.1 * a, 'sine', 0.28);
  }
  flap(pos?: THREE.Vector3) { if (!this.ctx) return; for (let i = 0; i < 6; i++) this.noise(0.05, 900, 0.7, 0.18 * this.att(pos), 'bandpass', i * 0.07); }
  tvChirp(pos?: THREE.Vector3) { if (this.ctx) this.tone(2400 + Math.random() * 1200, 3400, 0.08, 0.06 * this.att(pos), 'sine'); }

  // --- the human ----------------------------------------------------------------------------
  voice(syllables: number, mood: 'happy' | 'sigh' | 'neutral' = 'neutral', pos?: THREE.Vector3) {
    if (!this.ctx) return; const a = this.att(pos);
    const base = mood === 'happy' ? 190 : mood === 'sigh' ? 120 : 155;
    for (let i = 0; i < syllables; i++) {
      const f = base * (1 + (Math.random() - 0.5) * 0.25) * (mood === 'sigh' ? 1 - i * 0.03 : 1);
      this.tone(f, f * (mood === 'happy' ? 1.12 : 0.92), 0.09, 0.09 * a, 'triangle', i * 0.11);
      this.noise(0.06, 1100 + Math.random() * 600, 3, 0.03 * a, 'bandpass', i * 0.11);
    }
  }
  liftDing() { if (!this.ctx) return; this.tone(1318, 1318, 1.4, 0.12, 'sine', 0, undefined, 0.005); this.tone(1046, 1046, 1.6, 0.1, 'sine', 0.35, undefined, 0.005); }
  footsteps(n: number, pos?: THREE.Vector3) { if (!this.ctx) return; for (let i = 0; i < n; i++) this.noise(0.08, 220, 0.7, 0.25 * this.att(pos), 'lowpass', i * 0.45); }
  keys() { if (!this.ctx) return; for (let i = 0; i < 9; i++) this.tone(3000 + Math.random() * 2500, 2800, 0.06, 0.06, 'triangle', i * 0.06 + Math.random() * 0.03); }
  doorClick() { if (!this.ctx) return; this.noise(0.04, 3000, 1, 0.3, 'highpass'); this.tone(900, 700, 0.04, 0.12, 'square'); }
  creak(pos?: THREE.Vector3) { if (this.ctx) this.tone(110, 160, 0.6, 0.05 * this.att(pos), 'sawtooth'); }
  doorbell() { if (!this.ctx) return; this.tone(784, 784, 0.8, 0.14, 'sine', 0, undefined, 0.005); this.tone(622, 622, 1.1, 0.12, 'sine', 0.45, undefined, 0.005); }
  clink(pos?: THREE.Vector3) { if (!this.ctx) return; this.noise(0.4, 2400, 1, 0.18 * this.att(pos), 'bandpass'); this.tone(2600, 2300, 0.15, 0.06, 'triangle', 0.05); }

  // --- loops & ambience ------------------------------------------------------------------------
  private makeLoop(name: string, build: (out: GainNode) => AudioScheduledSourceNode[]) {
    const c = this.ctx!;
    const g = c.createGain(); g.gain.value = 0; g.connect(this.ambBus);
    const nodes = build(g);
    nodes.forEach((n) => n.start());
    this.loops.set(name, { gain: g, nodes });
  }
  setLoop(name: string, vol: number) {
    const l = this.loops.get(name); if (!l || !this.ctx) return;
    l.gain.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.25);
  }
  private startAmbience() {
    const c = this.ctx!;
    const noiseSrc = () => { const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true; s.loopStart = Math.random(); return s; };
    this.makeLoop('city', (g) => { const s = noiseSrc(); const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 240; s.connect(f).connect(g); return [s]; });
    this.makeLoop('rain', (g) => { const s = noiseSrc(); const h = c.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = 1200; const l = c.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = 6500; s.connect(h).connect(l).connect(g); return [s]; });
    this.makeLoop('fridge', (g) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 52; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140; o.connect(f).connect(g); return [o]; });
    this.makeLoop('vacuum', (g) => {
      const s = noiseSrc(); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 1.5; s.connect(f).connect(g);
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 185; const og = c.createGain(); og.gain.value = 0.3; o.connect(og).connect(g);
      return [s, o];
    });
    this.makeLoop('fountain', (g) => { const s = noiseSrc(); const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2200; f.Q.value = 0.8; s.connect(f).connect(g); return [s]; });
  }

  /** Per-frame: score scheduling and ambience levels. */
  update(hour: number, ctx: { outdoors: number; rain: number; fridge: number; vacuum: number; fountain: number; napping: boolean; paused: boolean }) {
    if (!this.ctx) return;
    const c = this.ctx;
    this.setLoop('city', (0.035 + ctx.outdoors * 0.09) * (ctx.paused ? 0.3 : 1));
    this.setLoop('rain', ctx.rain * (0.06 + ctx.outdoors * 0.12));
    this.setLoop('fridge', ctx.fridge * 0.05);
    this.setLoop('vacuum', ctx.vacuum * 0.25);
    this.setLoop('fountain', ctx.fountain * 0.04);
    this.musicFilter.frequency.setTargetAtTime(ctx.napping || ctx.paused ? 600 : 2400, c.currentTime, 0.5);
    // lo-fi score: schedule a bar ahead
    const barLen = 2.6;
    while (this.nextBar < c.currentTime + 0.3) {
      const set = hour < 12 ? 'morning' : hour < 16 ? 'afternoon' : hour < 18 ? 'golden' : 'evening';
      const chord = CHORDS[set][this.bar % 4];
      const when = this.nextBar - c.currentTime;
      for (const n of chord) this.pad(midi(n - 12), when, barLen * 1.1);
      const scale = [0, 2, 4, 7, 9];
      for (let beat = 0; beat < 8; beat++) {
        if (Math.random() < (set === 'golden' ? 0.45 : 0.3)) {
          const n = chord[0] + 12 + scale[Math.floor(Math.random() * scale.length)] + (Math.random() < 0.3 ? 12 : 0);
          this.tone(midi(n), midi(n) * 0.998, 0.7, 0.045, 'sine', when + beat * (barLen / 8), this.musicBus, 0.005);
        }
      }
      this.nextBar += barLen; this.bar++;
    }
  }
  private pad(freq: number, when: number, dur: number) {
    const c = this.ctx!; const t = c.currentTime + when;
    for (const det of [-6, 6]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = freq; o.detune.value = det;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.018, t + 0.6); g.gain.linearRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.musicBus); o.start(t); o.stop(t + dur + 0.05);
    }
  }
}
