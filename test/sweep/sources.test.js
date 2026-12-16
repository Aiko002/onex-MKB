// ATS sources: normalize() against trimmed live responses (test/fixtures/ats)
// and fetchBoard() against a fake http client. No network.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SOURCES } from '../../sweep/sources/index.js';
import { greenhouse } from '../../sweep/sources/greenhouse.js';
import { lever } from '../../sweep/sources/lever.js';
import { ashby } from '../../sweep/sources/ashby.js';
import { htmlToText } from '../../sweep/html.js';

const fixture = (name) => {
  const data = JSON.parse(readFileSync(new URL(`../fixtures/ats/${name}.json`, import.meta.url), 'utf8'));
  return data.jobs ?? data;
};
const find = (list, id) => list.find((p) => String(p.id) === id);

function assertValid(job, label) {
  assert.deepEqual(Object.keys(job).sort(),
    ['company', 'countryHints', 'externalId', 'html', 'loc', 'locationRaw', 'posted', 'title', 'url', 'workplace'], label);
  assert.ok(job.externalId && job.title.length <= 300 && job.title === job.title.trim(), label);
  assert.ok(['http:', 'https:'].includes(new URL(job.url).protocol), label);
  assert.ok(job.html.length > 0 && job.locationRaw.length <= 1000, label);
  assert.ok(job.loc === null || (job.loc.length > 0 && job.loc.length <= 200), label);
  assert.match(job.posted, /^\d{4}-\d{2}-\d{2}$/, label);
}

test('SOURCES holds the three sources', () => {
  assert.deepEqual(SOURCES, { greenhouse, lever, ashby });
});

test('every fixture posting normalises to a valid record', () => {
  for (const [source, name] of [[greenhouse, 'greenhouse-figma'], [greenhouse, 'greenhouse-stripe'],
    [lever, 'lever-spotify'], [lever, 'lever-paytm'], [ashby, 'ashby-notion'], [ashby, 'ashby-ramp']]) {
    for (const p of fixture(name)) assertValid(source.normalize(p), `${name} ${p.id}`);
  }
});

test('greenhouse: Figma fields, html decoded once, first_published, no offices fallback', () => {
  const job = greenhouse.normalize(find(fixture('greenhouse-figma'), '6224661004'));
  assert.equal(job.title, 'Manager, Software Engineering - External Platform');
  assert.equal(job.company, 'Figma');
  assert.equal(job.loc, 'New York, NY • United States');
  assert.equal(job.locationRaw, 'New York, NY • United States');
  assert.equal(job.posted, '2026-10-19');
  assert.equal(job.workplace, null);
  assert.deepEqual(job.countryHints, []);
  assert.match(job.html, /<p>/);
  assert.doesNotMatch(job.html, /&lt;/);
  assert.match(htmlToText(job.html), /Figma is growing our team of passionate creatives and builders/);
  const base = { id: 1, title: 'T', absolute_url: 'https://e.co/1', content: '&amp;lt;b&amp;gt;', offices: [{ name: 'Canada' }] };
  assert.equal(greenhouse.normalize(base).html, '&lt;b&gt;');
  assert.equal(greenhouse.normalize(base).locationRaw, '');
  assert.equal(greenhouse.normalize({ ...base, updated_at: '2026-03-04T10:00:00Z' }).posted, '2026-03-04');
});

test('greenhouse: Stripe keeps its own domain; title whitespace is collapsed', () => {
  const stripe = fixture('greenhouse-stripe');
  const job = greenhouse.normalize(find(stripe, '8201690'));
  assert.equal(job.url, 'https://stripe.com/jobs/search?gh_jid=8201690');
  assert.equal(job.loc, 'Dublin or Germany (Berlin or Remote)');
  assert.equal(job.posted, '2026-09-14');
  assert.equal(greenhouse.normalize(find(stripe, '8301379')).title, 'Backend / API Engineer, Radar');
});

