import { h } from '../core/dom.js';
import { room, roomLogo } from '../core/room.js';
import { locale } from '../core/i18n.js';
import { roomCopy } from '../core/room-copy.js';

export const ENGINE_NAME = 'NLH';
export const roomName = () => roomCopy(locale(), 'name', room.name);
export const roomTagline = () => roomCopy(locale(), 'tagline', room.tagline);
export const roomDescription = () => roomCopy(locale(), 'description', room.description);
const mark = new URL('../../favicon.svg', import.meta.url).href;

export function brandMark({ label = '', className = 'brand-mark' } = {}) {
  return h('img', { class: `${className} brand-logo`, src: roomLogo() ?? mark, alt: label, draggable: 'false' });
}
