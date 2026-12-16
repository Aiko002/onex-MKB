import { plans, workspaces, legacyViews } from './config.js';
import { routeTo, TYPE_ICONS, workspacesFor } from './application-type.js';
import { initCursor } from './cursor.js';
import { initDock } from './dock.js';
import { hydrateIcons, icon } from './icons.js';
import { reducedMotion, riseWords } from './motion.js';
import { initSettings } from './settings.js';
import { toast, transition } from './util.js';
import { h } from './ui/dom.js';
import { installGlobalErrorHandlers } from '@app/logger.js';
import { APPLICATION_TYPES, DEFAULT_APPLICATION_TYPE, getApplicationTypeConfig, hasTypeChoice } from '@app/applicationTypes.js';
import { getApplicationType, setApplicationType } from '@app/applicationTypeStorage.js';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

const $ = (id) => document.getElementById(id);
const app = $('app');
const nav = $('nav');
const workspaceEl = $('workspace');

let user = null;
let services = null;
let renderWorkspace = null;
let clearWorkspace = null;
let dock = null;

// The application type this browser picked (getApplicationType(), stored on
// the website only: the extension keeps its own), and the workspaces it
// shows, named its way (js/application-type.js). Job until boot reads it.
let appType = getApplicationTypeConfig(DEFAULT_APPLICATION_TYPE);
let shown = workspacesFor(appType, workspaces);
// Whether the first route has been drawn (the workspaces' modules are loaded).
let routed = false;

// ---------- Profile ----------

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('') || '·';
}

function renderUser() {
  const values = {
    name: user.name,
    email: user.email,
    plan: plans.find((p) => p.id === user.plan)?.name ?? '',
  };
  app.querySelectorAll('[data-bind]').forEach((el) => {
    el.textContent = values[el.dataset.bind] ?? '';
  });
  $('plan-tag').dataset.plan = user.plan;

  const avatar = $('avatar');
  if (user.avatarUrl) {
    const img = new Image();
    img.src = user.avatarUrl;
    img.alt = '';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { avatar.textContent = initials(user.name); };
    avatar.replaceChildren(img);
  } else {
    avatar.textContent = initials(user.name);
  }
  avatar.setAttribute('aria-label', `${user.name}'s avatar`);
  avatar.setAttribute('role', 'img');

  const first = user.name.split(' ')[0];
  const isNew = user.createdAt && Date.now() - new Date(user.createdAt).getTime() < 24 * 60 * 60 * 1000;
  $('tagline').textContent = isNew
    ? `Welcome, ${first}. Start with your profile — it’s what Onextap fills in for you.`
    : `Welcome back, ${first}. Pick up where you left off.`;
}

// ---------- Navigation + routing (#/<workspace-id>, empty hash = dashboard) ----------

// Each item's label
// carries an italic twin for the home cards' hover roll (aria-hidden, so the
// name is read once). Only the type's workspaces; the home view lays out one
// card column per workspace (--cards).
function renderNav() {
  nav.style.setProperty('--cards', String(shown.length));
  nav.innerHTML = '<span class="nav-thumb" aria-hidden="true"></span>' + shown
    .map((item, n) => {
      return `<a class="nav-link" href="#/${item.id}" data-id="${item.id}" aria-label="${item.label}" data-tip="${item.label}"
                 style="view-transition-name: nav-${item.id}; --n: ${n}">
                ${icon(item.icon, 20)}<span class="nav-label"><span class="nav-word">${item.label}</span><span class="nav-word nav-word-alt" aria-hidden="true">${item.label}</span></span>
              </a>`;
    })
    .join('');
}

// Slides the dock's citrine thumb to the open workspace. `instant` places it
// without the slide: when the dock has just appeared, or the layout changed.
function moveThumb({ instant = false } = {}) {
  const active = nav.querySelector('.nav-link[aria-current="page"]');
  if (!active || app.dataset.view !== 'workspace') return;
  if (instant) nav.classList.add('is-placing');
  nav.style.setProperty('--thumb-y', `${active.offsetTop}px`);
  nav.style.setProperty('--thumb-h', `${active.offsetHeight}px`);
  if (instant) {
    nav.offsetHeight; // commit the new place before transitions come back
    nav.classList.remove('is-placing');
  }
}

const routeId = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''));
const routeView = () => (routeTo(routeId(), shown, workspaces).ws ? 'workspace' : 'home');

/** How the workspace sheet is dealt for a move between views (the CSS reads it). */
const moveKind = (from, to) => (from === 'home' ? (to === 'workspace' ? 'enter' : '') : to === 'workspace' ? 'swap' : 'leave');

