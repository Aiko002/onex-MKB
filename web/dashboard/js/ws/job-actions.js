import { h, fill } from '../ui/dom.js';
import { badge, button, note, spinner } from '../ui/controls.js';
import { log as baseLog } from '@app/logger.js';
import { fetchOrExplain, requestError } from '@app/requestError.js';

const log = baseLog.child('job-actions');

// What a job's dialog can ask the AI for, through the parser's two routes
// (parser/jobActions.js): the AI fit report (a table of requirements) and
// Customise resume (tailored sections, then what the fact check removed). And
// the handoff to Cover Letter.
//
// An answer takes a while and the AI's free limit is shared, so it is kept for
// the page's life: closing the dialog and opening it again does not ask twice
// about the same resume and job.
const results = new Map(); // key -> promise of the answer
const MAX_JOB_CHARS = 20_000; // the prompts read the first 12,000 (parser/prompts/explainFit.js)

const keyOf = (kind, job, source) => `${kind}|${job?.id}|${JSON.stringify(source)}`;

let coverJob = null;
/** The job "Cover letter" was pressed on, once (js/ws/cover-letter.js). */
export function takeCoverJob() {
  const job = coverJob;
  coverJob = null;
  return job;
}

const str = (v) => (typeof v === 'string' ? v : '');
const arr = (v) => (Array.isArray(v) ? v : []);
// Told apart by icon and fill, not by colour.
const FIT = { met: ['Met', { icon: 'check' }], partial: ['Partly', { line: true, icon: 'info' }], gap: ['Gap', { line: true, icon: 'x' }] };

function unusable(container, detail) {
  if (detail && !detail.gone && detail.text) return false;
  fill(container, note('warn', detail?.gone
    ? 'This posting has been taken down, so there is nothing to compare against.'
    : 'The job description could not be loaded, so there is nothing to compare against.'));
  return true;
}

async function ask(path, body) {
  const res = await fetchOrExplain(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const error = requestError(res.status, data?.error);
    // These two routes write their 502 for people too: what failed is the AI, not this page.
    if (res.status === 502 && str(data?.error)) error.message = data.error;
    throw error;
  }
  if (!data || typeof data !== 'object') throw requestError(502);
  return data;
}

// Asks once per key, shows the spinner, then the rendered result or an error note.
// Cancelling stops the drawing, not the request: its answer is kept for next time.
// `worthKeeping` says whether an answer is one; the rest can be asked for again.
function run(container, key, request, render, worthKeeping) {
  let live = true;
  fill(container, spinner('Asking the AI…'));
  if (!results.has(key)) {
    const pending = request();
    results.set(key, pending);
    pending.then((data) => { if (!worthKeeping(data)) results.delete(key); }, () => results.delete(key));
  }
  results.get(key).then((data) => {
    if (live) fill(container, render(data));
  }, (err) => {
    log.warn('request failed', { errName: err?.name, status: err?.status });
    if (live) fill(container, note('error', err?.message || 'Request failed'));
  });
  return { cancel() { live = false; } };
}

const requestJob = (job, detail) => ({ title: detail.title || job?.title || '', company: job?.company || '', text: detail.text.slice(0, MAX_JOB_CHARS) });

export function explainFit(container, { job, candidate, detail }) {
  if (unusable(container, detail)) return { cancel() {} };
  const experience = arr(candidate?.experience).map((e) => ({
    title: str(e?.title), company: str(e?.company), start: str(e?.start), end: str(e?.end), description: str(e?.description),
  }));
  // The request has no education field, so it rides in the summary or a held degree reads as a gap.
  const education = arr(candidate?.education)
    .map((e) => [str(e?.degree), str(e?.field)].filter(Boolean).join(' in '))
    .filter(Boolean).join('; ');
  const summary = [str(candidate?.summary), education && `Education: ${education}`].filter(Boolean).join('\n\n');
  const body = {
    job: requestJob(job, detail),
    candidate: {
      summary,
      titles: experience.map((e) => e.title),
      skills: arr(candidate?.skills).filter((s) => typeof s === 'string'),
      experience,
      years: candidate?.years ?? null,
      level: candidate?.level ?? null,
    },
  };
  return run(container, keyOf('explain', job, candidate), () => ask('/api/job-match/explain', body), renderExplain, (data) => arr(data.requirements).length > 0);
}

