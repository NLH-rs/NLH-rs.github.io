// One invitation per tab, consumed on sign-up or sign-in. No tracking cookie.
import { publicRoute, roomKey } from './server.js';

const KEY = roomKey('invitation');

export function playerNumber(search) {
  if (!/^\?[1-9]\d{0,15}$/.test(search)) return null;
  const value = Number(search.slice(1));
  return Number.isSafeInteger(value) ? value : null;
}

export function invitationLink(path, number) {
  const url = new URL(path, 'https://client.invalid');
  const invitation = playerNumber(`?${number}`);
  return publicRoute(url.pathname + (invitation ? `?${invitation}` : ''));
}

export let invitedBy = null;

export function captureInvitation(search) {
  invitedBy = playerNumber(search);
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