function renderRoute() {
  const { ws, hidden } = routeTo(routeId(), shown, workspaces);
  // A workspace the type turns off (a deep link, or the popup's ?view=jobs
  // under College) is the home view, and the address says so.
  if (hidden) history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
  const dockAppears = app.dataset.view !== 'workspace';
  routed = true;
  app.dataset.view = ws ? 'workspace' : 'home';

  nav.querySelectorAll('.nav-link').forEach((link) => {
    const active = link.dataset.id === ws?.id;
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });

  if (ws) renderWorkspace(workspaceEl, ws, context);
  else clearWorkspace(workspaceEl);
  document.title = ws ? `${ws.label} — Onextap` : 'Dashboard — Onextap';
  dock.refresh();
  moveThumb({ instant: dockAppears });
}

// What a workspace view gets from the shell (js/workspaces.js).
const context = {
  toast,
  getUser: () => user,
  /** The application type's entry (src/applicationTypes.js): its labels, and what the AI is asked for. */
  get applicationType() { return appType; },
  setCredits() {},
  getCredits: async () => null,
  syncToExtension: (payload) => services.syncToExtension(payload),
  get hasExtension() { return services.hasExtension(); },
  /** The profile's name stands in for the account's when the account has none. */
  onProfileSaved(profile) {
    if (!user || user.nameFromAccount) return;
    const name = [profile?.firstName, profile?.lastName].map((s) => String(s || '').trim()).filter(Boolean).join(' ');
    if (name && name !== user.name) {
      user.name = name;
      renderUser();
    }
  },
};

// ---------- Settings actions ----------

const avatarInput = $('avatar-input');

const actions = {
  'application-type': (item) => chooseType(item?.dataset.type),
  'change-avatar': () => avatarInput.click(),
};

avatarInput.addEventListener('change', async () => {
  const file = avatarInput.files[0];
  avatarInput.value = '';
  if (!file || !user) return;
  if (!file.type.startsWith('image/')) return toast('Please choose an image file.', 'error');
  if (file.size > MAX_AVATAR_BYTES) return toast('Images must be 5 MB or smaller.', 'error');
  try {
    user.avatarUrl = await services.updateAvatar(file, user.id);
    renderUser();
    toast('Avatar updated. It’s kept on this device.');
  } catch (error) {
    toast(error?.message || 'Couldn’t update your avatar. Try again.', 'error');
  }
});

// ---------- Top bar: the tour again ----------

$('hints').addEventListener('click', async () => {
  if (document.querySelector('.tour')) return;
  const { startTour } = await import('./tour.js');
  startTour({ workspaces: shown });
});

// ---------- Application type ----------

// The picker: radio rows in the settings menu, built only while more than one
// type is listed (hasTypeChoice(); with Job alone there is nothing to choose,
// and no picker in the page). The menu rather than the topbar or Overview:
// it is reachable from every view, inside a workspace too, and the type is
// chosen rarely and kept on this device, like the avatar beside it, so it
// does not take the topbar's room on a phone. The menu's keyboard handling
// covers the rows (settings.js).
function renderTypePicker() {
  if (!hasTypeChoice()) return;
  const group = h('div.menu-group', { id: 'type-picker', role: 'group', 'aria-labelledby': 'type-picker-caption' },
    h('span.label.menu-caption', { id: 'type-picker-caption' }, 'Applying for'),
    APPLICATION_TYPES.map((t) => h('button', {
      type: 'button',
      role: 'menuitemradio',
      'aria-checked': String(t.id === appType.id),
      'data-action': 'application-type',
      'data-type': t.id,
      'data-icon': TYPE_ICONS[t.id] || 'briefcase',
    }, t.label)));
  $('settings-menu').prepend(group, h('div.menu-sep', { role: 'separator' }));
}

/** The page's own words for the type's documents, and the picker's tick. */
function renderTypeCopy() {
  document.querySelectorAll('[data-type-label="documents"]').forEach((el) => {
    el.textContent = appType.documentLabel.toLowerCase();
  });
  document.querySelectorAll('#type-picker [role="menuitemradio"]').forEach((el) => {
    el.setAttribute('aria-checked', String(el.dataset.type === appType.id));
  });
}

async function chooseType(id) {
  if (!id || id === appType.id) return;
  try {
    await setApplicationType(id);
  } catch {
    toast('Couldn’t change what you’re applying for. Try again.', 'error');
    return;
  }
  applyType(getApplicationTypeConfig(id));
  toast(`Now set up for ${appType.shortLabel.toLowerCase()} applications.`);
}

