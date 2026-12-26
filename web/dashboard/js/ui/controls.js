import { h, ico, uid } from './dom.js';
import { reducedMotion } from '../util.js';

// The shared controls. Views are built from these and never restyle them;
// the styles are css/components.css, the colours css/tokens.css.

// ---------- buttons ----------

/**
 * A button. kind: 'solid' (the one main action), 'outline' or 'quiet'.
 * size: 'sm' | 'lg'. `icon` leads the label, `iconEnd` trails it.
 */
export function button(label, { kind = 'outline', size, icon, iconEnd, onClick, disabled, type = 'button', title, className, attrs } = {}) {
  return h('button.btn', {
    type,
    class: [`btn-${kind}`, size && `btn-${size}`, className].filter(Boolean).join(' '),
    onclick: onClick,
    disabled,
    title,
    ...attrs,
  },
  icon && ico(icon, size === 'sm' ? 16 : 18),
  h('span.btn-label', null, label),
  iconEnd && ico(iconEnd, size === 'sm' ? 16 : 18));
}

/** A link that looks like a button (Apply opens the employer's site). */
export function linkButton(label, href, { kind = 'solid', size, className, iconEnd, attrs } = {}) {
  return h('a.btn', { href, target: '_blank', rel: 'noopener noreferrer', class: [`btn-${kind}`, size && `btn-${size}`, className].filter(Boolean).join(' '), ...attrs },
    h('span.btn-label', null, label), iconEnd && ico(iconEnd, 16));
}

/** Puts a button into its busy state (spinner + label) and back. */
export function setBusy(btn, busy, busyLabel) {
  if (!btn) return;
  const label = btn.querySelector('.btn-label');
  btn.querySelector('.spin')?.remove();
  if (busy) {
    if (btn.dataset.idleLabel === undefined) btn.dataset.idleLabel = label?.textContent || '';
    btn.disabled = true;
    btn.classList.add('is-busy');
    btn.setAttribute('aria-busy', 'true');
    btn.prepend(h('span.spin', { 'aria-hidden': 'true' }));
    if (label && busyLabel) label.textContent = busyLabel;
  } else {
    btn.disabled = false;
    btn.classList.remove('is-busy');
    btn.removeAttribute('aria-busy');
    if (label && btn.dataset.idleLabel !== undefined) label.textContent = btn.dataset.idleLabel;
    delete btn.dataset.idleLabel;
  }
}

/** An icon-only button. Its label is read out and shown as a tooltip. */
export function iconButton(name, { label, onClick, disabled, attrs } = {}) {
  return h('button.ibtn', { type: 'button', 'aria-label': label, 'data-tip': label, onclick: onClick, disabled, ...attrs }, ico(name, 18));
}

/** Text that acts. */
export const linkText = (label, onClick, attrs) => h('button.link', { type: 'button', onclick: onClick, ...attrs }, label);

// ---------- pills ----------

/**
 * One choice from a few, as pills: a radio group, so the arrow keys move
 * between them and Tab goes past. options: [{ value, label }].
 * → the group, with `.value` and `.set(value)`.
 */
export function pillGroup({ label, options, value, onChange, labelledby }) {
  let current = value;
  const group = h('div.pills', { role: 'radiogroup', 'aria-label': labelledby ? null : label, 'aria-labelledby': labelledby });
  const pills = options.map((o) => h('button.pill', {
    type: 'button', role: 'radio', 'data-value': o.value,
    onclick: () => choose(o.value),
  }, o.label));
  group.append(...pills);
  const paint = () => {
    const at = options.findIndex((o) => o.value === current);
    pills.forEach((p, i) => {
      p.setAttribute('aria-checked', String(i === at));
      p.tabIndex = i === Math.max(0, at) ? 0 : -1;
    });
  };
  function choose(next) {
    if (next === current) return;
    current = next;
    paint();
    onChange?.(next);
  }
  group.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const from = pills.indexOf(document.activeElement);
    if (from < 0 || (!step && e.key !== 'Home' && e.key !== 'End')) return;
    e.preventDefault();
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? pills.length - 1 : (from + step + pills.length) % pills.length;
    pills[to].focus();
    choose(options[to].value);
  });
  paint();
  Object.defineProperty(group, 'value', { get: () => current });
  group.set = (next) => { current = next; paint(); };
  return group;
}

