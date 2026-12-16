import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  experienceLabel, matchTone, placeOf, collapseRoles, placesOf, placesSummary, relatedCounts, defaultCountries,
} from '../../web/dashboard/js/jobmatch/view-model.js';

const job = (id, title, roles, extra = {}) => ({
  id, ats: 'greenhouse', slug: 'a', externalId: id, company: 'Acme', title, url: `https://x/${id}`, loc: null,
  countries: [], remote: 'unknown', posted: null, level: null, roles, groups: [], req: ['selenium'], pref: [],
  minYears: null, degree: null, hash: 'h', ...extra,
});

test('experienceLabel', () => {
  assert.equal(experienceLabel(4.5, 'mid', true), '4.5 yrs · Mid-level (detected)');
  assert.equal(experienceLabel(1, 'senior', false), '1 yr · Senior');
  assert.equal(experienceLabel(NaN, null, false), 'Years unknown · Level unknown');
});

test('matchTone', () => {
  assert.deepEqual([64, 65, 79, 80].map(matchTone), [undefined, 'olive', 'olive', 'ink']);
});

test('placeOf', () => {
  assert.equal(placeOf({ loc: ' Manila ', remote: 'onsite' }), 'Manila');
  assert.equal(placeOf({ loc: '  ', remote: 'remote' }), 'Remote');
  assert.equal(placeOf({ loc: null, remote: 'onsite' }), 'Location not stated');
});

test('collapseRoles keeps the first match per company + title, in first-seen order', () => {
  const a = { job: job('1', 'QA Engineer', []), result: { score: 90 } };
  const b = { job: job('2', 'Dev', []), result: { score: 80 } };
  const c = { job: job('3', 'QA  engineer', [], { company: 'acme ' }), result: { score: 70 } };
  const cards = collapseRoles([a, b, c]);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].job, a.job);
  assert.equal(cards[0].result, a.result);
  assert.deepEqual(cards[0].jobs, [a.job, c.job]);
  assert.equal(cards[1].job, b.job);
});

test('placesOf and placesSummary', () => {
  const jobs = [job('1', 'T', [], { loc: 'Manila' }), job('2', 'T', [], { loc: 'Manila' }), job('3', 'T', [], { loc: 'Cebu' })];
  const card = { job: jobs[0], jobs };
  assert.deepEqual(placesOf(card), [{ place: 'Manila', url: 'https://x/1' }, { place: 'Cebu', url: 'https://x/3' }]);
  assert.equal(placesSummary(card), 'Manila + 1 more');
  assert.equal(placesSummary({ jobs: [jobs[2]] }), 'Cebu');
});

test('relatedCounts counts cards, not jobs', () => {
  const jobs = [
    job('1', 'Backend Engineer', ['backend']),
    job('2', 'Backend Engineer', ['backend'], { company: 'ACME' }), // same card as 1
    job('3', 'Backend Dev', ['backend'], { company: 'Zed' }),
    job('4', 'Manual Tester', ['qa_manual']),
  ];
  const candidate = { skills: ['selenium'], years: 5, level: 'senior' };
  const prefs = { countries: [], remoteOk: false, remoteOnly: false, postedWithinDays: null, minScore: 50 };
  const role = (id, label, tier) => ({ id, label, group: 'g', tier, filter: { positive: [id], negative: [] } });
  const counts = relatedCounts(jobs, candidate, prefs, [role('backend', 'Backend Engineer', 'adjacent'), role('qa_manual', 'Manual QA', 'secondary')]);
  assert.deepEqual([...counts], [['backend', 2], ['qa_manual', 1]]);
});

test('defaultCountries', () => {
  assert.deepEqual(defaultCountries('GB', 'en-IN'), ['GB']);
  assert.deepEqual(defaultCountries(null, 'en-IN'), ['IN']);
  assert.deepEqual(defaultCountries(null, 'en'), ['US']);
  assert.deepEqual(defaultCountries(null, 'not a tag!!'), []);
  assert.deepEqual(defaultCountries('gb', 'en-IN'), ['IN']);
});
