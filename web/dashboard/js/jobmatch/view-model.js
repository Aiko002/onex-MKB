import { matchJobs } from '../../../../src/jobmatch/score.js';
import { fromProfile } from '../../../../src/jobmatch/candidate.js';
import { skillLabel } from '../../../../src/jobmatch/index.js';
import { splitDialCode } from '../../../../src/resumeToProfile.js';
import { COUNTRIES } from '../../../../extension/constants.js';

// Pure: what Job Matches shows, worked out from the matcher's results
// (src/jobmatch/). No DOM, so test/web-jobmatch/view-model.test.js loads it.

export const TOP_COUNT = 4;    // the cards
export const PAGE_SIZE = 10;   // rows at a time
export const LEVEL_LABELS = { intern: 'Intern', junior: 'Junior', mid: 'Mid-level', senior: 'Senior', staff: 'Staff', principal: 'Principal', manager: 'Manager' };
export const FLAG_TEXT = { above_band: 'Above your years', low_detail: 'Few requirements listed', location_unknown: 'Location unknown' };

/** '7 years, senior level'; '4.5 years, mid-level' */
export function experienceLabel(years, level) {
  const y = Number.isFinite(years) ? `${years} ${years === 1 ? 'year' : 'years'}` : 'years unknown';
  const at = LEVEL_LABELS[level]?.toLowerCase();
  return at ? `${y}, ${at.endsWith('level') ? at : `${at} level`}` : y;
}

export function placeOf(job) {
  const loc = typeof job.loc === 'string' ? job.loc.trim() : '';
  return loc || (job.remote === 'remote' ? 'Remote' : 'Location not stated');
}

const norm = (s) => String(s).toLowerCase().trim().replace(/\s+/g, ' ');

// One card per company + title; job/result are the best (first) match of the key.
export function collapseRoles(matches) {
  const cards = new Map();
  for (const m of matches) {
    const key = `${norm(m.job.company)}\n${norm(m.job.title)}`;
    const card = cards.get(key);
    if (card) card.jobs.push(m.job);
    else cards.set(key, { job: m.job, result: m.result, jobs: [m.job] });
  }
  return [...cards.values()];
}

export function placesOf(card) {
  const seen = new Map();
  for (const job of card.jobs) {
    const place = placeOf(job);
    if (!seen.has(place)) seen.set(place, { place, url: job.url });
  }
  return [...seen.values()];
}

export function placesSummary(card) {
  const [first, ...rest] = placesOf(card);
  return rest.length ? `${first.place} + ${rest.length} more` : first.place;
}

/** How many cards each related role would add. `keep`: the filters the matcher does not apply itself. */
export function relatedCounts(jobs, candidate, prefs, related, keep = () => true) {
  const counts = new Map();
  for (const r of related) {
    const own = jobs.filter((j) => j.roles.includes(r.id) && keep(j));
    counts.set(r.id, collapseRoles(matchJobs(own, candidate, { ...prefs, roles: [r] })).length);
  }
  return counts;
}

// An international number: "+91 98765 43210", "+1 (510) 555-0147", "0044 20 7946 0000". Never crosses a line.
const PHONE = /(?:\+|\b00)[ \t]*\(?\d[\d \t().-]{6,}\d/g;

// ISO code of the first phone number in the text with a calling code the country picker knows (+1 is the US), else null.
export function phoneCountry(text) {
  for (const [phone] of String(text ?? '').matchAll(PHONE)) {
    const digits = phone.replace(/\D/g, '').length;
    if (digits < 8 || digits > 15) continue;
    const split = splitDialCode(phone);
    const code = split && COUNTRIES.find((c) => c.dial_code === split.dial)?.code;
    if (code) return code;
  }
  return null;
}

// A resume's default countries: the active profile's country once the profile has a name or email,
// else the resume phone's calling code, else anywhere ([]).
export function resumeCountries(profile, resumeText) {
  const a = profile && typeof profile === 'object' ? profile.autofillData ?? profile : {};
  const edited = [a?.firstName, a?.lastName, a?.email].some((v) => typeof v === 'string' && v.trim());
  const code = (edited ? fromProfile(profile).country : null) ?? phoneCountry(resumeText);
  return code ? [code] : [];
}

export function defaultCountries(country, language) {
  if (/^[A-Z]{2}$/.test(country)) return [country];
  try {
    const region = new Intl.Locale(language).maximize().region;
    return /^[A-Z]{2}$/.test(region) ? [region] : [];
  } catch {
    return []; // invalid language tag
  }
}

// ---------- what a card and a row say ----------

export const WORK_LABELS = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' };

/** 'London, UK · Hybrid'; 'Remote, UK' says it already. */
export function placeAndWork(job) {
  const place = placeOf(job);
  const work = WORK_LABELS[job.remote];
  return work && !place.toLowerCase().includes(work.toLowerCase()) ? `${place} · ${work}` : place;
}

const money = (n, currency) => {
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency, maximumFractionDigits: 0 }).format(n);
  } catch {
    return `${currency || ''} ${Number(n).toLocaleString()}`.trim();
  }
};
const amount = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/**
 * A job's pay as text, or null when its posting does not say. The index
 * carries none today (its collector does not read it), so this reads the two
 * shapes it would arrive in and never fills one in: a string, or
 * { min, max, currency }.
 */
