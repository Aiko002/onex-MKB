import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { writeIndex } from '../../sweep/shards.js';
import { indexErrors } from './validate-index.js';

const job = (id, roles, groups) => ({
  id: `greenhouse:acme:${id}`, ats: 'greenhouse', slug: 'acme', externalId: id, company: 'Acme', title: `Job ${id}`,
  url: 'https://example.com/' + id, loc: null, countries: ['GB'], remote: 'unknown', posted: null, level: null,
  roles, groups, req: [], pref: [], minYears: null, degree: null, hash: 'a'.repeat(64),
});
const stats = { generatedAt: '2026-12-01T00:00:00.000Z', boards: 2, boardsOk: 2, boardsFailed: 0 };

test('writeIndex round trip, stale shard removal, and corruption detection', () => {
  const dir = mkdtempSync(join(tmpdir(), 'idx-'));
  try {
    const both = job('1', ['qa_automation', 'backend'], ['engineering', 'qa']);
    const qa = job('2', ['qa_automation'], ['qa']);
    const m = writeIndex(dir, [both, qa], stats);
    assert.equal(m.totals.jobs, 2);
    assert.deepEqual(Object.keys(m.groups).sort(), ['engineering', 'qa']);
    const shard = JSON.parse(gunzipSync(readFileSync(join(dir, m.groups.qa.file))));
    assert.deepEqual(shard.jobs.map((j) => j.id), [both.id, qa.id]);
    assert.deepEqual(indexErrors(dir), []);

    writeIndex(dir, [qa], stats);
    assert.deepEqual(readdirSync(dir).sort(), ['jobs-qa.json.gz', 'manifest.json']);

    const bad = { ...qa, description: 'secret' };
    writeFileSync(join(dir, 'jobs-qa.json.gz'), gzipSync(JSON.stringify({ version: 1, generatedAt: stats.generatedAt, group: 'qa', jobs: [bad] })));
    assert.ok(indexErrors(dir).length > 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
