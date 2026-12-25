import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Emitter } from '../js/core/emitter.js';
import { h } from '../js/core/dom.js';

// Supply only the browser and data boundaries the profile uses.
class Element {
  children = [];
  attrs = {};
  listeners = {};
  hidden = false;
  constructor(tag) { this.tag = tag; }
  append(...nodes) {
    for (const child of nodes) if (child instanceof Element) child.parent = this;
    this.children.push(...nodes);
  }
  replaceChildren() { this.children = []; }
  replaceWith(node) {
    this.parent.children[this.parent.children.indexOf(this)] = node;
    node.parent = this.parent;
  }
  setAttribute(key, value) { this.attrs[key] = value; }
  removeAttribute(key) { delete this.attrs[key]; }
  get id() { return this.attrs.id; }
  get valueAsNumber() { return Number(this.value); }
  get validity() { return { valid: this.value !== '' && Number.isFinite(this.valueAsNumber) }; }
  get textContent() { return this.children.map(node => node instanceof Element ? node.textContent : node).join(''); }
  set textContent(value) { this.children = [value]; }
  addEventListener(type, fn) { this.listeners[type] = fn; }
  focus() { document.activeElement = this; }
  *walk() {
    yield this;
    for (const child of this.children) if (child instanceof Element) yield* child.walk();
  }
}

