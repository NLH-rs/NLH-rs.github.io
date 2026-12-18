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

test('agent key editor keeps the alias private until enabled and supports removing it', async (t) => {
  let key = { id: 'key', name: 'Default', benchmark_label: null, default: true, created_at: 0, app: null };
  const edits = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    if (path.startsWith('/.well-known/')) return Response.json({}, { status: 404 });
    if (path === '/v1/me/agent-keys/default') return Response.json({ id: key.id, token: 'default-secret' });
    if (path === '/v1/me/agent-keys') return Response.json({ keys: [key], max: 5 });
    assert.equal(path, '/v1/me/agent-keys/key');
    assert.equal(init.method, 'PATCH');
    const changes = JSON.parse(init.body);
    edits.push(changes);
    key = { ...key, ...changes };
    return Response.json(key);
  });
  const { el } = agentsCard();
  await tick();

  function openEditor() {
    const edit = el.querySelector('[aria-controls="edit-key-key"]');
    edit.click();
    const form = el.querySelector('.ak-edit');
    assert.equal(form.hidden, false);
    assert.equal(edit.getAttribute('aria-expanded'), 'true');
    const [name, publish, alias] = form.querySelectorAll('input');
    return { form, name, publish, alias };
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
  setPublish(first.publish, true);
  assert.equal(first.alias.disabled, false);
  first.name.value = '  Work laptop ';
  first.alias.value = '  Model A ';
  await submit(first.form);
  assert.deepEqual(edits, [{ name: 'Work laptop', benchmark_label: 'Model A' }]);
  assert.match(el.querySelector('.ak-main').textContent, /Work laptop.*Model A/);

  const second = openEditor();
  assert.equal(second.publish.checked, true);
  assert.equal(second.alias.value, 'Model A');
  setPublish(second.publish, false);
  assert.equal(second.alias.disabled, true);
  await submit(second.form);
  assert.deepEqual(edits.at(-1), { name: 'Work laptop', benchmark_label: null });
  assert.doesNotMatch(el.querySelector('.ak-main').textContent, /Model A/);
});
