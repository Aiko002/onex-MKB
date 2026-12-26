import { h, fill } from '../ui/dom.js';
import { badge, button, field, iconButton, input, note, pillGroup, select, spinner } from '../ui/controls.js';
import { confirmDialog, openDialog } from '../ui/dialog.js';
import { fileDrop } from '../ui/file-drop.js';
import { MAX_RESUMES, MAX_RESUME_NAME_LENGTH, deleteResume, renameResume, saveParsedResume, setActiveResumeId } from '@app/resumeStore.js';
import { MAX_RESUME_LABEL, RESUME_ACCEPT_ATTR, parseResumeFile } from '@app/resumeParse.js';
import { LEVELS } from '@app/jobmatch/index.js';
import { listProfiles } from '@app/profileStore.js';
import { log as baseLog } from '@app/logger.js';
import { engine } from './engine.js';
import { LEVEL_LABELS } from './view-model.js';

const log = baseLog.child('job-match');

/**
 * A place to drop or pick a resume, read with /api/parse-resume and kept in
 * this browser's resume library. `onDone` runs once it is stored and active.
 */
export function resumeDrop({ onDone, title = 'Drop your resume here' }) {
  let busy = false;
  let error = '';
  const el = h('div.drop');
  const file = h('input', { type: 'file', accept: RESUME_ACCEPT_ATTR, hidden: true, onchange: () => {
    const chosen = file.files?.[0];
    file.value = ''; // the same file twice fires no change otherwise
    if (chosen) read([chosen]);
  } });

  function draw() {
    fill(el,
      h('div', null, h('p', null, busy ? 'Reading your resume…' : title), h('p', null, busy ? 'Picking out your roles, skills and years.' : `PDF or image, up to ${MAX_RESUME_LABEL}.`)),
      busy ? spinner() : button('Choose a file', { kind: 'solid', size: 'sm', icon: 'upload', onClick: () => file.click() }),
      file,
      error && note('error', error));
  }

  async function read(files) {
    error = '';
    if (files.length > 1) { error = 'Drop one resume at a time.'; draw(); return; }
    busy = true;
    draw();
    try {
      const parsed = await parseResumeFile(files[0]);
      if (!parsed.ok) { error = parsed.error.message; return; }
      await saveParsedResume(parsed);
      await onDone?.();
    } catch (e) {
      log.warn('resume upload failed', { errName: e?.name });
      error = e?.message || 'That file could not be read. Try another.';
    } finally {
      busy = false;
      draw();
    }
  }
  const drop = fileDrop(el, { isDisabled: () => busy, onDrop: read });
  draw();
  return { el, destroy: drop.destroy };
}

/** "What you are matched on": a resume or a profile, and the years and level read from it. */
export function openSource({ toast, returnTo }) {
  const body = h('div.stack-lg');
  let drop = null;
  let renaming = null;
  const stop = engine.subscribe(draw);
  const dialog = openDialog({
    title: 'What you are matched on', body, returnTo, className: 'source-dialog',
    foot: [button('Done', { kind: 'solid', onClick: () => dialog.close() })],
    onClose: () => { stop(); drop?.destroy(); },
  });

  function draw() {
    const fid = body.contains(document.activeElement) ? document.activeElement.dataset.fid || document.activeElement.dataset.value : null;
    drop?.destroy();
    drop = null;
    const { cand } = engine.state;
    fill(body,
      pillGroup({ label: 'Match on', value: engine.source, options: [{ value: 'resume', label: 'A resume' }, { value: 'profile', label: 'A profile' }], onChange: (v) => engine.setSource(v) }),
      engine.source === 'resume' ? resumes() : profiles(),
      cand && h('section', null,
        h('h3.caps.muted', null, engine.overridden ? 'Experience, set by you' : 'Experience, read from it'),
        h('div.fields.source-exp', null,
          field({ label: 'Years', span: 3, className: 'span-half', control: input({
            type: 'number', min: '0', max: '60', step: '0.5', value: cand.years ?? '', 'data-fid': 'years',
            onchange: (e) => {
              const n = e.target.value === '' ? NaN : Number(e.target.value);
              if (Number.isFinite(n) && n >= 0 && n <= 60) engine.setExperience({ years: n });
            },
          }) }),
          field({ label: 'Level', span: 3, className: 'span-half', control: select([...LEVELS, 'manager'].map((value) => ({ value, label: LEVEL_LABELS[value] || value })), {
            value: cand.level, 'data-fid': 'level', onchange: (e) => engine.setExperience({ level: e.target.value }),
          }) })),
        engine.overridden && button('Go back to what was read', { kind: 'quiet', size: 'sm', onClick: () => engine.resetExperience() })));
    if (fid) body.querySelector(`[data-fid="${CSS.escape(fid)}"], [data-value="${CSS.escape(fid)}"]`)?.focus();
  }

  function resumes() {
    const list = engine.resumes;
    drop = list.length < MAX_RESUMES ? resumeDrop({ title: list.length ? 'Add another resume' : undefined, onDone: async () => { await engine.sync(); toast('Resume read. Your matches are updated.'); } }) : null;
    return h('section.stack', null,
      list.length > 0 && h('ul.source-list', null, list.map((r) => {
        const on = r.id === engine.resume?.id;
        if (renaming === r.id) {
          const name = input({ value: r.name, maxLength: MAX_RESUME_NAME_LENGTH, 'aria-label': 'Resume name' });
          const row = h('form.source-row', { onsubmit: async (e) => {
            e.preventDefault();
            try { await renameResume(r.id, name.value); renaming = null; await engine.sync(); } catch (err) { toast(err.message, 'error'); }
          } }, name, button('Save', { size: 'sm', type: 'submit', kind: 'solid' }), button('Cancel', { size: 'sm', kind: 'quiet', onClick: () => { renaming = null; draw(); } }));
          requestAnimationFrame(() => name.select());
          return h('li', null, row);
        }
        return h('li', null, h('div.menu-row', null,
          h('button.menu-item', { type: 'button', 'aria-current': on ? 'true' : null, 'data-fid': `cv-${r.id}`, onclick: async () => { await setActiveResumeId(r.id); await engine.sync(); } },
            h('span', null, r.name), r.needsReupload && badge('Upload it again', { line: true })),
          iconButton('edit', { label: `Rename ${r.name}`, onClick: () => { renaming = r.id; draw(); } }),
          iconButton('trash', { label: `Delete ${r.name}`, onClick: async () => {
            if (!await confirmDialog({ title: `Delete ${r.name}?`, body: 'It is removed from this browser. This cannot be undone.', confirm: 'Delete', make: button })) return;
            try { await deleteResume(r.id); await engine.sync(); } catch (err) { toast(err.message, 'error'); }
          } })));
      })),
      drop ? drop.el : h('p.small.muted', null, `That is the limit of ${MAX_RESUMES} resumes. Delete one to add another.`));
  }

  function profiles() {
    if (!engine.profiles) return note('error', 'Your profiles could not be read.');
    return field({ label: 'Profile', control: select(listProfiles(engine.profiles).map((p) => ({ value: p.id, label: p.name })), {
      value: engine.profileId, 'data-fid': 'profile', onchange: (e) => engine.setProfile(e.target.value),
    }) });
  }

  draw();
}
