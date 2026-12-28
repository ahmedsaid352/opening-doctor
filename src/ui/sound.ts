// Move sounds, made in code with the Web Audio API (no sound files, nothing to license).
// A burst of moves played in one go (jumping to a position) makes one sound: the last move's.

export type SoundKind = 'move' | 'capture' | 'check' | 'mate' | 'brilliant';

let enabled = true;
let ctx: AudioContext | null = null;
let pending: SoundKind | null = null;

export const setSoundOn = (on: boolean) => { enabled = on; };
export const soundOn = () => enabled;

function audio(): AudioContext | null {
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    try { ctx = new C(); } catch { return null; }
  }
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  return ctx;
}

/** A short wooden knock: a noise burst through a band-pass filter. */
function knock(a: AudioContext, at: number, freq: number, gain: number, len = 0.07) {
  const n = Math.floor(a.sampleRate * len);
  const buf = a.createBuffer(1, n, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 1.4;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(a.destination);
  src.start(at);
}

/** A soft bell note. */
function tone(a: AudioContext, at: number, freq: number, gain: number, len: number) {
  const o = a.createOscillator();
  o.type = 'sine'; o.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g).connect(a.destination);
  o.start(at); o.stop(at + len + 0.02);
}

function playNow(kind: SoundKind) {
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.005;
  switch (kind) {
    case 'move': knock(a, t, 1500, 0.9); break;
    case 'capture': knock(a, t, 1100, 1.0, 0.09); knock(a, t + 0.05, 1700, 0.6); break;
    case 'check': knock(a, t, 1500, 0.8); tone(a, t + 0.02, 880, 0.12, 0.25); break;
    case 'mate': knock(a, t, 1200, 0.9); tone(a, t + 0.03, 523, 0.14, 0.5); tone(a, t + 0.18, 392, 0.14, 0.7); break;
    case 'brilliant': [784, 988, 1319].forEach((f, i) => tone(a, t + i * 0.09, f, 0.13, 0.45)); break;
  }
}

/** Queues a sound; only the last one asked for in the same moment is played. */
export function sound(kind: SoundKind) {
  if (!enabled) return;
  const first = pending === null;
  // brilliant wins over the plain move sound of the same move
  if (pending !== 'brilliant') pending = kind;
  if (first) setTimeout(() => { const k = pending; pending = null; if (k) playNow(k); }, 0);
}

/** The sound of a move given as SAN (for screens that jump to a position instead of playing the move). */
export function sanSound(san: string | undefined, cls?: string) {
  if (!san) return;
  sound(cls === 'brilliant' ? 'brilliant' : san.includes('#') ? 'mate' : san.includes('+') ? 'check' : san.includes('x') ? 'capture' : 'move');
}
