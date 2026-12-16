# Publishing the daily jobs index

Every day a GitHub job reads the public job boards (Greenhouse, Lever, Ashby) and publishes a small job index as a static website. The dashboard loads that index in the browser. Nothing runs on its own until you do step 4 (set the variable).

## Why a public repo

- The website is served from the index repo, and on a free GitHub account Pages only serves public repos. So the index repo must be public.
- The sweep runs in the code repo, and its Actions minutes are counted there. They are unlimited if the code repo is public. If it is private, the daily 45-minute sweep uses about 1,400 of the 2,000 free minutes a month.
- The index holds only facts from public job postings (title, company, link, skills). No descriptions, nothing personal.

## Setup

1. On GitHub, create a new **public** repo, for example `jobs-index`. Tick "Add a README" so it is not empty.
2. Create a token: profile picture → Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token. Under "Repository access" choose "Only select repositories" and pick `jobs-index`. Under Permissions → Repository permissions set **Contents** to "Read and write". Copy the token and note its expiry date: publishing stops when it expires, so make a new token then.
3. Open the code repo → Settings → Secrets and variables → Actions. On the Secrets tab choose New repository secret: name `JOBS_INDEX_DEPLOY_TOKEN`, value the token.
4. On the Variables tab choose New repository variable: name `JOBS_INDEX_REPO`, value `owner/jobs-index` (your GitHub username, a slash, the repo name). This is the step that switches everything on.
5. Open the code repo's Actions tab → Sweep jobs → Run workflow. It takes about 45 minutes.
6. When it finishes, open the `jobs-index` repo → Settings → Pages → Deploy from a branch → branch `gh-pages`, folder `/ (root)` → Save.
7. After a minute or two, check that `https://<owner>.github.io/jobs-index/manifest.json` opens in your browser.
8. In the dashboard's `.env` file set `VITE_JOBS_INDEX_URL=https://<owner>.github.io/jobs-index/` and rebuild the dashboard.

## Good to know

- The daily schedule only runs from the code repo's default branch.
- GitHub switches off schedules in a public repo after 60 days without commits. Turn it back on in the Actions tab.
- To stop publishing, delete the `JOBS_INDEX_REPO` variable.