test('lever: Spotify multi-location, list heading and bullets, createdAt, hints', () => {
  const posting = find(fixture('lever-spotify'), 'cf13d272-92ac-407d-89bf-7f20d20f7961');
  const job = lever.normalize(posting);
  assert.equal(job.company, null);
  assert.equal(job.url, 'https://jobs.lever.co/spotify/cf13d272-92ac-407d-89bf-7f20d20f7961/apply');
  assert.equal(job.loc, 'New York, NY • San Francisco, CA');
  assert.equal(job.posted, '2026-10-23');
  assert.equal(job.workplace, posting.workplaceType);
  assert.match(htmlToText(job.html), /Who You Are\n+• You have 5\+ years of experience in a quota-carrying sales role/);
  assert.deepEqual(job.countryHints, ['US']);
  assert.deepEqual(lever.normalize({ ...posting, country: undefined }).countryHints, []);
});

test('lever: html = description, lists as h3/ul, additional; description fallback; location fallback', () => {
  const base = { id: 'a', text: 'Dev', hostedUrl: 'https://jobs.lever.co/x/a', categories: { location: 'Berlin' } };
  const job = lever.normalize({ ...base, descriptionBody: '<p>B</p>', lists: [{ text: 'Reqs', content: '<li>Go</li>' }, null], additional: '<p>End</p>' });
  assert.equal(job.html, '<p>B</p>\n<h3>Reqs</h3><ul><li>Go</li></ul>\n<p>End</p>');
  assert.equal(job.url, 'https://jobs.lever.co/x/a');
  assert.equal(job.loc, 'Berlin');
  assert.equal(lever.normalize({ ...base, description: '<p>D</p>', descriptionBody: '<p>B</p>' }).html, '<p>D</p>');
  assert.equal(lever.normalize({ ...base, descriptionPlain: 'plain only' }).html, '');
});

test('lever: Paytm description comes from the HTML', () => {
  const job = lever.normalize(find(fixture('lever-paytm'), '7da6d28a-6f4b-4d70-975b-5e358f1b3af0'));
  assert.match(htmlToText(job.html), /^About: Paytm Money is the wealth-tech and investment platform/);
});

test('ashby: hybrid posting with a Remote secondary location is remote', () => {
  const ramp = fixture('ashby-ramp');
  const job = ashby.normalize(find(ramp, '95f450a1-0d38-4d58-9aac-9d7e655adc36'));
  assert.equal(find(ramp, job.externalId).workplaceType, 'Hybrid');
  assert.equal(job.workplace, 'remote');
  assert.equal(job.loc, 'New York, NY (HQ) • San Francisco, CA • Remote (US)');
  assert.equal(job.company, null);
  assert.deepEqual(job.countryHints, []);
  assert.equal(ashby.normalize(find(ramp, 'd204e136-2749-42de-82b4-88a0dd352090')).workplace, 'Hybrid');
});

test('ashby: country names are in locationRaw, not loc; date, url and title', () => {
  const job = ashby.normalize(find(fixture('ashby-notion'), 'a31cd66b-1729-4ba9-9fb7-bf9099ed01e6'));
  assert.equal(job.loc, 'Tokyo, Japan');
  assert.equal(job.locationRaw, 'Tokyo, Japan • Japan');
  assert.equal(job.posted, '2026-10-14');
  assert.equal(job.url, 'https://jobs.ashbyhq.com/notion/a31cd66b-1729-4ba9-9fb7-bf9099ed01e6/application');
  const ramp = fixture('ashby-ramp');
  assert.equal(ashby.normalize(find(ramp, '34413f8d-26bf-4bbc-8ade-eb309a0e2245')).title, 'Software Engineer, Security, Cloud');
  assert.equal(ashby.normalize(find(ramp, 'd204e136-2749-42de-82b4-88a0dd352090')).locationRaw,
    'New York, NY (HQ) • San Francisco, CA • USA • USA');
});

