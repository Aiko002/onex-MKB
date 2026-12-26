import { HOME, legacyViews, workspaces } from './config.js';
import { routeTo, workspacesFor } from './application-type.js';
import { h } from './ui/dom.js';
import { initTooltips } from './ui/tooltip.js';
import { initHeader } from './shell/header.js';
import { initNav } from './shell/nav-rail.js';
import { toast } from './util.js';
import { installGlobalErrorHandlers } from '@app/logger.js';
import { DEFAULT_APPLICATION_TYPE, getApplicationTypeConfig } from '@app/applicationTypes.js';
import { getApplicationType, setApplicationType } from '@app/applicationTypeStorage.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const workspaceEl = $('workspace');
const SETTINGS = { id: 'settings', label: 'Settings', icon: 'settings' };

let user = null;            // this browser's: the active profile's name and email, and a picture (services.js)
let services = null;
let renderWorkspace = null;
let nav = null;
let header = null;
let view = null;            // the id on screen

// The application type this browser picked (getApplicationType(), stored on
// the website only: the extension keeps its own), and the workspaces it
// shows, named its way (js/application-type.js). Job until boot reads it.
let appType = getApplicationTypeConfig(DEFAULT_APPLICATION_TYPE);
let shown = workspacesFor(appType, workspaces);

// ---------- The user, wherever they show ----------

const watchers = new Set();

/** Reads the user again: after a save, a switch of profile, or a new picture. */
async function refreshUser() {
  user = await services.getCurrentUser();
  nav.setUser(user);
  for (const fn of watchers) fn(user);
}

// ---------- Routes (#/<id>; an empty hash is HOME) ----------

const routeId = () => decodeURIComponent(location.hash.replace(/^#\/?/, ''));
const home = () => shown.find((w) => w.id === HOME) ?? shown[0];

function renderRoute({ focus = false } = {}) {
  const id = routeId();
  const { ws, hidden } = routeTo(id, shown, workspaces);
  // A workspace the type turns off (a deep link, or the popup's ?view=jobs
  // under College) is the default page, and the address says so.
  if (hidden) history.replaceState(history.state, '', `${location.pathname}${location.search}#/`);
  const to = id === SETTINGS.id ? SETTINGS : ws ?? home();
  view = to.id;
  app.dataset.view = view;
  header.closeTips();
  scrollTo({ top: 0, behavior: 'instant' });
  renderWorkspace(workspaceEl, to, context);
  nav.setActive(view);
  document.title = `${to.label} — Onextap`;
  // A change of page is where a screen reader should start reading.
  if (focus && !workspaceEl.contains(document.activeElement)) workspaceEl.focus({ preventScroll: true });
}

// What a view gets from the shell (js/workspaces.js).
const context = {
  toast,
  getUser: () => user,
  /** Calls `fn(user)` now, if there is one, and after every change. → stop */
  watchUser(fn) {
    watchers.add(fn);
    if (user) fn(user);
    return () => watchers.delete(fn);
  },
  refreshUser,
  /** The application type's entry (src/applicationTypes.js): its labels, and which pages it has. */
  get applicationType() { return appType; },
  chooseType,
  syncToExtension: (payload) => services.syncToExtension(payload),
  /** A job handed over by the extension's page button, for the Cover Letter workspace. */
  takeCoverHandoff,
  updateAvatar: async (file) => {
    await services.updateAvatar(file);
    await refreshUser();
  },
};

// ---------- Application type ----------

/** A new type, everywhere at once and without a reload: the nav, and the open page under the type's names. */
async function chooseType(id) {
  if (!id || id === appType.id) return;
  try {
    await setApplicationType(id);
  } catch {
    toast('Couldn’t change what you’re applying for. Try again.', 'error');
    return;
  }
  appType = getApplicationTypeConfig(id);
  shown = workspacesFor(appType, workspaces);
  nav.setItems(shown);
  if (view) nav.setActive(view);
  toast(`Now set up for ${appType.shortLabel.toLowerCase()} applications.`);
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

// The extension's "Customize cover letter" button, on a job page, opens the
// dashboard with ?view=cover&handoff=<id>: a job the extension holds for the
// Cover Letter workspace, for one read (GET_COVER_HANDOFF).
const HANDOFF_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let coverHandoff = null;

/** The extension popup opens a workspace as ?view=vault|cover|jobs|profiles. */
function takeArrival() {
  const { view: name, handoff } = takeParams(['view', 'handoff']);
  if (handoff && HANDOFF_ID.test(handoff)) coverHandoff = handoff;
  const id = legacyViews[name] ?? (coverHandoff && legacyViews.cover);
  if (id && !location.hash.replace(/^#\/?/, '')) {
    history.replaceState(history.state, '', `${location.pathname}${location.search}#/${id}`);
  }
}

/** The handoff's id, once. */
function takeCoverHandoff() {
  const id = coverHandoff;
  coverHandoff = null;
  return id;
}

/** Tips, once, on a first visit. */
async function maybeShowTips() {
  if (await services.tipsSeen.get()) return;
  await services.tipsSeen.set();
  if (document.querySelector('dialog[open]') || scrollY > 0) return;
  // Not while someone is already typing.
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) return;
  header.openTips();
}

/** How many jobs match right now, for the profile card. The matcher loads only if Job Matches has not already. */
async function countMatches() {
  if (!shown.some((w) => w.id === 'job-matches')) return 0;
  const { engine } = await import('./jobmatch/engine.js');
  return engine.count();
}

// ---------- Boot ----------

function bootNote({ title, body }) {
  app.removeAttribute('aria-busy');
  workspaceEl.replaceChildren(h('div.empty.on-green', { role: 'alert' }, h('h1.h2', null, title), h('p', null, body)));
}

async function boot() {
  // The type first: the nav is drawn for it.
  try {
    appType = getApplicationTypeConfig(await getApplicationType());
  } catch {
    /* storage blocked: Job, as before there were types */
  }
  shown = workspacesFor(appType, workspaces);

  initTooltips();
  // The card's module reads the profile store, so it waits for the services below.
  let buildCard = null;
  nav = initNav({ app, profileCard: (pop) => buildCard?.({ pop, getUser: () => user, countMatches }) });
  nav.setItems(shown);
  nav.setUser(null);
  header = initHeader({ header: $('header'), actions: $('header-actions'), getView: () => view });
  $('skip').addEventListener('click', (e) => { e.preventDefault(); workspaceEl.focus(); });

  // Loaded here rather than at the top, so a failure shows a note instead of a blank page.
  try {
    let workspacesModule;
    let cardModule;
    [services, workspacesModule, cardModule] = await Promise.all([
      import('./services.js'),
      import('./workspaces.js'),
      import('./shell/profile-card.js'),
    ]);
    ({ renderWorkspace } = workspacesModule);
    buildCard = cardModule.buildProfileCard;
  } catch (error) {
    bootNote({ title: 'The dashboard couldn’t start.', body: 'Part of it failed to load. Reload the page.' });
    throw error;
  }

  // Before renderRoute(): a workspace makes a blank store if there is none.
  await services.restoreFromExtension();

  takeArrival();
  renderRoute();
  addEventListener('hashchange', () => renderRoute({ focus: true }));

  await refreshUser();
  app.removeAttribute('aria-busy');
  maybeShowTips();
}

// Uncaught errors and rejections go through the logger (redacted, kept for
// __onextapIssues() in the console), as they do in the popup.
installGlobalErrorHandlers();
boot();
