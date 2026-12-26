import { h, ico, fill, uid } from '../ui/dom.js';
import {
  button, checkbox, field, formLayout, iconButton, input, more, pillField, pillGroup, pillToggles, removablePill,
  segmentBar, select, setBusy, spinner, statusLine, textarea,
} from '../ui/controls.js';
import { fileDrop } from '../ui/file-drop.js';
import { profileSwitcher } from '../ui/switchers.js';
import {
  YEARS_LABEL, completeness, customValue, isOwnField, linkValue, webLink, withCustom, withLink, withWorkAuth, workAuth,
} from '../profile-fields.js';
import { profileDrafts } from './profile-drafts.js';
import { COUNTRIES, DIAL_CODES, DIAL_CODE_HOMES, GENDERS } from '../../../../extension/constants.js';
import {
  CARRY_OVER, DEFAULT_PROFILE, RACES, VETERAN_STATUS,
  carryOver as carryOverData, emptyCertificate, emptyCustomField, emptyCustomForm, emptyEducation, emptyExperience,
} from '@app/profileDefaults.js';
import { createProfile, getActiveLegacyProfile, listProfiles, loadProfileStore, saveLegacyUserProfile } from '@app/profileStore.js';
import { parseResumeFile, RESUME_ACCEPT_ATTR, MAX_RESUME_LABEL } from '@app/resumeParse.js';
import { mergeParsedResumeIntoProfile } from '@app/resumeToProfile.js';
import { saveParsedResume } from '@app/resumeStore.js';
import { log as baseLog } from '@app/logger.js';

const log = baseLog.child('ui');

// Profile — what autofill fills from. The ten details most forms ask for come
// first (js/profile-fields.js); everything else the profile holds is under
// "More details", a fold per section.
//
// "Your own form" makes a new profile holding a form; a profile with
// no name or email yet offers Carry over, copying chosen sections from another.
// A form profile (autofillData.formProfile) starts blank: it shows and saves
// only its forms and the sections carried into it, never the editor's defaults
// (United States, +1, empty rows), which autofill would otherwise fill with.
//
// Resume upload: parseResumeFile (src/resumeParse.js) does the transport,
// mergeParsedResumeIntoProfile (src/resumeToProfile.js) the translation, and
// the result is merged OVER the profile in the editor — never replacing it —
// for the user to review and save. The parse is also filed in the resume
// library (best effort: losing that copy must never cost the merge), handed
// the RAW parser output, because the corpus indexes the parser's field names.
//
// Saving writes the local profile store and pushes the profile to the
// extension (ONEXTAP_SYNC_DATA); a failed push is reported, never fatal. The
// status after a save follows what is installed (getExtensionInfo in
// src/extensionClient.js): synced to the extension, or saved on this device
// without one.

// LinkedIn and Portfolio have fields of their own.
const OWN_LINKS = ['LinkedIn', 'Portfolio'];
const LINK_TYPES = ['GitHub', 'Other'].map((t) => ({ value: t, label: t }));
const NOTICE = ['Immediately', '2 weeks', '1 month', '3 months'];

// Carry over's sections (CARRY_OVER, by label) as the builders below name them.
const SECTION_OF = {
  'Basic info': 'basic', Links: 'links', Address: 'address', Education: 'education', Experience: 'experience',
  Certificates: 'certificates', Skills: 'skills', 'Current job': 'job', Pay: 'pay', EEO: 'eeo', 'Custom fields': 'custom',
};
// What a form profile keeps besides its sections' keys.
const FORM_PROFILE_KEYS = ['formProfile', 'customForms', 'vault', 'coverLetters', '_activeProfileId', '_activeProfileName'];

/** A stored profile, ready to render: every key the editor binds, filled in. */
const hydrate = (saved) => mergeParsedResumeIntoProfile(saved, {});
const filledIn = (v) => (typeof v === 'string' ? v.trim() !== '' : typeof v === 'number');

