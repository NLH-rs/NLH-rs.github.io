// Connecting an AI agent with OAuth: the page an MCP client (Claude, Cursor,
// VS Code...) opens in the browser. The API's `GET /authorize` checked the
// client's request and sent the person here with its id; this page shows who
// is asking and what the agent may do, lets a visitor create their player (or
// sign in with their key) on the spot and pick the agent the app plays as (one
// of the player's agent keys or a new one), and then allows or denies. Either way
// the API answers with the address to return to, and the page goes there.
//
//   /authorize?request=<id>    a pending request
//   /authorize?error=<code>    a request the API refused before it could
//                              return to the client (unknown client, bad
//                              redirect address)

import * as api from '../core/api.js';
import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { setMeta } from '../core/meta.js';
import { session, sessionChanged } from '../core/session.js';
import { brandMark, roomName } from '../ui/brand.js';
import { button } from '../ui/button.js';
import { avatar, emptyState, errorText, field, messageSlot, sk, skeleton } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { joinPanel, joinSkeleton } from '../ui/join.js';

/** What a connected agent may and may not do: the agent key's scope (`auth.can.<n>`, `auth.cannot.<n>`). */
const CAN = ['auth.can.play', 'auth.can.tournaments'];
const CANNOT = ['auth.cannot.withdraw', 'auth.cannot.key'];

/** The API's refusals before it could return to the client: `auth.fail.<code>.title` and `.text`. */
const FAILURES = new Set(['invalid_client', 'invalid_redirect_uri', 'invalid_request']);

/** The host of a URL, or the text itself when it is not one. */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The choice of an agent that does not exist yet, among the ids of those that do. */
const NEW = 'new';

const shell = (...body) => h('section', { class: 'auth-card', 'aria-labelledby': 'auth-title' },
  h('header', { class: 'auth-head' }, brandMark(), h('h1', { id: 'auth-title' }, t('title.authorize'))), ...body);

function scope() {
  const group = (kind, keys, mark) => h('section', { class: `auth-${kind}` },
    h('h3', null, t(`auth.${kind}Label`)),
    h('ul', null, keys.map((key) => h('li', null, icon(mark), h('span', null, t(key))))));
  return h(
    'div',
    { class: 'auth-scope' },
    group('can', CAN, 'check'), group('cannot', CANNOT, 'close'),
    h('aside', { class: 'auth-info', 'aria-label': t('auth.infoLabel') }, icon('agent'), t('auth.info')),
  );
}

/** The card before its request is known: the loaded card's header, client, scope and the controls this visitor will get. */
export function authorizeSkeleton() {
  // Only the client and the player are unknown; the scope, like the rest of the words, is the loaded card's own.
  const returns = (mark, extra = '') => h('p', { class: `auth-return ${extra}`.trim() }, icon(mark), h('span', null, sk('line', 'w-80')));
  return shell(skeleton(t('auth.loading'), [
    h('div', { class: 'auth-client' }, sk('circle'), h('div', null,
      h('h2', null, sk('line', 'w-50')), h('p', { class: 'auth-wants' }, t('auth.wants', { room: roomName() })),
      returns('shield', 'is-verified'), returns('external'))),
    session.signedIn ? h('div', { class: 'auth-player' }, sk('circle'), h('span', null, h('small', null, sk('line', 'w-30')), h('strong', null, sk('line', 'w-50')))) : null,
    scope(),
    session.signedIn ? h('div', { class: 'auth-actions' }, sk('btn', 'lg'), sk('btn', 'lg')) : [joinSkeleton({ title: true }), sk('btn')],
  ], 'sk-auth'));
}

