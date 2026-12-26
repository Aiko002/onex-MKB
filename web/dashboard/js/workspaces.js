import { fill } from './ui/dom.js';
import { closePopovers } from './ui/popover.js';
import * as jobBoard from './ws/job-board.js';
import * as myProfiles from './ws/my-profiles.js';
import * as answerStudio from './ws/answer-studio.js';
import * as coverLetter from './ws/cover-letter.js';
import * as settings from './ws/settings.js';

// One view module per route (js/config.js, plus Settings). Each exports
// `mount(body, ctx, ws)` and returns `{ unmount() }`; `ctx` carries what a
// view needs from the shell (`context` in main.js), `ws` is the workspace as
// the application type names it. A view draws its own heading.
const views = {
  'job-matches': jobBoard,
  'my-profiles': myProfiles,
  'answer-studio': answerStudio,
  'cover-letter': coverLetter,
  settings,
};

let current = null;

export function renderWorkspace(el, ws, ctx) {
  closePopovers();
  try {
    current?.unmount?.();
  } finally {
    current = null;
  }
  fill(el);
  // Restarted for each view: the page rises into place once.
  el.removeAttribute('data-enter');
  void el.offsetWidth;
  el.setAttribute('data-enter', '');
  current = views[ws.id]?.mount(el, ctx, ws) ?? null;
}
