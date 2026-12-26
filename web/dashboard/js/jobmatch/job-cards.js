import { h, ico, uid } from '../ui/dom.js';
import { button, linkButton } from '../ui/controls.js';
import { safeHref } from '../ui/safe-html.js';
import { WORK_LABELS, fitReason, placeAndWork, placesOf, placesSummary, postedText, salaryText } from './view-model.js';

// The two ways a job is listed: a card for the best four, a row for the rest.
// Pressing either anywhere but Apply opens the job (why-dialog.js): the title is
// the button, stretched over the whole box. A card is { job, result, jobs }:
// one company and title, its best posting, and every place it is open in.

const NO_SALARY = 'Salary not listed';

const where = (card) => (placesOf(card).length > 1
  ? [placesSummary(card), WORK_LABELS[card.job.remote]].filter(Boolean).join(' · ')
  : placeAndWork(card.job));

const score = (n) => h('p.score', null, h('b', null, String(n), h('small', null, '%')), h('span.caps.muted', null, 'match'));

function applyButton(job, titleId, kind, size) {
  const href = safeHref(job.url);
  const attrs = { 'aria-describedby': titleId };
  return href
    ? linkButton('Apply', href, { kind, size, attrs })
    : button('Apply', { kind, size, disabled: true, title: 'This posting has no link', attrs });
}

/** The job's title, and the button that opens it. */
const openButton = (card, onWhy) => h('button.job-open', { type: 'button', 'aria-haspopup': 'dialog', 'data-why': card.job.id, onclick: () => onWhy(card) },
  h('span', null, card.job.title));

export function jobCard(card, { cand, onWhy }) {
  const { job, result } = card;
  const titleId = uid('job');
  const place = placesSummary(card);
  const work = WORK_LABELS[job.remote];
  const salary = salaryText(job);
  return h('article.job-card', { 'aria-labelledby': titleId },
    h('div.job-tile', null,
      work ? h('span.badge', null, work) : null,
      score(result.score)),
    h('div.job-text', null,
      h('ul.job-facts', null,
        h('li', null, ico('pin', 16), h('span', null, place)),
        salary ? h('li', null, ico('wallet', 16), h('span', null, salary)) : null),
      h('h3.h3', { id: titleId }, openButton(card, onWhy)),
      h('p.co', null, job.company),
      h('p.why', null, fitReason(card, cand)),
      h('div.acts', null, applyButton(job, titleId, 'solid'))));
}

export function jobRow(card, { onWhy }) {
  const { job, result } = card;
  const titleId = uid('job');
  return h('article.job-row', { 'aria-labelledby': titleId },
    h('div.who', null,
      h('h3', { id: titleId }, openButton(card, onWhy)),
      h('p.muted.small', null, job.company)),
    h('div.cells', null,
      h('p.cell', null, where(card)),
      h('p.cell', null, salaryText(job) || NO_SALARY),
      h('p.cell', null, postedText(job.posted) || 'Date not listed')),
    h('p.pct.num', { 'aria-label': `${result.score}% match` }, String(result.score), h('small', null, '%')),
    h('div.acts', null, applyButton(job, titleId, 'outline', 'sm')));
}
