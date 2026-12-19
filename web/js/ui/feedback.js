// Table sounds and alerts are synthesized locally. Sound and vibration
// are independent preferences; neither needs an audio file.

import { prefs, prefsChanged } from '../core/prefs.js';

let context = null;
let output = null;
const buffers = new Map();
let nextCue = 0;

function unlock() {
  if (!prefs.sound) return;
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return;
  try {
    if (!context || context.state === 'closed') {
      context = new Audio();
      output = null;
      buffers.clear();
      nextCue = 0;
    }
    if (context.state !== 'running') context.resume().catch(() => {});
  } catch {
    // Audio may be unavailable even when the API is present.
  }
}

function unlockOnGesture(event) {
  if (event.isTrusted) unlock();
}

// Mouse and key presses can activate immediately; touch activates on release.
for (const event of ['pointerdown', 'pointerup', 'keydown']) {
  window.addEventListener(event, unlockOnGesture, { capture: true });
}
// Also check after native click/change handlers, for browsers without userActivation.
for (const event of ['click', 'change']) window.addEventListener(event, unlockOnGesture);

prefsChanged.on((key) => {
  if (key !== 'sound') return;
  if (!prefs.sound) {
    // Cut off active tails and anything already scheduled, even if quickly unmuted.
    output?.disconnect();
    output = null;
    nextCue = 0;
  } else if (navigator.userActivation?.isActive) {
    // setPref runs in the toggle handler, after the capture listener saw mute.
    unlock();
  }
});

function destination() {
  // Never schedule into a frozen timeline: old sounds would play after resume.
  if (!prefs.sound || context?.state !== 'running') return null;
  if (!output) {
    output = context.createGain();
    output.connect(context.destination);
  }
  return output;
}

// A layer is [material, offset, length, level, resonance in Hz]. Short,
// filtered noise makes paper and felt; inharmonic ringing gives chips an edge.
const SURFACES = {
  paper: { cutoff: 4200, noise: 0.94, attack: 0.008, decay: 3.4, overtone: 1.6 },
  felt: { cutoff: 700, noise: 0.35, attack: 0.002, decay: 5.5, overtone: 1.9 },
  chip: { cutoff: 3500, noise: 0.25, attack: 0.001, decay: 6.5, overtone: 2.41 },
};
const CUES = {
  deal: [['paper', 0, 0.056, 0.15, 460], ['paper', 0.047, 0.065, 0.16, 590]],
  board: [['paper', 0, 0.063, 0.17, 500], ['felt', 0.046, 0.055, 0.14, 195]],
  fold: [['paper', 0, 0.1, 0.13, 370], ['felt', 0.059, 0.048, 0.085, 145]],
  check: [['felt', 0, 0.055, 0.13, 160]],
  call: [['chip', 0, 0.065, 0.13, 970]],
  bet: [['chip', 0, 0.067, 0.15, 840], ['chip', 0.037, 0.055, 0.10, 1220]],
  raise: [['chip', 0, 0.06, 0.13, 760], ['chip', 0.031, 0.061, 0.12, 1020], ['chip', 0.067, 0.072, 0.14, 1320]],
  all_in: [['felt', 0, 0.09, 0.17, 122], ['chip', 0.018, 0.075, 0.17, 720], ['chip', 0.047, 0.067, 0.13, 960], ['chip', 0.081, 0.057, 0.12, 1130], ['chip', 0.12, 0.09, 0.13, 890]],
  blind: [['chip', 0, 0.055, 0.09, 800]],
  collect: [['paper', 0, 0.16, 0.10, 300], ['chip', 0.026, 0.055, 0.09, 1080], ['chip', 0.061, 0.06, 0.075, 890], ['chip', 0.101, 0.057, 0.075, 710]],
  reveal: [['paper', 0, 0.051, 0.15, 720], ['felt', 0.03, 0.055, 0.11, 245], ['paper', 0.077, 0.055, 0.14, 610]],
  award: [['chip', 0, 0.07, 0.13, 830], ['chip', 0.04, 0.075, 0.14, 1110], ['chip', 0.093, 0.12, 0.17, 1480]],
  join: [['felt', 0, 0.05, 0.085, 230], ['felt', 0.043, 0.067, 0.09, 340]],
  leave: [['felt', 0, 0.05, 0.09, 310], ['felt', 0.038, 0.067, 0.075, 195]],
};

function makeBuffer(layers) {
  const rate = context.sampleRate;
  const length = Math.ceil(Math.max(...layers.map(([, offset, duration]) => offset + duration)) * rate);
  const buffer = context.createBuffer(1, length, rate);
  const samples = buffer.getChannelData(0);
  for (const [material, offset, duration, level, pitch] of layers) {
    const { cutoff, noise, attack, decay, overtone } = SURFACES[material];
    const smoothing = 1 - Math.exp(-2 * Math.PI * cutoff / rate);
    const start = Math.floor(offset * rate);
    let grain = 0;
    for (let i = 0; i < duration * rate && start + i < length; i++) {
      const t = i / rate;
      const tail = t / duration;
      grain += (2 * Math.random() - 1 - grain) * smoothing;
      const phase = 2 * Math.PI * pitch * t;
      const ring = 0.7 * Math.sin(phase) + 0.3 * Math.sin(phase * overtone) * (1 - tail);
      const envelope = Math.min(1, t / attack, (duration - t) / 0.005) * Math.exp(-decay * tail);
      samples[start + i] += level * envelope * (noise * grain + (1 - noise) * ring);
    }
  }
  return buffer;
}

export function tableSound(cue) {
  if (!Object.hasOwn(CUES, cue)) return;
  const dest = destination();
  if (!dest) return;
  const now = context.currentTime;
  const start = Math.max(now, nextCue);
  // Two checks or blind posts in one update are different events. Stagger
  // them, but don't build a long audio backlog in a catch-up burst.
  if (start - now > 0.5) return;
  if (!buffers.has(cue)) buffers.set(cue, makeBuffer(CUES[cue]));
  const source = context.createBufferSource();
  source.buffer = buffers.get(cue);
  source.connect(dest);
  source.start(start);
  nextCue = start + 0.032;
}

function tone(dest, freq, start, duration, gain) {
  const osc = context.createOscillator();
  const amp = context.createGain();
  const at = context.currentTime + start;
  osc.type = 'sine';
  osc.frequency.value = freq;
  amp.gain.setValueAtTime(0.0001, at);
  amp.gain.exponentialRampToValueAtTime(gain, at + 0.015);
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(amp).connect(dest);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

export function yourTurn() {
  const dest = destination();
  if (dest) {
    tone(dest, 880, 0, 0.18, 0.08);
    tone(dest, 1320, 0.11, 0.22, 0.06);
  }
  buzz([40, 60, 40]);
}

/** Vibrates when allowed: browsers refuse (and log) it before the visitor has touched the page. */
function buzz(pattern) {
  if (prefs.haptics && (navigator.userActivation?.hasBeenActive ?? true)) navigator.vibrate?.(pattern);
}

/** A game the player is in has started: a rising three-note call, distinct from the turn chime. */
export function gameStarts() {
  const dest = destination();
  if (dest) {
    tone(dest, 660, 0, 0.16, 0.07);
    tone(dest, 880, 0.12, 0.16, 0.07);
    tone(dest, 1175, 0.24, 0.3, 0.07);
  }
  buzz([60, 80, 60, 80, 120]);
}

export function hurry() {
  const dest = destination();
  if (dest) tone(dest, 660, 0, 0.12, 0.05);
  buzz(25);
}
