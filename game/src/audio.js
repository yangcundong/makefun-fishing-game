// Every sound in Lantern Tide is synthesized with WebAudio: no audio files,
// no network. A tiny helper builds oscillators and filtered noise, and the
// game calls the named cues. Everything is created lazily on the first
// user gesture, as browsers require, and M mutes the lot.

let ctx = null;
let master = null;
let muted = false;

function ensureContext() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  ctx = new AudioCtor();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  return ctx;
}

export function unlockAudio() {
  ensureContext();
}

export function toggleMute() {
  muted = !muted;
  if (master && ctx) {
    master.gain.setTargetAtTime(muted ? 0 : 0.5, ctx.currentTime, 0.02);
  }
  return muted;
}

export function isMuted() {
  return muted;
}

function tone(freq, duration, { type = 'sine', gain = 0.18, slideTo = null, delay = 0 } = {}) {
  if (!ensureContext() || muted) return;
  const start = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), start + duration);
  amp.gain.setValueAtTime(0, start);
  amp.gain.linearRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(master);
  osc.start(start);
  osc.stop(start + duration + 0.05);
}

function noise(duration, { gain = 0.15, from = 1200, to = 300, delay = 0, type = 'lowpass' } = {}) {
  if (!ensureContext() || muted) return;
  const start = ctx.currentTime + delay;
  const length = Math.max(1, Math.floor(ctx.sampleRate * duration));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, start);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, to), start + duration);
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  source.connect(filter).connect(amp).connect(master);
  source.start(start);
}

export const sfx = {
  castCharge() {
    tone(220, 0.25, { type: 'triangle', gain: 0.05, slideTo: 440 });
  },
  cast() {
    noise(0.35, { gain: 0.12, from: 2400, to: 500, type: 'bandpass' });
  },
  splash(big = false) {
    noise(big ? 0.5 : 0.3, { gain: big ? 0.22 : 0.13, from: 1800, to: 240 });
    tone(big ? 180 : 260, 0.22, { gain: 0.08, slideTo: 90 });
  },
  nibble() {
    tone(620, 0.09, { type: 'sine', gain: 0.07, slideTo: 420 });
  },
  bite() {
    tone(880, 0.14, { type: 'triangle', gain: 0.16 });
    tone(1318, 0.2, { type: 'triangle', gain: 0.14, delay: 0.09 });
  },
  hook() {
    noise(0.18, { gain: 0.16, from: 3000, to: 700, type: 'bandpass' });
    tone(340, 0.16, { type: 'triangle', gain: 0.12, slideTo: 620 });
  },
  reelClick() {
    tone(1500 + Math.random() * 500, 0.03, { type: 'square', gain: 0.025 });
  },
  surge() {
    tone(196, 0.3, { type: 'sawtooth', gain: 0.06, slideTo: 147 });
  },
  snap() {
    noise(0.12, { gain: 0.2, from: 4000, to: 900, type: 'highpass' });
    tone(1200, 0.25, { gain: 0.1, slideTo: 200 });
  },
  escape() {
    tone(520, 0.35, { type: 'triangle', gain: 0.1, slideTo: 260 });
    noise(0.3, { gain: 0.08, from: 1200, to: 300 });
  },
  catchJingle(rarity) {
    const base = [523, 587, 659, 784, 1046];
    const notes = base.slice(0, 3 + Math.min(2, rarity));
    notes.forEach((freq, i) => {
      tone(freq, 0.32, { type: 'triangle', gain: 0.14, delay: i * 0.09 });
    });
    if (rarity >= 3) {
      tone(1568, 0.5, { type: 'sine', gain: 0.1, delay: notes.length * 0.09 });
    }
  },
  coin() {
    tone(988, 0.09, { type: 'square', gain: 0.05 });
    tone(1319, 0.16, { type: 'square', gain: 0.05, delay: 0.07 });
  },
  buy() {
    tone(659, 0.12, { type: 'triangle', gain: 0.12 });
    tone(880, 0.12, { type: 'triangle', gain: 0.12, delay: 0.08 });
    tone(1175, 0.22, { type: 'triangle', gain: 0.12, delay: 0.16 });
  },
  denied() {
    tone(220, 0.16, { type: 'square', gain: 0.06 });
    tone(185, 0.2, { type: 'square', gain: 0.06, delay: 0.1 });
  },
  uiClick() {
    tone(740, 0.06, { type: 'triangle', gain: 0.07 });
  },
  dayEnd() {
    [392, 494, 587, 784].forEach((freq, i) => {
      tone(freq, 0.45, { type: 'triangle', gain: 0.11, delay: i * 0.16 });
    });
  },
  bird() {
    const base = 2400 + Math.random() * 900;
    tone(base, 0.12, { gain: 0.03, slideTo: base * 1.25 });
    tone(base * 1.1, 0.1, { gain: 0.025, delay: 0.16, slideTo: base * 0.9 });
  },
};
