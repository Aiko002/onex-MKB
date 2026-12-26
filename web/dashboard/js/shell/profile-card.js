import { h, ico } from '../ui/dom.js';
import { segmentBar } from '../ui/controls.js';
import { completeness, headline, letterCount, linkValue, webLink } from '../profile-fields.js';
import { loadProfileStore } from '@app/profileStore.js';
import { avatar } from './avatar.js';

// The card behind the avatar (reference 05): a banner with the picture over
// its edge, a bar for how complete the profile is, who they are, three
// numbers, and their links over a blurred foot. Glass, like the nav.
// Everything on it is read from this device when it opens.

// Soft leaves: the palette's green laid over itself (multiply, css/pages.css),
// which is where the darker greens come from. The banner, and again behind the foot.
const ART = `<svg viewBox="0 0 340 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
  <rect class="a0" width="340" height="200"/>
  <path class="leaf far" d="M150 230C186 132 236 58 326-30h66C306 62 254 152 234 230Z"/>
  <path class="leaf far" d="M252 230C270 144 312 82 384 18v212Z"/>
  <path class="light far" d="M-30 66C56 44 118-10 158-44H-30Z"/>
  <path class="leaf near" d="M80 216C98 160 130 106 176 62 162 122 144 172 126 216Z"/>
  <path class="leaf near" d="M84 216C104 168 130 124 170 74 152 128 134 176 116 216Z"/>
  <path class="leaf near" d="M-8 208C12 168 38 138 72 116 62 154 46 186 32 214Z"/>
  <path class="light near" d="M198 216c6-52 26-106 60-152-6 56-18 108-34 152Z"/>
</svg>`;
const art = (className) => {
  const el = h('div', { class: className, 'aria-hidden': 'true' });
  el.innerHTML = ART; // ours, a constant
  return el;
};

export function buildProfileCard({ pop, getUser, countMatches }) {
  const user = getUser();
  const level = h('div.pcard-level');
  const line = h('p.pcard-line', null, ' ');
  const stats = { Matches: h('dd.num', null, '–'), Answers: h('dd.num', null, '–'), Letters: h('dd.num', null, '–') };
  const links = h('div.pcard-links');
  const paintLevel = (percent) => level.replaceChildren(
    h('span', null, 'Profile'), segmentBar({ value: percent, max: 100, ticks: 26, label: `Profile ${percent}% complete` }), h('span.num', { 'aria-hidden': 'true' }, `${percent}%`));
  paintLevel(0);

  const link = (type, glyph, value) => {
    const href = webLink(value);
    return href
      ? h('a.ibtn', { href, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `${type} (opens in a new tab)`, 'data-tip': type }, ico(glyph, 20))
      : h('a.ibtn.is-missing', { href: '#/my-profiles', 'aria-label': `Add your ${type} link`, 'data-tip': `Add ${type}`, onclick: () => pop.close({ focus: false }) }, ico(glyph, 20));
  };

  loadProfileStore().then((store) => {
    const active = store.profiles[store.activeProfileId] || {};
    const p = active.autofillData || {};
    paintLevel(completeness(p).percent);
    line.textContent = headline(p) || 'Add your current role on the Profile page';
    stats.Answers.textContent = String(active.savedAnswers?.length ?? 0);
    stats.Letters.textContent = String(letterCount(active.coverLetters));
    links.replaceChildren(link('LinkedIn', 'linkedin', linkValue(p, 'LinkedIn')), link('Portfolio', 'globe', linkValue(p, 'Portfolio')));
  }).catch(() => { line.textContent = 'Your profile could not be read'; });
  // null: no resume to match yet, or no index to match it against.
  countMatches().then((n) => { stats.Matches.textContent = Number.isFinite(n) ? n.toLocaleString() : '0'; }).catch(() => { stats.Matches.textContent = '0'; });

  return h('div.pcard', null,
    h('div.pcard-banner', null, art('pcard-art'),
      h('a.pcard-settings', { href: '#/settings', onclick: () => pop.close({ focus: false }) }, 'Settings', ico('settings', 16))),
    h('div.pcard-id', null, avatar(user, 'pcard-avatar'), level),
    h('div.pcard-who', null, h('h2', null, user?.name || 'Your profile'), line),
    h('div.pcard-foot', null, art('pcard-art is-foot'),
      h('dl', null, Object.entries(stats).map(([k, dd]) => h('div', null, h('dt', null, k), dd))),
      links));
}