test('normalize returns null for unusable postings', () => {
  const cases = [
    [greenhouse, { id: 1, title: 'T', absolute_url: 'https://e.co/1' }, ['id', 'title', 'absolute_url']],
    [lever, { id: 'a', text: 'T', applyUrl: 'https://e.co/1' }, ['id', 'text', 'applyUrl']],
    [ashby, { id: 'a', title: 'T', applyUrl: 'https://e.co/1' }, ['id', 'title', 'applyUrl']],
  ];
  for (const [source, ok, keys] of cases) {
    assert.ok(source.normalize(ok));
    for (const key of keys) {
      assert.equal(source.normalize({ ...ok, [key]: key === 'title' || key === 'text' ? '  ' : undefined }), null, key);
    }
    assert.equal(source.normalize({ ...ok, [keys[2]]: 'javascript:alert(1)' }), null);
    for (const bad of [null, undefined, 'x', 7]) assert.equal(source.normalize(bad), null);
  }
  assert.equal(ashby.normalize({ id: 'a', title: 'T', applyUrl: 'https://e.co/1', isListed: false }), null);
});

function fakeHttp(table) {
  const calls = [];
  return { calls, getJson: async (url) => { calls.push(url); return table[url]; } };
}

test('fetchBoard: URL, wrong shape is parse, reason passed through', async () => {
  const GH = 'https://boards-api.greenhouse.io/v1/boards/a%20b/jobs?content=true';
  const AS = 'https://api.ashbyhq.com/posting-api/job-board/ramp';
  const LV = 'https://api.lever.co/v0/postings/spotify?mode=json';
  const ok = (data) => ({ ok: true, status: 200, data });
  const gh = fakeHttp({ [GH]: ok({ jobs: [{ id: 1 }] }) });
  assert.deepEqual(await greenhouse.fetchBoard(gh, 'a b'), { ok: true, postings: [{ id: 1 }] });
  assert.deepEqual(gh.calls, [GH]);
  assert.deepEqual(await ashby.fetchBoard(fakeHttp({ [AS]: ok({ jobs: [] }) }), 'ramp'), { ok: true, postings: [] });
  assert.deepEqual(await lever.fetchBoard(fakeHttp({ [LV]: ok([1]) }), 'spotify'), { ok: true, postings: [1] });
  for (const data of [{}, null, [], 'x']) {
    assert.deepEqual(await greenhouse.fetchBoard(fakeHttp({ [GH]: ok(data) }), 'a b'), { ok: false, reason: 'parse' });
    assert.deepEqual(await ashby.fetchBoard(fakeHttp({ [AS]: ok(data) }), 'ramp'), { ok: false, reason: 'parse' });
  }
  assert.deepEqual(await lever.fetchBoard(fakeHttp({ [LV]: ok({ jobs: [] }) }), 'spotify'), { ok: false, reason: 'parse' });
  const fail = { ok: false, status: 503, reason: 'server_error' };
  assert.deepEqual(await greenhouse.fetchBoard(fakeHttp({ [GH]: fail }), 'a b'), { ok: false, reason: 'server_error' });
  assert.deepEqual(await ashby.fetchBoard(fakeHttp({ [AS]: fail }), 'ramp'), { ok: false, reason: 'server_error' });
});

test('lever.fetchBoard retries the EU host on not_found only', async () => {
  const US = 'https://api.lever.co/v0/postings/spotify?mode=json';
  const EU = 'https://api.eu.lever.co/v0/postings/spotify?mode=json';
  const gone = { ok: false, status: 404, reason: 'not_found' };
  const eu = fakeHttp({ [US]: gone, [EU]: { ok: true, status: 200, data: [{ id: 'a' }] } });
  assert.deepEqual(await lever.fetchBoard(eu, 'spotify'), { ok: true, postings: [{ id: 'a' }] });
  assert.deepEqual(eu.calls, [US, EU]);
  const both = fakeHttp({ [US]: gone, [EU]: { ok: false, status: 500, reason: 'server_error' } });
  assert.deepEqual(await lever.fetchBoard(both, 'spotify'), { ok: false, reason: 'server_error' });
  const other = fakeHttp({ [US]: { ok: false, status: 500, reason: 'server_error' } });
  assert.deepEqual(await lever.fetchBoard(other, 'spotify'), { ok: false, reason: 'server_error' });
  assert.deepEqual(other.calls, [US]);
});
