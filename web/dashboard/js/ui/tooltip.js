import { h } from './dom.js';
import { edgeRect, place } from './popover.js';

// One tooltip for everything with data-tip: on hover (after a moment) and on
// keyboard focus (at once). Escape hides it. The name it shows is already the
// control's accessible name, so it is not announced twice.

const DELAY = 350;

export function initTooltips() {
  let tip = null;
  let timer = null;
  let host = null;

  const hide = () => {
    clearTimeout(timer);
    tip?.remove();
    tip = null;
    host = null;
  };
  const show = (el) => {
    hide();
    const text = el.dataset.tip;
    if (!text || !el.isConnected || el.getAttribute('aria-expanded') === 'true') return;
    host = el;
    tip = h('div.tip', { popover: 'manual', 'aria-hidden': 'true' }, text);
    (el.closest('dialog') || document.body).append(tip);
    tip.showPopover?.();
    const side = el.dataset.tipSide || 'bottom';
    const { x, y } = place(edgeRect(el, side), tip.offsetWidth, tip.offsetHeight, side, 'center');
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  };

  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest?.('[data-tip]');
    if (!el) { if (host && !host.matches(':focus-visible')) hide(); else clearTimeout(timer); return; }
    if (el === host) return;
    clearTimeout(timer);
    timer = setTimeout(() => show(el), DELAY);
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el && el.matches(':focus-visible')) show(el); else hide();
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); }, true);
  addEventListener('scroll', hide, { passive: true, capture: true });
}
