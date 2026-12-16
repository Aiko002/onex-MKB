import test from 'node:test';
import assert from 'node:assert/strict';
import { toJob, dedupe } from '../../sweep/jobs.js';

const SENTENCE = 'Our platform processes zebra shipments across twelve warehouses.';
const posting = (html = `<p>${SENTENCE}</p><h3>Requirements</h3><ul><li>3+ years of experience with Selenium and Java</li><li>Bachelor's degree</li></ul><p>Nice to have: k6</p>`) => ({
  externalId: 42, title: 'Senior QA Automation Engineer', company: null, url: 'https://example.com/j/42',
  html, loc: 'London, UK', locationRaw: 'London, UK', posted: '2026-12-01', workplace: null, countryHints: [],
});

test('toJob builds a C2 row without the description', () => {
  const j = toJob('greenhouse', 'acme', posting());
  assert.equal(j.id, 'greenhouse:acme:42');
  assert.equal(j.company, 'acme');
  assert.ok(j.roles.includes('qa_automation'));
  assert.ok(j.groups.includes('qa'));
  assert.ok(j.req.length > 0);
  assert.match(j.hash, /^[0-9a-f]{64}$/);
  assert.notEqual(j.hash, toJob('greenhouse', 'acme', posting('<p>Different text.</p>')).hash);
  assert.ok(!JSON.stringify(j).includes('zebra'));
});

test('non-English posting is dropped', () => {
  const html = '<p>Wir suchen einen erfahrenen Softwareentwickler für unser Team in Berlin. Sie arbeiten mit uns an spannenden Projekten und entwickeln moderne Anwendungen. Wir bieten Ihnen ein attraktives Gehalt und flexible Arbeitszeiten.</p>';
  assert.equal(toJob('lever', 'acme', { ...posting(html), title: 'Softwareentwickler (m/w/d)' }), null);
});

test('dedupe keeps the newest and keeps distinct roles apart', () => {
  const r = (o) => ({ company: 'Acme', title: 'Engineer', loc: 'Paris', posted: null, id: Math.random(), ...o });
  const out = dedupe([
    r({ id: 'old', posted: '2026-01-01' }),
    r({ id: 'new', posted: '2026-02-01', company: 'ACME', title: 'Engineer!' }),
    r({ id: 'nul' }),
    r({ id: 'cpp', title: 'C++ Engineer' }),
    r({ id: 'cs', title: 'C# Engineer' }),
    r({ id: 'rome', loc: 'Rome' }),
  ]);
  assert.deepEqual(out.map((j) => j.id).sort(), ['cpp', 'cs', 'new', 'rome']);
});
