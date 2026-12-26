/* The dashboard under an application type: which workspaces it shows and what
   it calls them.

   The type is an entry of src/applicationTypes.js, passed in: main.js reads it
   with getApplicationType() and the workspaces get it on their context.

   Pure and import-free, so test/web/applicationType.test.js can load it. */

// What a type renames: Answer Studio and Cover Letter take its labels, and the
// cover letters' plural is its documentLabel. Every other workspace keeps
// config.js's words.
const NAMED_BY_TYPE = {
  'answer-studio': (type) => ({ label: type.vaultLabel }),
  'cover-letter': (type) => ({ label: type.coverLetterLabel }),
};

/**
 * The workspaces a type shows, named as it names them: each workspace in
 * config.js says which of the type's `features` turns it on (`feature`).
 * Copies; config.js is left as it is.
 * @param {{ features: Record<string, boolean> }} type
 * @param {Array<{ id: string, feature: string }>} list config.js's workspaces
 */
export function workspacesFor(type, list) {
  return list
    .filter((ws) => type.features?.[ws.feature] === true)
    .map((ws) => ({ ...ws, ...NAMED_BY_TYPE[ws.id]?.(type) }));
}

/**
 * Where a route (#/<id>) goes under the type. `ws` null is the default page,
 * as for an id that names no workspace; `hidden` says the id names one the
 * type turns off (a deep link, or the popup's ?view=jobs under College), so
 * the address can be put right.
 * @param {string} id
 * @param {Array<{ id: string }>} shown workspacesFor()'s list
 * @param {Array<{ id: string }>} all config.js's workspaces
 */
export function routeTo(id, shown, all) {
  const ws = shown.find((w) => w.id === id) ?? null;
  return { ws, hidden: !ws && all.some((w) => w.id === id) };
}
