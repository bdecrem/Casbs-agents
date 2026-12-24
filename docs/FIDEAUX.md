# Fideaux: how papers are fetched and stored

*Draft, Dec 15, 2026, written by Toodles from the code on GitHub (`lib/research/papers.mjs`, `fetcher.mjs`, `browser.mjs`, `lib/keys.mjs`, `store.mjs`, `ingest.mjs`, as of commit 7efabf1) and checked against Claudia's answers in Discord the same day. Checked against the code by Claudia on Dec 16, 2026 (commit 4a25bb8); the paper search's own files have not changed since 7efabf1. No paper search has run on the live site yet, and no key has been entered. "Fideaux" is Luke's name for the paper search. Since Dec 17 it has a third job, fetching documents from a list of addresses (its own section below). Since Dec 16 it is a service of the suite, not only of Researcher: `lib/fideaux.mjs` is its one door, which any project type's agent uses. The pages and the agent still say "paper search".*

## What Fideaux does

Give Fideaux a list of studies (a spreadsheet in the project's library, with titles and ideally DOIs), and it tries to bring each study's paper into the library as a PDF, checks that it is the right paper, and reports what happened to every row. You start it by asking the project's agent, e.g. "Find the papers for this list". The agent proposes the search, you approve it, and it runs in the background; the job's page shows progress and the outcome of every row, and downloads as CSV.

Fideaux is ordinary code, not a model with a browser of its own. The agent only proposes and starts the job; the fetching is deterministic.

## For each study, in order

A row whose paper is already in the library (the row is already linked, the DOI is already there, or the same file is already there) is skipped before fetching and marked "already in the library".

1. **Find the DOI.** Use the one in the row if there is one. Otherwise look the title (and first author) up in Crossref, then OpenAlex, and accept a match only when the title agrees (plus the year, and the author when the title is not an exact match).
2. **Look for a free, legal copy.** Ask OpenAlex, then Unpaywall (only when the server has a contact email set; ours has none), then Semantic Scholar, Europe PMC, and the PDF link on the publisher's landing page, in that order, stopping at the first file that works.
3. **If no free copy: use a publisher key**, if the project has one. Elsevier (Article Retrieval API) and Wiley (text-and-data-mining API) are supported. Papers from these two publishers are never fetched through the browser; without a key they are listed as "needs a key", and the agent asks a project member for one, showing the steps to get it. A paper is recognised as Elsevier or Wiley by the start of its DOI (Wiley: 10.1111, 10.1002, 10.1046; Elsevier: 10.1016 and six older ones). A Wiley journal under another prefix (for example the AGU journals, 10.1029) is recognised only at the browser step, from where doi.org points, and is then sent to the key route, not opened. A new Elsevier key returns only the first page of each paper until Elsevier's support turns on full text for it; a one-page file is not kept, and the row is listed as no access with that reason.
4. **If still nothing: the institution's access.** A hidden Chrome browser on the server opens the article's page and then the article's own PDF link, exactly as a person on campus would. Publishers recognise Stanford by the server's network address; no library proxy or sign-in is involved. On our server every paper search includes this step, and the proposal says so before anyone approves it. (The step exists only when the server has a browser set up; ours has.)
5. **Check the file.** The study's title (ignoring case, punctuation and line breaks) must appear in the text of the PDF's first three pages. For a long title, the part before the subtitle is enough. If not, the file is thrown away and the row is marked "wrong file".
6. **Keep it.** A file that passes goes into the library just like an upload (text extracted page by page, searchable, quotable) and is linked to its row.

## Walls, and the rules for them

- **Polite by design.** Each lookup service is asked at or below its published rate. The file fetcher reads robots.txt and waits at least 3 seconds between requests to the same site (longer when the site asks). The browser does not read robots.txt.
- **The browser goes slowly:** one article at a time per site, at least 30 seconds apart (2 minutes for Emerald, which complained at 45 seconds).
- **It never pretends.** The browser uses its own unaltered identity and does nothing to hide that it is automated. It never fills in forms or sign-in pages, and never tries to solve or get round a robot check.
- **A refusal stops Fideaux on that site**, in both the file fetcher and the browser. For the browser, a refusal is an HTTP 403, 429 or 503, a robot check, or a "Validate User" page; from then on Fideaux opens nothing more on that site in that search, and lists the remaining papers from it as "needs a person". For the file fetcher a 401 also counts; other copies of the paper are still tried elsewhere, and a row that ends that way is listed as "refused by the site".

## Keys

- Keys are **per project and per publisher**, not per person, entered by a project member when the agent asks (it does so when a search reports papers that need one).
- They are stored in the **site's accounts database (`project_keys`), not in the project's own file**, so they never leave with a downloaded project. They are never sent to a model and never written to logs; pages show only the last four characters, and the agent only knows whether a key exists.
- They are stored as **plain text, not encrypted**.

## Where things are stored

- **Each project has its own SQLite file** (`projects/<id>/project.db`). The PDF's bytes go in its `files` table and the text page by page in `documents` and `pages`, alongside the study list and the search results, so downloading the project gives you everything, papers included.
- **Every row keeps a record** (`paper_finds`): the row, title, DOI, where the DOI came from, source, address, reason, time, and the outcome: got it (and from which source), got it through the institution's access, already in the library, no DOI found, no free copy, no access (only an abstract), needs a key, stopped at a robot check (needs a person), refused by the site, wrong file, or could not get it.
- **The rows download as a bibliography** ("Download as BibTeX" on the job's page, beside the CSV): one reference per paper. Fideaux keeps each row's full reference (authors, year, journal, volume, issue, pages) from what Crossref or OpenAlex say when it looks up the DOI, in the `ref` column of `paper_finds`; the CSV has the same fields in its last columns. Where no service knew the paper, and for searches run before Dec 17, 2026, the entry has the sheet's title, authors and year.
- **Each paper is linked to its study row** (`study_papers`), so you can go from a row in the sheet to its PDF and back.
- The job saves after every row, so if the server restarts it carries on where it stopped.

## What a person still has to do

- Supply keys when asked (Elsevier, Wiley).
- Fetch the papers listed as "needs a person" (sites that refused or showed a check), and upload them like any other file.
- Papers with no DOI that could be matched need a person to find them.
- Rows a search could not get can be tried again in a new search (ask the agent), for example after a key has been entered.

## Known limits (Dec 15)

- The Wiley route is built from university library guides. Neither it nor the Elsevier route has run with a real key in Researcher yet.
- Taylor & Francis, Sage, Emerald and World Scientific refuse the browser, so their papers are listed for a person.
- A study whose DOI cannot be matched is listed, not searched further.
- Keys are not encrypted.
- There is no OCR. A scanned PDF has no readable text, so the title check fails and Fideaux throws the file away as "wrong file". Only an uploaded scan comes into the library with no readable text.
- One search takes at most 5,000 rows, files up to 50 MB each, and 5,000 MB in all.
- In the first real try, on a test copy of the site (19 GAMI articles, no keys), Fideaux got 8: 4 free copies and 4 through Stanford's access. Of the 11 missed: 4 Elsevier papers needing a key, 4 refused by the publisher's site, 2 with no matching DOI, and 1 that Stanford has no access to.

## Using Fideaux from another project type

The engine stays in `lib/research/papers.mjs` (with `fetcher.mjs`, `browser.mjs`, `ingest.mjs`, `store.mjs` and `lib/keys.mjs`); a project type reaches it only through `lib/fideaux.mjs`. Nothing in it depends on the type. Researcher's agent (`lib/research/agent.mjs`) uses the door the same way.

To plug it into a type's agent:

1. Offer the tools: spread `TOOLS` (`propose_finding_papers`, `ask_for_key`, `start_finding_papers`) into the agent's tools. Never copy or reword them.
2. Put `GUIDE` in the agent's system prompt.
3. When `has(name)`, send the tool call to `run(name, input, ctx)`, with `ctx = { store, project, user, cid, proposals: [], jobs: [] }`. Show `STEP_NOTE[name](input)` as the step, `ERROR_LINE[name]` when it fails, and record the round's usage under `USAGE_STEP[name]` (`sources`).

Code with no model in the loop calls `proposeSearch({ store, project, cid, input })` and, once a member approved the proposal (`store.decideProposal`), `startSearch({ store, project, user, cid, proposal })`. The tool handlers call the same two functions.

What a project needs: its own store (`storeFor(project.public_id)`) with a sheet of studies in its library, brought in through `ingest()`, and `register()` called once when the server starts (server.mjs does). A conversation is not required: without one the proposal and the job keep no conversation, and the job's report becomes a note for the project. With one, the report reaches it through the type's agent, listed in `lib/agents.mjs`; a type without an agent there gets the note. Today only Researcher's conversation page shows the proposal with its approve button, so a new type shows its proposals on its own page.

The pages import `OUTCOME` and `papersCsv` from the door too.

For a single work, without a search: `findDoi({ title, authors, year }, log)` is the paper search's own DOI step (Crossref, then OpenAlex, a confident match only) and answers `{ doi, from, ref }` (`ref` a reference of `lib/bib.mjs`) or `{ doi: null, notes }` (the services that could not be asked). `lookup(service, path, log)` asks one service one question; the Reviewer uses it for a paper's own reference list in OpenAlex (`/works/doi:…` and its `referenced_works`). Every caller shares one pace per service for the whole server, so a search and the Reviewer never ask a service at once.

`node --no-warnings check/fideaux.mjs` makes a Reporter project, puts a made-up sheet in its library, proposes, approves and starts a search through the door, and checks that the paper ends up in that project's own file, linked to its row, with outcome `got`. It also checks that Researcher's agent offers exactly the door's tools.

## Fideaux on its own, for owners

The site's owners can start a project of the type Fideaux (New project, "One part on its own"; Luke, Dec 17, 2026), whose assistant has only Fideaux's tools and the Library's (`FIDEAUX` in `lib/parts.mjs`): the door's `TOOLS` as they are, plus two tools of its own for the story search (`find_stories` runs the searches the person names over a window of days through `startStorySearch`; `stories_found` lists what a run brought back through `storiesOfRun`), since the door has no agent tools for it. It reports what it fed Fideaux and what came back, and does nothing else. Members never see the type or the word.

## Searching for stories

*Added Dec 17, 2026, for Reporter. Bart: "We use fideaux for the searches".*

Fideaux has a second job: finding stories for a newsletter. Give it a list of searches a person approved and a window of dates, and it brings back what each search found in those days. Like the paper search it is ordinary code: it never picks, ranks or writes a story, and no model is involved.

A search is one of:

- **PubMed**, with a query in PubMed's own syntax. A paper counts on the day it was added to PubMed.
- **OpenAlex**, with a few words. A work counts on its publication date.
- **A feed**: the RSS or Atom address of an outlet (a science news site, a journal's feed). An item counts on its own date.

Each search has a short label ("PubMed: malaria vaccines"), which is how reports and stories name it.

### What comes back

- **One row per story** in the project's own file (`stories`), however many searches found it: the same DOI, the same PubMed id or the same address is one story. Each has its title, where it is from (journal or outlet), its date, its authors, its link, its DOI and PubMed id where it has them, and the abstract or summary exactly as the service gave it (a feed's with its HTML tags taken out). A later writer may write only from that text. A paper also has its full reference, as the paper search keeps one.
- **Which searches found it**, and when it was first found (`story_finds`).
- **A record of each run**, per search (`story_runs`): how many stories it found, how many were new to the project, both per day of the window (so "about 4 new stories a weekday" can be worked out), and a plain reason when a search failed. One failed search does not stop the others.

A story is new when the run is the first to find it, so a second run over an overlapping window counts what is already known as not new.

### One page from the open web

*Added Dec 17, 2026, for Reporter.* Bart's example pairs half the papers with their popular coverage and adds "an open web search each run". The agent finds such a page with its own web search; to use it, Fideaux first keeps the page as a story, so that the writing is still only from kept text.

- Give it one address. It fetches that one page through the same polite fetcher as everything else (robots.txt, the delay per site, a refusal or a check for robots stops it, public addresses only). It never changes how it looks to a site, never answers a check and never signs in.
- It keeps the page's title, its outlet, its date and its authors where the page states them (its meta tags, its JSON-LD, a `<time>` element; the outlet falls back to the site's name), and its readable text, without scripts, navigation and forms, as the story's text, at most 30,000 characters. A story of kind `page`, found by no run.
- One story per address: a page kept before is not fetched again. A page with almost no text, or something that is not a web page, is refused with the reason.

### How politely

- PubMed is asked at most about three times a second, its limit without an API key; OpenAlex at most five times a second. Each sends the same contact details as the paper search.
- OpenAlex gives a network without a key $0.10 of requests a day, and a page of search results costs $0.001: about a hundred pages a day for the whole server, shared with the paper search. With the server's free key (`CASBS_AGENTS_OPENALEX_KEY_FILE`, Dec 17, 2026) it is $1 a day, about a thousand pages. When it is used up, the search fails and says so.
- Feeds go through the same polite fetcher as everything else: robots.txt kept to, a delay between requests to one site, and a refusal stops work on that site.
- No Google Scholar: it has no way in for programs and forbids automated use.

### Known limits

- A feed lists only its latest items (often a few dozen), so it cannot reach far back; the run's note says how far it went. Items without a date are left out and counted.
- A run takes any number of searches, one after the other; one that fails is noted and the rest go on. 200 stories a search (the newest first in PubMed), a feed of 5 MB, and a window of 366 days.
- OpenAlex's abstracts come as a list of words and their places, which Fideaux puts back in order; punctuation is kept, but line breaks and headings are not.

### For the next developer

The engine is `lib/research/stories.mjs`; a project type reaches it through `lib/fideaux.mjs`: `STORY_SERVICES` (what each service needs), `checkStorySearch(search)` (what is wrong with one search, in plain words, or null), `startStorySearch({ store, project, user, cid, searches, since, until, title })` (a job of kind `stories` on the web lane; a conversation is not required), and to read back `storiesOfRun(store, job)`, `storiesIn(store, { since, until })` and `storyCounts(store, job)`. `keepPage({ store, url })` keeps one page (`PageNotKept` carries the reason when it does not; `PAGE_LIMITS`). The door has no agent tools or prompt text for it; the type that uses it writes its own. `node --no-warnings check/fideaux.mjs` runs two story searches with stand-ins for every service, and keeps one page.

## Fetching documents from a list of addresses

*Built and live Dec 17, 2026 (from `docs/BUILDER.md`, component 5).* Luke: "part of this project is in effect an extension of fideaux – an agent that is given a list of sites and is scraping those sites for documents?"

A third job for Fideaux, beside the paper search and the story search, usable from any project type.

- **Fed**: a list of web addresses, from a column of a sheet in the library (optionally a range of its rows) or given by the agent. Repeats are dropped; entries that are not web addresses are kept and listed as such.
- **Approved site by site**: the proposal is shown with one check box per site and how many addresses each has. A member ticks the sites and presses "Approve the ticked sites"; addresses on a site left unticked are never fetched. The plain approve button does not work for this kind of proposal. The decision goes in the project's notes.
- **Hands back**: the files, into the library as an upload would (a PDF, a CSV or XLSX, or the page itself as a web page), and one row per address saying what happened: got it, already in the library, refused by the site, barred by the site's robots rules, not found, too big, not a document, failed (with the reason), site not approved, or not fetched because a limit was reached. The job's page lists every address with its outcome and downloads as CSV; the agent reports the counts in the conversation.
- **How**: the polite fetcher (`lib/research/fetcher.mjs`): public addresses only, robots.txt kept to, a delay per site, and a refusal (401, 403, 429, 503, a check for robots) stops work on that site, so the addresses still waiting there are marked refused without a request. No model, no browsing, no following links: the addresses on the list and nothing else.
- **Limits** (`lib/config.mjs`): `FETCH_MAX_ADDRESSES` (2,000 a list), `FETCH_FILE_MB` (50 MB a file), `FETCH_TOTAL_MB` (2,000 MB a job), `FETCH_MAX_HOURS` (12 hours; what is left after that is listed as not fetched).
- **Where**: the engine is `lib/research/fetchlist.mjs`; the door `lib/fideaux.mjs` exports `proposeFetchList({ store, project, cid, input })`, `approveSites({ store, proposal, sites, by })`, `startFetchList({ store, project, user, cid, proposal })`, `fetchCsv(finds)`, `FETCH_OUTCOME` and `FETCH_LIMITS`, and the agent tools `propose_fetching_list` and `start_fetching_list` (offered by Researcher with the others). The job kind is `fetchlist` on the web lane (accounts migration 14); outcomes are in the project's `fetch_finds` table (project migration 19). The approval route is `POST /<person>/<project>/sources/<id>/sites`.

Researcher's collecting still fetches the sources it proposes one by one and follows a listing page's links to files; this job takes long lists with an outcome row per address and follows nothing. In a Builder project the files would also go into its computer's folder; that waits for Builder.

## Refreshing the FDA study

*Built Dec 18, 2026.* Bart: "Bring over the FDA fetchers/loaders from hilma (apps/fda-study/ingest) and make them run through Fideaux, so a later refresh of the data (for example in February) runs from the Workshop project, with no separate script."

A fourth job, only in a project whose library holds the FDA study (loaded once by `ops/import-fda-study.mjs`; the project's meta `fda_study_import`). A person asks the assistant to refresh or update the FDA data; the assistant starts it with `refresh_fda_study`. No proposal to approve: the sources are fixed, public and FDA's or the NLM's own.

- **Steps** (one job item each, job kind `fdarefresh` on the web lane, accounts migration 17): FDA's yearly lists of novel approvals (from the latest drug's year to this one: new drugs added) and FDA's compilation since 1985 (`fda_approvals`, replaced whole when FDA's copy differs); drugs@FDA through openFDA's one download (each drug's application found by brand name and approval date as `ingest/fda.py` did; applications, submissions and document links); clinicaltrials.gov (a drug never searched gets the name search of `ingest/trials.py`; every other drug its own search again, the condition search of the 2026 drugs included, asking only for records changed since the last refresh); FDA's approval letters, labels and reviews the library does not have (`ingest/documents.py`: review packages' contents pages read while a drug has no reviews, at most once a week; PDFs read with `pdftotext -layout`); then worked out with no fetching: `boxed_at_approval` / `boxed_warning_about` from the labels (`ingest/boxed.py`) and the sheet `drug_trial_timing` (the study's view of the same name), made again.
- **In place**: rows are found by their keys and added, changed or left alone; the drugs' search pages are rewritten with them. A second run in a row adds nothing and downloads nothing again: an address already in the library, or one FDA said it does not have (`document_fetches`, a sheet), is never asked again.
- **Left as it is**: Robert's spreadsheet (`sheet_rows`) and the committee votes read by hand from it (`ac_*` on drugs). A new spreadsheet comes in as an upload. The 2026 loader's reading of each drug's condition was not ported: a new drug gets the name search, and its search is recorded in `trial_search`.
- **No OCR**: a page without a text layer is stored empty and the document's note says how many.
- **Politeness**: FDA's pages and files through the polite fetcher (robots, 3 s a site, a refusal stops the step); clinicaltrials.gov's API at one request every 1.3 s (its robots file names no API path for us; the API is meant for this use); openFDA's download is one 9 MB file.
- **Limits**: `FDA_FILE_MB` (300 MB a file: some review packages are large), `FDA_MAX_FILES` and `FDA_TOTAL_MB` (the fetch list's 2,000 files and 2,000 MB a run), `FETCH_MAX_HOURS`. A step cut short says so and a second refresh carries on.
- **Where**: `lib/research/fdastudy.mjs` (the job), `lib/research/sources/fda.mjs` and `lib/research/sources/clinicaltrials.mjs` (the two sources, usable by any job). The tool is offered through `fideaux.toolsFor(project)`, not in `TOOLS`, so no other project sees it. In checks, `CASBS_AGENTS_FDA_SOURCES_URL` points all three services at a stand-in.

## Open question

- Should "Fideaux" become the name in the interface and the agent's vocabulary (so "have Fideaux get these" works in chat), or only in docs? That is for Luke and Bart.
