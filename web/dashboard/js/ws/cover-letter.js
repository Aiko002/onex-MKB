import { h, fill } from '../ui/dom.js';
import {
  badge, button, field, formLayout, iconButton, input, note, pillField, pillGroup, reveal, select, spinner, statusLine, textarea,
} from '../ui/controls.js';
import { confirmDialog } from '../ui/dialog.js';
import { profileSwitcher } from '../ui/switchers.js';
import { firstBracket, letterOutline } from '../letter-outline.js';
import { copyText, lengthText } from './writing.js';
import { takeCoverJob } from './job-actions.js';
import { tabDraft } from './tab-draft.js';
import { getExtensionInfo, sendToExtension } from '@app/extensionClient.js';
import { getActiveLegacyProfile, loadProfileStore, updateActiveProfileData, MAX_COVER_LETTERS_PER_PROFILE } from '@app/profileStore.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('ui');

// Cover Letter — the job on the left (one of the matches, or typed in), the
// letter for it on the right.
//
// This site has no route that writes a letter (parser/vitePlugin.js serves
// three, all about resumes and postings), so the page does not claim to. A
// letter starts from an outline of what is known (js/letter-outline.js), with
// brackets where only they can write, or from a copy of a letter of their own.
//
// Their letters are kept on the active profile (up to
// MAX_COVER_LETTERS_PER_PROFILE), each with the versions made from it for one
// job or another, and the extension fills from them.
//
// Named by the application type this browser picked (ctx.applicationType):
// "Cover Letter", "Personal Statement"… A letter is saved with the type's id.

const NAME_MAX = 32;
const SAVE_DEBOUNCE_MS = 500;
const MATCHES_LISTED = 30;
const OUTLINE = '';                   // "Start from" when it is no letter of theirs

const normalize = (letters = []) => letters.map((t) => ({ ...t, variants: Array.isArray(t.variants) ? t.variants : [] }));
const text = (value) => (typeof value === 'string' ? value : '');
const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** A name that fits, cut between words. */
const shorten = (name) => (name.length <= NAME_MAX ? name : name.slice(0, NAME_MAX + 1).replace(/[\s,]+\S*$/, '')).trim();
const versionName = (v) => [v.company, v.role].filter(Boolean).join(', ') || 'One job';

// A letter not saved yet, with the job it is for.
const { read: readDraft, write: writeDraft } = tabDraft('letter');

