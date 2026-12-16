import { h, fill } from '../ui/dom.js';
import { button, note, tag, spinner } from '../ui/controls.js';
import { log as baseLog } from '@app/logger.js';
import { fetchOrExplain, requestError } from '@app/requestError.js';

const log = baseLog.child('job-actions');

// Job Match AI actions: Explain my fit (a requirements table), Customise CV
// (tailored sections with the fact check's removals) and the Cover Letter
// handoff. Styles: css/job-actions.css.

export const COVER_LETTER_KEY = 'onextap_cover_letter_job';

const str = (v) => (typeof v === 'string' ? v : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const FIT = { met: ['Met', 'olive'], partial: ['Partial', 'amber'], gap: ['Gap', 'clay'] };

function unusable(container, detail) {
  if (detail && !detail.gone && detail.text) return false;
  fill(container, note('amber', detail?.gone
    ? 'This posting has been taken down, so there is nothing to compare against.'
    : 'The job description could not be loaded, so there is nothing to compare against.'));
  return true;
}

// Runs one POST, shows the spinner, then the rendered result or a clay note.
function run(container, path, body, render) {
  const ctrl = new AbortController();
  fill(container, spinner('Asking the AI…'));
  (async () => {
    try {
      const res = await fetchOrExplain(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw requestError(res.status, data?.error);
      if (!data) throw requestError(502);
      if (!ctrl.signal.aborted) fill(container, render(data));
    } catch (err) {
      if (ctrl.signal.aborted) return;
      log.warn('request failed', { path, errName: err?.name });
      fill(container, note('clay', err?.message || 'Request failed'));
    }
  })();
  return { cancel() { ctrl.abort(); } };
}

const requestJob = (job, detail) => ({ title: detail.title || job?.title || '', company: job?.company || '', text: detail.text });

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
  return run(container, '/api/job-match/explain', body, renderExplain);
}

function renderExplain(data) {
  const rows = arr(data.requirements);
  if (!rows.length) return note('slate', 'No requirements could be read from this posting.');
  return h('div.ja-explain', null,
    h('p.ja-verdict', null, str(data.verdict)),
    h('div.ja-table-wrap', null,
      h('table.ja-table', null,
        h('thead', null, h('tr', null, ['Requirement', 'Importance', 'Fit', 'Your evidence'].map((c) => h('th', { scope: 'col' }, c)))),
        h('tbody', null, rows.map((r) => {
          const [fitLabel, fitTone] = FIT[r.status] || FIT.gap;
          return h('tr', null,
            h('td', { 'data-label': 'Requirement' }, str(r.text)),
            h('td', { 'data-label': 'Importance' }, r.importance === 'must' ? tag('Must', 'ink') : tag('Nice')),
            h('td', { 'data-label': 'Fit' }, tag(fitLabel, fitTone)),
            h('td', { 'data-label': 'Your evidence' }, r.evidence ? h('q.ja-ev', null, r.evidence) : h('span.meta-note', null, '—')));
        })))),
    h('p.meta-note', null, 'Evidence is quoted from your CV. A quote the AI could not match word for word is left out.'));
}

export function tailorCv(container, { job, resume, detail }) {
  if (unusable(container, detail)) return { cancel() {} };
  const cvText = str(resume?.cvText);
  const parsed = resume?.parsed && typeof resume.parsed === 'object' ? resume.parsed : null;
  if (!cvText.trim() && !parsed) {
    fill(container, note('amber', 'Customise CV needs an uploaded resume.'));
    return { cancel() {} };
  }
  const body = { job: requestJob(job, detail), resume: { cvText, parsed } };
  return run(container, '/api/job-match/tailor', body, (data) => renderTailor(data, job));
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

const slug = (s) => str(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

function renderTailor(data, job) {
  const text = cvPlainText(data);
  const status = h('span.ja-status.meta-note', { role: 'status' });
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
  const empty = !str(data.summary) && !roles.length && !skills.length;
  const block = (title, ...content) => h('div.explain-block', null, h('p.label', null, title), content);
  return h('div.ja-tailor', null,
    empty
      ? note('amber', 'Nothing in the AI draft could be confirmed against your CV. Try again.')
      : h('div.ja-actions', null,
        button('Copy', { icon: 'copy', size: 'sm', onClick: copy }),
        button('Download .txt', { icon: 'save', size: 'sm', onClick: download }),
        status),
    str(data.summary) && block('Summary', h('p', null, data.summary)),
    roles.length > 0 && block('Experience', roles.map((e) => h('div.ja-role', null,
      h('p.explain-req', null, `${str(e.title)} · ${str(e.company)}`),
      arr(e.bullets).length > 0 && h('ul', null, arr(e.bullets).map((b) => h('li', null, b)))))),
    skills.length > 0 && block('Skills', h('p', null, skills.join(', '))),
    removed.length > 0 && block('Removed by the fact check',
      h('p.meta-note', null, 'These lines named a number, employer, title, skill or claim your CV does not support, so they were taken out.'),
      h('ul.explain-list', null, removed.map((r) => h('li', null, h('p', null, str(r.text)), h('p.explain-ev', null, str(r.reason)))))));
}

export function openCoverLetter({ job }) {
  try {
    localStorage.setItem(COVER_LETTER_KEY, JSON.stringify({
      id: job?.id, title: job?.title, company: job?.company, url: job?.url, at: new Date().toISOString(),
    }));
  } catch (err) {
    log.warn('handoff not stored', { errName: err?.name });
  }
  location.hash = '#/cover-letter';
}
