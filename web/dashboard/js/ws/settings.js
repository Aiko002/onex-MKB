import { h, fill } from '../ui/dom.js';
import { button, field, formLayout, input, pillField, pillGroup, statusLine } from '../ui/controls.js';
import { avatar } from '../shell/avatar.js';
import { letterCount } from '../profile-fields.js';
import { APPLICATION_TYPES, hasTypeChoice } from '@app/applicationTypes.js';
import { getExtensionInfo } from '@app/extensionClient.js';
import { loadProfileStore } from '@app/profileStore.js';
import { listResumes, loadResumeStore } from '@app/resumeStore.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('settings');

// Settings: who this browser's profile says you are on the left; what is kept
// here, and what is sent to the AI, on the right. The profile card's Settings
// pill opens it. There is no account, plan or credit count to show: the site
// has none.

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;

export function mount(body, ctx) {
  let alive = true;

  // ---------- you ----------
  const pic = h('div.set-pic');
  const nameIn = input({ readOnly: true, 'data-bind': 'name', placeholder: 'Not added yet' });
  const emailIn = input({ readOnly: true, type: 'email', 'data-bind': 'email', placeholder: 'Not added yet' });
  const file = h('input', { type: 'file', id: 'avatar-input', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: onPicture });
  const picError = h('p.small', { role: 'alert', hidden: true });

  async function onPicture() {
    const chosen = file.files[0];
    file.value = '';
    if (!chosen) return;
    picError.hidden = true;
    const wrong = !chosen.type.startsWith('image/') ? 'Choose an image file: PNG, JPEG, WebP or GIF.'
      : chosen.size > MAX_AVATAR_BYTES ? 'That image is over 5 MB. Choose a smaller one.' : '';
    if (wrong) { picError.textContent = wrong; picError.hidden = false; return; }
    try {
      await ctx.updateAvatar(chosen);
      ctx.toast('Picture changed. It is kept in this browser.');
    } catch (error) {
      ctx.toast(error?.message || 'Couldn’t change your picture. Try again.', 'error');
    }
  }

  const you = h('div', null,
    h('div.set-who', null, pic,
      h('div', null,
        button('Change picture', { size: 'sm', onClick: () => file.click() }), file,
        h('p.small.muted', null, 'Kept in this browser. Up to 5 MB.'), picError)),
    h('div.fields', null,
      field({ label: 'Name', span: 3, control: nameIn }),
      field({ label: 'Email', span: 3, control: emailIn }),
      // Only with something to choose from: with Job alone there is no picker (src/applicationTypes.js).
      hasTypeChoice() && pillField({
        label: 'Applying for',
        make: (labelledby) => h('div', { id: 'type-picker' }, pillGroup({
          labelledby, value: ctx.applicationType.id, onChange: (id) => ctx.chooseType(id),
          options: APPLICATION_TYPES.map((t) => ({ value: t.id, label: t.label })),
        })),
      })),
    h('p.set-links.small.muted', null, h('span', null, 'Your name and email come from the profile in use. ', h('a', { href: '#/my-profiles' }, 'Edit your profile'))));

  // ---------- this browser ----------
  const counts = { Profiles: h('dd', null, '–'), 'Saved answers': h('dd', null, '–'), Letters: h('dd', null, '–'), Resumes: h('dd', null, '–') };
  const extension = statusLine();
  extension.set('Looking for the extension…');

  const side = h('div.stack-lg', null,
    h('section', null, h('h2.caps.muted', null, 'Kept in this browser'),
      h('dl.set-counts', null, Object.entries(counts).map(([k, dd]) => h('div', null, h('dt', null, k), dd)))),
    h('section', null, h('h2.caps.muted', null, 'Extension'), extension),
    h('section', null, h('h2.caps.muted', null, 'What the AI is sent'),
      h('p', null, 'Uploading a resume sends that file to be read. An AI fit report or a customised resume sends the resume or profile you are matched on, and that job’s description. They go to Groq or Google Gemini, only when you ask.'),
      h('p.small.muted', null, 'Matching runs here in your browser. Your answers and letters are not sent to the AI.')));

  fill(body, formLayout({ eyebrow: 'This browser', title: 'Settings', lead: 'Who you are here, and where your details are kept.', form: you, side }));

  Promise.all([loadProfileStore(), loadResumeStore()]).then(([store, resumes]) => {
    const profiles = Object.values(store.profiles);
    const total = (count) => profiles.reduce((n, p) => n + count(p), 0);
    counts.Profiles.textContent = String(profiles.length);
    counts['Saved answers'].textContent = String(total((p) => p.savedAnswers?.length ?? 0));
    counts.Letters.textContent = String(total((p) => letterCount(p.coverLetters)));
    counts.Resumes.textContent = String(listResumes(resumes).length);
  }).catch((e) => log.warn('counts unavailable', { errName: e?.name }));

  getExtensionInfo().then(({ state, version }) => {
    if (!alive) return;
    if (state === 'current') extension.set(`Connected, version ${version}. What you save here is copied to it.`, 'ok');
    else extension.set('Not found in this browser. Your details are saved here either way.');
  });

  const stop = ctx.watchUser((user) => {
    fill(pic, avatar(user));
    nameIn.value = user.name;
    emailIn.value = user.email;
  });

  return { unmount() { alive = false; stop(); } };
}
