// A letter to start from when there is none of the person's own: the parts that
// are known (the job, the skills it asks for that they have, their points, their
// name) put in order, and [brackets] where only they can write. No AI, and
// nothing in it that they or the posting did not say.
//
// Pure and import-free, so test/web/letterOutline.test.js can load it.

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const listed = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words[0] ?? '');

/**
 * @param {{ company?: string, role?: string, name?: string, skills?: string[], points?: string, forJobs?: boolean }} from
 *   `points`: one a line. `forJobs` false: an essay for a committee, not a letter to a company.
 */
export function letterOutline({ company, role, name, skills = [], points = '', forJobs = true } = {}) {
  const to = clean(company);
  const as = clean(role);
  const have = skills.map(clean).filter(Boolean).slice(0, 4);
  const said = String(points ?? '').split(/\r?\n|;/).map((p) => clean(p).replace(/^[-•*]\s*/, '')).filter(Boolean);
  const middle = [
    have.length ? `[Where you have used ${listed(have)}, and what came of it]` : '[What you have done that fits this, and what came of it]',
    ...said,
  ];
  if (!forJobs) {
    return [`[Why ${as || to || 'this'}, in one or two sentences]`, ...middle, `[What you will do with it${to ? ` at ${to}` : ''}]`].join('\n\n');
  }
  return [
    `Dear ${to || '[company]'} hiring team,`,
    `I am applying for the ${as || '[role]'} role.`,
    `[Why ${to || 'this company'}, in one or two sentences]`,
    ...middle,
    '[When you can talk, or start]',
    `Kind regards,\n${clean(name) || '[your name]'}`,
  ].join('\n\n');
}

/** The first [bracket] still to be replaced, as [start, end], or null. */
export function firstBracket(text) {
  const m = /\[[^\]\n]+\]/.exec(String(text ?? ''));
  return m ? [m.index, m.index + m[0].length] : null;
}