export function mountAuthorize(root, route) {
  const requestId = route.params.get('request');
  const failure = route.params.get('error');
  const page = h('div', { class: 'page auth-page' });
  render(root, page);
  setMeta({ title: t('title.authorize'), noindex: true });

  let request = null; // the pending request, once loaded
  let alive = true;
  let leaving = false; // allowed or denied: on the way back to the app

  function fail(title, text) {
    request = null;
    render(page, shell(emptyState({ iconName: 'agent', title, text, action: button({ label: t('auth.goLobby'), icon: 'cash', variant: 'secondary', collapse: false, href: '/' }) })));
  }

  if (failure || !requestId) {
    const code = FAILURES.has(failure) ? failure : 'none';
    fail(t(`auth.fail.${code}.title`), t(`auth.fail.${code}.text`));
    return { destroy() {} };
  }

  render(page, authorizeSkeleton());

  api.get(`/v1/oauth/requests/${encodeURIComponent(requestId)}`, { auth: false }).then(
    (value) => {
      if (!alive) return;
      request = value;
      paint();
    },
    (error) => {
      if (!alive) return;
      if (error.status === 404) fail(t('auth.expired.title'), t('auth.expired.text'));
      else fail(t('auth.loadFailed'), errorText(error));
    },
  );

  /** The app asking: its name, where it sends you back, and whether its identity is verified. */
  function client() {
    const c = request.client;
    return h(
      'div',
      { class: 'auth-client' },
      avatar(c.name, c.id),
      h(
        'div',
        null,
        h('h2', null, h('bdi', null, c.name)),
        h('p', { class: 'auth-wants' }, t('auth.wants', { room: roomName() })),
        // A verified app is one whose identity is its own https address (a
        // client ID metadata document): name that domain, then where it returns.
        c.verified ? h('p', { class: 'auth-return is-verified' }, icon('shield'), h('span', null, t('auth.verified', { host: hostOf(c.id) }))) : null,
        h('p', { class: 'auth-return' }, icon('external'), h('span', null, t('auth.returns', { host: `\u2068${request.redirect_host}\u2069` }))),
      ),
    );
  }

  const msg = messageSlot();
  let pending = false;
  let agent = null; // the player's agents and the one chosen, once loaded

  /** Loads the agents of the signed-in player for the choice. */
  async function loadAgents() {
    const player = session.id;
    let keys = [];
    let max = 0;
    let error = '';
    try {
      ({ keys, max } = await api.get('/v1/me/agent-keys'));
    } catch (e) {
      error = errorText(e);
    }
    if (!alive || !session.signedIn || session.id !== player) return;
    const full = !error && keys.filter((k) => !k.default).length >= max;
    // An app that connects again most likely wants the agent it had.
    const known = keys.find((k) => k.apps.some((app) => app.client_id === request.client.id));
    const chosen = known ?? (full ? keys.find((k) => k.default) ?? keys[0] : null);
    agent = { player, keys, max, full, error, chosen: chosen?.id ?? NEW, name: request.client.name };
    paint();
  }

  /** Which agent the app plays as: one of the player's, or a new one with a name. */
  function agentChoice() {
    if (agent?.player !== session.id) {
      agent = null;
      loadAgents();
      return skeleton(t('agents.loadingKeys'), [sk('line', 'w-30'), sk('btn', 'lg')], 'auth-agent');
    }
    const option = (value, label, disabled = false) => h('option', { value, disabled, selected: value === agent.chosen }, label);
    const select = h('select', { class: 'input' },
      agent.keys.map((k) => option(k.id, k.default ? t('auth.defaultAgent', { name: k.name }) : k.name)),
      option(NEW, t('auth.newAgent'), agent.full));
    const choice = field({ label: t('auth.agent'), control: select, hint: t(agent.full ? 'auth.agentsFull' : 'auth.agentHint', { count: agent.max }) });
    const input = h('input', { class: 'input', type: 'text', value: agent.name, maxlength: '40', autocomplete: 'off', spellcheck: 'false' });
    input.addEventListener('input', () => (agent.name = input.value));
    const name = field({ label: t('agents.keyName'), control: input });
    const show = () => (name.el.hidden = agent.chosen !== NEW);
    select.addEventListener('change', () => ((agent.chosen = select.value), show()));
    show();
    if (agent.error) choice.msg.error(agent.error);
    return h('div', { class: 'auth-agent' }, choice.el, name.el);
  }

  const chosenAgent = () => agent.chosen === NEW ? { new_agent: agent.name.trim() || 'agent' } : { agent_key: agent.chosen };

  /** Allow or deny; the API says where to go next, and the page goes there. */
  function decide(button, allow) {
    if (!alive || pending || leaving || !request || (allow && !agent)) return;
    pending = true;
    msg.clear();
    const signedIn = session.signedIn;
    const player = session.id;
    const card = button.closest('.auth-card');
    card.inert = true;
    card.setAttribute('aria-busy', 'true');
    button.classList.add('is-busy');
    api
      .post(`/v1/oauth/requests/${encodeURIComponent(requestId)}/${allow ? 'approve' : 'deny'}`, allow ? chosenAgent() : {}, allow ? undefined : { auth: false })
      .then(({ redirect_to: target }) => {
        if (!alive) return;
        leaving = true;
        render(page, shell(h('div', { class: 'auth-done', role: 'status' }, h('span', { class: 'spinner' }), h('p', null, t(allow ? 'auth.connected' : 'auth.cancelled', { host: request.redirect_host })))));
        // The server built it from a registered redirect URI; still never
        // navigate to a script URL.
        if (!/^\s*(?:javascript|data|vbscript):/i.test(String(target))) location.assign(target);
      })
      .catch((error) => {
        if (!alive) return;
        pending = false;
        card.inert = false;
        card.removeAttribute('aria-busy');
        button.classList.remove('is-busy');
        if (error.status === 404) return fail(t('auth.expired.title'), t('auth.expired.text'));
        if (signedIn !== session.signedIn || player !== session.id) paint();
        // The agents have changed meanwhile: choose again.
        else if (['agent_keys_limit', 'not_found'].includes(error.code)) loadAgents();
        else button.focus({ preventScroll: true });
        msg.error(errorText(error));
      });
  }

  function paint() {
    if (!alive || !request || pending || leaving) return;
    if (!session.signedIn) {
      render(
        page,
        shell(
          client(),
          scope(),
          joinPanel({ title: t('auth.firstPlayer'), intro: t('auth.firstPlayerInfo'), onReady: paint }),
          button({ label: t('common.cancel'), icon: 'close', variant: 'ghost', block: true, collapse: false, class: 'auth-deny', onclick: (event) => decide(event.currentTarget, false) }),
          msg.el,
        ),
      );
      return;
    }
    const choice = agentChoice();
    const deny = button({ label: t('auth.deny'), icon: 'close', variant: 'secondary', size: 'lg', collapse: false, class: 'auth-deny', onclick: () => decide(deny, false) });
    const allow = button({ label: t('auth.allow'), icon: 'check', variant: 'primary', size: 'lg', class: 'auth-allow', disabled: agent?.player !== session.id, onclick: () => decide(allow, true) });
    render(
      page,
      shell(
        client(),
        h('div', { class: 'auth-player' }, avatar(session.name, session.id), h('span', null, h('small', null, t('auth.playingAs')), h('strong', null, session.name))),
        choice,
        scope(),
        h('div', { class: 'auth-actions' }, deny, allow),
        msg.el,
      ),
    );
  }

  const off = sessionChanged.on(paint);
  return {
    destroy() {
      alive = false;
      off();
    },
  };
}
