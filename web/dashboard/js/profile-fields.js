// The ten details the Profile page asks for first, and how full they are:
// what the page's right panel, the profile card's bar and the "missing" list
// all read. Pure and import-free, so the unit tests can load it.
//
// Three of the ten are not keys of the stored profile (src/profileDefaults.js),
// and that schema is the extension's too, so they live where it already looks:
//   - LinkedIn and portfolio are rows of `urls`, by type;
//   - years of experience and work authorization are custom fields. Autofill
//     matches a custom field by its label (public/content.js), so the labels
//     below are the words application forms use, not the ones the page shows.

export const YEARS_LABEL = 'Years of experience';
export const AUTHORIZED_LABEL = 'Authorized to work';
export const SPONSOR_LABEL = 'Sponsorship';
// Someone may have added one of these by hand before the page asked for it:
// that field is the one shown and changed, under the name they gave it.
const NAMES = {
  [YEARS_LABEL]: ['years of experience', 'total years of experience', 'years of work experience'],
  [AUTHORIZED_LABEL]: ['authorized to work', 'authorised to work', 'legally authorized to work'],
  [SPONSOR_LABEL]: ['sponsorship', 'require sponsorship', 'requires sponsorship', 'need sponsorship', 'visa sponsorship', 'require visa sponsorship'],
};
const OWN = Object.values(NAMES).flat();

const text = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const rows = (v) => (Array.isArray(v) ? v : []);
const labelled = (label) => (f) => (NAMES[label] ?? [label.toLowerCase()]).includes(text(f?.label).toLowerCase());

/** Whether a custom field is one the page shows as a field of its own. */
export const isOwnField = (f) => OWN.includes(text(f?.label).toLowerCase());

export const customValue = (profile, label) => text(rows(profile?.customFields).find(labelled(label))?.value);

/** `customFields` with `label` set to `value`: added, changed, or taken out when empty. */
export function withCustom(profile, label, value) {
  const list = rows(profile?.customFields);
  const v = text(value);
  if (!v) return list.filter((f) => !labelled(label)(f));
  return list.some(labelled(label))
    ? list.map((f) => (labelled(label)(f) ? { ...f, value: v } : f))
    : [...list, { label, value: v }];
}

export const linkValue = (profile, type) => text(rows(profile?.urls).find((u) => u?.type === type)?.value);

export function withLink(profile, type, value) {
  const list = rows(profile?.urls);
  return list.some((u) => u?.type === type)
    ? list.map((u) => (u?.type === type ? { ...u, value } : u))
    : [...list, { type, value }];
}

/**
 * Work authorization as one choice, stored as the two questions forms ask
 * ("Are you authorized to work…", "Will you require sponsorship…"):
 *   ''        not answered: autofill leaves both alone
 *   'yes'     authorized, no sponsorship
 *   'later'   authorized now, will need sponsorship
 *   'sponsor' not authorized without sponsorship
 */
export const WORK_AUTH = { yes: ['Yes', 'No'], later: ['Yes', 'Yes'], sponsor: ['No', 'Yes'] };

export function workAuth(profile) {
  const yes = (label) => /^y/i.test(customValue(profile, label));
  const authorized = yes(AUTHORIZED_LABEL);
  if (yes(SPONSOR_LABEL)) return authorized ? 'later' : 'sponsor';
  return authorized ? 'yes' : '';
}

export function withWorkAuth(profile, choice) {
  const [authorized, sponsor] = WORK_AUTH[choice] ?? ['', ''];
  const next = withCustom(profile, AUTHORIZED_LABEL, authorized);
  return withCustom({ customFields: next }, SPONSOR_LABEL, sponsor);
}

/** The ten, in the order the page asks for them. */
export const PROFILE_FIELDS = [
  { key: 'firstName', label: 'First name', filled: (p) => !!text(p.firstName) },
  { key: 'lastName', label: 'Last name', filled: (p) => !!text(p.lastName) },
  { key: 'email', label: 'Email', filled: (p) => !!text(p.email) },
  { key: 'phone', label: 'Phone', filled: (p) => !!text(p.phone) },
  // Country has a default, so it says nothing about whether this was filled in: the city does.
  { key: 'location', label: 'City', filled: (p) => !!text(p.address?.city) },
  { key: 'linkedin', label: 'LinkedIn', filled: (p) => !!linkValue(p, 'LinkedIn') },
  { key: 'portfolio', label: 'Portfolio', filled: (p) => !!linkValue(p, 'Portfolio') },
  { key: 'years', label: 'Years of experience', filled: (p) => !!customValue(p, YEARS_LABEL) },
  { key: 'workAuth', label: 'Work authorization', filled: (p) => !!workAuth(p) },
  { key: 'notice', label: 'Notice period', filled: (p) => !!text(p.noticePeriod) },
];

/** → { filled, total, percent, missing: [{ key, label }] } */
export function completeness(profile) {
  const p = profile && typeof profile === 'object' ? profile : {};
  const missing = PROFILE_FIELDS.filter((f) => !f.filled(p)).map(({ key, label }) => ({ key, label }));
  const total = PROFILE_FIELDS.length;
  const filled = total - missing.length;
  return { filled, total, percent: Math.round((filled / total) * 100), missing };
}

/** One line for the profile card: what they do now, else what they did last. '' when neither is known. */
export function headline(profile) {
  const at = (title, company) => [text(title), text(company)].filter(Boolean).join(' at ');
  const now = at(profile?.currentJob?.title, profile?.currentJob?.company);
  if (now) return now;
  const last = rows(profile?.experience).find((e) => text(e?.title) || text(e?.company));
  return last ? at(last.title, last.company) : '';
}

/** A web address to link to, or null: only http(s), with the scheme filled in for "linkedin.com/in/…". */
export function webLink(value) {
  const v = text(value);
  if (!v) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') ? url.href : null;
  } catch {
    return null;
  }
}

/** Letters kept on a profile: each one written, and each version saved for a job. */
export function letterCount(coverLetters) {
  return rows(coverLetters).reduce((n, t) => n + (text(t?.body) ? 1 : 0) + rows(t?.variants).length, 0);
}