export function salaryText(job) {
  const s = job?.salary;
  if (typeof s === 'string') return s.trim() || null;
  const min = amount(s?.min);
  const max = amount(s?.max);
  if (!min && !max) return null;
  if (min && max && min !== max) return `${money(min, s.currency)} – ${money(max, s.currency)}`;
  return min && !max ? `From ${money(min, s.currency)}` : money(max ?? min, s.currency);
}

/** The most a job says it pays, as a number to filter on, or null. */
export const salaryTop = (job) => amount(job?.salary?.max) ?? amount(job?.salary?.min);

const DAY = 86_400_000;
/** 'Today', 'Yesterday', '5 days ago', then a date; null when the posting has none. */
export function postedText(posted, now = Date.now()) {
  if (typeof posted !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(posted)) return null;
  const at = Date.parse(`${posted}T00:00:00Z`);
  if (Number.isNaN(at)) return null;
  const days = Math.floor(now / DAY) - Math.floor(at / DAY);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  const date = new Date(at);
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric', month: 'short', timeZone: 'UTC', ...(date.getUTCFullYear() !== new Date(now).getUTCFullYear() ? { year: 'numeric' } : {}),
  }).format(date);
}

/** 'A', 'A and B', 'A, B and C'. */
const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');

/** The one line on a card: the strongest true thing about the match. */
export function fitReason({ job, result }, cand) {
  const have = result.matched.map(skillLabel);
  if (have.length && !result.missing.length) return `You have ${have.length === 1 ? 'the one skill it asks for' : `all ${have.length} skills it asks for`}: ${have.length > 3 ? `${have.slice(0, 3).join(', ')} and more` : listed(have)}.`;
  if (have.length) return `You have ${have.length} of the ${have.length + result.missing.length} skills it asks for, including ${listed(have.slice(0, 2))}.`;
  if (result.missing.length) return `Your role fits. It asks for ${listed(result.missing.slice(0, 2).map(skillLabel))}, which your resume does not list.`;
  if (job.minYears != null && Number.isFinite(cand?.years) && cand.years >= job.minYears) return `Your ${cand.years} years cover the ${job.minYears} it asks for. The posting lists few skills.`;
  return 'The title matches your role. The posting lists few requirements.';
}

/** The "Why it fits" dialog's paragraph: roles, skills and years, each said only when the posting gives something to compare. */
export function fitExplanation({ job, result }, cand) {
  const out = [];
  out.push({
    primary: 'The title is one of your roles.',
    secondary: 'The title is close to your roles.',
    adjacent: 'The title is a stretch from your roles, so skills and years carry this one.',
  }[result.tier] ?? 'The title shares words with your roles, without naming one of them.');
  const total = result.matched.length + result.missing.length;
  if (total) out.push(`Your resume shows ${result.matched.length} of the ${total} required skills.`);
  else out.push('The posting lists no required skills we could read, so the score is held down.');
  if (job.minYears != null && Number.isFinite(cand?.years)) {
    const need = `${job.minYears} year${job.minYears === 1 ? '' : 's'}`;
    out.push(result.flags.includes('above_band')
      ? `It asks for ${need} and you have ${cand.years}, so expect the question.`
      : cand.years >= job.minYears ? `It asks for ${need} and you have ${cand.years}.` : `It asks for ${need}; your ${cand.years} is within reach.`);
  } else if (job.level && LEVEL_LABELS[job.level]) {
    out.push(`It is a ${LEVEL_LABELS[job.level].toLowerCase()} role${cand?.level && LEVEL_LABELS[cand.level] ? (cand.level === job.level ? ', the same as yours' : `; yours reads as ${LEVEL_LABELS[cand.level].toLowerCase()}`) : ''}.`);
  }
  return out.join(' ');
}

// ---------- filters ----------

