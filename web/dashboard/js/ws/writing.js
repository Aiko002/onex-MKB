// What Answer Studio and Cover Letter share.

export async function copyText(text, toast) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied.');
  } catch {
    toast('Couldn’t copy. Select the text and copy it instead.', 'error');
  }
}

/** '42 words, 251 characters', as forms count them; '' for nothing. */
export function lengthText(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  const words = t.match(/\S+/g).length;
  return `${words.toLocaleString()} word${words === 1 ? '' : 's'}, ${t.length.toLocaleString()} character${t.length === 1 ? '' : 's'}`;
}
