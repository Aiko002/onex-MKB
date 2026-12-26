import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  experienceLabel, placeOf, collapseRoles, placesOf, placesSummary, relatedCounts, defaultCountries,
  phoneCountry, resumeCountries, placeAndWork, salaryText, salaryTop, postedText, fitReason, fitExplanation,
  freshFilters, typeOf, passes, findCards, activeFilters, sourceLabel,
} from '../../web/dashboard/js/jobmatch/view-model.js';

const job = (id, title, roles, extra = {}) => ({
  id, ats: 'greenhouse', slug: 'a', externalId: id, company: 'Acme', title, url: `https://x/${id}`, loc: null,
  countries: [], remote: 'unknown', posted: null, level: null, roles, groups: [], req: ['selenium'], pref: [],
  minYears: null, degree: null, hash: 'h', ...extra,
});

test('experienceLabel', () => {
  assert.equal(experienceLabel(4.5, 'mid'), '4.5 years, mid-level');
  assert.equal(experienceLabel(1, 'senior'), '1 year, senior level');
  assert.equal(experienceLabel(NaN, null), 'years unknown');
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

test('phoneCountry reads the calling code of the first international number', () => {
  const table = [
    ['Sam\nPune, India | sam@example.com | +91 90000 00002', 'IN'],
    ['+1 (510) 555-0147', 'US'],
    ['(+44) 20 7946 0000', 'GB'],
    ['0049 30 1234567', 'DE'],
    ['Marketing Manager, Acme London\n+91 98765 43210', 'IN'],
    ['+91 90000 00002\n2014 - 2018', 'IN'],
    ['Grew revenue +40 percent, +2,000,000 in sales', null],
    ['Phone (555) 010-0003, Toronto, Canada', null],
    ['Postcode 00144 Rome', null],
    ['', null],
  ];
  for (const [text, want] of table) assert.equal(phoneCountry(text), want, text);
  assert.equal(phoneCountry(undefined), null);
});

test('resumeCountries: the profile once edited, else the phone code, else anywhere', () => {
  const cv = 'Sam\nLondon, UK | +91 90000 00002';
  const profile = (autofillData) => ({ name: 'Default', autofillData });
  assert.deepEqual(resumeCountries(profile({ firstName: 'Sam', country: 'United States', address: { country: 'Canada' } }), cv), ['CA']);
  assert.deepEqual(resumeCountries(profile({ email: 'sam@example.com', country: 'United States' }), cv), ['US']);
  // Never edited (no name or email): its country is the editor's default, so the phone decides.
  assert.deepEqual(resumeCountries(profile({ country: 'United States', address: { country: 'United States' } }), cv), ['IN']);
  assert.deepEqual(resumeCountries(profile({ firstName: 'Sam' }), cv), ['IN']);
  assert.deepEqual(resumeCountries(null, cv), ['IN']);
  // No profile country and no international number: anywhere, whatever places the text names.
  assert.deepEqual(resumeCountries(profile({}), 'Sam\nMarketing Manager, Acme London, UK\n(555) 010-0003'), []);
  assert.deepEqual(resumeCountries(undefined, undefined), []);
});

test('relatedCounts leaves out what the other filters would hide', () => {
  const jobs = [job('1', 'Backend Dev', ['backend'], { remote: 'remote' }), job('2', 'Backend Engineer', ['backend'], { remote: 'onsite' })];
  const role = { id: 'backend', label: 'Backend', group: 'g', tier: 'adjacent', filter: { positive: ['backend'], negative: [] } };
  const prefs = { countries: [], remoteOk: false, remoteOnly: false, postedWithinDays: null, minScore: 50 };
  const counts = relatedCounts(jobs, { skills: ['selenium'], years: 5, level: 'senior' }, prefs, [role], (j) => j.remote === 'remote');
  assert.deepEqual([...counts], [['backend', 1]]);
});

// ---------- what a card says ----------

test('placeAndWork says where and how once', () => {
  assert.equal(placeAndWork({ loc: 'London, UK', remote: 'hybrid' }), 'London, UK · Hybrid');
  assert.equal(placeAndWork({ loc: 'Remote, UK', remote: 'remote' }), 'Remote, UK');
  assert.equal(placeAndWork({ loc: 'Leeds', remote: 'unknown' }), 'Leeds');
  assert.equal(placeAndWork({ loc: null, remote: 'remote' }), 'Remote');
});

test('salaryText never makes one up', () => {
  for (const salary of [undefined, null, '', '  ', {}, { min: 0 }, { min: NaN, max: 'lots' }]) assert.equal(salaryText({ salary }), null);
  assert.equal(salaryText({ salary: ' £50k ' }), '£50k');
  assert.match(salaryText({ salary: { min: 50000, max: 60000, currency: 'GBP' } }), /50.000 – .*60.000/);
  assert.match(salaryText({ salary: { min: 50000, currency: 'GBP' } }), /^From /);
  assert.doesNotMatch(salaryText({ salary: { min: 50000, max: 50000, currency: 'GBP' } }), /–/);
  assert.match(salaryText({ salary: { min: 5, currency: 'not a currency' } }), /5/);
  assert.equal(salaryTop({ salary: { min: 50000, max: 60000 } }), 60000);
  assert.equal(salaryTop({ salary: '£50k' }), null);
});

test('postedText', () => {
  const now = Date.parse('2026-12-23T01:00:00Z');
  const table = [
    ['2026-12-23', 'Today'], ['2026-12-24', 'Today'], ['2026-12-22', 'Yesterday'], ['2026-12-18', '5 days ago'],
    [null, null], ['', null], ['2026-13-45', null], ['last week', null],
  ];
  for (const [posted, want] of table) assert.equal(postedText(posted, now), want, String(posted));
  assert.match(postedText('2026-11-02', now), /2/);
  assert.doesNotMatch(postedText('2026-11-02', now), /2026/);
  assert.match(postedText('2025-11-02', now), /2025/);
});

const fit = (matched, missing, extra = {}) => ({ job: job('1', 'QA Engineer', [], extra), result: { matched, missing, tier: 'primary', flags: [], score: 90 } });

test('fitReason says the strongest true thing', () => {
  const me = { years: 6, level: 'senior' };
  assert.equal(fitReason(fit(['selenium'], []), me), 'You have the one skill it asks for: Selenium.');
  assert.equal(fitReason(fit(['selenium', 'java'], []), me), 'You have all 2 skills it asks for: Selenium and Java.');
  assert.match(fitReason(fit(['selenium'], ['java']), me), /^You have 1 of the 2 skills it asks for, including Selenium\.$/);
  assert.match(fitReason(fit([], ['java']), me), /asks for Java, which your resume does not list/);
  assert.match(fitReason(fit([], [], { minYears: 5 }), me), /Your 6 years cover the 5/);
  assert.match(fitReason(fit([], []), me), /few requirements/);
});

test('fitExplanation compares years only when both sides have them', () => {
  assert.match(fitExplanation(fit(['selenium'], ['java'], { minYears: 5 }), { years: 6 }), /1 of the 2 required skills\. It asks for 5 years and you have 6\.$/);
  assert.doesNotMatch(fitExplanation(fit(['selenium'], []), { years: 6 }), /years/);
  assert.doesNotMatch(fitExplanation(fit(['selenium'], [], { minYears: 5 }), { years: NaN }), /NaN|years/);
});

// ---------- filters ----------

test('typeOf reads the title, and does not assume full-time', () => {
  const table = [['QA Engineer', 'unstated'], ['QA Engineer (Contract)', 'contract'], ['Part-time Tester', 'part'], ['QA Intern', 'intern'], ['Internal Tools Engineer', 'unstated'], ['Contracts Manager', 'unstated']];
  for (const [title, want] of table) assert.equal(typeOf({ title }), want, title);
  assert.equal(typeOf({ title: 'Tester', level: 'intern' }), 'intern');
});

test('passes: each filter on its own, and none by default', () => {
  const j = job('1', 'QA Engineer', [], { loc: 'London, UK', remote: 'hybrid', level: 'principal' });
  const with_ = (patch) => passes(j, { ...freshFilters(), ...patch });
  assert.equal(with_({}), true);
  assert.deepEqual([with_({ work: ['hybrid'] }), with_({ work: ['remote'] })], [true, false]);
  assert.deepEqual([with_({ levels: ['staff'] }), with_({ levels: ['senior'] })], [true, false]);
  assert.deepEqual([with_({ types: ['unstated'] }), with_({ types: ['part'] })], [true, false]);
  assert.deepEqual([with_({ sources: ['greenhouse'] }), with_({ sources: ['lever'] })], [true, false]);
  assert.deepEqual([with_({ city: ' london ' }), with_({ city: 'Leeds' })], [true, false]);
  // No pay on the posting: it cannot be said to clear a minimum.
  assert.equal(with_({ salaryMin: 1000 }), false);
  assert.equal(passes({ ...j, salary: { max: 2000 } }, { ...freshFilters(), salaryMin: 1000 }), true);
});

test('findCards applies them all, best first', () => {
  const roles = [{ id: 'qa', label: 'QA', group: 'g', tier: 'primary', filter: { positive: ['qa'], negative: [] } }];
  const me = { skills: ['selenium'], years: 5, level: 'senior' };
  const jobs = [job('1', 'QA One', ['qa'], { remote: 'remote', req: ['selenium', 'java', 'sql'] }), job('2', 'QA Two', ['qa'], { remote: 'remote' }), job('3', 'QA Three', ['qa'], { remote: 'onsite' })];
  const cards = findCards(jobs, me, roles, { ...freshFilters(), work: ['remote'] });
  assert.ok(cards.every((c) => c.job.remote === 'remote'));
  assert.equal(cards[0].job.id, '2');
  assert.deepEqual(cards.map((c) => c.result.score), cards.map((c) => c.result.score).toSorted((a, b) => b - a));
});

test('activeFilters: a chip each, and each one takes only itself away', () => {
  assert.deepEqual(activeFilters(freshFilters()), []);
  const on = { ...freshFilters(), countries: ['GB'], work: ['remote', 'hybrid'], minScore: 80, postedWithinDays: 7, city: 'Leeds', salaryMin: 50000, types: ['part'], sources: ['lever'], levels: ['senior'], remoteOk: true };
  const chips = activeFilters(on);
  assert.equal(chips.length, 11);
  assert.equal(new Set(chips.map((c) => c.id)).size, chips.length);
  for (const chip of chips) assert.equal(activeFilters(chip.without).some((c) => c.id === chip.id), false, chip.id);
  assert.deepEqual(chips.find((c) => c.id === 'work:remote').without.work, ['hybrid']);
  assert.equal(sourceLabel('lever'), 'Lever');
});