export const MIN_SCORE = 50;
export const freshFilters = () => ({
  minScore: MIN_SCORE, countries: [], city: '', remoteOk: false, work: [], levels: [], salaryMin: null, types: [], postedWithinDays: null, sources: [],
});

// 'staff' and 'principal' are one choice: few postings say which.
export const LEVEL_OPTIONS = [
  ['intern', 'Internship'], ['junior', 'Junior'], ['mid', 'Mid-level'], ['senior', 'Senior'], ['staff', 'Staff and above'], ['manager', 'Manager'],
];
const levelKey = (level) => (level === 'principal' ? 'staff' : level);

// The index has no job type, so it is read off the title and level. A posting
// that says nothing is not assumed to be full-time: the option says so.
export const TYPE_OPTIONS = [['unstated', 'Full-time or not stated'], ['part', 'Part-time'], ['contract', 'Contract'], ['intern', 'Internship']];
export function typeOf(job) {
  const said = `${typeof job.type === 'string' ? job.type : ''} ${job.title}`.toLowerCase();
  if (job.level === 'intern' || /\bintern(ship)?\b/.test(said)) return 'intern';
  if (/\bpart[- ]?time\b/.test(said)) return 'part';
  if (/\b(contract(or)?|freelance|temporary|fixed[- ]term|temp)\b/.test(said)) return 'contract';
  return 'unstated';
}

/** The board a posting was read from: 'greenhouse' is Greenhouse. */
export const sourceLabel = (id) => String(id || '').replace(/^./, (c) => c.toUpperCase());

/** The part of the filters the matcher itself applies (src/jobmatch/score.js). */
export const matcherPrefs = (f) => ({ minScore: f.minScore, countries: f.countries, remoteOnly: false, remoteOk: f.remoteOk, postedWithinDays: f.postedWithinDays });

/** The rest: whether a matched posting stays. */
export function passes(job, f) {
  if (f.work.length && !f.work.includes(job.remote)) return false;
  if (f.levels.length && !f.levels.includes(levelKey(job.level))) return false;
  if (f.types.length && !f.types.includes(typeOf(job))) return false;
  if (f.sources.length && !f.sources.includes(job.ats)) return false;
  if (f.city && !placeOf(job).toLowerCase().includes(f.city.trim().toLowerCase())) return false;
  // A job that does not list its pay cannot be said to clear a minimum.
  if (f.salaryMin && !((salaryTop(job) ?? 0) >= f.salaryMin)) return false;
  return true;
}

/** Cards for `jobs` under `filters`, best first: one per company and title. */
export function findCards(jobs, cand, roles, filters) {
  return collapseRoles(matchJobs(jobs, cand, { ...matcherPrefs(filters), roles }).filter((m) => passes(m.job, filters)));
}

let regionNames;
export function countryName(code) {
  try {
    regionNames ??= new Intl.DisplayNames([globalThis.navigator?.language || 'en'], { type: 'region' });
    return regionNames.of(code) || code;
  } catch {
    return code;
  }
}

export const POSTED_OPTIONS = [['', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
const named = (options, value) => options.find(([v]) => v === value)?.[1] ?? value;

/** What is in force, one entry per chip: { id, label, without } where `without` is the filters with it gone. */
export function activeFilters(f) {
  const out = [];
  const each = (key, label) => f[key].forEach((v) => out.push({ id: `${key}:${v}`, label: label(v), without: { ...f, [key]: f[key].filter((x) => x !== v) } }));
  each('countries', countryName);
  if (f.city) out.push({ id: 'city', label: f.city.trim(), without: { ...f, city: '' } });
  if (f.remoteOk && f.countries.length) out.push({ id: 'remoteOk', label: 'Plus remote elsewhere', without: { ...f, remoteOk: false } });
  each('work', (v) => WORK_LABELS[v] || v);
  each('levels', (v) => named(LEVEL_OPTIONS, v));
  if (f.salaryMin) out.push({ id: 'salaryMin', label: `Pays ${Number(f.salaryMin).toLocaleString()} or more`, without: { ...f, salaryMin: null } });
  each('types', (v) => named(TYPE_OPTIONS, v));
  if (f.postedWithinDays != null) out.push({ id: 'posted', label: named(POSTED_OPTIONS, String(f.postedWithinDays)), without: { ...f, postedWithinDays: null } });
  if (f.minScore > MIN_SCORE) out.push({ id: 'minScore', label: `${f.minScore}% match or more`, without: { ...f, minScore: MIN_SCORE } });
  each('sources', sourceLabel);
  return out;
}
