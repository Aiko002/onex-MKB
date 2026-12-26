import { h, fill, ico } from '../ui/dom.js';
import { badge, button, linkButton, note, skeleton, spinner } from '../ui/controls.js';
import { openDialog } from '../ui/dialog.js';
import { safeHref, safeHtml } from '../ui/safe-html.js';
import { explainFit, openCoverLetter, tailorCv } from '../ws/job-actions.js';
import { skillLabel } from '@app/jobmatch/index.js';
import { log as baseLog } from '@app/logger.js';
import { detailOf } from './details.js';
import { engine } from './engine.js';
import { FLAG_TEXT, fitExplanation, placesOf, placeAndWork, postedText, salaryText } from './view-model.js';

const log = baseLog.child('job-card');

// A job, opened from its card or row: why it fits (the skills the resume shares
// with the posting, the ones it does not, and why the score is what it is),
// which is already known; the two that ask the AI (ws/job-actions.js); and the
// job's description, read from the board it is on.

export function openWhy(card, { returnTo }) {
  const { job, result } = card;
  const { cand } = engine.state;
  const nice = job.pref.filter((s) => cand.skills.includes(s));
  const matched = [...result.matched, ...nice];
  const niceMissing = job.pref.filter((s) => !cand.skills.includes(s));
  const places = placesOf(card);
  const href = safeHref(job.url);

  // ---------- what takes a request ----------
  const panel = h('div.why-panel', { id: 'why-panel', hidden: true });
  let shown = null;
  let seq = 0;
  let running = null;
  const acts = {
    explain: { label: 'AI fit report' },
    tailor: { label: 'Customise resume' },
  };
  for (const [kind, act] of Object.entries(acts)) {
    act.el = h('button.pill', { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'why-panel', 'aria-pressed': 'false', 'data-act': kind, onclick: () => toggle(kind) }, act.label);
  }

  function toggle(kind) {
    const was = shown;
    seq += 1;
    running?.cancel();
    running = null;
    shown = was === kind ? null : kind;
    for (const [k, act] of Object.entries(acts)) {
      act.el.setAttribute('aria-expanded', String(k === shown));
      act.el.setAttribute('aria-pressed', String(k === shown));
    }
    panel.hidden = !shown;
    if (shown) load(shown);
    else fill(panel);
  }

  function load(kind) {
    const mine = ++seq;
    fill(panel, spinner('Loading the posting…'));
    detailOf(job).then((detail) => {
      if (mine !== seq) return;
      running = kind === 'explain'
        ? explainFit(panel, { job, candidate: engine.explainCandidate(), detail })
        : tailorCv(panel, { job, resume: engine.tailorResume(), detail });
    }, () => {
      if (mine === seq) fill(panel, unread(() => load(kind)));
    });
  }

  const unread = (again) => note('error', h('p', null, 'The posting could not be loaded. Check your connection and try again.'),
    button('Try again', { size: 'sm', onClick: again }));

  // ---------- the description ----------
  const posting = h('div.why-posting');
  function describe() {
    posting.setAttribute('aria-busy', 'true');
    fill(posting, h('p.sr-only', null, 'Loading the description…'), skeleton(['38%', '96%', '88%', '92%', '64%']));
    detailOf(job).then((detail) => {
      const text = detail.html ? safeHtml(detail.html) : detail.text && h('p', null, detail.text);
      fill(posting, detail.gone ? note('warn', 'This posting has been taken down.')
        : text ? h('div.posting', null, text) : h('p.muted', null, 'This posting has no description here. Apply opens it on the company’s site.'));
    }, (err) => {
      log.warn('job detail failed', { errName: err?.name });
      fill(posting, unread(describe));
    }).finally(() => posting.removeAttribute('aria-busy'));
  }

  // ---------- what is known already ----------
  const list = (title, ids, opts, none) => h('section', null, h('h3.caps.muted', null, title),
    ids.length ? h('ul.badges', null, ids.map((id) => h('li', null, badge(skillLabel(id), opts)))) : h('p.small.muted', null, none));
  const facts = [
    places.length === 1 && [ico('pin', 16), placeAndWork(job)],
    [ico('wallet', 16), salaryText(job) || 'Salary not listed'],
    [ico('clock', 16), postedText(job.posted) ? `Posted ${postedText(job.posted).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase())}` : 'Posting date not listed'],
    ...result.flags.filter((f) => f !== 'above_band' || job.minYears == null).map((f) => [ico('info', 16), FLAG_TEXT[f] ?? f]),
  ].filter(Boolean);

  const body = h('div.stack-lg', null,
    h('ul.why-facts', null, facts.map((f) => h('li', null, f[0], h('span', null, f[1])))),
    h('section', null, h('h3.caps.muted', null, 'Why it fits'), h('p.why-text', null, fitExplanation(card, cand))),
    h('div.why-skills', null,
      list('Matching skills', matched, { icon: 'check' }, 'None of the skills it lists are on your resume.'),
      h('div', null,
        list('Gaps', result.missing, { line: true }, 'None: you have every required skill it lists.'),
        niceMissing.length > 0 && h('p.small.muted.why-nice', null, `Nice to have: ${niceMissing.map(skillLabel).join(', ')}`))),
    places.length > 1 && h('section', null, h('h3.caps.muted', null, `Open in ${places.length} places`),
      h('ul.why-places', null, places.map(({ place, url }) => {
        const to = safeHref(url);
        return h('li', null, to ? h('a', { href: to, target: '_blank', rel: 'noopener noreferrer' }, place) : place);
      }))),
    h('section', null, h('h3.caps.muted', null, 'Go further'),
      h('div.pills', null, Object.values(acts).map((a) => a.el)), panel),
    h('section', null, h('h3.caps.muted', null, 'Job description'), posting));
  describe();

  // The description rides along when the posting can be read; without it Cover Letter asks for a paste.
  const letter = button('Write a cover letter', { kind: 'outline', onClick: async () => {
    letter.disabled = true;
    const detail = await detailOf(job).catch(() => null);
    dialog.close();
    openCoverLetter({ job, detail });
  } });
  const dialog = openDialog({
    eyebrow: `${result.score}% match · ${job.company}`, title: job.title, wide: true, className: 'why-dialog', returnTo,
    body,
    foot: [letter, href ? linkButton('Apply', href, { iconEnd: 'external', attrs: { title: 'Opens the company’s site' } }) : button('No link to apply', { disabled: true })],
    onClose: () => { seq += 1; running?.cancel(); },
  });
  return dialog;
}
