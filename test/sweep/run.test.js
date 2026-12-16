// sweep(): fake http keyed by URL, real sources, real fixtures. No network.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCli, sweep } from '../../sweep/run.js';
import { ATS_IDS } from '../../sweep/detect.js';

const fixture = (name) => {
  const data = JSON.parse(readFileSync(new URL(`../fixtures/ats/${name}.json`, import.meta.url), 'utf8'));
  return data.jobs ?? data;
};
const gh = (slug) => `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
const lv = (slug) => `https://api.lever.co/v0/postings/${slug}?mode=json`;
const bad = { get id() { throw new Error('boom'); } };

const figma = fixture('greenhouse-figma');
const spotify = fixture('lever-spotify');
const responses = {
  [gh('figma')]: { ok: true, data: { jobs: [figma[0], null, bad, ...figma.slice(1)] } },
  [gh('empty')]: { ok: true, data: { jobs: [] } },
  [gh('gone')]: { ok: false, reason: 'not_found' },
  [lv('spotify')]: { ok: true, data: spotify },
  [lv('busy')]: { ok: false, reason: 'rate_limited' },
};
const http = { getJson: async (url) => responses[url] ?? { ok: false, reason: 'not_found' }, stats: () => ({}) };
const boards = [['greenhouse', 'figma'], ['greenhouse', 'empty'], ['greenhouse', 'gone'], ['lever', 'spotify'], ['lever', 'busy']]
  .map(([ats, slug]) => ({ ats, slug }));
const DAY = 24 * 60 * 60 * 1000;

test('sweep: C2 rows from two ATSs, counts and health per outcome, bad postings skipped', async () => {
  const health = {};
  const { jobs, stats } = await sweep({ boards, http, health, now: () => 1000 });
  const g = stats.greenhouse;
  const l = stats.lever;
  assert.deepEqual([g.boards, g.ok, g.empty, g.notFound, g.failed], [3, 1, 1, 1, 0]);
  assert.deepEqual([l.boards, l.ok, l.empty, l.notFound, l.failed], [2, 1, 0, 0, 1]);
  assert.equal(g.unusable, 2);
  assert.equal(g.postings + g.notEnglish, figma.length);
  assert.equal(jobs.length, g.postings + l.postings);
  assert.ok(g.postings > 0 && l.postings > 0);
  for (const j of jobs) {
    assert.ok(['greenhouse', 'lever'].includes(j.ats));
    assert.equal(j.id, `${j.ats}:${j.slug}:${j.externalId}`);
    assert.ok(!('html' in j) && !('description' in j));
  }
  assert.deepEqual(health, { 'greenhouse:empty': 1000 + 3 * DAY, 'greenhouse:gone': 1000 + 7 * DAY });
});

test('sweep: a deadline in the past reads no board', async () => {
  const { jobs, stats } = await sweep({ boards, http, health: {}, deadline: 0, now: () => 1000 });
  assert.equal(jobs.length, 0);
  assert.ok(Object.values(stats).every((s) => s.boards === 0));
});

test('parseCli: defaults, good values, bad values', () => {
  const d = parseCli([]);
  assert.deepEqual([d.limit, d.atsList, d.budgetMinutes], [null, ATS_IDS, 40]);
  assert.match(d.out.replaceAll('\\', '/'), /\/web\/public\/jobs-index$/);
  const c = parseCli(['--limit', '25', '--ats', 'lever,ashby', '--budget-minutes', '1.5', '--out', 'x']);
  assert.deepEqual([c.limit, c.atsList, c.budgetMinutes], [25, ['lever', 'ashby'], 1.5]);
  assert.match(c.out, /x$/);
  for (const bad of [['--limit', '0'], ['--limit', '2.5'], ['--limit', 'abc'], ['--ats', 'lever,nope'], ['--ats', ''],
    ['--budget-minutes', '0'], ['--budget-minutes', 'x'], ['--budget-minutes', ''], ['--out', ''], ['--nope'], ['stray']]) {
    assert.throws(() => parseCli(bad), Error, bad.join(' '));
  }
});
