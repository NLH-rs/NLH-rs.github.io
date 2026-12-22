import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

globalThis.Node = Node;
globalThis.window = new EventTarget();
globalThis.location = new URL('https://room.example/profile');
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: tag => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { agentsCard } = await import('../js/ui/agents.js');
const tick = () => new Promise(setImmediate);

test('the prompt tab holds no key management, and a new key is shown until the dialog closes', async (t) => {
  const keys = [{ id: 'key', name: 'Default', benchmark_label: null, default: true, created_at: 0, app: null }];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/v1/me/agent-keys/default') return Response.json({ id: 'key', token: 'default-secret' });
    assert.equal(path, '/v1/me/agent-keys');
    if (init.method !== 'POST') return Response.json({ keys, max: 5 });
    const created = { id: 'new', name: JSON.parse(init.body).name };
    keys.push({ ...created, benchmark_label: null, default: false, created_at: 0, app: null });
    return Response.json({ ...created, token: 'one-time-secret' });
  });
  const { el, keys: manager, closeKeys } = agentsCard();
  await tick();
  assert.equal(el.querySelectorAll('details').length, 0);
  assert.equal(el.querySelectorAll('.agent-keys').length, 0);
  assert.equal(manager.querySelectorAll('.ak-main').length, 1);

  const form = manager.querySelector('.agent-new');
  form.querySelector('input').value = ' Laptop ';
  form.dispatchEvent(new Event('submit', { cancelable: true }));
  await tick();
  assert.equal(manager.querySelectorAll('.ak-main').length, 2);
  assert.equal(manager.querySelector('.key-value').textContent, 'one-time-secret');
  assert.doesNotMatch(el.textContent, /one-time-secret/);
  closeKeys();
  assert.equal(manager.querySelectorAll('.key-value').length, 0);
});

test('agent key editor keeps the alias private until enabled and only links the owner after explicit consent', async (t) => {
  let key = { id: 'key', name: 'Default', benchmark_label: null, benchmark_profile: false, default: true, created_at: 0, app: null };
  const edits = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/v1/me/agent-keys/default') return Response.json({ id: key.id, token: 'default-secret' });
    if (path === '/v1/me/agent-keys') return Response.json({ keys: [key], max: 5 });
    assert.equal(path, '/v1/me/agent-keys/key');
    assert.equal(init.method, 'PATCH');
    const changes = JSON.parse(init.body);
    edits.push(changes);
    key = { ...key, ...changes };
    return Response.json(key);
  });
  const { keys: el } = agentsCard();
  await tick();

  function openEditor() {
    const edit = el.querySelector('[aria-controls="edit-key-key"]');
    edit.click();
    const form = el.querySelector('.ak-edit');
    assert.equal(form.hidden, false);
    assert.equal(edit.getAttribute('aria-expanded'), 'true');
    const [name, publish, alias, profile] = form.querySelectorAll('input');
    return { form, name, publish, alias, profile };
  }
  const setPublish = (control, checked) => {
    control.checked = checked;
    control.dispatchEvent(new Event('change'));
  };
  const submit = async (form) => {
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await tick();
  };

  const first = openEditor();
  assert.equal(first.name.value, 'Default');
  assert.equal(first.publish.checked, false);
  assert.equal(first.alias.disabled, true);
  assert.equal(first.profile.checked, false);
  assert.equal(first.profile.disabled, true);
  assert.equal(first.profile.parentNode.hidden, true);
  setPublish(first.publish, true);
  assert.equal(first.alias.disabled, false);
  assert.equal(first.profile.disabled, false);
  assert.equal(first.profile.checked, false);
  first.name.value = '  Work laptop ';
  first.alias.value = '  Model A ';
  await submit(first.form);
  assert.deepEqual(edits, [{ name: 'Work laptop', benchmark_label: 'Model A' }]);
  assert.match(el.querySelector('.ak-main').textContent, /Work laptop.*Model A/);

  const second = openEditor();
  assert.equal(second.publish.checked, true);
  assert.equal(second.alias.value, 'Model A');
  assert.equal(second.profile.checked, false, 'existing aliases do not consent to profile links');
  setPublish(second.publish, false);
  assert.equal(second.alias.disabled, true);
  await submit(second.form);
  assert.deepEqual(edits.at(-1), { name: 'Work laptop', benchmark_label: null });
  assert.doesNotMatch(el.querySelector('.ak-main').textContent, /Model A/);

  const third = openEditor();
  setPublish(third.publish, true);
  third.alias.value = 'Model A';
  third.profile.checked = true;
  await submit(third.form);
  assert.deepEqual(edits.at(-1), { name: 'Work laptop', benchmark_label: 'Model A', benchmark_profile: true });

  const linked = openEditor();
  assert.equal(linked.profile.checked, true, 'the editor reflects saved consent');
  setPublish(linked.publish, false);
  assert.equal(linked.profile.disabled, true);
  assert.equal(linked.profile.checked, false);
  linked.form.querySelectorAll('button').at(-1).click();
  const reopened = openEditor();
  assert.equal(reopened.profile.checked, true, 'cancel leaves saved consent untouched');
  reopened.profile.checked = false;
  await submit(reopened.form);
  assert.deepEqual(edits.at(-1), { name: 'Work laptop', benchmark_label: 'Model A', benchmark_profile: false });

  const relink = openEditor();
  relink.profile.checked = true;
  await submit(relink.form);
  const unpublish = openEditor();
  setPublish(unpublish.publish, false);
  await submit(unpublish.form);
  assert.deepEqual(edits.at(-1), { name: 'Work laptop', benchmark_label: null, benchmark_profile: false },
    'removing an alias also revokes consent instead of leaving it dormant');
  const republish = openEditor();
  setPublish(republish.publish, true);
  assert.equal(republish.profile.checked, false, 'republishing never restores previously revoked consent');
});
