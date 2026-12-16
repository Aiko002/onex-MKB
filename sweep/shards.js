import { mkdirSync, writeFileSync, renameSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { EXTRACTOR_VERSION, ROLES_VERSION } from '../src/jobmatch/index.js';

// Temp name then rename, so a reader never sees a half file.
function put(dir, name, data) {
  writeFileSync(join(dir, `${name}.tmp`), data);
  renameSync(join(dir, `${name}.tmp`), join(dir, name));
}

export function writeIndex(dir, jobs, { generatedAt, boards, boardsOk, boardsFailed }) {
  mkdirSync(dir, { recursive: true });
  const byGroup = new Map();
  for (const j of jobs) for (const g of j.groups) (byGroup.get(g) ?? byGroup.set(g, []).get(g)).push(j);
  const groups = {};
  for (const [g, list] of byGroup) {
    const file = `jobs-${g}.json.gz`;
    put(dir, file, gzipSync(JSON.stringify({ version: 1, generatedAt, group: g, jobs: list })));
    groups[g] = { file, count: list.length, bytes: statSync(join(dir, file)).size };
  }
  const manifest = {
    version: 1,
    generatedAt,
    extractorVersion: EXTRACTOR_VERSION,
    rolesVersion: ROLES_VERSION,
    groups,
    totals: { jobs: new Set(jobs.map((j) => j.id)).size, boards, boardsOk, boardsFailed },
  };
  put(dir, 'manifest.json', JSON.stringify(manifest));
  const keep = new Set(Object.values(groups).map((g) => g.file));
  for (const f of readdirSync(dir)) if (/^jobs-.*\.json\.gz$/.test(f) && !keep.has(f)) rmSync(join(dir, f));
  return manifest;
}
