import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Emitter } from '../js/core/emitter.js';

let fixture = 0;
async function setup({ sound = true, audio = true, decode = null } = {}) {
  const prefs = { sound, haptics: true };
  const prefsChanged = new Emitter();
  const gestures = new Map();
  const vibrations = [];
  const contexts = [];
  const userActivation = { isActive: false, hasBeenActive: false };
  const requests = [];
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
    createDynamicsCompressor() {
      return { ...connectable(), threshold: {}, knee: {}, ratio: {}, attack: {}, release: {} };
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
  const originalFetch = globalThis.fetch;
  if (decode) {
    globalThis.fetch = async (url) => {
      requests.push(url.pathname);
      return { ok: !url.pathname.endsWith('/fold.mp3'), arrayBuffer: async () => new ArrayBuffer(8) };
    };
    AudioContext.prototype.decodeAudioData = decode;
  }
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
      ...feedback, contexts, vibrations, userActivation, requests,
      gesture(type, isTrusted = true) { gestures.get(type)({ isTrusted }); },
      setSound(value) { prefs.sound = value; prefsChanged.emit('sound'); },
      restoreFetch() { globalThis.fetch = originalFetch; },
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
  const cues = ['deal', 'flop', 'fold', 'check', 'call', 'bet', 'raise', 'all-in',
    'blind', 'pot-sweep', 'showdown', 'win-small', 'sit', 'stand'];
  for (const cue of cues) {
    tableSound(cue);
    ctx.currentTime += 0.3;
  }
  tableSound('unknown');
  tableSound('constructor');
  assert.equal(ctx.sources.length, cues.length);
  const limiter = ctx.sources[0].dest.dest;
  assert.equal(limiter.threshold.value, -24, 'overlapping cues share a quiet master compressor');
  assert.equal(limiter.dest, ctx.destination);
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
  for (const cue of ['blind', 'blind', 'deal', 'call', 'raise', 'all-in']) tableSound(cue);
  assert.deepEqual(ctx.sources.map(({ time }) => Math.round(time * 1000)), [0, 32, 64, 96, 128, 160]);
  for (let i = 0; i < 30; i++) tableSound('check');
  assert.ok(ctx.sources.length > 6 && ctx.sources.length < 36);
  assert.ok(ctx.sources.at(-1).time <= 0.5);
  tableSound('urgent', true);
  assert.equal(ctx.oscillators.length, 1, 'the clock alert is not dropped behind a betting burst');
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

  fx.tableSound('flop');
  fx.yourTurn();
  fx.gameStarts();
  fx.hurry();
  assert.deepEqual(ctx.oscillators.map(({ frequency }) => frequency.value), [880, 1320, 660, 880, 1175, 660]);
  const { dest: oldOutput } = ctx.sources[0];
  fx.setSound(false);
  assert.equal(oldOutput.dest, null);
  fx.tableSound('win-small');
  fx.yourTurn();
  fx.gameStarts();
  fx.hurry();
  assert.equal(ctx.sources.length, 1);
  assert.equal(ctx.oscillators.length, 6);
  const alerts = [[40, 60, 40], [60, 80, 60, 80, 120], 25];
  assert.deepEqual(fx.vibrations, [...alerts, ...alerts]);

  fx.setSound(true);
  fx.tableSound('flop');
  assert.notEqual(ctx.sources.at(-1).dest, oldOutput, 'old scheduled sounds stay disconnected');
});

test('recordings preload after unlock, are reused, and never play on late download', async (t) => {
  const decoded = { duration: 0.1 };
  const fx = await setup({ decode: async () => decoded });
  t.after(fx.restoreFetch);
  const release = fx.warmTableSounds();
  t.after(release);
  fx.tableSound('deal');
  assert.deepEqual(fx.requests, [], 'no asset fetch before the unlock');
  fx.userActivation.isActive = true;
  fx.gesture('pointerdown');
  const [ctx] = fx.contexts;
  fx.tableSound('deal');
  assert.notEqual(ctx.sources[0].buffer, decoded, 'keep the immediate synthesized fallback');
  fx.setSound(false);
  await new Promise(setImmediate);
  assert.equal(ctx.sources.length, 1, 'late decode does not play another cue while muted');
  fx.setSound(true);
  fx.tableSound('deal');
  fx.tableSound('fold');
  fx.tableSound('deal');
  assert.equal(ctx.sources[1].buffer, decoded);
  assert.notEqual(ctx.sources[2].buffer, decoded, 'a missing recording remains harmless');
  assert.equal(ctx.sources[3].buffer, decoded);
  assert.equal(fx.requests.filter(path => path.endsWith('/art/sounds/deal.mp3')).length, 1);
  assert.equal(fx.requests.filter(path => path.endsWith('/shuffle.mp3')).length, 1);
  assert.equal(fx.requests.some(path => path.endsWith('/rabbit.mp3')), false);
  const mixer = ctx.sources[1].dest;
  const output = mixer.dest;
  fx.setSound(false);
  assert.equal(output.dest, null, 'recordings disconnect through the same mute output');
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
