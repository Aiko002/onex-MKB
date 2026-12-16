import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { explainRoute, tailorRoute } from '../../parser/jobActions.js';
import { resumeParser } from '../../parser/vitePlugin.js';
import { CV_TEXT, PARSED, CANDIDATE, JOB } from './fixtures.js';

const fakeRes = () => {
  const r = { code: 200, body: null, status(c) { r.code = c; return r; }, json(o) { r.body = o; return r; } };
  return r;
};
const answer = (obj) => async () => JSON.stringify(obj);
const boom = (status) => async () => { throw Object.assign(new Error('secret provider text'), { status }); };

const REQS = { requirements: [
  { text: '5+ years of testing', importance: 'must' },
  { text: 'Playwright', importance: 'must' },
  { text: 'Kubernetes', importance: 'nice' },
  { text: 'Load testing with k6', importance: 'nice' },
] };
const MATCHES = { matches: [
  { n: 1, status: 'met', evidence: 'QA automation engineer with 6 years of experience testing web and mobile apps.' },
  { n: 2, status: 'met', evidence: 'Built a  Playwright test suite' },
  { n: 3, status: 'partial', evidence: 'ran everything on Kubernetes clusters' },
  { n: 4, status: 'gap', evidence: 'Cut regression time' },
], verdict: ' Strong on testing, no load testing. ' };

const explain = (models, body = { job: JOB, candidate: CANDIDATE }) => {
  const res = fakeRes();
  return explainRoute({ body }, res, models).then(() => res);
};

test('explain merges by number, keeps true evidence and nulls the rest', async () => {
  const prompts = [];
  const model = async (p) => { prompts.push(p); return JSON.stringify(prompts.length === 1 ? REQS : MATCHES); };
  const res = await explain([model]);
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.requirements.map((r) => [r.importance, r.status, r.evidence !== null]), [
    ['must', 'met', true], ['must', 'met', true], ['nice', 'partial', false], ['nice', 'gap', false],
  ]);
  assert.equal(res.body.requirements[2].text, 'Kubernetes');
  assert.equal(res.body.verdict, 'Strong on testing, no load testing.');
  assert.ok(!prompts[0].user.includes('Larkspur Health'));
  assert.ok(!prompts[1].user.includes('Quillfern'));
});

test('explain falls back on garbage, on a throw, and on a missing requirement', async () => {
  const good = async (p) => JSON.stringify(p.system.includes('"matches"') ? MATCHES : REQS);
  for (const bad of [async () => 'not json at all', boom(500), async (p) => JSON.stringify(p.system.includes('"matches"') ? { matches: [MATCHES.matches[0]] } : REQS)]) {
    const res = await explain([bad, good]);
    assert.equal(res.code, 200);
    assert.equal(res.body.requirements.length, 4);
  }
});

test('explain failure sends a fixed message, 429 when the last error was 429', async () => {
  const a = await explain([boom(500), boom(503)]);
  assert.equal(a.code, 502);
  assert.deepEqual(a.body, { error: 'The AI could not answer. Try again in a moment.' });
  const b = await explain([boom(500), boom(429)]);
  assert.equal(b.code, 429);
  assert.ok(!JSON.stringify(b.body).includes('secret'));
});

test('explain rejects blank job text and an empty candidate, and skips pass 2 with no requirements', async () => {
  assert.equal((await explain([], { job: { text: '  ' }, candidate: CANDIDATE })).code, 400);
  const empty = await explain([], { job: JOB, candidate: {} });
  assert.deepEqual([empty.code, empty.body], [400, { error: 'No CV provided' }]);
  let calls = 0;
  const res = await explain([async () => { calls += 1; return JSON.stringify({ requirements: [] }); }]);
  assert.deepEqual(res.body, { requirements: [], verdict: '' });
  assert.equal(calls, 1);
});

const tailor = (models, body = { job: JOB, resume: { cvText: CV_TEXT, parsed: PARSED } }) => {
  const res = fakeRes();
  return tailorRoute({ body }, res, models).then(() => res);
};
const TAILORED = {
  summary: 'QA automation engineer with 6 years of experience testing web and mobile apps.',
  experience: [{ company: 'Larkspur Health', title: 'Senior QA Engineer', bullets: [
    'Built a Playwright test suite covering 420 end-to-end scenarios for the patient portal.',
    'Built a Playwright test suite covering 900 end-to-end scenarios for the patient portal.',
  ] }],
  skills: ['Playwright', 'Postman'],
};

test('tailor passes the answer through the fact gate', async () => {
  const res = await tailor([answer(TAILORED)]);
  assert.equal(res.code, 200);
  const [entry] = res.body.experience;
  assert.equal(entry.bullets.length, 1);
  assert.ok(entry.bullets[0].includes('420'));
  assert.ok(res.body.removed.some((r) => r.text.includes('900')));
  assert.ok(!entry.bullets.some((b) => b.includes('900')));
});

test('tailor falls back on an unusable answer and rejects a blank CV', async () => {
  const res = await tailor([answer({ nothing: true }), answer(TAILORED)]);
  assert.equal(res.code, 200);
  const blank = await tailor([], { job: JOB, resume: { cvText: ' ', parsed: {} } });
  assert.deepEqual([blank.code, blank.body], [400, { error: 'No CV provided' }]);
});

function mount() {
  let mw;
  resumeParser().configureServer({ middlewares: { use(fn) { mw = fn; } } });
  return (url, method, body = '') => new Promise((resolve) => {
    const req = Object.assign(Readable.from([Buffer.from(body)]), { url, method });
    const res = { statusCode: 200, setHeader() {}, end(b) { resolve({ code: res.statusCode, body: JSON.parse(b) }); } };
    mw(req, res, () => resolve('next'));
  });
}

test('the plugin routes the new URLs and ignores others', async () => {
  const call = mount();
  assert.equal(await call('/api/other', 'POST'), 'next');
  assert.equal(await call('/constructor', 'POST'), 'next');
  for (const url of ['/api/job-match/explain', '/api/job-match/tailor']) {
    assert.equal((await call(url, 'GET')).code, 405);
    assert.equal((await call(url, 'POST', '{}')).code, 400);
  }
});

test('explain accepts a string requirement number from the model', async () => {
  const model = async (p) => JSON.stringify(p.system.includes('"matches"')
    ? { matches: MATCHES.matches.map((m) => ({ ...m, n: String(m.n) })) } : REQS);
  const res = await explain([model]);
  assert.equal(res.code, 200);
  assert.equal(res.body.requirements[0].status, 'met');
});
