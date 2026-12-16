import { levelFromTitle, levelFromYears } from './level.js';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const PRESENT = /\b(present|current|now|today|ongoing|till date|to date)\b/;

// year*12 + month index, or null with no year; a bare year or season counts as July.
function parseMonth(text) {
  if (typeof text !== 'string') return null;
  const s = text.toLowerCase();
  const y4 = /\b((?:19|20)\d{2})\b/.exec(s)?.[1];
  const y2 = /['’](\d{2})\b/.exec(s)?.[1];
  if (!y4 && !y2) return null;
  const num = /\b\d{4}-(\d{1,2})\b/.exec(s)?.[1] ?? /(?:\b\d{1,2}\/)?\b(\d{1,2})\/\d{4}\b/.exec(s)?.[1];
  const m = +(num ?? 0) || MONTHS.findIndex((n) => new RegExp(`\\b${n}`).test(s)) + 1;
  return (y4 ? +y4 : 2000 + +y2) * 12 + (m >= 1 && m <= 12 ? m : 7) - 1;
}

export function detectExperience(experience) {
  const now = new Date();
  const today = now.getFullYear() * 12 + now.getMonth();
  const kept = (Array.isArray(experience) ? experience : [])
    .filter((r) => r && typeof r === 'object' && !(typeof r.type === 'string' && /intern/i.test(r.type)) && levelFromTitle(r.title) !== 'intern')
    .map((r) => ({ r, title: r.title, start: parseMonth(r.start) }));
  const latestStart = Math.max(...kept.map((x) => x.start ?? -Infinity));
  const dated = [];
  const undated = [];
  for (const row of kept) {
    if (row.start === null) { undated.push(row); continue; }
    const text = typeof row.r.end === 'string' ? row.r.end : '';
    let end = row.r.current === true || PRESENT.test(text.toLowerCase()) ? today : parseMonth(text);
    end ??= row.start === latestStart ? today : row.start;
    end = Math.min(end, today);
    if (end >= row.start) dated.push({ ...row, end });
  }
  let months = 0;
  let covered = -Infinity;
  for (const { start, end } of [...dated].sort((a, b) => a.start - b.start)) {
    const from = Math.max(start, covered + 1);
    if (end >= from) months += end - from + 1;
    covered = Math.max(covered, end);
  }
  const years = Math.round((months / 12) * 10) / 10;
  // Still running means end = today, which sorts first; ties go to the later start.
  const latest = [...dated.sort((a, b) => b.end - a.end || b.start - a.start), ...undated][0];
  const byTitle = levelFromTitle(latest?.title);
  if (byTitle) return { years, level: byTitle, basis: 'title' };
  if (dated.length) return { years, level: levelFromYears(years), basis: 'years' };
  return { years, level: 'junior', basis: 'none' };
}
