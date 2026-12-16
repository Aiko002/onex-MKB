import { h } from '../ui/dom.js';
import { safeHref } from '../ui/safe-html.js';
import { COVER_LETTER_KEY } from './job-actions.js';
import * as placeholder from './placeholder.js';

// Cover Letter: shows the job handed over from Job Matches above the under-construction template.
export function mount(body, ctx) {
  let job = null;
  try {
    const stored = JSON.parse(localStorage.getItem(COVER_LETTER_KEY));
    if (stored && typeof stored.title === 'string' && typeof stored.company === 'string') job = stored;
  } catch { /* no usable handoff: show the template alone */ }
  if (job) {
    const href = safeHref(job.url);
    body.append(h('div.cl-handoff', null,
      h('p.label', null, 'From Job Matches'),
      h('h3.cl-handoff-title', null, `Cover letter for ${job.title} at ${job.company}`),
      href && h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, 'Open the posting')));
  }
  return placeholder.mount(body, ctx);
}
