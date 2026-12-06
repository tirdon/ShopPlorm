// Procedural sound effects with WebAudio: no audio files to load.
import { on } from './bus.ts';

declare global {
  interface Window { webkitAudioContext?: typeof AudioContext }
}

let ctx: AudioContext | null = null, master: GainNode | null = null, muted = false;

export function initAudio(): void {
  // must be called from a user gesture
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.5;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}
export function setMuted(m: boolean): void {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.5;
}
export const isMuted = (): boolean => muted;

interface ToneOpts { type?: OscillatorType; vol?: number; at?: number; slide?: number; attack?: number }
function tone(freq: number, dur: number, { type = 'sine', vol = 0.3, at = 0, slide = 0, attack = 0.005 }: ToneOpts = {}): void {
  if (!ctx || !master || muted) return;
  const t0 = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
interface NoiseOpts { vol?: number; at?: number; hp?: number }
function noise(dur: number, { vol = 0.2, at = 0, hp = 2000 }: NoiseOpts = {}): void {
  if (!ctx || !master || muted) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = hp;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master);
  src.start(ctx.currentTime + at);
}

const SFX = {
  beep: () => tone(1850, 0.07, { type: 'square', vol: 0.12 }),
  click: () => tone(900, 0.03, { type: 'triangle', vol: 0.12 }),
  error: () => { tone(220, 0.16, { type: 'sawtooth', vol: 0.14 }); tone(180, 0.2, { type: 'sawtooth', vol: 0.12, at: 0.12 }); },
  cash: () => { tone(1320, 0.08, { type: 'square', vol: 0.1 }); tone(1760, 0.22, { type: 'triangle', vol: 0.16, at: 0.07 }); noise(0.12, { vol: 0.08, at: 0.05, hp: 4000 }); },
  chime: () => { tone(880, 0.18, { vol: 0.16 }); tone(1320, 0.28, { vol: 0.14, at: 0.12 }); },
  alarm: () => { for (let i = 0; i < 3; i++) { tone(960, 0.12, { type: 'square', vol: 0.1, at: i * 0.22 }); tone(720, 0.1, { type: 'square', vol: 0.1, at: i * 0.22 + 0.11 }); } },
  success: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.14, at: i * 0.07 })); },
  thud: () => { tone(140, 0.14, { type: 'sine', vol: 0.3, slide: -60 }); noise(0.08, { vol: 0.06, hp: 600 }); },
  step: () => tone(400, 0.05, { type: 'triangle', vol: 0.08 }),
  door: () => { noise(0.35, { vol: 0.05, hp: 900 }); },
  coin: () => tone(2200, 0.05, { type: 'square', vol: 0.06 }),
  stamp: () => { noise(0.1, { vol: 0.3, hp: 300 }); tone(90, 0.18, { vol: 0.3, slide: -30 }); },
  ticker: () => { tone(2400, 0.03, { type: 'square', vol: 0.05 }); tone(3000, 0.03, { type: 'square', vol: 0.04, at: 0.05 }); },
  safe: () => { tone(70, 0.3, { vol: 0.35, slide: -20 }); noise(0.14, { vol: 0.2, hp: 200, at: 0.02 }); tone(1600, 0.04, { type: 'square', vol: 0.05, at: 0.28 }); },
};
export type SfxName = keyof typeof SFX;
export function play(name: SfxName): void { try { SFX[name]?.(); } catch { /* audio is optional */ } }
on('sfx', play);
