import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ATS_IDS, SLUG_RE } from './detect.js';
import { log } from './logger.js';

const URL_BASE = 'https://raw.githubusercontent.com/Feashliaa/job-board-aggregator/main/data';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

const validSlug = (s) => typeof s === 'string' && SLUG_RE.test(s);

export function readExtra(file) {
  if (!fs.existsSync(file)) return [];
  const boards = [];
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line === 'ats,slug') continue;
    const [ats, slug] = line.split(',').map((s) => s.trim());
    if (ATS_IDS.includes(ats) && validSlug(slug)) boards.push({ ats, slug });
  }
  return boards;
}

function readCache(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

async function loadList(http, cacheDir, ats) {
  const file = path.join(cacheDir, `boards-${ats}.json`);
  const cached = readCache(file);
  if (cached && Date.now() - fs.statSync(file).mtimeMs < MAX_AGE_MS) return cached;

  const res = await http.getJson(`${URL_BASE}/${ats}_companies.json`);
  if (res.ok && Array.isArray(res.data)) {
    fs.mkdirSync(cacheDir, { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(res.data));
    fs.renameSync(tmp, file);
    return res.data;
  }
  if (!cached) throw new Error(`could not load the ${ats} board list`);
  log.warn(`${ats} board list fetch failed; using the cached copy`);
  return cached;
}

export async function loadBoards({ http, cacheDir, extraFile, atsList }) {
  const seen = new Set();
  const add = (out, b) => {
    const key = `${b.ats}:${b.slug}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...b, key });
  };

  const extra = [];
  for (const b of readExtra(extraFile)) if (atsList.includes(b.ats)) add(extra, b);

  const listed = [];
  for (const ats of atsList) {
    for (const slug of await loadList(http, cacheDir, ats)) {
      if (validSlug(slug)) add(listed, { ats, slug });
    }
  }
  for (const b of listed) b.sort = createHash('md5').update(b.key).digest('hex');
  listed.sort((a, b) => (a.sort < b.sort ? -1 : 1));

  return [...extra, ...listed].map(({ ats, slug }) => ({ ats, slug }));
}
