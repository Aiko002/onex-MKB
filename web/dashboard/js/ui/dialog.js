import { h, fill, uid } from './dom.js';
import { iconButton } from './controls.js';

// Every dialog in the dashboard: a native <dialog>, so the page behind is
// inert and Escape closes it, with Tab kept inside and focus given back to
// what opened it.

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/** What Tab can reach inside `root`, in order. */
export const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.checkVisibility?.() !== false);

/**
 * Opens a dialog. `body` and `foot` are nodes (or arrays of them);
 * `returnTo` finds where focus goes if the opener has been redrawn since.
 * @returns {{ el: HTMLDialogElement, setBody: Function, setFoot: Function, setTitle: Function, close: Function }}
 */
export function openDialog({ title, eyebrow, body, foot, wide, className, onClose, focus, returnTo }) {
  const opener = document.activeElement;
  const titleId = uid('dlg');
  const titleEl = h('h2.h2', { id: titleId }, title);
  const bodyEl = h('div.dialog-body', null, body);
  const footEl = h('div.dialog-foot', { hidden: !foot }, foot);
  const el = h('dialog.dialog', { 'aria-labelledby': titleId, class: [wide && 'dialog-wide', className].filter(Boolean).join(' ') },
    h('div.dialog-head', null,
      h('div', null, eyebrow && h('p.caps', null, eyebrow), titleEl),
      iconButton('x', { label: 'Close', onClick: () => el.close(), attrs: { 'data-tip': null } })),
    bodyEl, footEl);

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const stops = focusables(el);
    if (!stops.length) return;
    const at = document.activeElement;
    if (e.shiftKey && (at === stops[0] || at === el)) { e.preventDefault(); stops.at(-1).focus(); }
    else if (!e.shiftKey && at === stops.at(-1)) { e.preventDefault(); stops[0].focus(); }
  });
  // A press that starts and ends on the backdrop closes; a drag out of a field does not.
  let pressed = false;
  const outside = (e) => {
    if (e.target !== el) return false;
    const r = el.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  el.addEventListener('pointerdown', (e) => { pressed = outside(e); });
  el.addEventListener('click', (e) => { if (pressed && outside(e)) el.close(); });
  el.addEventListener('close', () => {
    el.remove();
    onClose?.(el.returnValue);
    const back = opener?.isConnected && opener !== document.body ? opener : returnTo?.();
    back?.focus?.();
  }, { once: true });

  document.body.append(el);
  el.showModal();
  (focus && el.querySelector(focus))?.focus();
  return {
    el,
    setBody: (...content) => fill(bodyEl, content),
    setFoot: (...content) => { fill(footEl, content); footEl.hidden = !content.length; },
    setTitle: (text) => { titleEl.textContent = text; },
    close: (value) => el.open && el.close(value),
  };
}

/** "Are you sure?" → true if they pressed `confirm`. */
export function confirmDialog({ title, body, confirm, cancel = 'Cancel', make }) {
  return new Promise((resolve) => {
    let yes = false;
    const d = openDialog({
      title,
      body: h('p.muted', null, body),
      foot: [
        make(cancel, { kind: 'quiet', onClick: () => d.close() }),
        make(confirm, { kind: 'solid', onClick: () => { yes = true; d.close(); } }),
      ],
      onClose: () => resolve(yes),
    });
  });
}