export function mount(body, ctx) {
  let profile = hydrate(DEFAULT_PROFILE);
  let loaded = false;
  let dirty = false;
  let parsing = false;
  let uploadError = '';
  let alive = true;
  let resumeDrop = null;
  let activeId = null;
  let others = []; // the other profiles, Carry over's sources
  let carryFrom = null;
  let isNew = false;
  let formMode = false; // a form profile: blank but for its forms and what was carried in
  const shown = new Set(); // a form profile's sections, by builder key
  const carryPick = new Set(CARRY_OVER.map(([label]) => label));
  const opened = new Set(); // folds left open, across a redraw
  let fields = {}; // the main fields, by PROFILE_FIELDS' key

  // ---------- chrome ----------
  // Carry over starts from the profile being left.
  const switcher = profileSwitcher({ onChange: () => { ctx.refreshUser(); load(); }, beforeChange: () => { carryFrom = activeId; keepEdits(); } });
  const status = statusLine();
  status.classList.add('savebar-status');
  const saveBtn = button('Save changes', { kind: 'solid', type: 'submit' });
  const top = h('div.profile-top');
  const main = h('div.fields');
  const rest = h('div.form-more');
  const form = h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); save(); } },
    top, main, rest,
    h('div.form-actions', null, saveBtn, status));
  const side = h('div');

  fill(body, formLayout({
    eyebrow: 'Autofill', title: 'Profile', lead: 'What the extension types for you on application forms.', tools: switcher.el, form, side,
  }));

  // Enter in a field moves on to nothing: it must not save a half-filled form.
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('input:not([type="submit"])')) e.preventDefault();
  });

  function touch() {
    if (!dirty) {
      dirty = true;
      status.set('Unsaved changes', 'dirty');
      // In reach from here on, wherever in the form the next change is.
      saveBtn.parentElement.classList.add('is-sticky');
    }
    renderSide();
  }
  function keepEdits() {
    if (dirty) profileDrafts.keep(activeId, toSave());
    dirty = false;
  }
  profileDrafts.watch(() => dirty);

  // ---------- binding helpers ----------
  // Inputs write straight into `profile` and mark it dirty; only a change of
  // shape (a row added or removed, a country that moves the dial code)
  // rebuilds a section, so typing never loses focus.
  const text = (get, set, props = {}) => input({
    value: get() ?? '',
    oninput: (e) => { set(e.target.value); touch(); },
    ...props,
  });
  const area = (get, set, props = {}) => textarea({
    value: get() ?? '',
    oninput: (e) => { set(e.target.value); touch(); },
    ...props,
  });
  const pick = (options, get, set, props = {}) => select(options, {
    value: get() ?? '',
    onchange: (e) => { set(e.target.value); touch(); },
    ...props,
  });
  const rowsOf = (key) => (Array.isArray(profile[key]) ? profile[key] : (profile[key] = []));

  /** `el`, checked when it is left and before saving. `check(value)` → what is wrong, or ''. */
  function checked(el, check) {
    const control = el.querySelector('input:not([type="hidden"])');
    el.validate = () => { const wrong = check(control.value.trim()); el.setError(wrong); return !wrong; };
    control.addEventListener('blur', el.validate);
    control.addEventListener('input', () => { if (control.getAttribute('aria-invalid')) el.validate(); });
    return el;
  }
  const isEmail = (v) => (!v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? '' : 'Enter an email like name@example.com.');
  const isLink = (v) => (!v || webLink(v) ? '' : 'Enter a web address like https://example.com/you.');
  const isYears = (v) => (!v || (/^\d{1,2}(\.\d)?$/.test(v) && Number(v) <= 60) ? '' : 'Enter a number of years, such as 4 or 2.5.');

  // ---------- the ten main fields ----------
  const has = (section) => !formMode || shown.has(section);

  function renderMain() {
    const phoneId = uid('phone');
    const t = (key, props) => text(() => profile[key], (v) => { profile[key] = v; }, props);
    const link = (type, placeholder) => text(() => linkValue(profile, type), (v) => { profile.urls = withLink(profile, type, v); }, { type: 'url', placeholder });
    fields = {
      firstName: has('basic') && field({ label: 'First name', span: 3, control: t('firstName', { autocomplete: 'given-name' }) }),
      lastName: has('basic') && field({ label: 'Last name', span: 3, control: t('lastName', { autocomplete: 'family-name' }) }),
      email: has('basic') && checked(field({ label: 'Email', span: 3, control: t('email', { type: 'email', autocomplete: 'email' }) }), isEmail),
      phone: has('basic') && field({
        label: 'Phone', span: 3, labelFor: phoneId,
        control: h('div.field-group', null, dialPicker(), t('phone', { type: 'tel', autocomplete: 'tel-national', id: phoneId })),
      }),
      location: has('address') && field({ label: 'City', span: 3, control: text(() => profile.address?.city, (v) => { setAddress('city', v); }, { autocomplete: 'address-level2' }) }),
      country: has('basic') && field({
        label: 'Country', span: 3,
        control: select(COUNTRIES.map((c) => ({ value: c.name, label: c.name })), { value: profile.country, 'data-fid': 'country', onchange: (e) => onCountry(e.target.value) }),
      }),
      linkedin: has('links') && checked(field({ label: 'LinkedIn', span: 3, control: link('LinkedIn', 'https://linkedin.com/in/…') }), isLink),
      portfolio: has('links') && checked(field({ label: 'Portfolio', span: 3, control: link('Portfolio', 'https://…') }), isLink),
      years: has('custom') && checked(field({
        label: 'Years of experience', span: 3,
        control: text(() => customValue(profile, YEARS_LABEL), (v) => { profile.customFields = withCustom(profile, YEARS_LABEL, v); }, { inputmode: 'decimal', placeholder: 'e.g. 4' }),
      }), isYears),
      workAuth: has('custom') && pillField({
        label: 'Work authorization',
        hint: 'For the country you apply in. Leave it blank and autofill skips the question.',
        make: (labelledby) => pillGroup({
          labelledby, value: workAuth(profile),
          options: [
            { value: 'yes', label: 'Authorized' },
            { value: 'later', label: 'Authorized, sponsorship later' },
            { value: 'sponsor', label: 'Need sponsorship' },
            { value: '', label: 'Leave blank' },
          ],
          onChange: (v) => { profile.customFields = withWorkAuth(profile, v); touch(); },
        }),
      }),
      notice: has('pay') && noticeField(),
    };
    fill(main, Object.values(fields));
    main.hidden = !Object.values(fields).some(Boolean);
  }

  function noticeField() {
    const stored = () => String(profile.noticePeriod || '').trim();
    const known = (v) => NOTICE.find((n) => n.toLowerCase() === v.toLowerCase());
    const own = input({ placeholder: 'e.g. 6 weeks', 'aria-label': 'Notice period, in your words', value: known(stored()) ? '' : stored(), oninput: (e) => { profile.noticePeriod = e.target.value; touch(); } });
    own.classList.add('notice-own');
    own.hidden = !stored() || !!known(stored());
    return pillField({
      label: 'Notice period',
      make: (labelledby) => [
        pillGroup({
          labelledby, value: stored() ? known(stored()) ?? 'other' : null,
          options: [...NOTICE.map((n) => ({ value: n, label: n })), { value: 'other', label: 'Other' }],
          onChange: (v) => {
            own.hidden = v !== 'other';
            profile.noticePeriod = v === 'other' ? own.value : v;
            touch();
          },
        }),
        own,
      ],
    });
  }

  /**
   * The phone's dial code, its own choice. Country sets it (onCountry), but
   * a number can be from elsewhere than where you live, so this changes the
   * code alone and never moves Country.
   *
   * Closed it shows only the code ("+91 ▾"); open, every country by name, A
   * to Z (DIAL_CODES, not the shorter Country list). The native select lies
   * invisible over the code, so it keeps the keyboard and the phone's own
   * picker. Options are keyed by country, since some share a code (+1): the
   * one shown as chosen is the profile's Country if it has this code, else
   * the code's home (DIAL_CODE_HOMES: +1 is the United States, not American
   * Samoa). Only the code is saved. A stored code the list lacks is kept as
   * an option of its own rather than lost on render.
   */
  function dialPicker() {
    const code = profile.countryCode || DEFAULT_PROFILE.countryCode;
    const known = DIAL_CODES.filter((c) => c.dial_code === code);
    const current = (known.find((c) => c.name === profile.country)
      || known.find((c) => c.code === DIAL_CODE_HOMES[code])
      || known[0])?.name || '';
    const label = h('span.dial-code', null, code);
    const options = DIAL_CODES.map((c) => ({ value: c.name, label: `${c.name} (${c.dial_code})` }));
    if (!known.length) options.unshift({ value: '', label: code });
    const { control } = select(options, {
      value: current,
      'aria-label': 'Phone country code',
      onchange: (e) => {
        const chosen = DIAL_CODES.find((c) => c.name === e.target.value);
        if (!chosen) return;
        profile.countryCode = chosen.dial_code;
        label.textContent = chosen.dial_code;
        touch();
      },
    });
    return h('span.dial', null, label, ico('chevron', 14), control);
  }

  const setAddress = (key, v) => { profile.address = { ...DEFAULT_PROFILE.address, ...profile.address, [key]: v }; };

  /**
   * The top-level country sets the phone's dial code, and the address
   * country too — but only while the address is still following it. A
   * deliberately different address country (a mailing address abroad) is
   * left alone, as the backend's editor does.
   */
  function onCountry(name) {
    const chosen = COUNTRIES.find((c) => c.name === name);
    const addr = profile.address || {};
    const following = !addr.country || addr.country === profile.country;
    profile.country = name;
    if (chosen) profile.countryCode = chosen.dial_code;
    if (following) profile.address = { ...DEFAULT_PROFILE.address, ...addr, country: name };
    touch();
    renderMain();
    main.querySelector('[data-fid="country"]')?.focus();
    if (following) rerender('address');
  }

  // ---------- more details, a fold each ----------
  const sections = {
    customForms: { title: 'Your own forms', build: buildForms },
    job: { title: 'Current job', build: buildJob, hint: () => [profile.currentJob?.title, profile.currentJob?.company].filter(filledIn).join(' at ') },
    experience: { title: 'Experience', build: buildExperience, hint: () => counted('experience', (r) => filledIn(r.company) || filledIn(r.title)) },
    education: { title: 'Education', build: buildEducation, hint: () => counted('education', (r) => filledIn(r.school)) },
    skills: { title: 'Skills', build: buildSkills, hint: () => counted('skills', Boolean) },
    certificates: { title: 'Certificates', build: buildCertificates, hint: () => counted('certificates', (r) => filledIn(r.name)) },
    address: { title: 'Full address', build: buildAddress },
    links: { title: 'Other links', build: buildLinks, hint: () => counted('urls', (u) => !OWN_LINKS.includes(u.type) && filledIn(u.value)) },
    pay: { title: 'Pay', build: buildPay },
    basic: { title: 'Birth date and gender', build: buildPersonal },
    eeo: { title: 'Equal opportunity questions', build: buildEeo },
    custom: { title: 'Custom fields', build: buildCustom, hint: () => counted('customFields', (f) => !isOwnField(f) && filledIn(f.label)) },
  };
  const counted = (key, test) => { const n = rowsOf(key).filter(test).length; return n ? String(n) : ''; };
  const built = {};

  function build(key) {
    const s = sections[key];
    if (key === 'customForms' ? !rowsOf('customForms').length && !formMode : !has(key)) return h('div', { hidden: true });
    return more({
      title: s.title, hint: s.hint?.(), open: opened.has(key) || (key === 'customForms' && formMode), id: `profile-${key}`,
      onToggle: (on) => (on ? opened.add(key) : opened.delete(key)),
    }, s.build());
  }
  function rerender(key, focus) {
    const next = build(key);
    built[key].replaceWith(next);
    built[key] = next;
    if (focus) next.querySelector(focus)?.focus();
  }
  function renderAll() {
    renderTop();
    renderMain();
    fill(rest, Object.keys(sections).map((key) => (built[key] = build(key))));
    renderSide();
  }

  function renderTop() {
    fill(top, buildCarry(), !formMode && buildResume());
  }

  function buildCarry() {
    if (!(isNew || formMode) || !others.length) return null;
    return h('section.panel-green.profile-carry', { 'aria-label': 'Carry over' },
      h('h2.h3', null, 'Bring fields from another profile'),
      h('div.fields', null,
        field({
          label: 'From', span: 3,
          control: select(others.map((o) => ({ value: o.id, label: o.name })), { value: carryFrom, onchange: (e) => { carryFrom = e.target.value; } }),
        }),
        pillField({ label: 'Fields', make: (labelledby) => pillToggles({ labelledby, value: carryPick, options: CARRY_OVER.map(([label]) => ({ value: label, label })) }) })),
      button('Carry over', { size: 'sm', onClick: carryOver }));
  }

  function carryOver() {
    const data = carryOverData(others.find((o) => o.id === carryFrom)?.data, carryPick);
    if (!Object.keys(data).length) {
      ctx.toast('Nothing to carry over. Pick a section that profile has filled in.', 'error');
      return;
    }
    for (const [label, keys] of CARRY_OVER) if (keys.some((k) => k in data)) shown.add(SECTION_OF[label]);
    profile = hydrate({ ...profile, ...data });
    touch();
    renderAll();
    ctx.toast('Carried over. Check the fields, then save.');
  }

  function buildResume() {
    const pickInput = h('input', { type: 'file', accept: RESUME_ACCEPT_ATTR, hidden: true });
    pickInput.addEventListener('change', () => {
      const file = pickInput.files?.[0];
      pickInput.value = ''; // the same file twice fires no change otherwise
      startUpload(file);
    });
    const err = h('p.field-err', { role: 'alert', hidden: !uploadError }, ico('alert', 15), h('span', null, uploadError));
    const zone = h('div.drop', null,
      h('div', null,
        h('p', null, parsing ? 'Reading your resume…' : 'Fill this form from your resume'),
        h('p', null, parsing ? 'Picking out your details, history and skills.' : `Drop a PDF or image here, up to ${MAX_RESUME_LABEL}. Nothing is saved until you save.`)),
      parsing ? spinner() : button('Upload resume', { icon: 'upload', size: 'sm', onClick: () => pickInput.click() }),
      pickInput, err);
    // One zone at a time: a rebuilt section replaces the last one's listeners.
    resumeDrop?.destroy();
    resumeDrop = fileDrop(zone, {
      isDisabled: () => parsing,
      onDragChange: (on) => { if (on && uploadError) { uploadError = ''; err.hidden = true; } },
      onDrop: (files) => {
        if (files.length > 1) {
          uploadError = 'Drop one resume at a time.';
          renderTop();
          return;
        }
        startUpload(files[0]);
      },
    });
    return h('section', { 'aria-label': 'Start from a resume' }, zone);
  }

  /** A removable block for one repeated row (education, experience, certificate). */
  function rowBlock(key, index, children, label, title, ...extra) {
    const rows = rowsOf(key);
    return h('div.row', null,
      h('div.row-head', null, h('p.small', null, title),
        iconButton('trash', { label: `Remove ${label}`, onClick: () => { rows.splice(index, 1); touch(); rerender(key); } })),
      h('div.fields', null, children), extra);
  }
  const addButton = (label, onClick) => h('div', null, button(label, { icon: 'plus', size: 'sm', onClick }));
  const bind = (row) => (k, props) => text(() => row[k], (v) => { row[k] = v; }, props);
  const rowName = (parts, fallback) => parts.filter(filledIn).join(', ') || fallback;

  function buildLinks() {
    const urls = rowsOf('urls');
    const mine = urls.filter((u) => !OWN_LINKS.includes(u.type));
    return [
      mine.length > 0 && h('div.rows', null, mine.map((u) => h('div.row-line', null,
        pick(LINK_TYPES, () => (LINK_TYPES.some((t) => t.value === u.type) ? u.type : 'Other'), (v) => { u.type = v; }, { 'aria-label': 'Link type' }),
        text(() => u.value, (v) => { u.value = v; }, { type: 'url', placeholder: 'https://…', 'aria-label': `${u.type || 'Link'} URL` }),
        iconButton('trash', { label: 'Remove link', onClick: () => { urls.splice(urls.indexOf(u), 1); touch(); rerender('links'); } })))),
      addButton('Add link', () => { urls.push({ type: 'Other', value: '' }); touch(); rerender('links', '.row-line:last-child input'); }),
    ];
  }

  function buildAddress() {
    const t = (key, props) => text(() => profile.address?.[key], (v) => setAddress(key, v), props);
    return h('div.fields', null,
      field({ label: 'Address line 1', control: t('addressLine1', { autocomplete: 'address-line1' }) }),
      field({ label: 'Address line 2', span: 3, control: t('addressLine2', { autocomplete: 'address-line2' }) }),
      field({ label: 'Address line 3', span: 3, control: t('addressLine3', { autocomplete: 'address-line3' }) }),
      field({ label: 'State or region', span: 3, control: t('state', { autocomplete: 'address-level1' }) }),
      field({ label: 'Postal code', span: 3, control: t('postalCode', { autocomplete: 'postal-code' }) }),
      field({ label: 'Address country', span: 3, hint: 'Only if it is not the country above.', control: pick(COUNTRIES.map((c) => ({ value: c.name, label: c.name })), () => profile.address?.country, (v) => setAddress('country', v)) }));
  }

  function buildEducation() {
    const rows = rowsOf('education');
    return [
      h('div.rows', null, rows.map((ed, i) => {
        const t = bind(ed);
        return rowBlock('education', i, [
          field({ label: 'School', control: t('school', { placeholder: 'School name' }) }),
          field({ label: 'Degree', span: 3, control: t('degree', { placeholder: 'e.g. B.S.' }) }),
          field({ label: 'Field', span: 3, control: t('field', { placeholder: 'e.g. Computer Science' }) }),
          field({ label: 'Start', span: 2, className: 'span-half', control: t('start', { placeholder: 'YYYY' }) }),
          field({ label: 'End', span: 2, className: 'span-half', control: t('end', { placeholder: 'YYYY' }) }),
          field({ label: 'GPA / CGPA', span: 2, className: 'span-half', control: t('cgpa', { placeholder: 'e.g. 3.8' }) }),
          field({ label: 'Specialization', span: 3, control: t('specialization') }),
          field({ label: 'Minor', span: 3, control: t('minor') }),
          field({ label: 'Graduation year', span: 2, className: 'span-half', control: t('graduationYear', { placeholder: 'YYYY' }) }),
          field({ label: 'Enrollment year', span: 2, className: 'span-half', control: t('enrollmentYear', { placeholder: 'YYYY' }) }),
          field({ label: 'Expected graduation', span: 2, className: 'span-half', control: t('expectedGraduation', { placeholder: 'YYYY' }) }),
        ], 'education', rowName([ed.school], 'New school'));
      })),
      addButton('Add education', () => { rows.push(emptyEducation()); touch(); rerender('education', '.row:last-child input'); }),
    ];
  }

  function buildExperience() {
    const rows = rowsOf('experience');
    return [
      h('div.rows', null, rows.map((ex, i) => {
        const t = bind(ex);
        return rowBlock('experience', i, [
          field({ label: 'Company', span: 3, control: t('company') }),
          field({ label: 'Title', span: 3, control: t('title') }),
          field({ label: 'Start', span: 3, className: 'span-half', control: t('start', { placeholder: 'YYYY-MM' }) }),
          field({ label: 'End', span: 3, className: 'span-half', control: t('end', { placeholder: 'YYYY-MM or Present' }) }),
          h('div.field', null, checkbox({ label: 'Current role', checked: !!ex.isCurrent, onChange: (on) => { ex.isCurrent = on; touch(); } })),
          field({ label: 'Description', control: area(() => ex.description, (v) => { ex.description = v; }, { rows: 2, placeholder: 'What you did, and what came of it' }) }),
        ], 'experience', rowName([ex.title, ex.company], 'New role'));
      })),
      addButton('Add experience', () => { rows.push(emptyExperience()); touch(); rerender('experience', '.row:last-child input'); }),
    ];
  }

  function buildCertificates() {
    const rows = rowsOf('certificates');
    return [
      h('div.rows', null, rows.map((cert, i) => {
        const t = bind(cert);
        return rowBlock('certificates', i, [
          field({ label: 'Name', span: 3, control: t('name', { placeholder: 'Certification name' }) }),
          field({ label: 'Issuer', span: 3, control: t('issuer') }),
          field({ label: 'Date', span: 3, className: 'span-half', control: t('date', { placeholder: 'e.g. March 2023' }) }),
          field({ label: 'Expiry', span: 3, className: 'span-half', control: t('expiry', { placeholder: 'e.g. March 2026' }) }),
        ], 'certificate', rowName([cert.name], 'New certificate'));
      })),
      addButton('Add certificate', () => { rows.push(emptyCertificate()); touch(); rerender('certificates', '.row:last-child input'); }),
    ];
  }

  function buildSkills() {
    const skills = rowsOf('skills');
    const box = input({ placeholder: 'e.g. JavaScript, then Enter' });
    const add = () => {
      const s = box.value.trim();
      if (!s) return;
      if (!skills.some((x) => String(x).toLowerCase() === s.toLowerCase())) {
        skills.push(s);
        touch();
      }
      rerender('skills', 'input');
    };
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); add(); }
    });
    return [
      skills.length > 0 && h('div.pills', null, skills.map((s) => removablePill(s, () => { skills.splice(skills.indexOf(s), 1); touch(); rerender('skills', 'input'); }))),
      h('div.field-group.is-grow', null, field({ label: 'Add a skill', control: box }), button('Add', { size: 'sm', onClick: add })),
    ];
  }

  function buildJob() {
    const job = () => profile.currentJob || (profile.currentJob = { ...DEFAULT_PROFILE.currentJob });
    return h('div.fields', null,
      field({ label: 'Company', span: 3, control: text(() => job().company, (v) => { profile.currentJob = { ...job(), company: v }; }) }),
      field({ label: 'Title', span: 3, control: text(() => job().title, (v) => { profile.currentJob = { ...job(), title: v }; }) }),
      h('div.field', null, checkbox({ label: 'Currently employed here', checked: !!job().isCurrent, onChange: (on) => { profile.currentJob = { ...job(), isCurrent: on }; touch(); } })));
  }

  function buildPay() {
    return h('div.fields', null,
      field({ label: 'Current salary', span: 3, control: text(() => profile.currentSalary, (v) => { profile.currentSalary = v; }, { placeholder: 'e.g. 80,000' }) }),
      field({ label: 'Pay expectation', span: 3, control: text(() => profile.payExpectation, (v) => { profile.payExpectation = v; }, { placeholder: 'e.g. 90,000' }) }));
  }

  function buildPersonal() {
    return h('div.fields', null,
      field({ label: 'Birth date', span: 3, control: text(() => profile.birthDate, (v) => { profile.birthDate = v; }, { type: 'date' }) }),
      field({
        label: 'Gender', span: 3,
        control: pick([{ value: '', label: 'Select…' }, ...GENDERS.map((g) => ({ value: g, label: g }))], () => profile.gender, (v) => { profile.gender = v; }),
      }));
  }

  function buildEeo() {
    const races = new Set(rowsOf('race'));
    return [
      h('p.small.muted', null, 'Optional. Some applications ask, and autofill answers only what you fill in here.'),
      h('div.fields', null,
        pillField({ label: 'Race', make: (labelledby) => pillToggles({
          labelledby, value: races, options: (RACES || []).map((r) => ({ value: r, label: r })), onChange: (v) => { profile.race = [...v]; touch(); },
        }) }),
        field({ label: 'Ethnicity', span: 3, control: text(() => profile.ethnicity, (v) => { profile.ethnicity = v; }) }),
        field({
          label: 'Veteran status', span: 3,
          control: pick([{ value: '', label: 'Select…' }, ...(VETERAN_STATUS || []).map((v) => ({ value: v, label: v }))], () => profile.veteran, (v) => { profile.veteran = v; }),
        }),
        field({ label: 'Disability', control: text(() => profile.disability, (v) => { profile.disability = v; }, { placeholder: 'Describe it, or say you decline to identify' }) })),
    ];
  }

  function buildCustom() {
    const rows = rowsOf('customFields');
    const mine = rows.filter((f) => !isOwnField(f));
    // The label is not decoration: it is what autofill matches a form's
    // field against (the customFields block of buildIntents() in
    // public/content.js), so it asks for the name as a form would print it.
    return [
      h('p.small.muted', null, 'Anything else forms ask: a visa status, a roll number. Name it the way a form labels it and autofill will match it.'),
      mine.length > 0 && h('div.rows', null, mine.map((f) => h('div.row-line', null,
        text(() => f.label, (v) => { f.label = v; }, { placeholder: 'Field name', 'aria-label': 'Field name' }),
        text(() => f.value, (v) => { f.value = v; }, { placeholder: 'Value', 'aria-label': `${f.label || 'Field'} value` }),
        iconButton('trash', { label: 'Remove field', onClick: () => { profile.customFields = rowsOf('customFields').filter((x) => x !== f); touch(); rerender('custom'); } })))),
      addButton('Add field', () => { rowsOf('customFields').push(emptyCustomField()); touch(); rerender('custom', '.row-line:last-child input'); }),
    ];
  }

  // ---------- your own forms ----------
  function buildForms() {
    const forms = rowsOf('customForms');
    const lead = h('p.small.muted', null, 'A site’s own questions with your answers. On that site, a form goes ahead of everything else in your profile.');
    return [
      lead,
      h('div.rows', null, forms.map(formBlock)),
      addButton('Add form', () => { forms.push(emptyCustomForm()); touch(); rerender('customForms', '.rows > .row:last-child input'); }),
    ];
  }

  function formBlock(own, i) {
    const questions = Array.isArray(own.fields) ? own.fields : (own.fields = []);
    return rowBlock('customForms', i, [
      field({ label: 'Form name', span: 3, control: text(() => own.name, (v) => { own.name = v; }, { placeholder: 'e.g. Visa portal' }) }),
      field({ label: 'Site', span: 3, hint: 'Leave empty to use it on every site.', control: text(() => own.site, (v) => { own.site = v; }, { placeholder: 'e.g. myworkdayjobs.com' }) }),
    ], 'form', rowName([own.name], 'New form'),
    h('div.rows.form-questions', null, questions.map((q, j) => h('div.row-line', null,
      text(() => q.label, (v) => { q.label = v; }, { placeholder: 'Question, as the form prints it', 'aria-label': 'Question' }),
      text(() => q.value, (v) => { q.value = v; }, { placeholder: 'Your answer', 'aria-label': `${q.label || 'Question'} answer` }),
      iconButton('trash', { label: 'Remove question', onClick: () => { questions.splice(j, 1); touch(); rerender('customForms'); } })))),
    addButton('Add question', () => { questions.push(emptyCustomField()); touch(); rerender('customForms', `.rows > .row:nth-child(${i + 1}) .row-line:last-child input`); }));
  }

  async function newFormProfile() {
    if (dirty) {
      await save(); // never drop this profile's edits on the way out
      if (dirty) return;
    }
    try {
      const from = activeId;
      const names = new Set(listProfiles(await loadProfileStore()).map((p) => p.name.toLowerCase()));
      let name = 'Form';
      for (let i = 2; names.has(name.toLowerCase()); i += 1) name = `Form ${i}`;
      await createProfile(name, { formProfile: true });
      carryFrom = from;
      await switcher.refresh();
      await load();
      profile.customForms = [emptyCustomForm()];
      touch();
      rerender('customForms', 'input');
      ctx.toast(`${name} made. Carry over what it needs, write the form, then save.`);
    } catch (e) {
      log.warn('form profile failed', { errName: e?.name });
      ctx.toast(e?.message || 'Couldn’t make a new profile. Try again.', 'error');
    }
  }

  // ---------- the right panel: how complete it is ----------
  const meter = h('div');
  const formBtn = button('Your own form', { icon: 'plus', size: 'sm', onClick: newFormProfile });
  fill(side, meter,
    h('section.side-foot', null,
      h('h2.h3', null, 'Questions only one site asks'),
      h('p.small.muted', null, 'Write them down once with your answers, and autofill uses them on that site: a visa portal, a college application, one company’s screening questions.'),
      h('div.pills', null, formBtn)));

  function renderSide() {
    if (!loaded) return;
    if (formMode) {
      fill(meter, h('p.caps.muted', null, 'Form profile'), h('p.side-lead', null, 'This profile fills only what you put in it: its forms, and what you carry over.'));
      return;
    }
    const c = completeness(profile);
    fill(meter,
      h('div.form-side-top', null, h('p.caps', null, 'Completeness'), h('p.caps', null, `${c.filled} of ${c.total}`)),
      h('p.side-big', null, h('b', null, String(c.percent), h('small', null, '%'))),
      segmentBar({ value: c.filled, max: c.total, ticks: 60, label: `${c.percent}% complete` }),
      c.missing.length
        ? h('section.side-missing', null, h('h2.h3', null, 'Still missing'),
          h('ul', null, c.missing.map((m) => h('li', null, h('button.menu-item', { type: 'button', onclick: () => focusField(m.key) }, h('span', null, m.label), ico('plus', 16))))))
        : h('p.side-lead', null, 'All ten are filled in. These are what most application forms ask first.'));
  }

  function focusField(key) {
    const el = fields[key];
    if (!el) return;
    (el.querySelector('[role="radio"][tabindex="0"]') || el.querySelector('input, select'))?.focus({ preventScroll: true });
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  }

  // ---------- load / upload / save ----------
  async function load() {
    const store = await loadProfileStore();
    const saved = await getActiveLegacyProfile();
    if (!alive) return;
    activeId = store.activeProfileId;
    others = listProfiles(store).filter((p) => p.id !== activeId).map((p) => ({ ...p, data: store.profiles[p.id]?.autofillData || {} }));
    if (!others.some((o) => o.id === carryFrom)) carryFrom = others[0]?.id;
    isNew = !saved?.firstName && !saved?.email;
    // Edits left unsaved when this page last closed.
    const draft = profileDrafts.take(activeId);
    const from = draft || saved;
    formMode = from?.formProfile === true;
    shown.clear();
    opened.clear();
    // Read off what is stored, before the editor's defaults fill it in.
    for (const [label, keys] of CARRY_OVER) if (keys.some((k) => from?.[k] !== undefined)) shown.add(SECTION_OF[label]);
    profile = hydrate(from || DEFAULT_PROFILE);
    loaded = true;
    dirty = false;
    status.set('');
    renderAll();
    if (draft) touch();
  }

  async function startUpload(file) {
    if (!file || parsing) return;
    uploadError = '';
    parsing = true;
    renderTop();
    try {
      const result = await parseResumeFile(file);
      if (!alive) return;
      if (!result.ok) {
        uploadError = result.error.message;
        return;
      }
      profile = mergeParsedResumeIntoProfile(profile, result.parsed);
      // A form asks for the years as a number; the resume gives one.
      const years = Number(result.parsed?.yearsExperience);
      if (has('custom') && Number.isFinite(years) && years > 0 && !customValue(profile, YEARS_LABEL)) profile.customFields = withCustom(profile, YEARS_LABEL, String(years));
      touch();

      // The library copy lets Job Matches and the popup reuse this one upload.
      // Strictly non-blocking: a full store must never cost the merge above.
      let storeWarning = '';
      try {
        await saveParsedResume(result);
      } catch (e) {
        storeWarning = e?.message || 'Could not save this resume to your library.';
        log.warn('resume library write failed; profile merge kept', { errName: e?.name });
      }
      ctx.toast(storeWarning ? `Resume read. ${storeWarning}` : 'Resume read. Check the fields, then save.', storeWarning ? 'error' : 'success');
    } catch (e) {
      log.error('resume upload failed', e);
      uploadError = e?.message || 'Could not read that file. Try again.';
    } finally {
      parsing = false;
      if (alive) renderAll();
    }
  }

  /** The profile as stored: a form profile's forms and shown sections only. */
  function toSave() {
    if (!formMode) return profile;
    const keep = new Set([...FORM_PROFILE_KEYS, ...CARRY_OVER.filter(([label]) => shown.has(SECTION_OF[label])).flatMap(([, keys]) => keys)]);
    return Object.fromEntries(Object.entries(profile).filter(([k]) => keep.has(k)));
  }

  async function save() {
    if (!loaded || saveBtn.disabled) return;
    const wrong = Object.values(fields).filter((f) => f?.validate && !f.validate());
    if (wrong.length) {
      wrong[0].querySelector('input').focus();
      status.set(wrong.length === 1 ? 'Not saved: one field needs fixing' : `Not saved: ${wrong.length} fields need fixing`, 'error');
      return;
    }
    const had = document.activeElement === saveBtn;
    setBusy(saveBtn, true, 'Saving…');
    try {
      const data = toSave();
      await saveLegacyUserProfile(data);
      const { state, synced } = await ctx.syncToExtension(data);
      dirty = false;
      if (state === 'current' && synced) {
        status.set('Saved and synced to the extension', 'ok');
      } else if (state === 'current') {
        status.set('Saved here. The extension didn’t confirm the sync', 'warn');
      } else {
        status.set('Saved on this device', 'ok');
      }
      ctx.refreshUser();
    } catch (error) {
      log.error('save failed', error);
      status.set('Couldn’t save your profile. Try again', 'error');
    } finally {
      setBusy(saveBtn, false);
      if (had) saveBtn.focus();
    }
  }

  // First paint: until the store is read.
  fill(top, spinner('Loading your profile…'));
  load();

  return {
    unmount() {
      alive = false;
      keepEdits();
      profileDrafts.watch(null);
      resumeDrop?.destroy();
      switcher.destroy();
    },
  };
}
