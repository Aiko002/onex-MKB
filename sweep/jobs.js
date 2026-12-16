import { createHash } from 'node:crypto';
import { extractJob } from '../src/jobmatch/index.js';
import { htmlToText } from './html.js';

// The description is used for extraction and the hash only; it is never returned.
export function toJob(ats, slug, p) {
  const descriptionText = htmlToText(p.html);
  const x = extractJob({ title: p.title, descriptionText, locationRaw: p.locationRaw, workplace: p.workplace, countryHints: p.countryHints });
  if (x.lang !== 'en' && x.lang !== 'und') return null;
  const loc = p.loc ? p.loc.slice(0, 200) : null;
  return {
    id: `${ats}:${slug}:${p.externalId}`,
    ats,
    slug,
    externalId: String(p.externalId),
    company: p.company || slug,
    title: p.title,
    url: p.url,
    loc,
    countries: x.countries,
    remote: x.remote,
    posted: p.posted ?? null,
    level: x.level,
    roles: x.roles,
    groups: x.groups,
    req: x.req,
    pref: x.pref,
    minYears: x.minYears,
    degree: x.degree,
    hash: createHash('sha256').update(p.title + descriptionText + (p.locationRaw ?? '')).digest('hex'),
  };
}

const key = (j) => [
  j.company.toLowerCase(),
  j.title.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim(),
  (j.loc ?? '').toLowerCase().trim(),
].join('\u0000');

export function dedupe(jobs) {
  const best = new Map();
  for (const j of jobs) {
    const k = key(j);
    const cur = best.get(k);
    if (!cur || (j.posted ?? '') > (cur.posted ?? '')) best.set(k, j);
  }
  return [...best.values()];
}
