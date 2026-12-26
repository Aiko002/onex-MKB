import { fetchJobDetail } from '@app/jobdetail/index.js';

// job.id -> promise of its posting, for the page's life; a rejection is dropped so "Try again" refetches.
const details = new Map();

/** The full posting, read from the board it is on: { html, text, gone }. */
export function detailOf(job) {
  if (!details.has(job.id)) {
    const p = fetchJobDetail({ ats: job.ats, slug: job.slug, externalId: job.externalId });
    p.catch(() => details.delete(job.id));
    details.set(job.id, p);
  }
  return details.get(job.id);
}
