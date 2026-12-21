import { h } from '../core/dom.js';
import { locale, t } from '../core/i18n.js';
import { API_ORIGIN } from '../core/server.js';
import { button } from './button.js';
import { openModal } from './modal.js';

/** Public exports live on the selected room, not on a standalone client's static host. */
export function shareExports(path, query, formats) {
  if (!API_ORIGIN) return [];
  return formats.map(format => {
    const url = new URL(`${path}.${format}`, API_ORIGIN);
    if (format !== 'json') {
      url.search = new URLSearchParams(query);
      url.searchParams.set('lang', locale());
    }
    return { format, href: url.href };
  });
}

export function openShare({ title, subtitle, url, exports, opener, onClose }) {
  const link = h('input', {
    class: 'input', dir: 'ltr', type: 'url', readonly: true, value: url,
    'aria-label': t('share.link'), onfocus: () => link.select(),
  });
  const status = h('p', { class: 'share-status small', role: 'status' });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      status.textContent = t('replay.linkCopied');
    } catch {
      link.focus();
      status.textContent = t('common.copyBlocked');
    }
  };
  const nativeShare = async () => {
    try {
      await navigator.share({ title, url });
    } catch (error) {
      if (error?.name !== 'AbortError') status.textContent = t('error.fallback');
    }
  };
  return openModal({
    icon: 'share', title, subtitle, size: 'sm', opener, onClose,
    body: [
      link,
      h('div', { class: 'share-actions' },
        button({ label: t('common.copy'), icon: 'copy', variant: 'primary', onclick: copy }),
        typeof navigator.share === 'function'
          ? button({ label: t('share.send'), icon: 'share', collapse: false, onclick: nativeShare }) : null),
      exports.length ? h('div', { class: 'share-actions', role: 'group', 'aria-label': t('share.exports') },
        exports.map(({ format, href }) => button({
          label: format.toUpperCase(), href, target: '_blank', rel: 'noopener noreferrer', size: 'sm',
        }))) : null,
      status,
    ],
  });
}
