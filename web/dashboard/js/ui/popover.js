import { h, fill } from './dom.js';
import { focusables } from './dialog.js';

// Things that open beside what was pressed: menus, the tips, the profile
// card. In the top layer, so nothing clips them; one open at a time.
// Closes on a press outside, on Escape, and on Tab past either end, and gives
// focus back to its button.

let open = null;
/** Closes whatever is open (the nav starts moving, the view changes). */
export const closePopovers = () => open?.close({ focus: false });

const GAP = 10;
const EDGE = 8;

/**
 * The box to open beside: `el`'s own, except that something inside a
 * [data-edge] (the nav) opens clear of the whole of it, not over its rim.
 */
export function edgeRect(el, side) {
  const a = el.getBoundingClientRect();
  const host = el.closest('[data-edge]')?.getBoundingClientRect();
  if (!host) return a;
  return side === 'right' || side === 'left'
    ? new DOMRect(host.left, a.top, host.width, a.height)
    : new DOMRect(a.left, host.top, a.width, host.height);
}

/** Fixed coordinates for a box of w × h beside `a` (a DOMRect), kept on screen. */
export function place(a, w, hgt, side, align) {
  const W = document.documentElement.clientWidth;
  const H = window.innerHeight;
  let x;
  let y;
  if (side === 'right' || side === 'left') {
    x = side === 'right' ? a.right + GAP : a.left - GAP - w;
    y = align === 'start' ? a.top : align === 'end' ? a.bottom - hgt : a.top + a.height / 2 - hgt / 2;
  } else {
    const below = side === 'bottom';
    y = below ? a.bottom + GAP : a.top - GAP - hgt;
    // The other side, if only that one has room.
    if (below && y + hgt > H - EDGE && a.top - GAP - hgt >= EDGE) y = a.top - GAP - hgt;
    if (!below && y < EDGE && a.bottom + GAP + hgt <= H - EDGE) y = a.bottom + GAP;
    x = align === 'start' ? a.left : align === 'end' ? a.right - w : a.left + a.width / 2 - w / 2;
  }
  return {
    x: Math.round(Math.max(EDGE, Math.min(x, W - w - EDGE))),
    y: Math.round(Math.max(EDGE, Math.min(y, H - hgt - EDGE))),
  };
}

/**
 * A popover on `anchor`. `content(api)` builds it each time it opens; `side`
 * and `align` may be functions, for an anchor that moves (the nav).
 * role 'menu' adds arrow keys over its [role^="menuitem"]s.
 */
export function popover(anchor, { content, side = 'bottom', align = 'start', role = 'dialog', label, className, onOpen, onClose, width }) {
  const of = (v) => (typeof v === 'function' ? v() : v);
  let el = null;
  let sizes = null;
  const api = { open: show, close, toggle: () => (el ? close() : show()), get isOpen() { return !!el; }, get el() { return el; }, refresh, reposition: position };
  anchor.setAttribute('aria-haspopup', role === 'menu' ? 'menu' : 'dialog');
  anchor.setAttribute('aria-expanded', 'false');

  function show() {
    if (el) return;
    open?.close({ focus: false });
    open = api;
    el = h('div.pop', { role, 'aria-label': label, class: className, popover: 'manual', tabindex: '-1', style: width ? { width: `${width}px` } : null });
    fill(el, content(api));
    // Inside a dialog, the rest of the page is inert: open in the dialog.
    (anchor.closest('dialog') || document.body).append(el);
    el.showPopover?.();
    anchor.setAttribute('aria-expanded', 'true');
    position();
    // Content that arrives after it opens changes its size, so its place.
    sizes = new ResizeObserver(position);
    sizes.observe(el);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keys, true);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, { passive: true });
    const current = role === 'menu' && el.querySelector('[aria-checked="true"], [aria-current="true"]');
    (current || focusables(el)[0] || el).focus({ preventScroll: true });
    onOpen?.(api);
  }

  function position() {
    if (!el) return;
    const s = of(side);
    const { x, y } = place(edgeRect(anchor, s), el.offsetWidth, el.offsetHeight, s, of(align));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--from-y', s === 'bottom' ? '-6px' : s === 'top' ? '6px' : '0px');
    el.style.setProperty('--from-x', s === 'right' ? '-6px' : '0px');
  }

  /** Redraws what is inside, keeping focus on the control that had it (by data-fid). */
  function refresh() {
    if (!el) return;
    const fid = el.contains(document.activeElement) ? document.activeElement.dataset.fid : null;
    fill(el, content(api));
    if (fid) (el.querySelector(`[data-fid="${CSS.escape(fid)}"]`) || el).focus({ preventScroll: true });
    position();
  }

  function close({ focus = true } = {}) {
    if (!el) return;
    const had = el.contains(document.activeElement);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position);
    sizes.disconnect();
    el.remove();
    el = null;
    if (open === api) open = null;
    anchor.setAttribute('aria-expanded', 'false');
    if (focus && had) anchor.focus({ preventScroll: true });
    onClose?.();
  }

  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close({ focus: false }); };

  function keys(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      anchor.focus({ preventScroll: true });
      return;
    }
    if (!el.contains(e.target)) return;
    if (e.key === 'Tab') {
      const stops = focusables(el);
      const at = document.activeElement;
      if (e.shiftKey ? at === stops[0] || at === el : at === stops.at(-1) || !stops.length) {
        // On from the button: forwards lands on what follows it.
        if (e.shiftKey) e.preventDefault();
        anchor.focus({ preventScroll: true });
        close({ focus: false });
      }
      return;
    }
    if (role !== 'menu' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    const items = [...el.querySelectorAll('[role^="menuitem"]')].filter((i) => !i.disabled);
    const at = items.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? items.length - 1 : at - 1, Home: 0, End: items.length - 1 }[e.key];
    if (to === undefined || !items.length) return;
    e.preventDefault();
    items[(to + items.length) % items.length].focus();
  }

  return api;
}
