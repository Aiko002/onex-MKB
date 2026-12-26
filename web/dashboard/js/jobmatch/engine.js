import { storage } from '../util.js';
import { indexBaseUrl, loadIndex } from './index-data.js';
import { defaultCountries, findCards, freshFilters, matcherPrefs, passes, relatedCounts, resumeCountries } from './view-model.js';
import { ROLES, buildCandidate, fromProfile, fromResume } from '@app/jobmatch/index.js';
import { listResumes, loadResumeStore } from '@app/resumeStore.js';
import { loadProfileStore } from '@app/profileStore.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('job-match');

// The match, for the life of the page. A resume (a resume or a profile) becomes a
// candidate, the static job index is loaded for the switched-on roles'
// groups, and the matcher (src/jobmatch/) runs here in the browser. Job
// Matches shows it, Cover Letter picks from it, and the profile card counts
// it, so leaving Job Matches and coming back loses neither filters nor roles.
// Nothing here logs the resume, the skills, the profile or job text: counts only.

const SOURCE_KEY = 'dashboard.jobmatch.source';

const resumeKey = (r) => (r ? `r|${r.id}|${r.sourceHash || ''}|${r.parsedAt || ''}` : '');
const profileKey = (id, p) => (p ? `p|${id}|${JSON.stringify(p.autofillData ?? {})}` : '');
export const customId = (text) => buildCandidate({}, { customRoles: [text] }).roles.primary.find((r) => r.custom)?.id;

const listeners = new Set();
const loads = new Map();        // loadIndex promises by sorted groups, so a filter change does not refetch the manifest

let source = storage.get(SOURCE_KEY, 'resume') === 'profile' ? 'profile' : 'resume';
let resume = null;
let resumes = [];
let profileStore = null;
let profileId = null;
let inputKey = null;            // what `input` was built from; a rename must not reset the roles
let input = null;
let overrides = {};
let added = [];
let customs = [];
let off = new Set();
let relOn = new Set();
let runSeq = 0;
let syncSeq = 0;
let first = null;               // the first sync()

const state = {
  /** 'boot' | 'no-cv' | 'no-roles' | 'loading' | 'ready' | 'error' */
  status: 'boot',
  cand: null,
  onRoles: [],
  filters: freshFilters(),
  jobs: [],
  cards: [],
  counts: null,                 // related role id → jobs it would add; null while counting
  generatedAt: null,
};

function emit() {
  for (const fn of listeners) fn(state);
}
function set(patch) {
  Object.assign(state, patch);
  emit();
}

// ---------- the resume ----------

/** Re-reads the resume and profile stores, and matches again if what it matches on has changed. */
async function sync() {
  const my = ++syncSeq;
  const [store, profiles] = await Promise.all([
    loadResumeStore(),
    loadProfileStore().catch((e) => { log.warn('profiles unreadable', { errName: e?.name }); return null; }),
  ]);
  if (my !== syncSeq) return;
  resumes = listResumes(store);
  const id = store?.activeResumeId;
  resume = id && store?.resumes?.[id] ? { id, ...store.resumes[id] } : null;
  profileStore = profiles;
  if (profileStore && !profileStore.profiles[profileId]) profileId = profileStore.activeProfileId;

  const profile = profileStore?.profiles?.[profileId] ?? null;
  const key = source === 'resume' ? resumeKey(resume) : profileKey(profileId, profile);
  if (key === inputKey) { emit(); return; }
  inputKey = key;
  setInput(source === 'resume' ? resume && fromResume(resume) : profile && fromProfile(profile));
}

function setInput(next) {
  input = next || null;
  overrides = {};
  added = [];
  customs = [];
  off = new Set();
  relOn = new Set();
  if (input) {
    // The country the resume's own heading names (src/jobmatch/candidate.js), else the
    // active profile's, else the resume phone's calling code, else anywhere.
    const countries = source === 'resume'
      ? (input.country ? [input.country] : resumeCountries(profileStore?.profiles?.[profileStore.activeProfileId] ?? null, input.text))
      : defaultCountries(input.country, navigator.language);
    state.filters = { ...state.filters, countries };
  }
  match();
}

// ---------- the run ----------

function match() {
  if (!input) {
    runSeq += 1;
    set({ status: 'no-cv', cand: null, onRoles: [], cards: [], jobs: [], counts: null });
    return;
  }
  const cand = buildCandidate(input, { ...overrides, roles: { add: added }, customRoles: customs });
  const onRoles = [...cand.roles.primary.filter((r) => !off.has(r.id)), ...cand.roles.related.filter((r) => relOn.has(r.id))];
  Object.assign(state, { cand, onRoles });
  run();
}

function load(base, groups) {
  const key = [...groups].sort().join(',');
  if (!loads.has(key)) {
    const pending = loadIndex(base, groups);
    loads.set(key, pending);
    pending.catch(() => loads.delete(key));
  }
  return loads.get(key);
}

