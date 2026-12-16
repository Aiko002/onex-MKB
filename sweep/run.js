import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ATS_IDS } from './detect.js';
import { createHttpClient } from './http.js';
import { loadBoards } from './boards.js';
import { loadHealth, saveHealth, isParked, recordBoard } from './health.js';
import { SOURCES } from './sources/index.js';
import { toJob, dedupe } from './jobs.js';
import { writeIndex } from './shards.js';
import { log } from './logger.js';

const ROOT = resolve(fileURLToPath(import.meta.url), '..', '..');
const CACHE_DIR = resolve(ROOT, 'sweep', '.cache');
// http.js allows 2 requests in flight per host; the extra workers keep those slots busy while others parse or wait out a back-off.
const WORKERS_PER_ATS = 4;
const USAGE = 'usage: npm run sweep -- [--limit N] [--ats greenhouse,lever,ashby] [--budget-minutes 40] [--out dir]';

export function parseCli(argv) {
  const { values } = parseArgs({
    args: argv,
    options: { limit: { type: 'string' }, ats: { type: 'string' }, 'budget-minutes': { type: 'string' }, out: { type: 'string' } },
    strict: true,
    allowPositionals: false,
  });
  if (values.limit !== undefined && !/^[1-9]\d*$/.test(values.limit)) throw new Error('--limit must be a positive whole number');
  const atsList = values.ats === undefined ? [...ATS_IDS] : values.ats.split(',');
  for (const a of atsList) if (!ATS_IDS.includes(a)) throw new Error(`--ats: unknown "${a}" (use ${ATS_IDS.join(', ')})`);
  const budgetMinutes = values['budget-minutes'] === undefined ? 40 : Number(values['budget-minutes']);
  if (!(budgetMinutes > 0) || !Number.isFinite(budgetMinutes) || values['budget-minutes'] === '') throw new Error('--budget-minutes must be a positive number');
  if (values.out === '') throw new Error('--out must be a directory');
  return {
    limit: values.limit === undefined ? null : Number(values.limit),
    atsList,
    budgetMinutes,
    out: values.out === undefined ? resolve(ROOT, 'web', 'public', 'jobs-index') : resolve(values.out),
  };
}

export async function sweep({ boards, http, health, deadline = Infinity, now = Date.now }) {
  const jobs = [];
  const stats = {};
  const total = boards.length;
  let read = 0;
  const queues = {};
  for (const b of boards) (queues[b.ats] ??= []).push(b);

  async function worker(ats, queue, s, started) {
    while (queue.length && now() < deadline) {
      const { slug } = queue.shift();
      const res = await SOURCES[ats].fetchBoard(http, slug);
      s.boards += 1;
      let outcome;
      if (res.ok) {
        outcome = res.postings.length ? 'ok' : 'empty';
        s[outcome] += 1;
        for (const p of res.postings) {
          try {
            const n = SOURCES[ats].normalize(p);
            const job = n && toJob(ats, slug, n);
            if (!n) s.unusable += 1;
            else if (!job) s.notEnglish += 1;
            else {
              jobs.push(job);
              s.postings += 1;
            }
          } catch {
            s.unusable += 1;
          }
        }
      } else {
        outcome = res.reason;
        s[res.reason === 'not_found' ? 'notFound' : 'failed'] += 1;
      }
      recordBoard(health, `${ats}:${slug}`, outcome, now());
      s.ms = now() - started;
      read += 1;
      if (read % 500 === 0) log.info(`read ${read} of ${total} boards, ${jobs.length} jobs so far`);
    }
  }

  await Promise.all(Object.entries(queues).flatMap(([ats, queue]) => {
    const s = stats[ats] = { boards: 0, ok: 0, empty: 0, notFound: 0, failed: 0, postings: 0, unusable: 0, notEnglish: 0, ms: 0 };
    const started = now();
    return Array.from({ length: WORKERS_PER_ATS }, () => worker(ats, queue, s, started));
  }));
  return { jobs, stats };
}

async function main() {
  let cli;
  try {
    cli = parseCli(process.argv.slice(2));
  } catch (err) {
    log.warn(err.message);
    log.warn(USAGE);
    process.exitCode = 1;
    return;
  }
  try {
    const start = Date.now();
    const http = createHttpClient();
    const all = await loadBoards({ http, cacheDir: CACHE_DIR, extraFile: resolve(ROOT, 'sweep', 'boards.extra.csv'), atsList: cli.atsList });
    const healthFile = resolve(CACHE_DIR, 'board-health.json');
    const health = loadHealth(healthFile);
    const live = all.filter((b) => !isParked(health, `${b.ats}:${b.slug}`, start));
    const boards = cli.limit ? live.slice(0, cli.limit) : live;
    const { jobs, stats } = await sweep({ boards, http, health, deadline: start + cli.budgetMinutes * 60_000 });

    const rows = Object.entries(stats);
    const sum = (k) => rows.reduce((n, [, s]) => n + s[k], 0);
    const unique = dedupe(jobs);
    // An outage must not replace a good index with an empty one.
    if (!unique.length) throw new Error('sweep found zero jobs; the existing index was left untouched');
    saveHealth(healthFile, health);
    const manifest = writeIndex(cli.out, unique, {
      generatedAt: new Date().toISOString(),
      boards: sum('boards'),
      boardsOk: sum('ok') + sum('empty'),
      boardsFailed: sum('notFound') + sum('failed'),
    });

    for (const [ats, s] of rows) {
      log.info(`${ats}: boards ${s.boards}, ok ${s.ok}, empty ${s.empty}, notFound ${s.notFound}, failed ${s.failed}, postings ${s.postings}, unusable ${s.unusable}, notEnglish ${s.notEnglish}, ${(s.ms / 1000).toFixed(1)} s${s.boards ? `, ${(s.ms / s.boards).toFixed(0)} ms/board` : ''}`);
    }
    const groups = Object.values(manifest.groups);
    const mb = groups.reduce((n, g) => n + g.bytes, 0) / 1e6;
    const h = http.stats();
    log.info(`postings kept ${jobs.length}, duplicates removed ${jobs.length - unique.length}, jobs written ${manifest.totals.jobs}, shards ${groups.length}, ${mb.toFixed(1)} MB, total ${((Date.now() - start) / 60_000).toFixed(1)} min, http requests ${h.requests}, retries ${h.retries}`);
    const read = sum('boards');
    if (read < boards.length) log.warn(`budget of ${cli.budgetMinutes} min reached; ${boards.length - read} boards not read`);
    if (read < live.length) {
      const liveBy = (ats) => live.filter((b) => b.ats === ats).length;
      const minutes = Math.max(...rows.filter(([, s]) => s.boards).map(([ats, s]) => (s.ms / s.boards) * liveBy(ats))) / 60_000;
      log.info(`estimate: full sweep of ${live.length} live boards ~${minutes.toFixed(0)} min (ATSs run side by side)`);
    }
  } catch (err) {
    log.warn(err.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
