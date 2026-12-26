/**
 * The dashboard under each application type: which workspaces a type shows (its
 * `features`), what it names them, and where a route to one it hides lands. The
 * types come from the catalog, all four listed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { ALL_APPLICATION_TYPES, getApplicationTypeConfig, listApplicationTypes } from '../../src/applicationTypes.js';
import { HOME, legacyViews, workspaces } from '../../web/dashboard/js/config.js';
import { routeTo, workspacesFor } from '../../web/dashboard/js/application-type.js';

const ALL = listApplicationTypes(ALL_APPLICATION_TYPES.map((t) => t.id));
const type = (id) => getApplicationTypeConfig(id, ALL);
const ids = (list) => list.map((ws) => ws.id);
const labels = (list) => list.map((ws) => ws.label);

// ---------- which workspaces, named how ----------

test('every workspace names a feature flag that every type declares', () => {
  for (const ws of workspaces) {
    assert.equal(typeof ws.feature, 'string', ws.id);
    for (const t of ALL) assert.equal(typeof t.features[ws.feature], 'boolean', `${t.id}.features.${ws.feature} for ${ws.id}`);
  }
  assert.deepEqual(Object.fromEntries(workspaces.map((ws) => [ws.id, ws.feature])), {
    'job-matches': 'jobMatches',
    'my-profiles': 'profiles',
    'answer-studio': 'vault',
    'cover-letter': 'coverLetter',
  });
});

test('Job: every workspace, exactly as config.js has it', () => {
  assert.deepEqual(workspacesFor(type('job'), workspaces), workspaces);
  assert.deepEqual(labels(workspacesFor(type('job'), workspaces)), ['Profile', 'Answer Studio', 'Cover Letter', 'Job Matches']);
  // The page a bare address opens is one of them.
  assert.ok(workspaces.some((ws) => ws.id === HOME));
});

test('Internship: the same four, under the same names', () => {
  assert.deepEqual(workspacesFor(type('internship'), workspaces), workspaces);
});

test('College: no Job Matches, and its own names for the writing workspaces', () => {
  const shown = workspacesFor(type('college'), workspaces);
  assert.deepEqual(ids(shown), ['my-profiles', 'answer-studio', 'cover-letter']);
  assert.deepEqual(labels(shown), ['Profile', 'Application Essays', 'Personal Statement']);
});

test('Scholarship: no Job Matches, and its own names for the writing workspaces', () => {
  const shown = workspacesFor(type('scholarship'), workspaces);
  assert.deepEqual(ids(shown), ['my-profiles', 'answer-studio', 'cover-letter']);
  assert.deepEqual(labels(shown), ['Profile', 'Essay Answers', 'Scholarship Essay']);
});

test('a feature a type turns off hides its workspace, whichever it is', () => {
  const job = type('job');
  const noVault = { ...job, features: { ...job.features, vault: false } };
  assert.deepEqual(ids(workspacesFor(noVault, workspaces)), ['my-profiles', 'cover-letter', 'job-matches']);
  const nothing = { ...job, features: Object.fromEntries(Object.keys(job.features).map((k) => [k, false])) };
  assert.deepEqual(workspacesFor(nothing, workspaces), []);
});

test('config.js is never rewritten by a type', () => {
  const before = structuredClone(workspaces);
  for (const t of ALL) workspacesFor(t, workspaces);
  assert.deepEqual(workspaces, before);
});

// ---------- routes ----------

test('a route to a workspace the type hides opens nothing, and says it was hidden', () => {
  const college = workspacesFor(type('college'), workspaces);
  assert.deepEqual(routeTo('job-matches', college, workspaces), { ws: null, hidden: true });
  // The popup's ?view=jobs becomes #/job-matches first (main.js), so it lands the same way.
  assert.deepEqual(routeTo(legacyViews.jobs, college, workspaces), { ws: null, hidden: true });
  assert.equal(routeTo('cover-letter', college, workspaces).ws.label, 'Personal Statement');
});

test('a route under Job opens its workspace; no id and unknown ids are not "hidden"', () => {
  const job = workspacesFor(type('job'), workspaces);
  assert.equal(routeTo('job-matches', job, workspaces).ws.id, 'job-matches');
  assert.deepEqual(routeTo('', job, workspaces), { ws: null, hidden: false });
  assert.deepEqual(routeTo('overview', job, workspaces), { ws: null, hidden: false });
  assert.deepEqual(routeTo('nonsense', job, workspaces), { ws: null, hidden: false });
});
