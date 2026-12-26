// Navigation + workspace registry, in the nav's order. Add a workspace here
// and it appears in the nav and gets a route at #/<id>; its view is the
// module of the same id in js/ws/ (see js/workspaces.js).
//
// `feature` is the flag in the application type's `features`
// (src/applicationTypes.js) that shows it: a type that turns it off hides the
// workspace everywhere, and a route to it lands on HOME. The labels are
// Job's; a type renames Answer Studio and Cover Letter (js/application-type.js).

export const workspaces = [
  {
    id: 'my-profiles',
    label: 'Profile',
    icon: 'user',
    feature: 'profiles',
  },
  {
    id: 'answer-studio',
    label: 'Answer Studio',
    icon: 'pen',
    feature: 'vault',
  },
  {
    id: 'cover-letter',
    label: 'Cover Letter',
    icon: 'file',
    feature: 'coverLetter',
  },
  {
    id: 'job-matches',
    label: 'Job Matches',
    icon: 'briefcase',
    feature: 'jobMatches',
  },
];

/** Where the dashboard opens, if the application type shows it; else its first workspace. */
export const HOME = 'job-matches';

// Links from outside the dashboard name a workspace the old way: the
// extension popup opens it with ?view=vault / cover / jobs / profiles.
export const legacyViews = {
  jobs: 'job-matches',
  profiles: 'my-profiles',
  vault: 'answer-studio',
  cover: 'cover-letter',
};
