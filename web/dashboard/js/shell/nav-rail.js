import { h, ico } from '../ui/dom.js';
import { closePopovers, popover } from '../ui/popover.js';
import { reducedMotion, storage } from '../util.js';
import { avatar } from './avatar.js';

// The nav, in both its states: a rail built into the left edge, and a pill
// that floats at the top or the bottom (css/nav.css). Dragging the rail more
// than DRAG_PX lifts it off as a pill; letting go snaps it to the nearer of
// top and bottom, or back into the left edge. The same three places are a
// menu on the grip, for a keyboard.
//
// Where it rests is CSS alone (data-nav on .app), so a resize needs nothing
// from here. This file only decides which of the three it is, moves it while
// it is in hand, and remembers. A phone keeps a place of its own, the bottom
// until it is moved.

const DRAG_PX = 8;
const DOCK_PX = 96;           // how near the left edge counts as "put it back"
const LIFT_MS = 220;          // from where it was to under the pointer
const EDGE = 8;
const PLACES = [['left', 'Left', 'navLeft'], ['top', 'Top', 'navTop'], ['bottom', 'Bottom', 'navBottom']];
const KEY = 'onextap.dashboard.nav';
const PHONE_KEY = 'onextap.dashboard.nav.phone';

export function initNav({ app, profileCard }) {
  const phone = matchMedia('(max-width: 640px), (max-height: 380px)');
  const placeOf = (v, fallback) => (PLACES.some(([id]) => id === v) ? v : fallback);
  let expanded = storage.get(KEY, {})?.expanded === true;
  let place = null;
  let items = [];

  // ---------- markup ----------
  const cap = h('span.rail-cap', { 'aria-hidden': 'true', 'data-none': '' });
  const grip = h('button.rail-grip', { type: 'button', 'aria-label': 'Move navigation', 'data-tip': 'Move navigation' }, ico('grip', 18));
  const avatarBtn = h('button.rail-avatar', { type: 'button', 'aria-label': 'Your profile' });
  const expandBtn = h('button.rail-expand', { type: 'button', onclick: () => setExpanded(!expanded) });
  const list = h('nav', { 'aria-label': 'Main', style: { display: 'contents' } });
  const rail = h('div.rail', { id: 'rail', 'data-edge': '' }, cap, grip, list, h('span.rail-sep', { 'aria-hidden': 'true' }), avatarBtn, expandBtn);
  const zones = h('div.zones', { 'aria-hidden': 'true' }, PLACES.map(([id]) => h('div.zone', { 'data-zone': id })));
  const live = h('p.sr-only', { role: 'status' });
  app.prepend(rail);
  app.append(zones, live);

  /** Which way things open from the nav: away from the edge it is on. */
  const side = () => ({ left: 'right', top: 'bottom', bottom: 'top' })[place];

  // ---------- place ----------
  function setPlace(next, { save = true, say = false } = {}) {
    place = next;
    app.dataset.nav = next;
    rail.dataset.shape = next === 'left' ? 'rail' : 'pill';
    app.toggleAttribute('data-expanded', expanded && next === 'left' && !phone.matches);
    document.documentElement.style.setProperty('--toast-lift', next === 'bottom' ? '88px' : '0px');
    if (save) {
      if (phone.matches) storage.set(PHONE_KEY, { place: next });
      else storage.set(KEY, { place: next, expanded });
    }
    if (say) live.textContent = `Navigation moved to the ${next}.`;
    paintTips();
  }

  function setExpanded(on) {
    expanded = on;
    setPlace(place);
  }

  /** The names show beside the icons when the rail is open; otherwise they are tooltips. */
  function paintTips() {
    const open = app.hasAttribute('data-expanded');
    expandBtn.setAttribute('aria-expanded', String(open));
    expandBtn.replaceChildren(ico(open ? 'collapse' : 'expand', 20), h('span.rail-label', null, 'Collapse'));
    expandBtn.setAttribute('aria-label', open ? 'Collapse navigation' : 'Expand navigation');
    for (const el of [...list.children, avatarBtn, expandBtn, grip]) {
      const tip = el === grip ? 'Move navigation' : el === expandBtn ? (open ? null : 'Expand') : el === avatarBtn ? 'Your profile' : el.dataset.label;
      if (tip && (!open || el === grip)) el.dataset.tip = tip;
      else delete el.dataset.tip;
      el.dataset.tipSide = side();
    }
  }

  const restore = () => setPlace(phone.matches
    ? placeOf(storage.get(PHONE_KEY, {})?.place, 'bottom')
    : placeOf(storage.get(KEY, {})?.place, 'left'), { save: false });
  phone.addEventListener('change', () => { cancelDrag(); restore(); });

  // ---------- the menu ----------
  const moveMenu = popover(grip, {
    role: 'menu', label: 'Move navigation', side, align: () => (place === 'left' ? 'start' : 'center'), className: 'menu',
    content: (pop) => [
      h('p.menu-cap.caps', null, 'Move navigation'),
      PLACES.map(([id, label, glyph]) => h('button.menu-item', {
        type: 'button', role: 'menuitemradio', 'aria-checked': String(id === place),
        onclick: () => { pop.close(); setPlace(id, { say: true }); grip.focus(); },
      }, ico(glyph, 20), label)),
    ],
  });
  grip.addEventListener('click', () => moveMenu.toggle());

  const card = popover(avatarBtn, {
    label: 'Your profile', side, align: () => (place === 'left' ? 'end' : 'center'), className: 'pcard-pop', width: 348,
    content: (pop) => profileCard(pop),
  });
  avatarBtn.addEventListener('click', () => card.toggle());

  // ---------- dragging ----------
  let drag = null;
  let clickBlockedUntil = 0;

  // A link or a button under the pointer is not pressed by letting go of a drag.
  rail.addEventListener('click', (e) => {
    if (performance.now() < clickBlockedUntil) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  rail.addEventListener('dragstart', (e) => e.preventDefault());

  rail.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.isPrimary || drag) return;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, live: false, from: place };
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', cancelDrag);
  });

  function onMove(e) {
    if (e.pointerId !== drag?.id) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!drag.live) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) <= DRAG_PX) return;
      lift();
    }
    e.preventDefault();
    follow();
  }

  function lift() {
    const box = rail.getBoundingClientRect();
    drag.live = true;
    closePopovers();
    document.documentElement.classList.add('is-nav-dragging');
    zones.dataset.on = '';
    // Measured once as a pill: the size it is while it is carried.
    rail.dataset.shape = 'pill';
    rail.classList.add('is-dragging');
    drag.w = pillWidth();
    drag.h = 64;
    zones.style.setProperty('--zone-w', `${drag.w}px`);
    // A pill is held where it was taken; a rail becomes one centred on the pointer.
    const wasPill = drag.from !== 'left';
    drag.gx = wasPill ? drag.x0 - box.left : drag.w / 2;
    drag.gy = wasPill ? drag.y0 - box.top : drag.h / 2;
    const to = target();
    drag.dx = box.left - to.x;
    drag.dy = box.top - to.y;
    drag.t0 = reducedMotion.matches ? -Infinity : performance.now();
    try { rail.setPointerCapture(drag.id); } catch { /* the pointer is already gone */ }
    addEventListener('keydown', onKey, true);
    tick();
  }

  function pillWidth() {
    const item = parseFloat(getComputedStyle(rail).getPropertyValue('--item')) || 64;
    return 107 + items.length * item;
  }

  const target = () => ({
    x: Math.max(EDGE, Math.min(drag.x - drag.gx, document.documentElement.clientWidth - drag.w - EDGE)),
    y: Math.max(EDGE, Math.min(drag.y - drag.gy, innerHeight - drag.h - EDGE)),
  });

  function near() {
    if (drag.x < Math.min(DOCK_PX, innerWidth * 0.16)) return 'left';
    return target().y + drag.h / 2 < innerHeight / 2 ? 'top' : 'bottom';
  }

  function follow() {
    const to = near();
    if (to === drag.near) return;
    drag.near = to;
    for (const z of zones.children) z.toggleAttribute('data-near', z.dataset.zone === to);
  }

  // The distance from where it was lifted closes over LIFT_MS; after that it sits under the pointer.
  function tick() {
    if (!drag?.live) return;
    const t = Math.min(1, (performance.now() - drag.t0) / LIFT_MS);
    const left = (1 - t) ** 3;
    const to = target();
    rail.style.left = `${to.x + drag.dx * left}px`;
    rail.style.top = `${to.y + drag.dy * left}px`;
    drag.raf = requestAnimationFrame(tick);
  }

  function onUp(e) {
    if (e.pointerId !== drag?.id) return;
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (drag.live) end(near(), true);
    else end(null);
  }
  function cancelDrag() {
    if (drag) end(drag.live ? drag.from : null);
  }
  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancelDrag(); }
  }

  function end(to, moved) {
    const { id, raf, live: was } = drag;
    drag = null;
    cancelAnimationFrame(raf);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', cancelDrag);
    removeEventListener('keydown', onKey, true);
    if (!was) return;
    clickBlockedUntil = performance.now() + 80;
    try { rail.releasePointerCapture(id); } catch { /* released with the pointer */ }
    document.documentElement.classList.remove('is-nav-dragging');
    delete zones.dataset.on;
    rail.classList.remove('is-dragging');
    rail.style.left = '';
    rail.style.top = '';
    setPlace(to, { say: moved });
  }

  restore();
  // A window being resized moves the rail's parts with it, not after it.
  let settle = null;
  addEventListener('resize', () => {
    app.dataset.resizing = '';
    clearTimeout(settle);
    settle = setTimeout(() => { delete app.dataset.resizing; }, 120);
  });
  // Not on the first paint: it should be where it was left, not travel there.
  requestAnimationFrame(() => requestAnimationFrame(() => { app.dataset.ready = ''; }));

  return {
    /** The views it links to: [{ id, label, icon }]. */
    setItems(next) {
      items = next;
      rail.style.setProperty('--n', String(next.length));
      list.replaceChildren(...next.map((item, i) => h('a.rail-item', {
        href: `#/${item.id}`, 'data-id': item.id, 'data-label': item.label, 'aria-label': item.label, draggable: 'false', style: `--i: ${i}`,
      }, ico(item.icon, 20), h('span.rail-label', { 'aria-hidden': 'true' }, item.label))));
      paintTips();
    },
    setActive(id) {
      const at = items.findIndex((i) => i.id === id);
      [...list.children].forEach((a, i) => (i === at ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
      if (at >= 0) rail.style.setProperty('--active', String(at));
      cap.toggleAttribute('data-none', at < 0);
      if (id === 'settings') avatarBtn.setAttribute('aria-current', 'page');
      else avatarBtn.removeAttribute('aria-current');
    },
    setUser(user) {
      avatarBtn.replaceChildren(avatar(user), h('span.rail-label', { 'aria-hidden': 'true' }, user?.name || 'Your profile'));
      card.refresh();
    },
    closeCard: () => card.close({ focus: false }),
    refreshCard: () => card.refresh(),
    get place() { return place; },
  };
}
