/**
 * The ten details the dashboard's Profile page asks for first
 * (web/dashboard/js/profile-fields.js): where the ones the stored profile has
 * no key for are kept, and how full a profile is said to be. And the tips,
 * which every page has three of.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { workspaces } from '../../web/dashboard/js/config.js';
import { tipsFor } from '../../web/dashboard/js/shell/tips.js';
import {
  AUTHORIZED_LABEL, PROFILE_FIELDS, SPONSOR_LABEL, WORK_AUTH, YEARS_LABEL,
  completeness, customValue, headline, isOwnField, letterCount, linkValue, webLink, withCustom, withLink, withWorkAuth, workAuth,
} from '../../web/dashboard/js/profile-fields.js';

test('a custom field is added, changed and taken out, and the others are left alone', () => {
  const other = { label: 'Visa status', value: 'Settled' };
  const added = withCustom({ customFields: [other] }, YEARS_LABEL, ' 6 ');
  assert.deepEqual(added, [other, { label: YEARS_LABEL, value: '6' }]);
  const changed = withCustom({ customFields: [other, { ...added[1], label: ` ${YEARS_LABEL.toUpperCase()} ` }] }, YEARS_LABEL, '7');
  assert.equal(customValue({ customFields: changed }, YEARS_LABEL), '7');
  assert.equal(changed.length, 2);
  assert.deepEqual(withCustom({ customFields: changed }, YEARS_LABEL, ''), [other]);
  assert.deepEqual(withCustom({}, YEARS_LABEL, ''), []);
  assert.deepEqual([isOwnField(added[1]), isOwnField(other), isOwnField(null)], [true, false, false]);
});

test('work authorization is one choice, kept as the two questions forms ask', () => {
  assert.equal(workAuth({}), '');
  for (const [choice, [authorized, sponsor]] of Object.entries(WORK_AUTH)) {
    const profile = { customFields: withWorkAuth({}, choice) };
    assert.equal(customValue(profile, AUTHORIZED_LABEL), authorized, choice);
    assert.equal(customValue(profile, SPONSOR_LABEL), sponsor, choice);
    assert.equal(workAuth(profile), choice);
    assert.deepEqual(withWorkAuth(profile, ''), [], 'leaving it blank stores nothing');
  }
});

test('a field someone added by hand under a name like it is the same field, and keeps its name', () => {
  const mine = [{ label: 'Require sponsorship', value: 'Yes' }, { label: 'Years of experience with Java', value: '3' }];
  assert.equal(workAuth({ customFields: mine }), 'sponsor');
  assert.deepEqual(withWorkAuth({ customFields: mine }, 'yes'), [
    { label: 'Require sponsorship', value: 'No' }, mine[1], { label: AUTHORIZED_LABEL, value: 'Yes' },
  ]);
  assert.deepEqual(mine.map(isOwnField), [true, false]);
  assert.equal(customValue({ customFields: mine }, YEARS_LABEL), '');
});

test('links are rows of urls, by type', () => {
  const profile = { urls: [{ type: 'LinkedIn', value: '' }, { type: 'GitHub', value: 'gh' }] };
  const next = { urls: withLink(profile, 'LinkedIn', 'linkedin.com/in/x') };
  assert.equal(linkValue(next, 'LinkedIn'), 'linkedin.com/in/x');
  assert.equal(linkValue(next, 'GitHub'), 'gh');
  assert.equal(linkValue({ urls: withLink(next, 'Portfolio', 'x.dev') }, 'Portfolio'), 'x.dev');
  assert.equal(linkValue(undefined, 'LinkedIn'), '');
});

test('webLink opens web addresses only', () => {
  assert.equal(webLink('linkedin.com/in/x'), 'https://linkedin.com/in/x');
  assert.equal(webLink('http://x.dev'), 'http://x.dev/');
  for (const bad of ['', null, 'javascript:alert(1)', 'data:text/html,x', 'x', 'mailto:a@b.co']) assert.equal(webLink(bad), null, String(bad));
});

test('completeness counts the ten, and the defaults do not count', () => {
  assert.equal(PROFILE_FIELDS.length, 10);
  for (const empty of [undefined, null, {}, { country: 'United States', countryCode: '+1', address: { country: 'United States' } }]) {
    assert.deepEqual([completeness(empty).percent, completeness(empty).missing.length], [0, 10]);
  }
  const full = {
    firstName: 'Ada', lastName: 'T', email: 'a@b.co', phone: '1', address: { city: 'Leeds' }, noticePeriod: '1 month',
    urls: [{ type: 'LinkedIn', value: 'x' }, { type: 'Portfolio', value: 'x' }],
    customFields: [{ label: YEARS_LABEL, value: '6' }, { label: AUTHORIZED_LABEL, value: 'Yes' }],
  };
  assert.deepEqual(completeness(full), { filled: 10, total: 10, percent: 100, missing: [] });
  assert.deepEqual(completeness({ ...full, phone: ' ' }).missing, [{ key: 'phone', label: 'Phone' }]);
});

test('headline and letterCount', () => {
  assert.equal(headline({ currentJob: { title: 'QA', company: 'Acme' } }), 'QA at Acme');
  assert.equal(headline({ currentJob: {}, experience: [{}, { title: 'Dev' }] }), 'Dev');
  assert.equal(headline(undefined), '');
  assert.equal(letterCount([{ body: 'x', variants: [{}, {}] }, { body: ' ' }]), 3);
  assert.equal(letterCount(undefined), 0);
});

test('every page has three tips of its own', () => {
  const pages = [...workspaces.map((ws) => ws.id), 'settings'];
  assert.equal(new Set(pages.map((id) => tipsFor(id))).size, pages.length);
  for (const id of pages) {
    const { title, tips } = tipsFor(id);
    assert.ok(title, id);
    assert.equal(tips.length, 3, id);
    for (const tip of tips) assert.ok(tip.title && tip.text, id);
  }
});
