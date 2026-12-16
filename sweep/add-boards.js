// `npm run add-boards -- <url-or-slug>...`: detect the ATS from a careers URL (or probe a
// bare slug), check the board lists jobs, and append it to boards.extra.csv.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readExtra } from './boards.js';
import { detectAts } from './detect.js';
import { createHttpClient } from './http.js';
import { log } from './logger.js';
import { SOURCES } from './sources/index.js';

const USAGE = 'usage: npm run add-boards -- <careers-url-or-slug>...';

async function resolveBoard(input, http) {
  const found = detectAts(input);
  if (!found) return { reason: 'not recognised' };
  let reason = 'no postings';
  for (const ats of found.ats ? [found.ats] : Object.keys(SOURCES)) {
    const res = await SOURCES[ats].fetchBoard(http, found.slug);
    if (res.ok && res.postings.length) return { ats, slug: found.slug, count: res.postings.length };
    reason = res.ok ? 'no postings' : res.reason;
  }
  return { reason };
}

export async function addBoards({ inputs, http, file, out }) {
  if (!inputs.length) {
    out(USAGE);
    return 1;
  }
  const known = new Set(readExtra(file).map((b) => `${b.ats}:${b.slug}`));
  let failed = false;
  for (const input of inputs) {
    const board = await resolveBoard(input, http);
    if (board.reason) {
      failed = true;
      out(`${input}: invalid: ${board.reason}`);
      continue;
    }
    const key = `${board.ats}:${board.slug}`;
    const isNew = !known.has(key);
    if (isNew) {
      const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      fs.appendFileSync(file, `${text && !text.endsWith('\n') ? '\n' : ''}${board.ats},${board.slug}\n`);
      known.add(key);
    }
    out(`${input} ${key} ${board.count} postings ${isNew ? 'added' : 'already there'}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = fileURLToPath(new URL('./boards.extra.csv', import.meta.url));
    process.exitCode = await addBoards({ inputs: process.argv.slice(2), http: createHttpClient(), file, out: log.info });
  } catch (err) {
    log.warn(`add-boards failed: ${err?.message ?? err}`);
    process.exitCode = 1;
  }
}
