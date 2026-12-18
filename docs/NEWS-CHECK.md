# News Check

Bart, Dec 18: Calm Filter's check server (hilma `apps/calm-filter/server`) as a project in the Workshop. It rates claims in news and social posts against reliable reporting. It is not Fact Checker, which will check a writer's own draft against their sources. It is a one-off (CLAUDE.md, "One-off projects"): never offered at New project, made with

    node server.mjs make-project newscheck <email> "<name>"

on the Studio, in that person's account. From then on it is their project: they add members in Settings.

## What it does

- **The conversation** (`lib/newscheck/agent.mjs`). A person pastes a claim, a post's text or a link. The assistant states the one checkable claim, calls `check_claim`, and answers with the rating, one sentence and the sources. It can read a link (`web_fetch`), look through earlier checks, and write a brief when asked.
- **How a claim is answered** (`lib/newscheck/check.mjs`), the same for the conversation, a story added by hand and the extension: an exact repeat of a checked claim; else a stored claim Haiku says states the same fact; else a brief that settles it (Haiku, from the brief only, never Unconfirmed); else a web check (Sonnet 5.5, low effort, Claude's own `web_search_20250305` and `web_fetch_20250910` through `lib/research/claude.mjs` on the server's token), started from the brief when one matches. Sources whose address the web tools never showed are dropped. An Unconfirmed answer older than ten minutes is checked again when asked, unless a person rated it. At most two web checks run at once across the site; checks a restart cut off are queued again.
- **Ratings**: Contradicted, Unconfirmed, Missing context, Supported (`contradicted`, `unconfirmed`, `missing_context`, `supported`). The words "fake" and "false" never appear.
- **Stories** (`/claims`): every claim checked, with rating, summary, sources and date; search and a filter by rating. Any member adds a story (it is checked) and reviews. The project's owner sets a rating with one sentence; it is the one shown and returned to the extension, the AI's is kept beside it, and every change is kept (`nc_rating_changes`, never changed).
- **Known knowledge** (`/briefs`): briefs per news story. The owner can turn on the morning briefs: soon after 6:10 Pacific a job (`trending`, claude lane) finds the ten stories trending on X and writes or refreshes a brief for each, metered to whoever turned it on. The day is claimed before the job starts, so it runs once. Briefs are kept two weeks after their last update.
- **The Chrome extension's address**: `https://casbs.ola.cx/newscheck/<project id>` with `POST /check {claim, post}`, `GET /check/:id`, `POST /feedback {id, note}` (a reader's note lands as a review) and `GET /stats`, the contract of the mini's server. The key goes in the header `x-calm-key`. The owner makes it in Settings; it is shown once and kept only as a SHA-256 (`newscheck_keys`). These requests are answered before the site's routes, with no cookie or session, so the Origin and form-token rules of the site's forms are unchanged. Any origin may call them (CORS `*`). The checks are metered to the person who made the key. To use it, set `CALM_CHECK` and `CALM_KEY` in the extension's `config.js`.

## Where things are

- `lib/newscheck/`: `store.mjs` (project tables, migration 22 in `lib/research/store.mjs`), `model.mjs` (every Claude call and its prompt), `check.mjs` (the order above and the queue), `agent.mjs`, `routes.mjs`, `api.mjs` (the extension's address), `keys.mjs`, `trending.mjs` (accounts migration 16: `newscheck_keys`, `newscheck_daily`, job kind `trending`).
- `lib/views/newscheck.mjs`, `docs/help/newscheck.md`.
- Checks: the News Check steps at the end of `check/flow.mjs`; the stand-in answers in `check/fake-newscheck.mjs`.

## Not done

- The extension and the mini's server are unchanged; the mini keeps answering until the extension is pointed here.
- The mini's team accounts and editor roles are not carried over: here a project's owner rates, members review.