globalThis.Node = Element;
globalThis.location = new URL('https://club.test/profile');
globalThis.document = { documentElement: { dir: 'ltr' }, createElement: tag => new Element(tag) };
const session = { signedIn: false, id: 'player', name: 'Alice' };
const account = { value: null, changed: new Emitter() };
const assetsChanged = new Emitter();
const modeChanged = new Emitter();
const room = { web_url: 'https://club.test/', description: '', links: [], theme: {} };
const buildButton = ({ label, ...props }) => h('button', props, label);
let play = false;
let assets = [];
const stubs = {
  'server.js': { API_ORIGIN: 'https://api.test', crossOrigin: false, selection: {}, changeServer() {},
    roomKey: (key) => key, publicRoute: (path) => new URL(path, location).href },
  'api.js': {},
  'format.js': { isOnchain: () => false, fmtPercent: String },
  'i18n.js': { locale: () => 'en', t: (key, values) => [key, ...Object.values(values ?? {})].join(' ') },
  'mode.js': { modeChanged, playMoney: () => play, inMode: id => (id === 'chips') === play },
  'prefs.js': { felts: () => [], prefs: {}, prefsChanged: new Emitter(), setPref() {} },
  'players.js': { allNotes: () => [], notesChanged: new Emitter() },
  'router.js': { href: () => '/', routePath: () => '/profile', invitationSearch: () => '' },
  'room.js': { room, roomPath: path => path },
  'session.js': { session, sessionChanged: new Emitter() },
  'store.js': { account, allAssets: () => assets, assetsChanged },
  'cards.js': { card: () => h('span') },
  'brand.js': { brandMark: () => h('span'), roomName: () => 'Club' },
  'accent.js': { accentPicker: () => h('span') },
  'button.js': { button: buildButton, iconButton: buildButton },
  'components.js': {
    ...Object.fromEntries(['avatar', 'busy', 'emptyState', 'errorText', 'segmented', 'sk', 'tokenMark'].map(name => [name, () => h('span')])),
    cardTitle: (_, title) => h('h2', null, title), confirmButton: buildButton, field: () => ({}),
    copyButton: (copy, label) => Object.assign(h('button', null, label), { copy }),
    skeleton: (title, bones) => h('div', { role: 'status' }, title, bones),
    toggle: ({ onChange }) => Object.assign(h('button', { class: 'toggle' }), { onChange }),
  },
  'icons.js': { icon: () => h('span') },
  'language.js': { languagePicker: () => h('div') },
  'look-picker.js': { lookPicker: () => h('div') },
  'join.js': { joinPanel: () => h('form') },
  'hands.js': { handRow() {}, handSkeletons() {} },
  'tooltip.js': { infoTip: () => h('button') },
};
let promptBox;
const card = (title, options) => h('section', { class: 'card agents' }, h('h2', null, title), promptBox(options));
stubs['agents.js'] = {
  agentGuestCard: () => card('Guest agent', {}),
  agentsCard: () => ({ el: card('Private agent', { token: 'private-test-key' }), refreshPrompt() {} }),
};
globalThis.profileStubs = stubs;
const sourceRoot = new URL('../js/', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(sourceRoot)) {
      const name = specifier.split('/').at(-1);
      if (Object.hasOwn(stubs, name)) {
        const source = Object.keys(stubs[name]).map(k => `export const ${k} = globalThis.profileStubs[${JSON.stringify(name)}].${k};`).join('\n');
        return { url: `data:text/javascript,${encodeURIComponent(`// ${name}\n${source}`)}`, shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
});
({ promptBox } = await import('../js/ui/play-prompt.js'));
const { mountProfile } = await import('../js/screens/profile.js');
hooks.deregister();
delete globalThis.profileStubs;

const all = (root, key, value) => [...root.walk()].filter(node => node.attrs[key] === value);
const quote = root => all(root, 'data-prompt', 'play')[0];

test('client buttons toggle a separate numbered setup prompt without changing play', () => {
  const root = promptBox({});
  const clients = all(root, 'class', 'agent-client');
  assert.equal(clients.length, 15);
  assert.ok(clients.every(client => client.tag === 'button' && client.attrs.type === 'button'));
  const selected = () => clients.filter(client => client.attrs['aria-pressed'] === 'true')
    .map(client => client.attrs['aria-label']);
  assert.deepEqual(selected(), []);
  const setup = all(root, 'data-prompt', 'setup')[0];
  const playQuote = quote(root);
  const [strip] = all(root, 'class', 'agent-clients');
  const steps = all(root, 'class', 'agent-step-number');
  const setupStep = setup.parent.parent;
  assert.ok(root.children.indexOf(strip) < root.children.indexOf(setupStep));
  assert.ok(root.children.indexOf(setupStep) < root.children.indexOf(playQuote.parent));
  assert.deepEqual(setup.parent.children, [steps[0], setup]);
  assert.deepEqual(playQuote.parent.children, [steps[1], playQuote]);
  assert.equal(setupStep.hidden, true);
  assert.equal(steps[1].hidden, true);
  const message = playQuote.textContent;
  clients.find(client => client.attrs['aria-label'] === 'Claude Code').listeners.click();
  assert.deepEqual(selected(), ['Claude Code']);
  assert.equal(setupStep.hidden, false);
  assert.equal(steps[1].hidden, false);
  assert.deepEqual(steps.map(step => step.textContent), ['1', '2']);
  assert.match(setup.textContent, /https:\/\/api\.test\/claude\.md/);
  assert.equal(setupStep.children.find(node => node.copy).copy(), setup.textContent);
  assert.equal(playQuote.textContent, message);
  assert.equal(root.children.find(node => node.copy).copy(), message);
  const chatgpt = clients.find(client => client.attrs['aria-label'] === 'ChatGPT');
  chatgpt.listeners.click();
  assert.deepEqual(selected(), ['ChatGPT']);
  assert.match(setup.textContent, /codex\.toml.*prompt\.md/);
  chatgpt.listeners.click();
  assert.deepEqual(selected(), []);
  assert.equal(setupStep.hidden, true);
  assert.equal(steps[1].hidden, true);
});

test('guest agent prompt is visible without an expansion control and updates with assets', () => {
  assets = [{ id: 'usd', kind: 'real', symbol: 'USDC' }, { id: 'eth', kind: 'real', symbol: 'ETH' }, { id: 'chips', kind: 'play', symbol: 'CHIP' }];
  const root = h('main');
  const profile = mountProfile(root);
  assert.ok(quote(root));
  assert.ok(![...root.walk()].filter(node => node.tag === 'details').some(node => [...node.walk()].includes(quote(root))));
  assert.doesNotMatch(quote(root).textContent, /private-test-key/);
  assert.match(quote(root).textContent, /10 USDC/);
  const [value] = all(root, 'class', 'goal-value');
  const [, input, unit] = value.children;
  assert.equal(input.tag, 'input');
  assert.equal(unit.textContent, 'USDC');
  all(root, 'data-tip', 'ETH')[0].listeners.click();
  assert.equal(unit.textContent, 'ETH');
  assert.match(input.attrs['aria-label'], /ETH/);
  assert.match(quote(root).textContent, /10 ETH/);
  // The header switch changed the mode.
  play = true;
  modeChanged.emit(true);
  assert.match(quote(root).textContent, /1000 CHIP/);
  assert.equal(all(root, 'class', 'goal-unit')[0].textContent, 'CHIP');
  const limit = all(root, 'type', 'number')[0];
  const copy = quote(root).parent.parent.children.find(node => node.copy);
  limit.value = '0';
  limit.listeners.input();
  assert.equal(copy.disabled, true);
  assert.equal(limit.attrs['aria-errormessage'], all(root, 'class', 'sr-only')[0].id);
  limit.value = '2500';
  limit.listeners.input();
  assert.equal(copy.disabled, false);
  assert.match(copy.copy(), /2500 CHIP/);
  profile.destroy();
  play = false;
  assets = [];
});

test('invitation hydrates in place without selecting the agent tab or copying its key', () => {
  session.signedIn = true;
  const root = h('main');
  const profile = mountProfile(root);
  const [agents, invite] = all(root, 'role', 'tab');
  const [privatePanel, invitePanel] = all(root, 'role', 'tabpanel');
  const privateQuote = quote(privatePanel);
  assert.equal(agents.attrs['aria-selected'], 'true');
  assert.equal(invitePanel.hidden, true);
  const keydown = all(root, 'role', 'tablist')[0].listeners.keydown;
  keydown({ key: 'End', preventDefault() {} });
  assert.equal(document.activeElement, invite);
  assert.equal(invite.attrs['aria-selected'], 'true');
  assert.equal(privatePanel.hidden, true);
  assert.equal(all(invitePanel, 'role', 'status').length, 1);
  account.value = { me: { id: session.id, created_at: 0, invite_number: 42 } };
  account.changed.emit(account.value);
  assert.equal(invitePanel.hidden, false);
  const publicQuote = quote(invitePanel);
  assert.equal(all(invitePanel, 'class', 'agent-clients').length, 0);
  assert.equal(all(invitePanel, 'class', 'agent-step-number').length, 0);
  assert.equal(all(invitePanel, 'data-prompt', 'setup').length, 0);
  assert.match(publicQuote.textContent, /api\.test\/skill\.md\?42/);
  assert.doesNotMatch(publicQuote.textContent, /private-test-key/);
  assert.match(privateQuote.textContent, /private-test-key/);
  const copy = publicQuote.parent.parent.children.find(node => node.textContent === 'invite.prompt' && node.copy);
  assert.equal(copy.copy(), publicQuote.textContent);
  account.changed.emit(account.value);
  assert.equal(quote(invitePanel), publicQuote);
  agents.listeners.click();
  assert.equal(invitePanel.hidden, true);
  assert.equal(quote(privatePanel), privateQuote);
  document.documentElement.dir = 'rtl';
  keydown({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(document.activeElement, invite);
  assert.equal(quote(invitePanel), publicQuote);
  document.documentElement.dir = 'ltr';
  profile.destroy();
});

test('the single sign-out control sits at the profile footer’s inline end', () => {
  session.signedIn = true;
  const root = h('main');
  const profile = mountProfile(root);
  const [foot] = all(root, 'class', 'profile-foot');
  assert.deepEqual(foot.children, all(root, 'class', 'profile-signout'));
  assert.equal(foot.children[0].textContent, 'profile.key.signOut');
  const css = readFileSync(new URL('../css/profile.css', import.meta.url), 'utf8');
  assert.match(css, /\.profile-foot\s*\{[^}]*display:\s*flex;[^}]*justify-content:\s*flex-end;/);
  assert.doesNotMatch(css, /\.profile-foot\s*\{[^}]*(?:flex-direction|direction):/);
  profile.destroy();
  session.signedIn = false;
});
