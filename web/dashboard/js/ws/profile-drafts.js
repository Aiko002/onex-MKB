// Profile edits not saved yet, by profile id, for the life of the page. The
// Profile page puts them here when it closes and takes them back when it
// opens, so a look at Job Matches does not cost what was typed. In memory
// only; the browser asks before the tab closes with any left.

const drafts = new Map();
let editing = () => false;

const unsaved = () => drafts.size > 0 || editing();

addEventListener('beforeunload', (e) => {
  if (!unsaved()) return;
  e.preventDefault();
  e.returnValue = '';
});

export const profileDrafts = {
  keep: (id, profile) => id && drafts.set(id, profile),
  /** The edits for `id`, once. */
  take(id) {
    const draft = drafts.get(id);
    drafts.delete(id);
    return draft;
  },
  /** `fn` says whether the open page has edits; null when it closes. */
  watch(fn) { editing = fn || (() => false); },
};