/** Any number of choices, as pills that stay pressed. options: [{ value, label, count? }]; `value` is a Set. */
export function pillToggles({ label, options, value, onChange, labelledby }) {
  return h('div.pills', { role: 'group', 'aria-label': labelledby ? null : label, 'aria-labelledby': labelledby },
    options.map((o) => h('button.pill', {
      type: 'button',
      'aria-pressed': String(value.has(o.value)),
      disabled: o.disabled,
      'data-value': o.value,
      onclick: (e) => {
        if (!value.delete(o.value)) value.add(o.value);
        e.currentTarget.setAttribute('aria-pressed', String(value.has(o.value)));
        onChange?.(value);
      },
    }, o.label, o.count !== undefined && h('span.pill-n.num', null, String(o.count)))));
}

/** Something in force, with a button that takes it away. */
export function removablePill(label, onRemove, attrs) {
  return h('span.pill.pill-x', attrs, label,
    h('button', { type: 'button', 'aria-label': `Remove ${label}`, onclick: onRemove }, ico('x', 14)));
}

/** A static label. `line`: outlined rather than filled. */
export const badge = (text, { line, icon, attrs } = {}) => h('span.badge', { class: line ? 'badge-line' : '', ...attrs }, icon && ico(icon, 14), text);

// ---------- fields ----------

/**
 * A labelled field: small caps over an underlined control. `span` is its
 * width in the 6-column grid. When `control` is a group (a dial code beside
 * a number), `labelFor` names the input the label belongs to.
 * The field carries `.setError(text)`: the message with its icon, and
 * aria-invalid on the control.
 */
export function field({ label, control, span = 6, hint, optional, className, labelFor }) {
  const input = labelFor ? null : control.matches?.('input, select, textarea') ? control : control.querySelector?.('input, select, textarea');
  const id = labelFor || input?.id || control.id || uid('f');
  if (!labelFor && input) input.id = id;
  const target = () => (labelFor ? control.querySelector(`#${labelFor}`) : input) || control;
  const hintEl = hint && h('p.field-hint', { id: `${id}-hint` }, hint);
  const errEl = h('p.field-err', { id: `${id}-err`, role: 'alert', hidden: true });
  const describe = (error) => {
    const ids = [error && `${id}-err`, hint && `${id}-hint`].filter(Boolean).join(' ');
    if (ids) target().setAttribute('aria-describedby', ids);
    else target().removeAttribute('aria-describedby');
  };
  const el = h('div.field', { class: [`span-${span}`, className].filter(Boolean).join(' ') },
    label && h('label.field-k.caps', { for: id }, label, optional && h('span.opt', null, ' (optional)')),
    control, hintEl, errEl);
  el.setError = (text) => {
    errEl.hidden = !text;
    errEl.replaceChildren(...(text ? [ico('alert', 15), h('span', null, text)] : []));
    if (text) target().setAttribute('aria-invalid', 'true');
    else target().removeAttribute('aria-invalid');
    describe(!!text);
  };
  describe(false);
  return el;
}

/** A field whose control is a set of pills. `make(labelId)` builds them. */
export function pillField({ label, make, span = 6, hint, className }) {
  const id = uid('k');
  return h('div.field', { class: [`span-${span}`, className].filter(Boolean).join(' ') },
    h('span.field-k.caps', { id }, label),
    h('div.field-pills', null, make(id)),
    hint && h('p.field-hint', null, hint));
}

export function input(props = {}) {
  return h('input.in', { type: 'text', autocomplete: 'off', spellcheck: 'false', ...props });
}

/**
 * A textarea that grows with its text (field-sizing where the browser has
 * it, measured where not), from `rows` tall to `maxRows`, where it scrolls.
 */
