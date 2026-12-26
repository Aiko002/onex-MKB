import { h, fill, ico } from './dom.js';
import { button, iconButton, input } from './controls.js';
import { confirmDialog } from './dialog.js';
import { popover } from './popover.js';
import {
  loadProfileStore, setActiveProfileId, createProfile, renameProfile, deleteProfile, listProfiles,
  MAX_PROFILE_NAME_LENGTH,
} from '@app/profileStore.js';

/**
 * Which profile this page is about: switch, create, rename, delete. Writes
 * straight to profileStore; `onChange(store)` fires after anything that
 * changes which profile's data is showing (a switch, a new profile, deleting
 * the active one), and `beforeChange()` is awaited just before one — the
 * moment to write down edits that belong to the profile being left.
 */
export function profileSwitcher({ onChange, beforeChange } = {}) {
  let store = null;
  let naming = null;            // null | 'new' | the id being renamed
  const name = h('span.btn-label');
  const trigger = h('button.btn.btn-outline.btn-sm.switch-btn', { type: 'button', 'aria-label': 'Profile' }, ico('user', 16), name, ico('chevron', 16));
  const menu = popover(trigger, { label: 'Profiles', align: 'end', className: 'menu switch-menu', width: 300, content, onClose: () => { naming = null; } });
  trigger.addEventListener('click', () => menu.toggle());

  async function refresh(notify = false) {
    store = await loadProfileStore();
    const active = listProfiles(store).find((p) => p.id === store.activeProfileId);
    name.textContent = active?.name || 'Default';
    trigger.setAttribute('aria-label', `Profile: ${name.textContent}`);
    menu.refresh();
    if (notify) onChange?.(store);
    return store;
  }

  function nameForm({ value = '', confirm, onConfirm }) {
    const box = input({ value, placeholder: 'Profile name', maxLength: MAX_PROFILE_NAME_LENGTH, 'aria-label': 'Profile name' });
    const error = h('p.field-err', { role: 'alert', hidden: true });
    requestAnimationFrame(() => { box.focus(); box.select(); });
    return h('form.menu-form', {
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await onConfirm(box.value);
        } catch (err) {
          fill(error, ico('alert', 15), h('span', null, err.message));
          error.hidden = false;
          box.focus();
        }
      },
    }, box, error,
    h('div.pills', null,
      button(confirm, { kind: 'solid', size: 'sm', type: 'submit' }),
      button('Cancel', { kind: 'quiet', size: 'sm', onClick: () => { naming = null; menu.refresh(); } })));
  }

  function content() {
    if (!store) return h('p.menu-cap', null, 'Loading…');
    const profiles = listProfiles(store);
    return [
      profiles.map((p) => {
        if (naming === p.id) {
          return nameForm({ value: p.name, confirm: 'Save', onConfirm: async (v) => { await renameProfile(p.id, v); naming = null; await refresh(); } });
        }
        const current = p.id === store.activeProfileId;
        return h('div.menu-row', null,
          h('button.menu-item', {
            type: 'button', 'aria-current': current ? 'true' : null, 'data-fid': `pick-${p.id}`,
            onclick: async () => {
              if (!current) {
                await beforeChange?.();
                await setActiveProfileId(p.id);
                await refresh(true);
              }
              menu.close();
            },
          }, h('span', null, p.name)),
          iconButton('edit', { label: `Rename ${p.name}`, onClick: () => { naming = p.id; menu.refresh(); } }),
          profiles.length > 1 && !p.isDefault && iconButton('trash', { label: `Delete ${p.name}`, onClick: () => remove(p) }));
      }),
      h('div.menu-foot', null, naming === 'new'
        ? nameForm({ confirm: 'Create', onConfirm: async (v) => {
          await beforeChange?.();
          await createProfile(v);
          naming = null;
          await refresh(true);
          menu.close();
        } })
        : h('button.menu-item', { type: 'button', onclick: () => { naming = 'new'; menu.refresh(); } }, ico('plus', 16), 'New profile')),
    ];
  }

  async function remove(p) {
    menu.close({ focus: false });
    const ok = await confirmDialog({
      title: `Delete ${p.name}?`,
      body: 'Its details, answers and cover letters go with it. This cannot be undone.',
      confirm: 'Delete profile',
      make: button,
    });
    trigger.focus();
    if (!ok) return;
    const wasActive = p.id === store.activeProfileId;
    if (wasActive) await beforeChange?.();
    await deleteProfile(p.id);
    await refresh(wasActive);
  }

  refresh();
  return { el: trigger, refresh: () => refresh(false), destroy: () => menu.close({ focus: false }) };
}
