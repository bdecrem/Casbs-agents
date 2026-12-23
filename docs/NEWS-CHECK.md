# News Check

Bart, Dec 18: Calm Filter's check server (hilma `apps/calm-filter/server`) in the Workshop. It rates claims in news and social posts against reliable reporting. It is not Fact Checker, which will check a writer's own draft against their sources.

Since Dec 18 ("reshape News Check ... so it fits the Workshop's modular approach") it is not part of the Workshop's server. It is an app in `apps/newscheck/` that runs in a Builder project's sealed computer with the network switch on (CLAUDE.md, "The network switch and a project's own server"). Put it in a Builder project of an owner of the site with

    node server.mjs install-app <handle>/<project> newscheck

on the Studio, with the server's settings. That turns the project's switch on; the running server copies the app to `/work/newscheck/`, writes `/work/serve` and keeps it running. Running it again after an update of `apps/newscheck` is not needed: the server compares a hash of the folder and installs again when it changed.

## What it does

- **How a claim is answered** (`check.mjs`), the same for a story added by hand and the extension: an exact repeat of a checked claim; else a stored claim Haiku says states the same fact; else a brief that settles it (Haiku, from the brief only, never Unconfirmed); else a web check (Sonnet 5.6, low effort, Claude's own web search and fetch), started from the brief when one matches. Sources whose address the web tools never showed are dropped. Claude is reached only through the door (`POST /claude` on `/workshop/door.sock`), on the Workshop's sign-in, metered to the person the check is for; no key is in the computer. At most two web checks at once; checks a restart cut off are queued again.
- **Ratings**: Contradicted, Unconfirmed, Missing context, Supported. The words "fake" and "false" never appear.
- **What is muted** (`score.mjs`): `POST /score {posts, topics}` reads up to 25 posts with Haiku 5.5 and says for each its tone, whether it is written to make the reader angry, which of the reader's topics it is about, and the claim it makes. The prompt is the one the first test was measured with; change it only with a new test. A batch the model will not judge is halved. Two batches are read at once, the rest wait. Metered to the key's maker, like the checks.
- **The website** at `https://casbs.ola.cx/site/<project id>`, with the look and words of the one it replaced (ola.cx/calm-filter, hilma `apps/calm-filter/server/lib/web.mjs`). The landing page is for anyone. Everything else is for the project's members, signed in with their Workshop account, as it was for people with an account there: Stories (search, a filter by rating, one page per story), Known knowledge (briefs), Extension (the download, how to install it, the key). Editors and the project's owner add stories and reviews and correct briefs; only the owner sets a rating (it is the one shown and sent to the extension; the AI's is kept beside it; every change is kept in `app_rating_changes`), makes the extension's key and turns on the morning briefs. The site learns who is signed in from the headers the Workshop's forward adds (`x-workshop-role`); a form from another site counts as signed out. `/stories/<id>` and `/knowledge` still work, for links to the old addresses.
- **The morning briefs**: soon after 6:10 Pacific, once a day, the ten stories trending on X get a brief each, metered to whoever turned it on. Briefs are kept two weeks after their last update.
- **The Chrome extension's address**: `https://casbs.ola.cx/site/<project id>` with `POST /score {posts, topics}`, `POST /check {claim, post}`, `GET /check/:id`, `POST /feedback {id, note}`, `GET /stats`, `GET /health`, the contract of the mini's server, key in the header `x-calm-key`. The owner makes the key on the site's Extension page; it is shown once and kept only as a SHA-256. Any origin may call these (CORS `*`). The old address `/newscheck/<id>` is gone.

## Data

Everything is in the project's own file (`projects/<id>/project.db`), in tables named `app_*` (`schema.mjs`): `app_claims` (+ full-text), `app_reviews`, `app_rating_changes`, `app_briefs` (+ full-text), `app_keys`, `app_daily`, `app_trend`. So it is in the nightly backup and in the project's "Download the database". The app reaches it only through the door (`POST /db`), which refuses any other table.

## Calm Filter moved in (Dec 22, 2026)

Bart, Dec 22: convert the work at ola.cx/calm-filter into a Workshop project within the rules of engagement. In the three buckets: the claims, reviews and briefs are the project's data; the website, the download and the checks are its code in `apps/newscheck/`; the platform change, which he said yes to, is the Website link in the project's sidebar (`websiteOf` in `lib/projects.mjs`) and the assistant being told of the website (`siteNote` in `lib/builder/agent.mjs`), both for any Builder project with its switch on.

- `import.mjs` copies in what the mini's server kept; hilma `scripts/calm-filter/to-workshop.mjs` runs it. Safe to run again: only what is not here yet is added.

## The Chrome extension

Bart, Dec 22: move the extension's code and the muting scorer out of Ola into Calm Filter's own project. The scorer is `score.mjs` here. The extension is the project's code but not the Workshop's, and it runs in people's browsers, so it is in the project's own folder, `extension/`, with its versions there (`lib/builder/CLAUDE.md`, "Code that runs elsewhere"); its tests are in `extension-tests/`.

- To change it: ask the project's assistant, or clone the project's repository, change it and send the folder back with `put-code`. Then raise the version in `manifest.json` and make the next download, "Calm Filter for Chrome". The website finds the download by the address that name gives, `calm-filter-for-chrome` (`EXTENSION` in `server.mjs`).
- Its key is in `extension/key.local.js`, in the project's folder and in the download and never in the versions. So the download is for the members only. Only the key's hash is in `app_keys`; a new key made on the Extension page has to go into that file, and a new download out.
- Extensions of version 3.1 and before send the posts to `ola.cx/api/calm/score`, which passes them on to `/score` here.

## Moving a project of the old shape

`ops/move-newscheck.mjs` (see `ops/README.md`) turns a project of the old type `newscheck` into a Builder project with this app: renames its `nc_*` tables to `app_*`, copies the key's hash and the morning-briefs setting into the project's file, makes its members editors and turns the switch on. Safe to run twice.

## Where things are

- `apps/newscheck/`: `server.mjs` (routes and the extension's API), `views.mjs`, `public/` (the look, fonts and pictures), `import.mjs`, `score.mjs`, `store.mjs`, `schema.mjs`, `model.mjs` (every Claude call and its prompt), `check.mjs`, `keys.mjs`, `trending.mjs`, `door.mjs` (the client of the door).
- Checks: the News Check steps in `check/flow/network.mjs`; the stand-in answers in `check/fake-newscheck.mjs`.

## Not done

- No conversation with an assistant any more (it was the old project's page); the Builder agent can work on the app's code in the project like any other.
- The mini's server still runs, for extensions older than 3.1 and as the way back; it is turned off when Bart says so.