function renderExplain(data) {
  const rows = arr(data.requirements);
  if (!rows.length) return note('info', 'No requirements could be read from this posting.');
  return h('div.stack', null,
    h('p.ja-verdict', null, str(data.verdict)),
    h('div.ja-table-wrap', null,
      h('table.ja-table', null,
        h('thead', null, h('tr', null, ['Requirement', 'Importance', 'Fit', 'Your evidence'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', null, rows.map((r) => {
          const [fitLabel, fitLook] = FIT[r.status] || FIT.gap;
          return h('tr', null,
            h('td', { 'data-label': 'Requirement' }, str(r.text)),
            h('td', { 'data-label': 'Importance' }, r.importance === 'must' ? 'Required' : 'Nice to have'),
            h('td', { 'data-label': 'Fit' }, badge(fitLabel, fitLook)),
            h('td', { 'data-label': 'Your evidence' }, r.evidence ? h('q.ja-ev', null, r.evidence) : h('span.muted', null, 'Nothing to quote')));
        })))),
    h('p.small.muted', null, 'Evidence is quoted from your resume. A quote the AI could not match word for word is left out.'));
}

export function tailorCv(container, { job, resume, detail }) {
  if (unusable(container, detail)) return { cancel() {} };
  const cvText = str(resume?.cvText);
  const parsed = resume?.parsed && typeof resume.parsed === 'object' ? resume.parsed : null;
  if (!cvText.trim() && !parsed) {
    fill(container, note('warn', 'Customise resume needs an uploaded resume.'));
    return { cancel() {} };
  }
  const body = { job: requestJob(job, detail), resume: { cvText, parsed } };
  return run(container, keyOf('tailor', job, resume), () => ask('/api/job-match/tailor', body), (data) => renderTailor(data, job), (data) => !isEmpty(data));
}

function cvPlainText({ summary, experience, skills }) {
  const parts = [];
  if (summary) parts.push(summary);
  const roles = arr(experience).filter((e) => e);
  if (roles.length) {
    parts.push('EXPERIENCE', ...roles.map((e) => [`${str(e.title)}, ${str(e.company)}`, ...arr(e.bullets).map((b) => `- ${b}`)].join('\n') + '\n'));
  }
  if (arr(skills).length) parts.push('SKILLS', arr(skills).join(', '));
  return parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

const isEmpty = (data) => !str(data.summary) && !arr(data.experience).filter((e) => e).length && !arr(data.skills).length;

const slug = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

function renderTailor(data, job) {
  const text = cvPlainText(data);
  const status = h('span.small.muted', { role: 'status' });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      status.textContent = 'Copied to the clipboard.';
    } catch (err) {
      log.warn('copy failed', { errName: err?.name });
      status.textContent = 'Copy failed: select the text and copy it yourself.';
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = h('a', { href: url, download: `cv-${slug(job?.company)}-${slug(job?.title)}.txt` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0); // revoking in the click's tick can cancel the download
  };
  const roles = arr(data.experience).filter((e) => e);
  const removed = arr(data.removed).filter((r) => r);
  const skills = arr(data.skills);
  const block = (title, ...content) => h('section.ja-block', null, h('h4.caps.muted', null, title), content);
  return h('div.stack-lg', null,
    isEmpty(data)
      ? note('warn', 'Nothing in the AI draft could be confirmed against your resume. Close this and try again.')
      : h('div.pills.ja-acts', null,
        button('Copy', { kind: 'solid', icon: 'copy', size: 'sm', onClick: copy }),
        button('Download .txt', { icon: 'download', size: 'sm', onClick: download }),
        status),
    str(data.summary) && block('Summary', h('p', null, data.summary)),
    roles.length > 0 && block('Experience', roles.map((e) => h('div.ja-role', null,
      h('p.ja-job', null, `${str(e.title)} · ${str(e.company)}`),
      arr(e.bullets).length > 0 && h('ul', null, arr(e.bullets).map((b) => h('li', null, b)))))),
    skills.length > 0 && block('Skills', h('p', null, skills.join(', '))),
    removed.length > 0 && block('Removed by the fact check',
      h('p.small.muted', null, 'These lines named a number, employer, title, skill or claim your resume does not support, so they were taken out.'),
      h('ul.ja-lines', null, removed.map((r) => h('li', null, h('p', null, str(r.text)), h('p.small.muted', null, str(r.reason)))))));
}

export function openCoverLetter({ job, detail }) {
  coverJob = { id: job?.id, company: str(job?.company), role: str(job?.title), description: str(detail?.text) };
  location.hash = '#/cover-letter';
}
