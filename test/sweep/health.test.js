import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isParked, loadHealth, recordBoard, saveHealth } from '../../sweep/health.js';

const DAY = 24 * 3600 * 1000;

test('not_found parks 7 days, empty 3, and parking expires', () => {
  const h = {};
  recordBoard(h, 'a', 'not_found', 0);
  recordBoard(h, 'b', 'empty', 0);
  assert.equal(h.a, 7 * DAY);
  assert.equal(h.b, 3 * DAY);
  assert.equal(isParked(h, 'a', 7 * DAY - 1), true);
  assert.equal(isParked(h, 'a', 7 * DAY), false);
  assert.equal(isParked(h, 'zzz', 0), false);
});

test('ok clears; failures leave the entry alone', () => {
  const h = { a: 5 };
  for (const o of ['rate_limited', 'server', 'timeout', 'network', 'parse', 'http']) {
    recordBoard(h, 'a', o, 100);
    recordBoard(h, 'new', o, 100);
  }
  assert.deepEqual(h, { a: 5 });
  recordBoard(h, 'a', 'ok', 100);
  assert.deepEqual(h, {});
});

test('missing or corrupt file gives {}; save/load round trips', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-'));
  const file = path.join(dir, 'sub', 'health.json');
  assert.deepEqual(loadHealth(file), {});
  saveHealth(file, { 'lever:x': 9 });
  assert.deepEqual(loadHealth(file), { 'lever:x': 9 });
  fs.writeFileSync(file, '{oops');
  assert.deepEqual(loadHealth(file), {});
});