export function mount(body, ctx, ws) {
  const appType = ctx.applicationType;
  const LABEL = appType.coverLetterLabel;                 // "Cover Letter"
  const noun = LABEL.toLowerCase();
  const documents = appType.documentLabel.toLowerCase();  // "cover letters"
  const hasMatches = appType.features?.jobMatches === true;

  let alive = true;
  let letters = [];
  let baseId = OUTLINE;               // the letter to start from
  // What is on the page: { kind: 'new' } not saved, { kind: 'letter', id } one
  // of theirs, { kind: 'version', id, versionId } one made from it for a job.
  let doc = { kind: 'new' };
  let started = '';                   // the page as "Start" left it, so typing over it is told apart
  let madeFrom = OUTLINE;             // the letter the page was copied from: saving files it as a version of that one
  let restore = true;                 // whether load() brings back what was not saved
  let engine = null;
  let skillLabel = null;
  let stopEngine = null;
  let picked = '';                    // the matched job's id
  let addedId = null;                 // a letter of theirs just added: once written, it is what to start from

  // ---------- persistence ----------
  async function persist(next) {
    letters = normalize(next);
    await updateActiveProfileData({ coverLetters: letters });
    return ctx.syncToExtension();
  }

  /**
   * Debounced writes of a letter's or a version's fields, read-modify-write
   * against the store. Edits made within the debounce are merged (a rename
   * and a body edit in the same half-second both land), and leaving the page
   * or the profile flushes them.
   */
  let pending = new Map();
  let saveTimer = null;
  function saveSoon(id, versionId, patch) {
    const key = `${id}|${versionId ?? ''}`;
    pending.set(key, { id, versionId, patch: { ...pending.get(key)?.patch, ...patch } });
    status.set('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flushSaves, SAVE_DEBOUNCE_MS);
  }
  async function flushSaves() {
    clearTimeout(saveTimer);
    const edits = [...pending.values()];
    pending = new Map();
    if (!edits.length) return;
    const store = await loadProfileStore();
    let next = normalize(store.profiles[store.activeProfileId]?.coverLetters || []);
    for (const { id, versionId, patch } of edits) {
      next = next.map((t) => (t.id !== id ? t : versionId
        ? { ...t, variants: t.variants.map((v) => (v.id === versionId ? { ...v, ...patch } : v)) }
        : { ...t, ...patch }));
    }
    try {
      await persist(next);
      if (!alive) return;
      if (!pending.size) status.set('Saved on this device', 'ok');
      if (addedId && letters.find((t) => t.id === addedId)?.body?.trim()) {
        baseId = addedId;
        addedId = null;
      }
      renderList();
      renderBases();
      refresh();
    } catch (e) {
      log.warn('save failed', { errName: e?.name });
      if (alive) status.set('Couldn’t save. Change something to try again', 'error');
    }
  }

  async function load() {
    const store = await loadProfileStore();
    if (!alive) return;
    letters = normalize(store.profiles[store.activeProfileId]?.coverLetters || []);
    baseId = letters.find((t) => t.body?.trim())?.id ?? OUTLINE;
    madeFrom = OUTLINE;
    started = '';
    const draft = restore ? readDraft() : null;
    restore = false;
    show({ kind: 'new' }, '');
    if (draft) {
      // Back on a letter not saved: it and its job come back. A job just handed over goes first.
      if (!descIn.value) {
        companyIn.value = text(draft.company);
        roleIn.value = text(draft.role);
        descIn.value = text(draft.description);
        pointsIn.value = text(draft.points);
      }
      const known = (id) => id === OUTLINE || letters.some((t) => t.id === id);
      if (known(draft.baseId)) baseId = draft.baseId;
      if (known(draft.madeFrom)) madeFrom = draft.madeFrom;
      picked = text(draft.picked);
      if (text(draft.body)) {
        show({ kind: 'new' }, draft.body);
        status.set('Not saved yet', 'dirty');
      }
    }
    renderBases();
    renderList();
    refresh();
  }

  // ---------- the job ----------
  const jobSelect = select([{ value: '', label: 'Loading your matches…' }], { disabled: true, onchange: (e) => pickJob(e.target.value) });
  const jobHint = h('p.field-hint', { hidden: true });
  const companyIn = input({ placeholder: 'Company or organisation' });
  const roleIn = input({ placeholder: 'Role' });
  const descIn = textarea({
    rows: 4, maxRows: 10, placeholder: 'Paste it to have it in front of you while you write',
  });
  const descField = field({ label: hasMatches ? 'Job description' : 'Description', optional: true, control: descIn });
  const pointsIn = textarea({ rows: 1, maxRows: 8, placeholder: 'e.g. I moved to Leeds in May; I use their app' });
  // The skills a matched job asks for, from the matcher (jobmatch/engine.js).
  const skillsEl = h('div.field.field-badges', { hidden: true });
  let have = [];
  const handoffEl = h('div', { hidden: true });
  const showHandoff = (kind, message) => {
    fill(handoffEl, note(kind, h('p', null, message)));
    handoffEl.hidden = false;
  };
  const grow = () => [descIn, pointsIn, page].forEach((el) => el.dispatchEvent(new Event('grow')));

  /** Fills the three fields, and says what is still missing. */
  function fillFrom(job, where) {
    companyIn.value = text(job.company);
    roleIn.value = text(job.role);
    descIn.value = text(job.description);
    descField.setError('');
    // An application form with no job ad on it (Lever's /apply page, say):
    // the scrapers leave the description empty rather than send the form.
    if (descIn.value.trim()) showHandoff('ok', `Filled from ${where}.`);
    else showHandoff('warn', `Filled the company and role from ${where}, which has no job description on it.`);
    grow();
    refresh();
  }

  async function takeHandoff() {
    const matched = takeCoverJob(); // "Write a cover letter" on a matched job
    if (matched) { picked = matched.id || ''; fillFrom(matched, 'Job Matches'); if (engine) renderMatches(engine.state); return; }
    const id = ctx.takeCoverHandoff();
    if (!id) return;
    const info = await getExtensionInfo();
    if (!alive) return;
    let reply = null;
    if (info.state === 'current' && info.capabilities.includes('cover-handoff')) {
      try {
        reply = await sendToExtension('GET_COVER_HANDOFF', { id });
      } catch {
        reply = null;
      }
      if (!alive) return;
    }
    // The job asked for is not here; one left from before must not pass for it.
    const clearJob = () => { [companyIn, roleIn, descIn].forEach((el) => { el.value = ''; }); grow(); refresh(); };
    if (!reply) {
      clearJob();
      showHandoff('error', 'The extension couldn’t be reached for the job page’s details. Fill in the job below instead.');
      return;
    }
    const job = reply.success && reply.job && typeof reply.job === 'object' ? reply.job : null;
    if (!job) {
      clearJob();
      showHandoff('warn', 'The job page’s details have expired. Click “Customize cover letter” on the job page again, or fill in the job below.');
      return;
    }
    fillFrom(job, 'the job page');
  }

  /** The matched jobs, once the matcher is here. It is the job board's, so its filters and roles hold. */
  async function loadMatches() {
    try {
      ([{ engine }, { skillLabel }] = await Promise.all([import('../jobmatch/engine.js'), import('@app/jobmatch/index.js')]));
    } catch (e) {
      log.warn('matches unavailable', { errName: e?.name });
      jobHint.textContent = 'Your matches could not be loaded. Fill in the job below.';
      jobHint.hidden = false;
      return;
    }
    if (!alive) return;
    stopEngine = engine.subscribe(renderMatches);
    renderMatches(engine.state);
    engine.sync();
  }

  function renderMatches({ status: at, cards }) {
    if (at === 'boot' || at === 'loading') return;
    const list = cards.slice(0, MATCHES_LISTED);
    const { control } = jobSelect;
    fill(control,
      h('option', { value: '' }, list.length ? 'Choose a matched job, or fill one in below' : 'No matched jobs yet'),
      list.map(({ job, result }) => h('option', { value: job.id }, `${job.title}, ${job.company} (${result.score}%)`)));
    control.disabled = !list.length;
    control.value = list.some((c) => c.job.id === picked) ? picked : '';
    jobHint.hidden = list.length > 0;
    fill(jobHint, 'Matches come from the ', h('a', { href: '#/job-matches' }, 'job board'), '. You can fill in the job below instead.');
    renderSkills();
  }

  async function pickJob(id) {
    picked = id;
    handoffEl.hidden = true;
    renderSkills();
    const card = engine.state.cards.find((c) => c.job.id === id);
    if (!card) return;
    const { job } = card;
    companyIn.value = job.company;
    roleIn.value = job.title;
    descIn.value = '';
    descIn.disabled = true;
    fill(jobHint, spinner('Reading the posting…'));
    jobHint.hidden = false;
    refresh();
    const detail = await import('../jobmatch/details.js').then((m) => m.detailOf(job)).catch((e) => { log.warn('job detail failed', { errName: e?.name }); return null; });
    if (!alive || picked !== id) return;
    descIn.disabled = false;
    jobHint.hidden = true;
    descIn.value = text(detail?.text);
    descField.setError(detail?.gone ? 'This posting has been taken down.'
      : descIn.value ? '' : 'The posting could not be read. You can paste its description here.');
    grow();
    refresh();
  }

  /** What the picked job asks for that the resume shows, and what it does not. */
  function renderSkills() {
    const card = picked && engine?.state.cards.find((c) => c.job.id === picked);
    const names = (ids) => ids.map(skillLabel);
    have = card ? names(card.result.matched) : [];
    skillsEl.hidden = !have.length;
    if (skillsEl.hidden) return;
    const gaps = names(card.result.missing);
    fill(skillsEl, h('p.field-k.caps', null, 'It asks for these, and you have them'),
      h('ul.badges', null, have.map((s) => h('li', null, badge(s, { icon: 'check' })))),
      gaps.length > 0 && h('p.field-hint', null, `Not on your resume: ${gaps.join(', ')}.`));
  }

  // ---------- the rest of the form ----------
  const basesEl = h('div.field');
  function renderBases() {
    const usable = letters.filter((t) => t.body?.trim());
    if (baseId && !usable.some((t) => t.id === baseId)) baseId = OUTLINE;
    const options = [{ value: OUTLINE, label: 'An outline' }, ...usable.map((t) => ({ value: t.id, label: t.name }))];
    const change = (v) => { baseId = v; refresh(); };
    // A few is a row of pills; ten letters is a list.
    const next = options.length <= 5
      ? pillField({ label: 'Start from', make: (labelledby) => pillGroup({ labelledby, options, value: baseId, onChange: change }) })
      : field({ label: 'Start from', control: select(options, { value: baseId, onchange: (e) => change(e.target.value) }) });
    const hint = h('p.field-hint', null, usable.length ? 'A letter of yours is copied for this job. The one you start from stays as it is.' : `The job and your points in order, with [brackets] for you to fill in. Once you have saved a ${noun}, you can start from that instead.`);
    const focused = basesEl.contains(document.activeElement);
    next.append(hint);
    fill(basesEl, ...next.childNodes);
    if (focused) basesEl.querySelector('[tabindex="0"], select')?.focus();
  }

  const goBtn = button(`Start ${noun}`, { kind: 'solid', type: 'submit' });
  const form = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); start(); } },
    h('div.fields', null,
      handoffEl,
      hasMatches && field({ label: 'Matched job', control: h('div', null, jobSelect, jobHint) }),
      field({ label: 'Company', span: 3, control: companyIn }),
      field({ label: 'Role', span: 3, control: roleIn }),
      skillsEl,
      descField,
      field({ label: 'Points to mention', optional: true, control: pointsIn }),
      basesEl),
    h('div.form-actions', null, goBtn));
  handoffEl.classList.add('field');
  // Starting replaces the page, so it takes the button: Enter in a field does not.
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); });
  [companyIn, roleIn, descIn, pointsIn].forEach((el) => el.addEventListener('input', () => { if (descIn.value.trim()) descField.setError(''); refresh(); }));

  // ---------- the page ----------
  const page = textarea({ rows: 16, placeholder: `Write or paste your ${noun} here, or press Start.`, 'aria-label': LABEL });
  const nameIn = input({ maxLength: NAME_MAX });
  const nameField = field({ label: 'Name', control: nameIn });
  nameField.hidden = true;
  const what = h('p.caps');
  const count = h('p.caps.num');
  const status = statusLine();
  const saveBtn = button('Save', { kind: 'solid', size: 'sm', onClick: saveLetter });
  const copyBtn = button('Copy', { size: 'sm', icon: 'copy', onClick: () => copyText(page.value, ctx.toast) });
  const downloadBtn = button('Download', { size: 'sm', icon: 'download', onClick: download });
  const newBtn = button('New', { kind: 'quiet', size: 'sm', icon: 'plus', onClick: startOver });
  const listEl = h('section.side-list', { 'aria-label': `Saved ${documents}` });

  page.addEventListener('input', () => {
    if (!page.value.trim()) madeFrom = OUTLINE; // emptied: what comes next is not a copy of anything
    if (doc.kind === 'new') status.set(page.value.trim() ? 'Not saved yet' : '', 'dirty');
    else {
      const target = letters.find((t) => t.id === doc.id);
      if (doc.kind === 'letter' && target) target.body = page.value;
      saveSoon(doc.id, doc.versionId, { body: page.value });
    }
    refresh();
  });
  nameIn.addEventListener('input', () => {
    const name = nameIn.value.slice(0, NAME_MAX);
    if (!name.trim()) return; // a letter keeps its last name rather than none
    saveSoon(doc.id, null, { name });
  });

  function show(next, value) {
    doc = next;
    page.value = value;
    status.set('');
    const letter = letters.find((t) => t.id === doc.id);
    nameField.hidden = doc.kind !== 'letter';
    nameIn.value = doc.kind === 'letter' ? letter?.name ?? '' : '';
    const version = letter?.variants.find((v) => v.id === doc.versionId);
    what.textContent = doc.kind === 'letter' ? `One of your ${documents}` : version ? `For ${versionName(version)}` : `Your ${noun}`;
    grow();
  }

  function refresh() {
    const has = !!page.value.trim();
    count.textContent = lengthText(page.value);
    // A saved letter saves itself as it is typed; the button is for one that is new.
    saveBtn.hidden = doc.kind !== 'new';
    saveBtn.disabled = !has;
    copyBtn.disabled = !has;
    downloadBtn.disabled = !has;
    newBtn.hidden = doc.kind === 'new' && !has;
  }

  /** Leaves a letter not saved for another: asked about when something typed would be lost. */
  const mayLeave = async () => doc.kind !== 'new' || !page.value.trim() || page.value === started || confirmDialog({
    title: `Leave this ${noun} unsaved?`, body: 'What you have written is dropped.', confirm: 'Leave it', make: button,
  });

  async function startOver() {
    if (!await mayLeave()) return;
    await flushSaves();
    writeDraft(null);
    madeFrom = OUTLINE;
    started = '';
    show({ kind: 'new' }, '');
    refresh();
    renderList();
    page.focus();
  }

  // ---------- the saved ones ----------
  const fileInput = h('input', { type: 'file', accept: '.txt,.text,.md', hidden: true, onchange: onFile });
  function renderList() {
    const full = letters.length >= MAX_COVER_LETTERS_PER_PROFILE;
    const openLetter = (t) => async () => { if (!await leaveNew()) return; show({ kind: 'letter', id: t.id }, t.body || ''); renderList(); refresh(); page.focus(); };
    const openVersion = (t, v) => async () => { if (!await leaveNew()) return; show({ kind: 'version', id: t.id, versionId: v.id }, v.body || ''); renderList(); refresh(); page.focus(); };
    fill(listEl,
      h('h2.h3', null, letters.length ? `Saved ${documents} (${letters.reduce((n, t) => n + 1 + t.variants.length, 0)})` : `Saved ${documents}`),
      h('p.small.muted', null, letters.length
        ? 'The extension can fill these on an application page.'
        : `None yet. Save one you write here, or add a ${noun} you already use.`),
      letters.length > 0 && h('ul.saved', null, letters.map((t) => h('li.saved-item', null,
        h('div.saved-head', null, h('h3', null, t.name), doc.kind === 'letter' && doc.id === t.id && badge('Open', { icon: 'check' })),
        h('p.saved-text', null, t.body?.trim() || 'Empty. Open it to write or paste the letter.'),
        h('div.saved-foot', null,
          button('Edit', { size: 'sm', onClick: openLetter(t), attrs: { 'aria-label': `Edit ${t.name}` } }),
          iconButton('trash', { label: `Delete ${t.name}`, onClick: () => removeLetter(t) })),
        t.variants.length > 0 && h('ul.versions', { 'aria-label': `Made from ${t.name}` }, t.variants.map((v) => h('li', { 'aria-current': doc.versionId === v.id ? 'true' : null },
          h('button.link', { type: 'button', onclick: openVersion(t, v) }, versionName(v)),
          v.createdAt && h('span.small.muted', null, dateFormat.format(new Date(v.createdAt))),
          iconButton('trash', { label: `Delete the version for ${versionName(v)}`, onClick: () => removeVersion(t, v) }))))))),
      full
        ? h('p.small.muted.list-add', null, `That is the limit of ${MAX_COVER_LETTERS_PER_PROFILE} for this profile. Delete one to add another.`)
        : h('div.pills.list-add', null,
          button(`Add a ${noun}`, { size: 'sm', icon: 'plus', onClick: () => addLetter({}) }),
          button('Upload a file', { size: 'sm', icon: 'upload', onClick: () => fileInput.click(), title: 'A .txt or .md file' }), fileInput));
  }

  /** Before another letter takes the page. → whether it may */
  async function leaveNew() {
    if (!await mayLeave()) return false;
    writeDraft(null);
    await flushSaves();
    return true;
  }

  async function addLetter({ name, value = '' }) {
    if (letters.length >= MAX_COVER_LETTERS_PER_PROFILE) return null;
    if (!await leaveNew()) return null;
    const letter = {
      id: `cl-${Date.now()}`,
      name: (name || `Letter ${letters.length + 1}`).trim().slice(0, NAME_MAX),
      body: value,
      createdAt: new Date().toISOString(),
      applicationType: appType.id,
      variants: [],
    };
    await persist([...letters, letter]);
    if (!alive) return null;
    show({ kind: 'letter', id: letter.id }, value);
    status.set('Saved on this device', 'ok');
    if (value.trim()) baseId = letter.id;
    else addedId = letter.id;
    renderBases();
    renderList();
    refresh();
    if (!value) nameIn.select();
    return letter;
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const value = (await file.text()).trim();
      if (!value) { ctx.toast('That file is empty.', 'error'); return; }
      await addLetter({ name: file.name.replace(/\.[^.]+$/, ''), value });
    } catch {
      ctx.toast('Couldn’t read that file. Try a .txt file.', 'error');
    }
  }

  async function removeLetter(t) {
    if (doc.id === t.id) show({ kind: 'new' }, '');
    await flushSaves();
    await persist(letters.filter((x) => x.id !== t.id));
    if (!alive) return;
    afterRemoval(`${t.name} deleted.`);
  }
  async function removeVersion(t, v) {
    if (doc.versionId === v.id) show({ kind: 'new' }, '');
    await flushSaves();
    await persist(letters.map((x) => (x.id === t.id ? { ...x, variants: x.variants.filter((y) => y.id !== v.id) } : x)));
    if (!alive) return;
    afterRemoval('Version deleted.');
  }
  function afterRemoval(message) {
    renderBases();
    renderList();
    refresh();
    listEl.querySelector('button')?.focus();
    ctx.toast(message);
  }

  async function saveLetter() {
    const value = page.value.trim();
    if (!value) return;
    const company = companyIn.value.trim();
    const role = roleIn.value.trim();
    const now = new Date().toISOString();
    try {
      if (letters.some((t) => t.id === madeFrom)) {
        const version = { id: `clv-${Date.now()}`, company, role, jdSnippet: descIn.value.slice(0, 500), body: value, createdAt: now };
        await persist(letters.map((t) => (t.id === madeFrom ? { ...t, lastUsed: now, variants: [version, ...t.variants] } : t)));
        show({ kind: 'version', id: madeFrom, versionId: version.id }, value);
      } else {
        if (letters.length >= MAX_COVER_LETTERS_PER_PROFILE) {
          status.set(`Not saved: this profile has its ${MAX_COVER_LETTERS_PER_PROFILE} already. Delete one below first`, 'error');
          return;
        }
        const name = shorten([company, role].filter(Boolean).join(', ')) || `Letter ${letters.length + 1}`;
        const letter = { id: `cl-${Date.now()}`, name, body: value, createdAt: now, applicationType: appType.id, variants: [] };
        await persist([...letters, letter]);
        show({ kind: 'letter', id: letter.id }, value);
      }
      if (!alive) return;
      writeDraft(null);
      status.set('Saved on this device', 'ok');
      renderBases();
      renderList();
      refresh();
      page.focus();
    } catch (e) {
      log.warn('save failed', { errName: e?.name });
      status.set('Couldn’t save. Try again', 'error');
    }
  }

  function download() {
    const name = [noun, companyIn.value].join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '') || 'letter';
    const href = URL.createObjectURL(new Blob([`${page.value.trim()}\n`], { type: 'text/plain' }));
    h('a', { href, download: `${name}.txt` }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  // ---------- starting one ----------
  async function start() {
    await flushSaves(); // the starting letter may have just been edited
    const typed = doc.kind === 'new' && page.value.trim() && page.value !== started;
    if (typed && !await confirmDialog({ title: `Replace the ${noun} on the page?`, body: 'What you have written there is not saved.', confirm: 'Replace it', make: button })) return;
    const base = letters.find((t) => t.id === baseId);
    let value = base?.body;
    if (!base) {
      const profile = (await getActiveLegacyProfile()) || {};
      value = letterOutline({
        company: companyIn.value, role: roleIn.value, points: pointsIn.value, skills: have, forJobs: hasMatches,
        name: [profile.firstName, profile.lastName].map(text).filter(Boolean).join(' '),
      });
    }
    if (!alive) return;
    show({ kind: 'new' }, value);
    started = value;
    madeFrom = base ? base.id : OUTLINE;
    keepDraft();
    status.set(base ? `Copied from ${base.name}, not saved yet. Check it names the right company` : 'Not saved yet. Replace each [bracket] with your own words', 'dirty');
    renderList();
    refresh();
    // On to the first thing to write.
    const at = firstBracket(value) ?? [0, 0];
    page.focus({ preventScroll: true });
    page.setSelectionRange(...at);
    reveal(sheet, 'start'); // on a phone the letter is below the form
  }

  /** A letter not saved, with its job, for this tab. */
  function keepDraft() {
    if (doc.kind !== 'new') return;
    const draft = {
      body: page.value.trim(), company: companyIn.value, role: roleIn.value, description: descIn.value, points: pointsIn.value, picked, baseId, madeFrom,
    };
    writeDraft([draft.body, draft.company, draft.role, draft.description, draft.points].some((v) => v.trim()) ? draft : null);
  }
  addEventListener('pagehide', keepDraft);

  // ---------- layout ----------
  const sheet = h('div.sheet.is-letter', null, page);
  // Edits still waiting on the debounce belong to the profile being left; a letter not saved comes along.
  const switcher = profileSwitcher({
    beforeChange: async () => { await flushSaves(); keepDraft(); },
    onChange: () => { ctx.refreshUser(); restore = true; load(); },
  });
  fill(body, formLayout({
    eyebrow: 'Write', title: ws?.label ?? LABEL, lead: hasMatches ? `Pick a job, start from an outline or a letter you like, and keep what you write.` : `Say what it is for, start from an outline, and keep what you write.`, tools: switcher.el, form,
    side: [
      h('div.form-side-top', null, what, count),
      nameField, sheet,
      h('div.side-acts', null, saveBtn, copyBtn, downloadBtn, newBtn),
      status, listEl,
    ],
  }));

  renderBases();
  renderList();
  refresh();
  load().then(() => { if (alive) takeHandoff(); });
  if (hasMatches) loadMatches();

  return {
    unmount() {
      keepDraft();
      alive = false;
      removeEventListener('pagehide', keepDraft);
      flushSaves();
      stopEngine?.();
      switcher.destroy();
    },
  };
}

