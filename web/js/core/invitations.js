// One invitation per tab, consumed on sign-up or sign-in. No tracking cookie.
import { publicRoute, roomKey } from './server.js';

const KEY = roomKey('invitation');

export function playerNumber(search) {
  if (!/^\?[1-9]\d{0,15}$/.test(search)) return null;
  const value = Number(search.slice(1));
  return Number.isSafeInteger(value) ? value : null;
}

/** The invitation in a link that has its own query, as a shared hand does: `/hand/<id>?step=3&ref=123`. */
export const REFERRAL = 'ref';

export const invitationNumber = search => playerNumber(search) ?? playerNumber(`?${new URLSearchParams(search).get(REFERRAL)}`);

export function invitationLink(path, number) {
  const url = new URL(path, 'https://client.invalid');
  const invitation = playerNumber(`?${number}`);
  return publicRoute(url.pathname + (invitation ? `?${invitation}` : ''));
}

export let invitedBy = null;

export function captureInvitation(search) {
  invitedBy = invitationNumber(search);
  if (!KEY) return;
  try {
    if (invitedBy) sessionStorage.setItem(KEY, String(invitedBy));
    else invitedBy = playerNumber(`?${sessionStorage.getItem(KEY)}`);
  } catch { /* In-memory attribution still works without storage. */ }
}

export function clearInvitation() {
  invitedBy = null;
  if (!KEY) return;
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* Storage unavailable. */ }
}
