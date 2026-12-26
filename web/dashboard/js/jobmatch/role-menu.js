import { h, fill, ico, uid } from '../ui/dom.js';
import { button, checkbox, iconButton } from '../ui/controls.js';
import { popover } from '../ui/popover.js';
import { engine } from './engine.js';

// The Job role dropdown: the roles the resume names, the ones close to them with
// how many jobs each would add, and a box to add any other. A change applies
// at once, behind the open menu.

const TIERS = [['secondary', 'Good fit'], ['adjacent', 'A stretch']];

export function roleMenu() {
  const value = h('span.role-value');
  const trigger = h('button.btn.btn-outline', { type: 'button', id: 'role-menu' }, h('span.muted.role-k', null, 'Job role'), value, ico('chevron', 16));
  const menu = popover(trigger, { label: 'Job role', align: 'start', className: 'menu role-menu', width: 340, content });
  trigger.addEventListener('click', () => menu.toggle());

  function content() {
    const { cand, counts } = engine.state;
    if (!cand) return h('p.menu-cap', null, 'Add a resume first: your roles are read from it.');
    const row = (r) => h('div.role-row', null,
      checkbox({ label: r.label, checked: engine.isOn(r.id), onChange: () => engine.toggleRole(r.id), attrs: { 'data-fid': `role-${r.id}` } }),
      counts && r.tier !== 'primary' && h('span.muted.small.num', { title: 'Jobs it adds' }, `+${counts.get(r.id) ?? 0}`),
      engine.isRemovable(r.id) && iconButton('x', { label: `Remove ${r.label}`, onClick: () => engine.removeRole(r.id) }));
    const group = (title, roles) => roles.length > 0 && h('div', { role: 'group', 'aria-label': title }, h('p.menu-cap.caps', null, title), roles.map(row));

    const listId = uid('roles');
    const box = h('input.in', { type: 'text', list: listId, maxlength: 80, autocomplete: 'off', placeholder: 'Type any job title', 'aria-label': 'Add a role', 'data-fid': 'role-add' });
    return [
      cand.roles.primary.length
        ? group('Your roles', cand.roles.primary)
        : h('p.menu-cap', null, 'No role found in your resume. Add one below.'),
      TIERS.map(([tier, title]) => group(title, cand.roles.related.filter((r) => r.tier === tier))),
      h('form.menu-foot.role-add', {
        onsubmit: (e) => {
          e.preventDefault();
          const text = box.value.trim();
          if (text) engine.addRole(text);
        },
      }, box,
      h('datalist', { id: listId }, [...engine.catalogue].sort((a, b) => a.label.localeCompare(b.label)).map((r) => h('option', { value: r.label }))),
      button('Add', { size: 'sm', type: 'submit' })),
    ];
  }

  return {
    el: trigger,
    update() {
      const on = engine.state.onRoles;
      fill(value, h('span', null, on.length ? on[0].label : engine.state.cand ? 'None' : 'Not set'), on.length > 1 && h('span.count', { 'aria-label': `and ${on.length - 1} more` }, `+${on.length - 1}`));
      trigger.disabled = !engine.state.cand;
      menu.refresh();
    },
    close: () => menu.close({ focus: false }),
  };
}
