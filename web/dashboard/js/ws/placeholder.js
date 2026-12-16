import { emptyState } from '../ui/controls.js';

// A workspace that isn't built yet: an empty template.
export function mount(body) {
  body.append(emptyState({ iconName: 'spark', title: 'Under construction', body: 'This section is coming soon.' }));
  return { unmount() {} };
}
