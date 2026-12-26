import { h, ico } from './ui/dom.js';

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** The dashboard's own look (where the nav is, filters): this browser's, never profile data. */
export const storage = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable — state just won't persist */
    }
  },
};

let toastTimer;
/**
 * A one-line notice at the foot of the screen. `type` is 'success' (the
 * default), 'error' (an alert icon, and it stays a little longer) or
 * 'loading' (a spinner, until the next toast replaces it).
 */
export function toast(message, type = 'success') {
  const el = document.getElementById('toast');
  el.replaceChildren(
    type === 'loading' ? h('span.spin', { 'aria-hidden': 'true' }) : ico(type === 'error' ? 'alert' : 'check', 18),
    h('span', null, message));
  el.dataset.type = type;
  el.setAttribute('data-show', '');
  // Shown again each time, so it is above a dialog opened since.
  try { el.hidePopover?.(); } catch { /* was not showing */ }
  try { el.showPopover?.(); } catch { /* no top layer: it is fixed over the page anyway */ }
  clearTimeout(toastTimer);
  if (type === 'loading') return;
  toastTimer = setTimeout(() => {
    el.removeAttribute('data-show');
    try { el.hidePopover?.(); } catch { /* already gone */ }
  }, type === 'error' ? 5200 : 3200);
}
