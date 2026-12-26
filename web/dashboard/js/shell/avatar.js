import { h, ico } from '../ui/dom.js';

export const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('');

/** The user's picture, or their initials when there is none or it does not load; with no name yet, an outline of a person. */
export function avatar(user, className) {
  const el = h('span.avatar', { class: className, 'aria-hidden': 'true' }, initials(user?.name) || ico('user', 20));
  if (user?.avatarUrl) {
    const img = h('img', { alt: '', referrerpolicy: 'no-referrer', draggable: 'false' });
    img.onload = () => el.replaceChildren(img);
    img.src = user.avatarUrl;
  }
  return el;
}