/**
 * A new type, everywhere at once and without a reload: the nav and the home
 * cards, the open workspace (mounted again, under the type's names; Overview
 * if the type hides it), and the page's words.
 */
function applyType(type) {
  const from = app.dataset.view;
  appType = type;
  shown = workspacesFor(type, workspaces);
  renderTypeCopy();
  if (!routed) {
    renderNav();
    return;
  }
  transition(() => {
    renderNav();
    renderRoute();
  }, moveKind(from, routeView()));
}

// ---------- Arriving with something to do ----------

// Query parameters that only ever mean something on arrival, and go once read.
function takeParams(names) {
  const url = new URL(location.href);
  const out = {};
  for (const name of names) {
    if (url.searchParams.has(name)) {
      out[name] = url.searchParams.get(name);
      url.searchParams.delete(name);
    }
  }
  if (Object.keys(out).length) history.replaceState(history.state, '', url);
  return out;
}

/** The extension popup opens a workspace as ?view=vault|cover|jobs|profiles. */
function applyLegacyView() {
  const { view } = takeParams(['view']);
  const id = view && legacyViews[view];
  if (id && !location.hash.replace(/^#\/?/, '')) {
    history.replaceState(history.state, '', `${location.pathname}${location.search}#/${id}`);
  }
}

async function maybeStartTour() {
  const seen = await services.tourSeen.get();
  if (seen) return;
  if (routeView() !== 'home') return;
  const { startTour } = await import('./tour.js');
  setTimeout(() => startTour({ onDone: () => services.tourSeen.set(), workspaces: shown }), reducedMotion.matches ? 0 : 1400);
}

// ---------- Boot ----------

function bootNote({ title, body, action }) {
  app.setAttribute('aria-busy', 'false');
  document.body.append(h('div.boot-note', { role: 'alert' }, h('h2', null, title), body && h('p', null, body), action));
}

async function boot() {
  // The type first: the nav and the picker are drawn for it.
  try {
    appType = getApplicationTypeConfig(await getApplicationType());
  } catch {
    /* storage blocked: Job, as before there were types */
  }
  shown = workspacesFor(appType, workspaces);
  renderTypePicker();
  renderTypeCopy();

  hydrateIcons();
  renderNav();

  dock = initDock({
    app,
    dock: $('dock'),
    handle: $('dock-bar'),
    resizer: $('dock-resize'),
    hints: [...document.querySelectorAll('.snap-hint')],
  });

  initSettings({
    root: $('settings'),
    trigger: $('settings-trigger'),
    menu: $('settings-menu'),
    onAction: (name, item) => actions[name]?.(item),
  });
  // The sidebar's menu: dock.js acts on its rows; this only opens and closes it.
  initSettings({ root: $('dock-menu'), trigger: $('dock-menu-trigger'), menu: $('dock-menu-list'), onAction: () => {} });

  initCursor(app);

  // Loaded here rather than at the top, so a failure shows a note instead of a blank page.
  try {
    let workspacesModule;
    [services, workspacesModule] = await Promise.all([
      import('./services.js'),
      import('./workspaces.js'),
    ]);
    ({ renderWorkspace, clearWorkspace } = workspacesModule);
  } catch (error) {
    bootNote({
      title: 'The dashboard couldn’t start.',
      body: 'Its modules failed to load. Reload the page.',
    });
    throw error;
  }

  // Before renderRoute(): a workspace makes a blank store if there is none.
  await services.restoreFromExtension();

  applyLegacyView();

  renderRoute();
  // The kind of move tells the CSS how to deal the workspace sheet.
  addEventListener('hashchange', () => transition(renderRoute, moveKind(app.dataset.view, routeView())));
  // The nav changes size on a window resize, a font load, and the dock's collapse or hover: the thumb follows.
  new ResizeObserver(() => moveThumb({ instant: true })).observe(nav);

  user = await services.getCurrentUser();
  renderUser();
  app.removeAttribute('aria-busy');

  // The entrance, once: the name rises word by word, the rest follows on a stagger.
  if (!reducedMotion.matches && app.dataset.view === 'home') {
    app.classList.add('is-entering');
    riseWords(app.querySelector('.user-name'), { delay: 150, restore: true });
    setTimeout(() => app.classList.remove('is-entering'), 1800);
  }

  maybeStartTour();
}

// Uncaught errors and rejections go through the logger (redacted, kept for
// __onextapIssues() in the console), as they do in the popup.
installGlobalErrorHandlers();
boot();