export function textarea({ rows = 1, maxRows, ...props } = {}) {
  const el = h('textarea.in', { rows, ...props });
  if (maxRows) Object.assign(el.style, { maxHeight: `${maxRows * 1.45 * 17 + 16}px`, overflowY: 'auto' });
  if (!CSS.supports?.('field-sizing', 'content')) {
    const grow = () => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 1}px`; };
    el.addEventListener('input', grow);
    el.addEventListener('grow', grow); // a value set from code
    requestAnimationFrame(grow);
  }
  if (rows > 1) el.style.minHeight = `${rows * 1.45 * 17 + 16}px`;
  return el;
}

/**
 * A select. `options` is [{ value, label }] or [{ label, options: [...] }]
 * for an <optgroup>. `value` selects one. → the wrapper with its chevron;
 * the <select> itself is `.control`.
 */
export function select(options, props = {}) {
  const { value, ...rest } = props;
  const el = h('select.in', rest, options.map((opt) => (opt.options
    ? h('optgroup', { label: opt.label }, opt.options.map((o) => h('option', { value: o.value }, o.label)))
    : h('option', { value: opt.value }, opt.label))));
  if (value !== undefined) el.value = value;
  const wrap = h('span.select', null, el, ico('chevron', 16));
  wrap.control = el;
  return wrap;
}

/** Brings `el` into view if it is not: a message, or a draft, that landed below the fold. */
export function reveal(el, block = 'nearest') {
  const { top, bottom } = el.getBoundingClientRect();
  const fits = block === 'start' ? top >= 0 && top < innerHeight * 0.6 : top >= 0 && bottom <= innerHeight - 96;
  if (!fits) el.scrollIntoView({ block, behavior: reducedMotion.matches ? 'auto' : 'smooth' });
}

export function checkbox({ label, checked, onChange, className, attrs }) {
  const box = h('input', { type: 'checkbox', checked: !!checked, onchange: (e) => onChange?.(e.target.checked), ...attrs });
  return h('label.check', { class: className }, box, h('span', null, label));
}

// ---------- the form layout ----------

/**
 * The two-panel page every form uses: what you fill in on the left, what it
 * makes on the right. `tools` sits opposite the eyebrow (the profile picker).
 */
export function formLayout({ eyebrow, title, lead, form, side, tools }) {
  return h('div.form-layout', null,
    h('div.form-main', null,
      h('header.form-head', null,
        h('div.form-bar', null, h('p.caps.muted', null, eyebrow), tools),
        h('h1.display', null, title),
        lead && h('p', null, lead)),
      form),
    h('aside.form-side.on-green', { 'aria-label': `${title}: result` }, h('div.form-side-in', null, side)));
}

/** A part of a form that starts folded away. */
export function more({ title, hint, open, id, onToggle }, ...content) {
  return h('details.more', { open, id, ontoggle: (e) => onToggle?.(e.currentTarget.open) },
    h('summary', null, h('span', null, title, hint && h('span.muted', null, hint)), ico('chevron', 18)),
    h('div.more-body', null, content));
}

// ---------- saying things ----------

/** Something that has to be said. tone: 'error' | 'warn' | 'info' | 'ok'. Never by colour alone: each has its icon. */
export function note(tone, ...content) {
  const glyph = { error: 'alert', warn: 'alert', info: 'info', ok: 'check' }[tone] || 'info';
  return h('div.note', { class: `note-${tone}`, role: tone === 'error' ? 'alert' : null },
    ico(glyph, 18),
    h('div.note-body', null, content));
}

/** Where something stands, in a few words: 'Saved on this device'. kind: 'ok' | 'dirty' | 'warn' | 'error' | ''. */
export function statusLine() {
  const el = h('p.status', { role: 'status' });
  el.set = (text, kind = '') => {
    const glyph = { ok: 'check', warn: 'alert', error: 'alert' }[kind];
    el.dataset.kind = kind;
    el.replaceChildren(...(text ? [glyph ? ico(glyph, 16) : kind === 'dirty' ? h('span.dot', { 'aria-hidden': 'true' }) : '', h('span', null, text)] : []));
  };
  return el;
}

export function spinner(label) {
  return h('span.spin-row', { role: 'status' }, h('span.spin', { 'aria-hidden': 'true' }), label && h('span', null, label));
}

export function skeleton(widths = ['100%']) {
  return widths.map((width) => h('span.skel', { style: { width }, 'aria-hidden': 'true' }));
}

/** Nothing here yet: what would be, and what to press. */
export function emptyState({ title, body, action, bare }) {
  return h('div.empty', { class: bare ? 'is-bare' : 'on-green' },
    h('h2', { class: bare ? 'h3' : 'h2' }, title),
    body && h('p', null, body),
    action);
}

/** A bar of ticks, `value` of `max` of them filled, with what it means as its name. */
export function segmentBar({ value, max, label, ticks = 30 }) {
  const on = max > 0 ? Math.round((Math.min(value, max) / max) * ticks) : 0;
  return h('span.seg', { role: 'img', 'aria-label': label }, Array.from({ length: ticks }, (_, i) => h('i', { class: i < on ? 'is-on' : '' })));
}
