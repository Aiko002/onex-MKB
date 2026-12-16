import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { loadBoards, readExtra } from '../../sweep/boards.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'boards-'));

function fakeHttp(lists) {
  const calls = [];
  return {
    calls,
    async getJson(url) {
      calls.push(url);
      const ats = url.split('/').pop().split('_')[0];
      return ats in lists ? { ok: true, data: lists[ats] } : { ok: false, reason: 'network' };
    },
  };
}

const args = (dir, http, atsList = ['greenhouse']) => ({
  http, cacheDir: path.join(dir, 'cache'), extraFile: path.join(dir, 'extra.csv'), atsList,
});

test('fetches, then reuses the cache', async () => {
  const dir = tmp();
  const http = fakeHttp({ greenhouse: ['a', 'b'] });
  assert.equal((await loadBoards(args(dir, http))).length, 2);
  await loadBoards(args(dir, http));
  assert.equal(http.calls.length, 1);
});

test('stale cache is refetched', async () => {
  const dir = tmp();
  await loadBoards(args(dir, fakeHttp({ greenhouse: ['a'] })));
  const file = path.join(dir, 'cache', 'boards-greenhouse.json');
  const old = new Date(Date.now() - 25 * 3600 * 1000);
  fs.utimesSync(file, old, old);
  const http = fakeHttp({ greenhouse: ['a', 'b'] });
  assert.equal((await loadBoards(args(dir, http))).length, 2);
  assert.equal(http.calls.length, 1);
});

test('failed fetch falls back to the stale cache; no cache throws', async () => {
  const dir = tmp();
  await assert.rejects(loadBoards(args(dir, fakeHttp({}))), /greenhouse/);
  await loadBoards(args(dir, fakeHttp({ greenhouse: ['a'] })));
  const file = path.join(dir, 'cache', 'boards-greenhouse.json');
  const old = new Date(Date.now() - 25 * 3600 * 1000);
  fs.utimesSync(file, old, old);
  assert.deepEqual(await loadBoards(args(dir, fakeHttp({}))), [{ ats: 'greenhouse', slug: 'a' }]);
});

test('bad slugs are dropped; CSV first, deduped, atsList respected, stable order, CRLF', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'extra.csv'),
    '# note\r\nats,slug\r\nlever,x\r\ngreenhouse,a\r\nashby,z\r\nnope,q\r\ngreenhouse,bad slug\r\n');
  const http = fakeHttp({ greenhouse: ['a', 'b', 'c', 'bad/slug', 5], lever: ['x'] });
  const a = args(dir, http, ['greenhouse', 'lever']);
  const first = await loadBoards(a);
  assert.deepEqual(first.slice(0, 2), [{ ats: 'lever', slug: 'x' }, { ats: 'greenhouse', slug: 'a' }]);
  assert.equal(first.length, 4);
  assert.deepEqual(await loadBoards(a), first);
  assert.deepEqual(readExtra(path.join(dir, 'missing.csv')), []);
});
