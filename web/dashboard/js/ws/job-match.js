import { h, fill } from '../ui/dom.js';
import { button, emptyState, linkText, note, removablePill, skeleton } from '../ui/controls.js';
import { engine } from '../jobmatch/engine.js';
import { jobCard, jobRow } from '../jobmatch/job-cards.js';
import { roleMenu } from '../jobmatch/role-menu.js';
import { openFilters } from '../jobmatch/filters-dialog.js';
import { openSource, resumeDrop } from '../jobmatch/source-dialog.js';
import { openWhy } from '../jobmatch/why-dialog.js';
import { MIN_SCORE, PAGE_SIZE, TOP_COUNT, activeFilters, experienceLabel, freshFilters } from '../jobmatch/view-model.js';

// Job Matches: the best four as cards, everything else as rows, best first.
// The matching is jobmatch/engine.js; this draws it. One list is cut in two,
// so the filters cover both and no job is in both.

export function mount(body, ctx) {
  let rows = PAGE_SIZE;
  let drop = null;
  let last = null;        // the cards on screen, so a count arriving does not redraw them

  const roles = roleMenu();
  const filtersBtn = button('More filters', { icon: 'filter', attrs: { id: 'more-filters' }, onClick: () => openFilters({ onApply: apply, returnTo: () => filtersBtn }) });
  const n = h('span.count', { hidden: true });
  filtersBtn.append(n);
  const chips = h('div.board-chips', { hidden: true });
  const line = h('p.board-line.muted');
  const results = h('div.board-results');
  const live = h('p.sr-only', { role: 'status' });

  fill(body,
    h('div.board-head', null, h('h1.display', null, 'Job board'), h('div.board-controls', null, roles.el, filtersBtn)),
    chips, line, results, live);

  function apply(filters) {
    rows = PAGE_SIZE;
    engine.setFilters(filters);
  }

  const why = (card) => openWhy(card, {
    returnTo: () => body.querySelector(`[data-why="${CSS.escape(card.job.id)}"]`),
  });

  function drawChips(filters) {
    const active = activeFilters(filters);
    n.hidden = !active.length;
    n.textContent = String(active.length);
    n.setAttribute('aria-label', `${active.length} on`);
    chips.hidden = !active.length || !engine.state.cand;
    const at = [...chips.querySelectorAll('button')].indexOf(document.activeElement);
    fill(chips, h('ul.pills', { 'aria-label': 'Filters on' }, active.map((f) => h('li', null, removablePill(f.label, () => apply(f.without))))),
      active.length > 1 && linkText('Clear all', () => apply(freshFilters())));
    // Taking one away leaves the keyboard on its neighbour, not at the top of the page.
    if (at >= 0) ([...chips.querySelectorAll('button')][Math.min(at, chips.querySelectorAll('button').length - 1)] ?? filtersBtn).focus();
  }

  function drawLine({ cand, status, cards }) {
    line.hidden = !cand;
    if (!cand) return;
    const count = status === 'ready' ? `${cards.length.toLocaleString()} job${cards.length === 1 ? '' : 's'} matched on ` : 'Matching on ';
    fill(line, h('span', null, count, h('strong', null, engine.cvName || (engine.source === 'resume' ? 'your resume' : 'your profile')), `, ${experienceLabel(cand.years, cand.level)}. `),
      linkText('Change', () => openSource({ toast: ctx.toast, returnTo: () => line.querySelector('button') })));
  }

  function draw(state) {
    drawChips(state.filters);
    drawLine(state);
    roles.update();
    filtersBtn.disabled = state.status !== 'ready';
    const key = state.status === 'ready' ? state.cards : state.status;
    // The empty state suggests roles by how many jobs they add, so it waits on the counts too.
    if (key === last && !(state.status === 'ready' && !state.cards.length)) return;
    last = key;
    drop?.destroy();
    drop = null;
    fill(results, { boot: loading, loading, 'no-cv': noCv, 'no-roles': noRoles, error: failed, ready }[state.status](state));
  }

  // ---------- each state ----------
  const loading = () => [
    h('h2.h2.sr-only', null, 'Loading your matches'),
    h('div.board-cards', { 'aria-hidden': 'true' }, Array.from({ length: TOP_COUNT }, () => h('div.job-card.is-loading', null,
      h('div.job-tile', null, h('span.skel', { style: { width: '46%', height: '48px', marginTop: 'auto' } })),
      h('div.job-text', null, skeleton(['70%', '86%', '52%', '92%', '60%']))))),
    h('div.board-rows', { 'aria-hidden': 'true' }, Array.from({ length: 4 }, () => h('div.job-row.is-loading', null, h('div', null, skeleton(['60%', '34%'])))))];

  function noCv() {
    const box = h('div.stack');
    if (engine.source === 'resume') {
      drop = resumeDrop({ onDone: async () => { await engine.sync(); ctx.toast('Resume read. These are the jobs it matches.'); } });
      box.append(drop.el, h('p.small.muted', null, 'No resume to hand? ', linkText('Match on your profile instead', () => engine.setSource('profile'))));
    } else {
      box.append(h('p.small.muted', null, linkText('Use a resume instead', () => engine.setSource('resume'))));
    }
    return h('div.empty.on-green.board-start', null,
      h('div', null, h('h2.h2', null, 'Start with your resume'), h('p', null, 'Your matches are worked out from its roles, skills and years, here in your browser. The jobs come to it, not the other way round.')),
      box);
  }

  const noRoles = () => emptyState({ title: 'No role is switched on', body: 'Open Job role above and choose at least one, or add your own.' });

  const failed = () => h('div.stack', null, note('error', h('p', null, 'The job index is not available.'), h('p', null, 'This is on our side or your connection, not your resume.'), button('Try again', { size: 'sm', onClick: () => { last = null; engine.retry(); } })));

  function none({ cand, counts, filters }) {
    const adds = cand.roles.related.filter((r) => !engine.isOn(r.id) && (counts?.get(r.id) || 0) > 0)
      .sort((a, b) => counts.get(b.id) - counts.get(a.id)).slice(0, 3);
    const rest = activeFilters(filters).length;
    return emptyState({
      title: 'No jobs match all of that',
      body: `Nothing scores ${filters.minScore}% or more with these roles and filters. Widen one of them:`,
      action: h('div.pills', null,
        adds.map((r) => h('button.pill', { type: 'button', onclick: () => engine.toggleRole(r.id) }, `Add ${r.label}`, h('span.pill-n.num', null, `+${counts.get(r.id)}`))),
        filters.countries.length > 0 && h('button.pill', { type: 'button', onclick: () => apply({ ...filters, countries: [] }) }, 'Search every country'),
        filters.countries.length > 0 && !filters.remoteOk && h('button.pill', { type: 'button', onclick: () => apply({ ...filters, remoteOk: true }) }, 'Include remote elsewhere'),
        filters.minScore > MIN_SCORE && h('button.pill', { type: 'button', onclick: () => apply({ ...filters, minScore: MIN_SCORE }) }, `Lower the match to ${MIN_SCORE}%`),
        rest > 1 && h('button.pill', { type: 'button', onclick: () => apply(freshFilters()) }, 'Clear all filters')),
    });
  }

  function ready(state) {
    const { cards, cand, generatedAt } = state;
    live.textContent = `${cards.length} jobs match.`;
    if (!cards.length) return none(state);
    const top = cards.slice(0, TOP_COUNT);
    const rest = cards.slice(TOP_COUNT);
    const list = h('ul.board-rows');
    const more = button('Show more', { onClick: () => {
      const from = rows;
      rows += PAGE_SIZE;
      add(from);
      // On to the first new one, or "Show more" would leave the keyboard where the list used to end.
      list.children[from]?.querySelector('button')?.focus({ preventScroll: true });
    } });
    const moreRow = h('div.board-more', null, more, h('p.small.muted'));
    function add(from) {
      list.append(...rest.slice(from, rows).map((c) => h('li', null, jobRow(c, { onWhy: why }))));
      const shown = Math.min(rows, rest.length);
      moreRow.lastChild.textContent = `${shown} of ${rest.length}`;
      more.hidden = shown >= rest.length;
    }
    add(0);
    const updated = new Date(generatedAt);
    return [
      h('section', { 'aria-labelledby': 'top-h' },
        h('h2.h2', { id: 'top-h' }, 'Top matches'),
        h('ul.board-cards', null, top.map((c) => h('li', null, jobCard(c, { cand, onWhy: why }))))),
      rest.length > 0 && h('section', { 'aria-labelledby': 'more-h' },
        h('div.board-sub', null, h('h2.h2', { id: 'more-h' }, 'More jobs'),
          !Number.isNaN(updated.getTime()) && generatedAt && h('p.small.muted', null, `List updated ${new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long' }).format(updated)}`)),
        list, moreRow),
    ];
  }

  const stop = engine.subscribe(draw);
  draw(engine.state);
  engine.sync();

  return {
    unmount() {
      stop();
      roles.close();
      drop?.destroy();
    },
  };
}

