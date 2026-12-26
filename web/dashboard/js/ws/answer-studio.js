import { h, fill } from '../ui/dom.js';
import { badge, button, field, formLayout, iconButton, input, pillField, statusLine, textarea } from '../ui/controls.js';
import { confirmDialog } from '../ui/dialog.js';
import { profileSwitcher } from '../ui/switchers.js';
import { copyText, lengthText } from './writing.js';
import { tabDraft } from './tab-draft.js';
import { getActiveLegacyProfile, loadProfileStore, saveLegacyUserProfile } from '@app/profileStore.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('ui');

// Answer Studio — an application question and its answer on the left, the
// answers already saved on the right. They are kept on the active profile and
// the extension fills the same questions from them.
//
// Nothing here writes for you: this site has no route that generates answers
// (parser/vitePlugin.js serves three, all about resumes and postings), so the
// page says nothing about AI and offers none.

const OFTEN_ASKED = [
  'Why do you want to work here?',
  'Why are you leaving your current role?',
  'Tell us about a project you are proud of.',
  'What are your salary expectations?',
  'When can you start?',
];

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const { read: readDraft, write: writeDraft } = tabDraft('answer');

export function mount(body, ctx, ws) {
  let alive = true;
  let profile = {};
  let vault = [];
  let activeId = null;       // the saved answer being edited
  let justSaved = null;      // the one saved last, marked in the list
  let dirty = false;         // what is in the editor is not saved
  let saving = false;
  let search = '';

  // ---------- the form ----------
  const question = textarea({ rows: 1, placeholder: 'As the form words it', 'aria-required': 'true' });
  const questionField = field({ label: 'Question', control: question });
  const often = pillField({ label: 'Often asked', make: (labelledby) => h('div.pills', { role: 'group', 'aria-labelledby': labelledby }) });
  const answer = textarea({ rows: 8, placeholder: 'Write or paste your answer', 'aria-required': 'true' });
  const answerField = field({ label: 'Your answer', control: answer });
  const count = h('p.field-hint.num', { hidden: true });
  answerField.append(count);
  const status = statusLine();
  const saveBtn = button('Save answer', { kind: 'solid', type: 'submit' });
  const copyBtn = button('Copy', { icon: 'copy', onClick: () => copyText(answer.value, ctx.toast) });
  const newBtn = button('New answer', { kind: 'quiet', icon: 'plus', onClick: async () => { if (await mayLeave()) { resetEditor(); question.focus(); } } });

  const form = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
    h('div.fields', null, questionField, often, answerField),
    h('div.form-actions', null, saveBtn, copyBtn, newBtn, status));

  // ---------- the saved ones ----------
  const heading = h('h2.h3');
  const searchIn = input({ type: 'search', placeholder: 'Search your answers', 'aria-label': 'Search saved answers', oninput: (e) => { search = e.target.value; drawList(); } });
  const list = h('div');
  const saved = h('section.side-list.is-first', { 'aria-label': 'Saved answers' }, heading, searchIn, list);

  const switcher = profileSwitcher({
    onChange: () => { ctx.refreshUser(); load(); },
    // A new answer comes along to the next profile; changes to a saved one belong to this profile, so they are saved to it.
    beforeChange: () => (activeId && dirty ? save() : keepDraft()),
  });

  fill(body, formLayout({
    eyebrow: 'Write', title: ws?.label ?? 'Answer Studio', lead: 'Write an answer to an application question once, and keep it for next time.', tools: switcher.el, form,
    side: saved,
  }));

  question.addEventListener('input', () => { questionField.setError(''); changed(); });
  answer.addEventListener('input', () => { answerField.setError(''); changed(); });

  function changed() {
    const any = question.value.trim() || answer.value.trim();
    dirty = !!any;
    status.set(any ? (activeId ? 'Changes not saved yet' : 'Not saved yet') : '', 'dirty');
    refresh();
  }

  function refresh() {
    const q = question.value.trim();
    const a = answer.value.trim();
    copyBtn.disabled = !a;
    newBtn.hidden = !activeId && !q && !a;
    saveBtn.querySelector('.btn-label').textContent = activeId ? 'Save changes' : 'Save answer';
    count.textContent = lengthText(a);
    count.hidden = !a;
    // Offered while there is no question yet, and only the ones not answered already.
    const left = OFTEN_ASKED.filter((o) => !vault.some((item) => same(item.question, o)));
    often.hidden = !!q || !left.length;
    if (!often.hidden) {
      fill(often.querySelector('.pills'), left.map((o) => h('button.pill', { type: 'button', onclick: () => {
        question.value = o;
        questionField.setError('');
        grow();
        changed();
        answer.focus();
      } }, o)));
    }
  }

  function renderSaved() {
    heading.textContent = vault.length ? `Saved answers (${vault.length})` : 'Saved answers';
    searchIn.hidden = vault.length < 2;
    drawList();
  }

  function drawList() {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = vault.filter((item) => { const t = `${item.question} ${item.answer}`.toLowerCase(); return words.every((w) => t.includes(w)); });
    if (!vault.length) { fill(list, h('p.muted', null, 'None yet. The extension fills application questions from the answers you save here.')); return; }
    if (!hits.length) { fill(list, h('p.small.muted', { role: 'status' }, `No saved answer mentions “${search.trim()}”.`)); return; }
    // Newest first: the one just saved is the one looked for.
    fill(list, h('ul.saved', null, [...hits].reverse().map((item) => h('li.saved-item', { 'aria-current': item.id === activeId ? 'true' : null },
      h('div.saved-head', null,
        h('h3', null, item.question),
        item.id === activeId ? badge('Open') : item.id === justSaved && badge('Saved', { icon: 'check' })),
      h('p.saved-text', null, item.answer),
      h('div.saved-foot', null,
        button('Edit', { size: 'sm', onClick: () => edit(item), attrs: { 'aria-label': `Edit: ${item.question}` } }),
        iconButton('copy', { label: 'Copy', onClick: () => copyText(item.answer, ctx.toast) }),
        iconButton('trash', { label: 'Delete this answer', onClick: () => removeItem(item) }))))));
  }

  // Where field-sizing is missing, a value set from here has to be measured too.
  const grow = () => [question, answer].forEach((el) => el.dispatchEvent(new Event('grow')));

  function resetEditor() {
    writeDraft(null);
    activeId = null;
    dirty = false;
    question.value = '';
    answer.value = '';
    questionField.setError('');
    answerField.setError('');
    status.set('');
    grow();
    refresh();
    renderSaved();
  }

  /** Whether what is in the editor may be replaced: asked only when something would be lost. */
  const mayLeave = async () => !dirty || confirmDialog({
    title: activeId ? 'Leave without saving your changes?' : 'Leave this answer unsaved?',
    body: 'What you have written is dropped.', confirm: 'Leave it', make: button,
  });

  async function edit(item) {
    if (item.id === activeId) { answer.focus(); return; }
    if (!await mayLeave()) return;
    writeDraft(null);
    dirty = false;
    activeId = item.id;
    justSaved = null;
    question.value = String(item.question || '');
    answer.value = String(item.answer || '');
    questionField.setError('');
    answerField.setError('');
    status.set('');
    grow();
    refresh();
    renderSaved();
    answer.focus();
  }

  // ---------- data ----------
  async function load() {
    const draft = readDraft();
    await loadProfileStore();
    const stored = await getActiveLegacyProfile();
    if (!alive) return;
    profile = stored || {};
    vault = Array.isArray(profile.vault) ? profile.vault : [];
    resetEditor();
    if (!draft) return;
    // Back on what was not saved, here or before a reload.
    if (vault.some((item) => item.id === draft.id)) activeId = draft.id;
    question.value = String(draft.question || '');
    answer.value = String(draft.answer || '');
    writeDraft(draft);
    grow();
    changed();
    renderSaved();
  }

  async function persist(next) {
    const latest = (await getActiveLegacyProfile()) || profile;
    profile = { ...latest, vault: next };
    await saveLegacyUserProfile(profile);
    vault = next;
    return ctx.syncToExtension(profile);
  }

  async function save() {
    if (saving) return;
    const q = question.value.trim();
    const a = answer.value.trim();
    const twice = q && vault.some((item) => item.id !== activeId && same(item.question, q));
    questionField.setError(!q ? 'Type or paste the question first.' : twice ? 'This question is already saved. Edit it in the list instead.' : '');
    answerField.setError(a ? '' : 'Write the answer first.');
    if (!q || twice) { question.focus(); return; }
    if (!a) { answer.focus(); return; }

    saving = true;
    const id = activeId ?? Date.now();
    try {
      const { state, synced } = (await persist(activeId
        ? vault.map((item) => (item.id === id ? { ...item, question: q, answer: a } : item))
        : [...vault, { id, question: q, answer: a }])) ?? {};
      if (!alive) return;
      justSaved = id;
      search = '';
      searchIn.value = '';
      resetEditor();
      status.set(state === 'current' && synced ? 'Saved and synced to the extension' : 'Saved on this device', 'ok');
      question.focus();
    } catch (e) {
      log.warn('save failed', { errName: e?.name });
      if (alive) status.set('Couldn’t save. Try again', 'error');
    } finally {
      saving = false;
    }
  }

  async function removeItem({ id }) {
    try {
      await persist(vault.filter((i) => i.id !== id));
    } catch (e) {
      log.warn('delete failed', { errName: e?.name });
      ctx.toast('Couldn’t delete that answer. Try again.', 'error');
      return;
    }
    if (!alive) return;
    if (activeId === id) resetEditor();
    else { refresh(); renderSaved(); }
    (list.querySelector('button') || question).focus();
    ctx.toast('Answer deleted.');
  }

  /** What is in the editor and not saved, for this tab. */
  function keepDraft() {
    const q = question.value.trim();
    const a = answer.value.trim();
    writeDraft(dirty && (q || a) ? { id: activeId, question: q, answer: a } : null);
  }
  addEventListener('pagehide', keepDraft);

  refresh();
  renderSaved();
  load();

  return {
    unmount() {
      keepDraft();
      alive = false;
      removeEventListener('pagehide', keepDraft);
      switcher.destroy();
    },
  };
}
