import { h, fill } from '../ui/dom.js';
import { button, checkbox, field, input, pillField, pillGroup, pillToggles, removablePill, select } from '../ui/controls.js';
import { openDialog } from '../ui/dialog.js';
import { engine } from './engine.js';
import {
  LEVEL_OPTIONS, MIN_SCORE, POSTED_OPTIONS, TYPE_OPTIONS, WORK_LABELS, countryName, freshFilters, salaryTop, sourceLabel,
} from './view-model.js';

// More filters: a dialog over the board. It works on a copy, counting what
// that copy would show as it changes; "Show N jobs" applies it, and closing
// any other way leaves the board as it was.

const pairs = (list) => list.map(([value, label]) => ({ value, label }));

export function openFilters({ onApply, returnTo }) {
  const { jobs } = engine.state;
  const start = engine.state.filters;
  let draft = { ...start, countries: [...start.countries] };
  const countries = [...new Set(jobs.flatMap((j) => j.countries))].filter((c) => /^[A-Z]{2}$/.test(c));
  const sources = [...new Set(jobs.map((j) => j.ats))].filter(Boolean).sort();
  const anyPay = jobs.some((j) => salaryTop(j));

  const show = button('', { kind: 'solid', attrs: { id: 'filters-apply' }, onClick: () => { dialog.close(); onApply(draft); } });
  const form = h('div.fields');
  let timer;
  const count = () => {
    const n = engine.preview(draft);
    show.querySelector('.btn-label').textContent = n === 1 ? 'Show 1 job' : `Show ${n.toLocaleString()} jobs`;
  };
  const change = (patch) => {
    draft = { ...draft, ...patch };
    clearTimeout(timer);
    timer = setTimeout(count, 60);
  };

  function draw() {
    const picked = h('div.pills');
    const add = select([], { 'aria-label': 'Country', onchange: (e) => {
      if (!e.target.value) return;
      change({ countries: [...draft.countries, e.target.value] });
      drawCountries();
    } });
    function drawCountries() {
      fill(add.control,
        h('option', { value: '' }, draft.countries.length ? 'Add another country' : 'Anywhere'),
        countries.filter((c) => !draft.countries.includes(c)).map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, name]) => h('option', { value: c }, name)));
      add.control.value = '';
      picked.hidden = !draft.countries.length;
      fill(picked, draft.countries.map((c) => removablePill(countryName(c), () => {
        change({ countries: draft.countries.filter((x) => x !== c) });
        drawCountries();
        add.control.focus();
      })));
      remoteOk.hidden = !draft.countries.length;
    }
    const remoteOk = checkbox({ label: 'Also show remote jobs in other countries', checked: draft.remoteOk, onChange: (on) => change({ remoteOk: on }) });

    const out = h('output.num', { 'aria-hidden': 'true' }, `${draft.minScore}%`);
    const range = h('input.range', {
      type: 'range', min: String(MIN_SCORE), max: '100', step: '1', value: String(draft.minScore), 'aria-valuetext': `${draft.minScore}%`,
      style: `--at: ${(draft.minScore - MIN_SCORE) * 2}%`,
      oninput: (e) => {
        const n = Number(e.target.value);
        out.textContent = `${n}%`;
        e.target.style.setProperty('--at', `${(n - MIN_SCORE) * 2}%`);
        e.target.setAttribute('aria-valuetext', `${n}%`);
        change({ minScore: n });
      },
    });
    const toggles = (key, options) => (labelledby) => pillToggles({ labelledby, options, value: new Set(draft[key]), onChange: (v) => change({ [key]: [...v] }) });

    fill(form,
      field({ label: 'Country', span: 3, control: add }),
      field({ label: 'City or region', span: 3, control: input({ value: draft.city, placeholder: 'e.g. London', oninput: (e) => change({ city: e.target.value }) }) }),
      h('div.field.filter-places', null, picked, remoteOk),
      pillField({ label: 'Where you work', make: toggles('work', pairs(Object.entries(WORK_LABELS))) }),
      pillField({ label: 'Experience', make: toggles('levels', pairs(LEVEL_OPTIONS)) }),
      field({
        label: 'Minimum salary', span: 3,
        hint: anyPay ? 'Jobs that do not list pay are left out.' : 'No posting in this list gives its pay yet, so there is nothing to filter on.',
        control: input({ type: 'number', min: '0', step: '1000', inputmode: 'numeric', value: draft.salaryMin ?? '', placeholder: 'Per year', disabled: !anyPay, oninput: (e) => change({ salaryMin: Number(e.target.value) > 0 ? Number(e.target.value) : null }) }),
      }),
      field({ label: ['Minimum match ', out], span: 3, control: range }),
      pillField({ label: 'Job type', make: toggles('types', pairs(TYPE_OPTIONS)), hint: 'Read from the job title: few postings state it.' }),
      pillField({ label: 'Date posted', make: (labelledby) => pillGroup({
        labelledby, options: pairs(POSTED_OPTIONS), value: draft.postedWithinDays == null ? '' : String(draft.postedWithinDays),
        onChange: (v) => change({ postedWithinDays: v ? Number(v) : null }),
      }) }),
      sources.length > 0 && pillField({ label: 'Job source', make: toggles('sources', sources.map((s) => ({ value: s, label: sourceLabel(s) }))) }));
    drawCountries();
  }

  const clear = button('Clear all', { kind: 'quiet', onClick: () => { draft = freshFilters(); draw(); count(); } });
  draw();
  count();
  const dialog = openDialog({ title: 'More filters', wide: true, className: 'filters-dialog', body: form, foot: [clear, show], returnTo, focus: 'select', onClose: () => clearTimeout(timer) });
}
