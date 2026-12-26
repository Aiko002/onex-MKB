import { h } from '../ui/dom.js';
import { button } from '../ui/controls.js';
import { popover } from '../ui/popover.js';
import { tipsFor } from './tips.js';

// The header: the logo, and the tips for the page. It is not the main nav, so
// it has no links to pages. It leaves as soon as the page scrolls and is back
// only at the very top. Feedback and Log out are not here: this site has no
// accounts and nowhere to send a message.

const AWAY_AT = 24;
const BACK_AT = 4;

export function initHeader({ header, actions, getView }) {
  const tipsBtn = button('Tips', { kind: 'quiet', icon: 'bulb', attrs: { id: 'tips-trigger' } });
  actions.append(tipsBtn);

  const tips = popover(tipsBtn, {
    label: 'Tips for this page', align: 'end', width: 380,
    content: (pop) => {
      const { title, tips: list } = tipsFor(getView());
      return h('div.pop-body', null,
        h('p.caps.muted', null, title),
        h('ol.tips', null, list.map((t) => h('li', null, h('strong', null, t.title), h('p.muted', null, t.text)))),
        button('Got it', { kind: 'outline', size: 'sm', onClick: () => pop.close() }));
    },
  });
  tipsBtn.addEventListener('click', () => tips.toggle());

  let away = false;
  const onScroll = () => {
    const y = scrollY;
    const next = away ? y > BACK_AT : y > AWAY_AT;
    if (next === away) return;
    away = next;
    header.toggleAttribute('data-away', away);
    if (away) tips.close({ focus: false });
  };
  addEventListener('scroll', onScroll, { passive: true });
  // Reached with the keyboard while it is away: go to where it is.
  header.addEventListener('focusin', () => { if (away) scrollTo({ top: 0, behavior: 'instant' }); });
  onScroll();

  return { openTips: () => tips.open(), closeTips: () => tips.close({ focus: false }) };
}