async function run() {
  const my = ++runSeq;
  const stale = () => my !== runSeq;
  const { cand, onRoles } = state;
  if (!onRoles.length) { set({ status: 'no-roles', cards: [] }); return; }
  const groups = [...new Set(onRoles.map((r) => r.group))];
  const base = indexBaseUrl(location.search, import.meta.env.VITE_JOBS_INDEX_URL);
  // Cached shards answer at once: "loading" only shows when the load takes a moment.
  const wait = setTimeout(() => { if (!stale()) set({ status: 'loading' }); }, state.status === 'ready' ? 200 : 0);
  let loaded;
  try {
    loaded = await load(base, groups);
  } catch (e) {
    clearTimeout(wait);
    if (stale()) return;
    log.warn('job index load failed', { errName: e?.name });
    set({ status: 'error', cards: [] });
    return;
  }
  clearTimeout(wait);
  if (stale()) return;

  const t0 = performance.now();
  // shortcut: scoring runs on the main thread (measured in the browser: ~100 ms for 50k jobs with every related role on, ~55 ms more for the role counts), move it to a Worker if a loaded set passes ~100k jobs.
  const cards = findCards(loaded.jobs, cand, onRoles, state.filters);
  log.info('matched', { jobs: loaded.jobs.length, cards: cards.length, ms: Math.round(performance.now() - t0) });
  set({ status: 'ready', jobs: loaded.jobs, cards, generatedAt: loaded.manifest?.generatedAt ?? null });

  // The related roles count jobs in other groups too (shards already loaded are memoised).
  try {
    const all = await load(base, [...new Set([...groups, ...cand.roles.related.map((r) => r.group)])]);
    if (stale()) return;
    set({ counts: relatedCounts(all.jobs, cand, matcherPrefs(state.filters), cand.roles.related, (j) => passes(j, state.filters)) });
  } catch (e) {
    log.warn('related counts failed', { errName: e?.name });
  }
}

// ---------- what the views use ----------

export const engine = {
  state,
  /** Calls `fn(state)` after every change. → stop */
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  sync: () => (first = sync()),
  retry: () => match(),

  /** How many cards there are now, once there is an answer. */
  async count() {
    await (first ??= sync());
    if (state.status === 'boot' || state.status === 'loading') {
      await new Promise((resolve) => {
        const stop = engine.subscribe((s) => { if (s.status !== 'boot' && s.status !== 'loading') { stop(); resolve(); } });
      });
    }
    return state.cards.length;
  },

  // The resume.
  get source() { return source; },
  get resume() { return resume; },
  get resumes() { return resumes; },
  get profiles() { return profileStore; },
  get profileId() { return profileId; },
  get overridden() { return overrides.years !== undefined || overrides.level !== undefined; },
  /** What the matching is based on, by name; '' when there is nothing. */
  get cvName() {
    return source === 'resume' ? resume?.name || '' : profileStore?.profiles?.[profileId]?.name || '';
  },
  setSource(next) {
    source = next;
    storage.set(SOURCE_KEY, next);
    return (first = sync());
  },
  setProfile(id) { profileId = id; return (first = sync()); },
  setExperience(patch) { overrides = { ...overrides, ...patch }; match(); },
  resetExperience() { overrides = {}; match(); },

  // Roles.
  isOn: (id) => state.onRoles.some((r) => r.id === id),
  isRemovable: (id) => added.includes(id) || customs.some((c) => customId(c) === id),
  toggleRole(id) {
    const own = state.cand.roles.primary.some((r) => r.id === id) ? off : relOn;
    if (!own.delete(id)) own.add(id);
    match();
  },
  addRole(text) {
    const t = text.toLowerCase();
    const role = ROLES.find((r) => r.label.toLowerCase() === t || r.id.toLowerCase() === t);
    if (!role) {
      if (!customs.some((c) => c.toLowerCase() === t)) customs.push(text);
    } else if (state.cand.roles.related.some((r) => r.id === role.id)) {
      relOn.add(role.id);
    } else {
      if (!state.cand.roles.primary.some((r) => r.id === role.id) && !added.includes(role.id)) added.push(role.id);
      off.delete(role.id);
    }
    match();
  },
  removeRole(id) {
    added = added.filter((a) => a !== id);
    customs = customs.filter((c) => customId(c) !== id);
    off.delete(id);
    match();
  },
  catalogue: ROLES,

  // Filters.
  setFilters(next) { state.filters = next; match(); },
  /** How many cards `filters` would leave, without applying them. */
  preview: (filters) => (state.cand && state.onRoles.length ? findCards(state.jobs, state.cand, state.onRoles, filters).length : 0),

  // What the AI actions are asked about (ws/job-actions.js); called when pressed.
  explainCandidate: () => ({ ...input, years: state.cand?.years, level: state.cand?.level }),
  tailorResume: () => (source === 'resume' ? resume : { cvText: input?.text, parsed: input }),
};

