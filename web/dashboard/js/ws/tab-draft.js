// Something written and not saved, kept for this tab in sessionStorage (on the
// device), so neither a reload nor another page of the dashboard loses it: an
// answer (Answer Studio), a letter (Cover Letter).

const KEYS = { answer: 'onextap_answer_draft', letter: 'onextap_letter_draft' };

/** @param {'answer'|'letter'} name */
export function tabDraft(name) {
  const key = KEYS[name];
  return {
    read() {
      try {
        const d = JSON.parse(sessionStorage.getItem(key) || 'null');
        return d && typeof d === 'object' ? d : null;
      } catch {
        return null;
      }
    },
    /** A falsy draft clears it. */
    write(draft) {
      try {
        if (draft) sessionStorage.setItem(key, JSON.stringify(draft));
        else sessionStorage.removeItem(key);
      } catch { /* storage unavailable: nothing is kept */ }
    },
  };
}
