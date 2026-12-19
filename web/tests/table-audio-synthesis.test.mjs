import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Emitter } from '../js/core/emitter.js';

let fixture = 0;
async function setup({ sound = true, audio = true } = {}) {
  const prefs = { sound, haptics: true };
  const prefsChanged = new Emitter();
  const gestures = new Map();
  const vibrations = [];
  const contexts = [];
  const userActivation = { isActive: false, hasBeenActive: false };
  const connectable = () => ({
    connect(dest) { this.dest = dest; return dest; },
    disconnect() { this.dest = null; },
  });

  class AudioContext {
    state = 'suspended';
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    sources = [];
    oscillators = [];
    resumes = 0;
    constructor() { contexts.push(this); }
    async resume() {
      this.resumes++;
      if (!userActivation.isActive) throw new Error('Not activated');
      this.state = 'running';
    }
    createGain() {
      return { ...connectable(), gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } };
    }
    createOscillator() {
      const osc = { ...connectable(), frequency: {}, start() {}, stop() {} };
      this.oscillators.push(osc);
      return osc;
    }
    createBuffer(channels, length) {
      assert.equal(channels, 1);
      const samples = new Float32Array(length);
      return { getChannelData: () => samples };
    }
    createBufferSource() {
      const source = { ...connectable(), start(time) { this.time = time; } };
      this.sources.push(source);
      return source;
    }
  }

  globalThis.window = {
    AudioContext: audio ? AudioContext : undefined,
    addEventListener(type, fn) { gestures.set(type, fn); },
  };
  Object.defineProperty(navigator, 'userActivation', { configurable: true, value: userActivation });
  navigator.vibrate = (pattern) => vibrations.push(pattern);
  globalThis.tableAudioPrefs = { prefs, prefsChanged };
  const id = ++fixture;
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '../core/prefs.js' && context.parentURL?.includes('/ui/feedback.js?')) {
        const source = `// ${id}\nexport const { prefs, prefsChanged } = globalThis.tableAudioPrefs;`;
        return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  try {
    const feedback = await import(`../js/ui/feedback.js?fixture=${id}`);
    return {
      ...feedback, contexts, vibrations, userActivation,
      gesture(type, isTrusted = true) { gestures.get(type)({ isTrusted }); },
      setSound(value) { prefs.sound = value; prefsChanged.emit('sound'); },
    };
  } finally {
    hook.deregister();
    delete globalThis.tableAudioPrefs;
  }
}

test('table sounds are short, quiet synthesized samples, made only after gesture unlock', async () => {
  const { tableSound, contexts, gesture, userActivation } = await setup();
  tableSound('deal');
  gesture('pointerdown', false);
  assert.equal(contexts.length, 0);

  userActivation.isActive = true;
  gesture('pointerup');
  const [ctx] = contexts;
  const cues = ['deal', 'board', 'fold', 'check', 'call', 'bet', 'raise', 'all_in',
    'blind', 'collect', 'reveal', 'award', 'join', 'leave'];
  for (const cue of cues) {
    tableSound(cue);
    ctx.currentTime += 0.3;
  }
  tableSound('unknown');
  tableSound('constructor');
  assert.equal(ctx.sources.length, cues.length);
  for (const { buffer } of ctx.sources) {
    const samples = buffer.getChannelData(0);
    assert.ok(samples.length < ctx.sampleRate / 4, 'sound lasts less than 250 ms');
    assert.ok(samples.some((value) => Math.abs(value) > 0.01), 'has an audible signal');
    assert.ok(samples.every((value) => Math.abs(value) < 0.3), 'uses quiet, finite samples');
    assert.equal(samples[0], 0, 'starts without a discontinuity');
    assert.ok(Math.abs(samples.at(-1)) < 0.001, 'tail decays to near zero');
  }
  assert.equal(new Set(ctx.sources.map(({ buffer }) => buffer)).size, cues.length);
  tableSound('deal');
  assert.equal(ctx.sources.at(-1).buffer, ctx.sources[0].buffer, 'reuses the synthesized sample');
});

test('rapid events keep distinct blind posts and stagger with a bounded lead', async () => {
  const { tableSound, contexts, gesture, userActivation } = await setup();
  userActivation.isActive = true;
  gesture('keydown');
  const [ctx] = contexts;
  for (const cue of ['blind', 'blind', 'deal', 'call', 'raise', 'all_in']) tableSound(cue);
  assert.deepEqual(ctx.sources.map(({ time }) => Math.round(time * 1000)), [0, 32, 64, 96, 128, 160]);
  for (let i = 0; i < 30; i++) tableSound('check');
  assert.ok(ctx.sources.length > 6 && ctx.sources.length < 36);
  assert.ok(ctx.sources.at(-1).time <= 0.5);
  ctx.currentTime = 0.6;
  tableSound('blind');
  assert.equal(ctx.sources.at(-1).time, 0.6);
});

test('the enable gesture unlocks from mute; mute cuts audio but preserves haptics', async () => {
  const fx = await setup({ sound: false });
  fx.userActivation.isActive = fx.userActivation.hasBeenActive = true;
  fx.gesture('pointerdown');
  assert.equal(fx.contexts.length, 0, 'no AudioContext while muted');
  fx.setSound(true);
  const [ctx] = fx.contexts;
  assert.equal(ctx.resumes, 1, 'resumes during the preference handler itself');
  fx.userActivation.isActive = false;

  fx.tableSound('board');
  fx.yourTurn();
  fx.gameStarts();
  fx.hurry();
  assert.deepEqual(ctx.oscillators.map(({ frequency }) => frequency.value), [880, 1320, 660, 880, 1175, 660]);
  const { dest: oldOutput } = ctx.sources[0];
  fx.setSound(false);
  assert.equal(oldOutput.dest, null);
  fx.tableSound('award');
  fx.yourTurn();
  fx.gameStarts();
  fx.hurry();
  assert.equal(ctx.sources.length, 1);
  assert.equal(ctx.oscillators.length, 6);
  const alerts = [[40, 60, 40], [60, 80, 60, 80, 120], 25];
  assert.deepEqual(fx.vibrations, [...alerts, ...alerts]);

  fx.setSound(true);
  fx.tableSound('board');
  assert.notEqual(ctx.sources.at(-1).dest, oldOutput, 'old scheduled sounds stay disconnected');
});

test('unavailable audio is harmless and a suspended context skips stale playback', async () => {
  const unsupported = await setup({ audio: false });
  unsupported.gesture('pointerdown');
  unsupported.tableSound('call');
  unsupported.yourTurn();
  assert.equal(unsupported.contexts.length, 0);
  assert.deepEqual(unsupported.vibrations, [], 'no vibration before activation');

  const fx = await setup();
  fx.gesture('pointerdown'); // resume rejects without activation
  const [ctx] = fx.contexts;
  fx.tableSound('check');
  fx.hurry();
  assert.equal(ctx.sources.length, 0);
  assert.equal(ctx.oscillators.length, 0);
  fx.userActivation.isActive = true;
  fx.gesture('pointerup');
  fx.tableSound('call');
  assert.equal(ctx.sources.length, 1, 'a later gesture can recover without replaying old sounds');
});
