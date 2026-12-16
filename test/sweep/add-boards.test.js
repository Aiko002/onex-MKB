import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { addBoards } from '../../sweep/add-boards.js';
import { readExtra } from '../../sweep/boards.js';

// boards: "host/slug" fragment -> job count; anything else is a 404.
const fakeHttp = (boards = {}) => ({
  async getJson(url) {
    const hit = Object.keys(boards).find((k) => url.includes(k));
    if (!hit) return { ok: false, reason: 'not_found' };
    const jobs = Array.from({ length: boards[hit] }, (_, i) => ({ id: i }));
    return { ok: true, data: url.includes('lever') ? jobs : { jobs } };
  },
});

function run(inputs, boards, csv = 'ats,slug\n') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'add-boards-')), 'extra.csv');
  fs.writeFileSync(file, csv);
  const lines = [];
  return addBoards({ inputs, http: fakeHttp(boards), file, out: (l) => lines.push(l) })
    .then((code) => ({ code, lines, boards: readExtra(file) }));
}

test('careers URL is added', async () => {
  const r = await run(['https://jobs.lever.co/acme'], { 'lever.co/v0/postings/acme': 3 });
  assert.equal(r.code, 0);
  assert.deepEqual(r.boards, [{ ats: 'lever', slug: 'acme' }]);
  assert.match(r.lines[0], /lever:acme 3 postings added/);
});

test('bare slug takes the first ATS with postings', async () => {
  const r = await run(['acme'], { 'boards/acme/': 0, 'postings/acme': 2, 'job-board/acme': 5 });
  assert.deepEqual(r.boards, [{ ats: 'lever', slug: 'acme' }]);
});

test('empty, 404 and unrecognised inputs are rejected and nothing is written', async () => {
  const r = await run(['lever:empty', 'lever:gone', 'https://www.linkedin.com/company/x'], { 'postings/empty': 0 });
  assert.equal(r.code, 1);
  assert.deepEqual(r.boards, []);
  assert.match(r.lines[0], /invalid: no postings/);
  assert.match(r.lines[1], /invalid: not_found/);
  assert.match(r.lines[2], /invalid: not recognised/);
});

test('a board already listed, or given twice, is written once', async () => {
  const r = await run(['lever:acme', 'lever:acme', 'lever:new'], { 'postings/acme': 1, 'postings/new': 1 }, 'ats,slug\nlever,acme\n');
  assert.equal(r.code, 0);
  assert.deepEqual(r.boards, [{ ats: 'lever', slug: 'acme' }, { ats: 'lever', slug: 'new' }]);
  assert.match(r.lines[0], /already there/);
  assert.match(r.lines[1], /already there/);
  assert.match(r.lines[2], /added/);
});

test('a CSV without a trailing newline stays well-formed', async () => {
  const r = await run(['lever:b'], { 'postings/b': 1 }, 'ats,slug\nlever,a');
  assert.deepEqual(r.boards, [{ ats: 'lever', slug: 'a' }, { ats: 'lever', slug: 'b' }]);
});

test('mixed good and bad inputs exit 1 but keep the good one', async () => {
  const r = await run(['lever:ok', 'lever:bad'], { 'postings/ok': 1 });
  assert.equal(r.code, 1);
  assert.deepEqual(r.boards, [{ ats: 'lever', slug: 'ok' }]);
});

test('no inputs prints usage and exits 1', async () => {
  const r = await run([], {});
  assert.equal(r.code, 1);
  assert.match(r.lines[0], /usage/);
});
