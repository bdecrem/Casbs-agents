# CASBS Agents: rules for the next agent

Read README.md first for what this is, how to run it and the layout.

## The repo is public

No secrets, keys, passwords, real people's data or database files in it. Settings come from the environment; the data folder is gitignored. Test data in checks is made up.

## Stack

- Node only, Node 24 (`node:http`, `node:sqlite`, `node:crypto`). No npm dependencies at runtime, no framework, no build step, no bundler. A check may use a dev tool (Playwright is loaded from `../hilma`, not installed here).
- Pages are HTML rendered on the server by the functions in `lib/views.mjs` and `lib/views/*.mjs` (templates only; the work is done in `lib/`), always through the `html` tag in `lib/html.mjs`, which escapes every value. Never build markup by string concatenation with user input; `raw()` is only for strings this code writes itself.
- One stylesheet (`public/site.css`) and one small script (`public/site.js`). Every form works without JavaScript.
- Schema changes are a new entry at the end of `MIGRATIONS` in `lib/db.mjs`. Never edit a migration that has run.
- Config from the environment only; fail loudly on a missing required setting. No silent fallbacks.
- Researcher's per-project data lives in one SQLite file per project (`lib/research/store.mjs`, its own migration list). The accounts file holds only the project row, members, settings and the usage ledger. Never put one project's data in another's file.
- Every Claude call goes through `lib/research/claude.mjs` and is recorded with `recordUsage()`; check `overLimit()` before calling. Checks never call the real API: they use `check/fake-claude.mjs` through `CASBS_AGENTS_CLAUDE_URL`.
- The Claude token file belongs to Ola's gateway on the Studio: read it, never change, move or copy it. Never print a token.

## Security rules

- Passwords: scrypt with a per-user salt, at least 10 characters, compared in constant time.
- Sessions: a random 32-byte token in an HttpOnly, SameSite=Lax cookie (Secure and `__Host-` over https); only its SHA-256 is stored; 30 days, renewed on use; signing out deletes the row. A new password ends every other session.
- Every state change is a POST, refused unless Origin (or Referer) is one of the addresses in `CASBS_AGENTS_ORIGIN` and the form carries the session's CSRF token (signed out: the token in the form cookie). New forms must include `csrfField(csrf)`.
- Sign-in gives one message for an unknown email and a wrong password; ten wrong tries for one email or from one address in ten minutes lock it for ten minutes. The client address comes from `X-Forwarded-For` only when `CASBS_AGENTS_TRUST_PROXY=1`.
- Emails are stored lower-cased and unique. Every query a page shows is filtered by what the signed-in person may see; a team, invitation or other id that is not theirs answers 404, never 403.
- Tokens in links (invitations, resets) are stored only as hashes, are single-use and expire.
- Headers on every answer: a CSP with no inline script or style, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` (`lib/http.mjs`). Do not loosen the CSP; put scripts and styles in files.
- Affiliation is not checked yet. `admissionFor()` in `lib/auth.mjs` is the one place that will decide a new account's `status`; any status but `active` is already kept out by the server.

## The name and the voice

Luke, Dec 16, 2026: the site is called **The Workshop**, a suite of assistants that do work for you. The name people see is `SITE` in `lib/views.mjs` (also `public/site.webmanifest` and `public/og/og.html`). The repo, the `CASBS_AGENTS_*` settings, cookie names and file names keep CASBS Agents; do not rename them. Inside a chatbot-style tool (the conversation page, its notices, its placeholder, the errors it shows) the assistant speaks for itself in the first person: "I am still answering Olga", "I will propose one once I understand the project", "Write to me". Pages outside the conversation (Outputs, the Lab Notebook, Settings, the help pages) still call it "the assistant". SYSTEM tells the model it is one of the assistants in The Workshop and to speak in the first person.

## Design rules

Bart's standing instruction, from `../hilma/docs/no-ai-slop-design.md` (read it before changing anything a person looks at, and run its section 4 checklist before showing the result). Every visual choice and every word must help the person understand what this is, where they are, or what to do next.

- No small uppercase monospace labels above headings, no numbered section tags, no `//`.
- No status badges or pulsing dots for a normal state; no coloured edge stripes on boxes; no explanatory pills or hover text.
- No purple or indigo, no gradients or glows, no cards inside cards, no grid of identical bordered cards: spacing and type size do the structure.
- No emoji, no marketing verbs or slogans, no copy about how it is built, no hint that repeats its button.
- Not the "tasteful AI" look either (cream paper, editorial serif with a mono font, terracotta or sage).
- The look (Bart, 2026-12-14: concept B of ola.cx/design/casbs-agents, "with the 3 variants: House, Light, Dark. The default should be House"): a left rail (see "The sidebar"), the work in the middle, and on the conversation a right pane where a quote's page or an output opens beside the chat (`?open=doc:<id>:<page>` or `?open=out:<id>`; links carry `data-pane` and the script swaps the pane without a reload; without it they open the reader or the output's page). The three looks are concept B's CSS variables on `[data-theme]`, verbatim, in `public/site.css`; the server sets `data-theme` on `<html>` from `users.theme` or, signed out, the `casbs_agents_look` cookie (`lib/look.mjs`, `POST /look`). Sources, outputs and the reader sit on "paper", light in every look; charts are drawn for paper (`--chart-*`). Instrument Sans, with Source Serif 4 for text on paper. One column on a phone. Do not add the Center's or Stanford's logo or brand marks.
- The landing page is concept B's, with the headline "Ask your sources" (Bart). The book and author in its picture are made up. The icons (`favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icons/`) come from the design; `og.png` is rendered from `public/og/og.html` by `node check/assets.mjs`.
- Words: plain, short, about the person's task. Buttons say what they do. Errors say what is wrong and what to do. Say truthfully what is not built yet.

## Checking a change

1. `node check/flow.mjs` must end with "all steps passed". Add a step for any new behaviour, especially anything about who may see or change what.
   After a change to the paper search, `node --no-warnings check/fideaux.mjs` too.
2. For anything visible: `node check/shots.mjs <dir>`, then look at the screenshots at both widths and fix spacing, alignment and overflow before calling it done. It fails when anything on a phone (390 and 320 wide) is wider than the screen or slides sideways, or a field's text is under 16 px (an iPhone zooms in on it).
3. If the landing page or the icon changed: `node check/assets.mjs`.

## Who asked for a change

Bart and Luke both send requests, often through Discord. When a commit is work that Luke asked for, or that
his agent (Toodles) asked for, end the commit message with one of these lines, above the attribution lines:

```
Requested-by: Luke
Requested-by: Luke's agent
```

Work Bart asked for carries no such line. To list them: `git log --grep='^Requested-by: Luke'`.
The same rule holds for work on this project in any other repo.

## Addresses

A person's page is `/<handle>`, a project `/<handle>/<slug>` with `/chat/<n>`, `/library`, `/library/<n>`, `/outputs`,
`/decisions`, `/settings` under it (docs/RESEARCHER.md, "Addresses"). Those routes are registered last in server.mjs, so any word the
site uses itself must be in `lib/names.mjs` (RESERVED), which also refuses it as a handle. A new first path word, a new
file in public/ or a new page name on ola.cx goes into that list in the same commit. Old handles and slugs live in
`former_names` and redirect, for members only; to anyone else a project they are not in answers the same 404 as one
that does not exist.

## "What is this?"

Luke, Dec 16, 2026: every page a person works on has a "What is this?" link at the right of its title (`titleRow()` / `helpLink()` in `lib/views.mjs`) to a short Markdown page on how to use it: `docs/help/<key>.md`, listed in `HELP` in `lib/help.mjs`, served at `/help/<key>` (signed in; `?from=` is the way back, a path on this site only). In the conversation it sits in the top bar and opens in the pane (`?open=help:<key>`). A new kind of page gets its own help file and the link in the same commit; a change to what a page does updates its help. The site admin pages have none.

## Docs

To add a document to `/owners/docs`, put its Markdown file in `docs/plan/` and add one entry (name, title, date, by, files) to `docs/plan/index.json`; the page lists everything newest first.

## Jobs and collecting

- A job (`lib/jobs.mjs`, table `jobs` in the accounts DB; its items in the project's `job_items`) runs in the server process, one at a time per lane for the whole site: `web` (collecting and paper searches), `inkling`, `claude`. A running job is queued again at restart and carries on from its first item not done. Its page is `/<person>/<project>/jobs/<n>`; when it ends the code writes the report, and the agent tells the conversation it came from in one turn (`tellConversation`, metered to whoever asked for the job).
- Collecting (`lib/research/collect.mjs`, `fetcher.mjs`) is our own code, never a model with a shell: only sources a member approved, robots.txt kept to, at least 3 s per site, stop on a site at 401/403/429/503 or a challenge page, only public http(s) addresses (rechecked on every redirect, the connection pinned to the checked address), 50 MB a file, 500 MB and 100 files a collection. Collected files go through `ingest()` like uploads; web pages come in as kind `web`, cut into pages of about 1,500 words.
- The paper search is Fideaux (`docs/FIDEAUX.md`), a service of the suite, not of Researcher. `lib/fideaux.mjs` is its one door: the three tools (`TOOLS`), the text for a system prompt (`GUIDE`), `has`/`run` for the handlers, the step notes, usage step and error lines, `proposeSearch`/`startSearch` for code, `register()` for the runner. Every project type's agent uses it through the door (spread `TOOLS`, put `GUIDE` in its prompt, send calls to `run`) and never copies its tools; Researcher's agent does the same. A job's report reaches a conversation through the type's agent in `AGENTS` (`lib/jobs.mjs`); a type without one gets it as a note. `check/fideaux.mjs` runs a search in a Reporter project and checks that Researcher offers exactly the door's tools.
- A paper search (`lib/research/papers.mjs`, job kind `papers` on the `web` lane; Bart, Dec 15: a project gets its papers itself, nobody hands it PDFs): for the rows of a sheet of studies in the library, the agent proposes it (`propose_finding_papers`: the sheet, its title column and optionally authors, year, DOI, a row range for a pilot), a member approves it with the proposal's button, and the agent starts it (`start_finding_papers`). Per row: the DOI from the row, else by title in Crossref then OpenAlex, taken only on a confident title match (`sameTitle`, the year within one, the first author when the title is not exact); an open copy from OpenAlex's locations, Unpaywall (only with `CASBS_AGENTS_CONTACT_EMAIL` set), Semantic Scholar, Europe PMC, then the `citation_pdf_url` on the DOI's landing page, asked in that order only until a file passes; the file through the polite fetcher; kept only if the row's title is on its first three pages (`titleInPages`: letters and digits only, so case, punctuation, line breaks and hyphenation fall away; a long title may match without its subtitle); then `ingest()` titled with the study's title. Each row's outcome is in `paper_finds` (got, got_access, in_library, no_doi, no_open_copy, no_access, needs_key, needs_person, refused, wrong_file, failed, with source and reason) and the row-to-document link in `study_papers`, written with the item in one transaction. The lookup services are asked at their own rates (`SERVICES`), not the 3 s page delay. Limits in `lib/config.mjs`: 5,000 rows, 50 MB a file, 5,000 MB kept in all. After the free routes (Bart, Dec 15: "download tool: yes"): an Elsevier DOI (prefix list `ELSEVIER`) goes to Elsevier's Article Retrieval API with the project's key (`lib/keys.mjs`; a one-page file is a preview, not kept: `no_access`), and without a key it is `needs_key` (ScienceDirect shows a CAPTCHA to any automated browser, so it is never opened); any other DOI, when the proposal said so (`spec.browser`, set from `CASBS_AGENTS_BROWSER` at proposal time), goes to `viaBrowser`: one question to doi.org for the site, one article at a time per site with `BROWSER_GAP_S` (at least 30 s; `SLOWER` for Emerald) between articles server-wide, the page opened in a hidden Chrome over the DevTools protocol (`lib/research/browser.mjs`, Node's WebSocket, no dependency), the article's own PDF link taken (`pdfLinksFor`: citation_pdf_url, then links carrying the DOI or the article's address; never a recommended article's), the file caught as it arrives, then the same `keep()` as every route (title check, ingest, link): `got_access`. A check for robots, a "Validate User" page or a 403/429/503 (`looksLikeCheck`) stops the site for the job (`job_sites` origin `browser:<host>`), rows `needs_person`; a PDF link that gives the article's page is `no_access`; a sign-in page is never filled in. Never add anything that changes how the browser looks to a site (user agent, fingerprint, hiding automation) or that answers a check. Rows an earlier search left can be searched again (`retry_from_job`).
- Wiley (`viaKey`, `PUBLISHERS` in papers.mjs): `GET https://api.wiley.com/onlinelibrary/tdm/v1/articles/<doi>` with `Wiley-TDM-Client-Token`, at most 60 a 10 minutes and one a second server-wide (`waitTurn`); built from secondary documentation (Wiley's page showed a check on Dec 15), never tried with a real token; any answer but a PDF or 429 fails the row with its status. Wiley and Elsevier DOIs (by prefix, or by the host doi.org points to) never go to the browser; without a key they are `needs_key` with the publisher in `source`.
- Keys (`lib/keys.mjs`, table `project_keys` in the accounts DB, never the project file): the agent asks with `ask_for_key` (a proposal of kind `key` in the conversation, with the service's steps and a password field posting to `/<person>/<project>/keys/<id>`); the model gets only a note that a key was added; pages show the last four characters; any member removes it in the settings (`/keys/remove`). Only `SERVICES` in `lib/keys.mjs` are used by the app (Elsevier, Wiley); a key for anything else is kept and not used. The job page shows the outcomes counted and every row (CSV for all); the reader shows which row a paper belongs to.
- Bibliographies (Luke, Dec 16: "whenever we are grabbing a bunch of references, make a bib file of all those references"): `lib/bib.mjs` turns references (from OpenAlex, Crossref or a sheet's row: `fromOpenAlex`, `fromCrossref`, `fromRow`) into one BibTeX file, one entry per work (same DOI, or same title and year) with a stable citation key (`bibEntries`, `toBibtex`, served as `BIB_TYPE` with `bibFilename`). Anything that gathers references (a paper search, the paper spider) offers its list as a `.bib` download beside the CSV. A paper search's job page gives its rows as one (`GET .../jobs/<n>/references.bib`, `bibliography()` in `lib/fideaux.mjs`): a reference for every row. A search keeps each row's full reference in `paper_finds.ref` (Luke, Dec 16: "We should keep full references in the table of papers along with title and DOI"): the JSON of a `lib/bib.mjs` reference, noted as Crossref and OpenAlex answer the row's lookups (`noteRef` in `papers.mjs`; the first answer stays, a later one fills blanks; a row whose DOI an earlier row looked up takes that one). It is stored as fields, never as BibTeX text, and citation keys are made when the file is made. The file and the CSV's last six columns come from it; what it lacks, and every row of a search from before Dec 17, comes from the sheet's title, authors and year.
- After a restart a collection or paper search reads what it has brought in so far and the sites that refused it (`job_sites`) from the project file, so it keeps its limits and leaves those sites alone.
- The agent's web tools are `web_search_20250305` and `web_fetch_20250910`. The 20260318 variants need code execution, which the plan token refuses (`too_many_requests`), so do not move to them without trying one live first.
- Reading jobs (`lib/research/read.mjs`): one model call per document with the agent's own brief, answers taken in any shape the model sends (tool call, JSON in text, wrapped), every quote checked by code (`checkQuote`), quotes not found sent back once, then kept and marked. Results in the project's `readings` and `reading_findings`; table and CSV on the job page. Inkling's calls go into the usage ledger as `inkling-2-mini` and count against no allowance (the totals in `projects.mjs` add up `claude%` models only).

## Outputs

- What the agent makes (`lib/research/outputs.mjs`, table `outputs` in the project file; pages in `lib/views/outputs.mjs`): tables and charts are a read-only query the server runs (`readOnlyQuery`, up to 5,000 rows kept as the output's result); every number shown comes from those rows, never from the model. Documents and pages are the agent's Markdown through `markdown()`, with `{{table n}}` / `{{chart n}}` on a line of their own placing an output; raw HTML in it is shown as text.
- Charts are drawn by `lib/research/chart.mjs` as SVG, no library and no script. Colours are `--chart-1` ... `--chart-6` in `public/site.css` (validated with the dataviz palette validator); keep that order and re-validate if one changes. Hover text is an SVG `<title>` per mark; the numbers are always in a table beside the chart.
- Usage of a conversation round is recorded under the step of the tools it called: `analysis` for tables, `artifacts` for charts, documents and pages, `sources` for web search and proposals, else `conversation`.
- Reading, analysis (tables) and charts and pages (charts, documents, pages) can be Inkling (`CHOOSABLE` in `lib/projects.mjs`). The conversation and finding sources stay on Claude: `setSteps` stores Claude for them whatever the form says, and the settings page greys them out with the reason (Bart, 2026-12-14: "grey out the two 'questionable' ones so i can revisit later"). When analysis or charts and pages is Inkling, `toolsFor` in `agent.mjs` gives the agent make tools that take a title and a brief, and the output is made by a `make` job on the inkling lane (`lib/research/make.mjs`): Inkling writes the query, the chart's columns or the Markdown; the server runs and checks them with `cleanSpec`/`evaluate` (three tries, with the reason sent back), the output is saved, and its use is metered under the step as `inkling-2-mini`.

## The decision log

- Luke, Dec 16, 2026: people see it as the **Lab Notebook** (the rail, the page, the agent's words). The table `decisions`, the tool `log_decision` and the address `/decisions` keep their names.
- Luke, Dec 15, 2026: design decisions "need to be recorded as a way for future researchers to audit the process and schema", and "if a plan is changed, the core plan should not track that history, but the Decision Log should". Table `decisions` in the project file (project migration 5), page `/<person>/<project>/decisions` (`decisions()` in `lib/views/researcher.mjs`), newest first, for anyone who may see the project.
- The agent's tool `log_decision` (decision, why, and `quote` to find an earlier message) writes an entry when a person decides something about the data, the schema or the method; who decided and when come from the person's message it points to (`#m-<id>` in the conversation), never from the model. Plan changes are logged by the code: `replacePlan()` keeps the plan being replaced, `signPlan()` the plan signed off.
- Entries are never changed or deleted: there is no route for it, and triggers on the table refuse UPDATE and DELETE. A change of mind is a new entry. Do not give the table foreign keys that cascade into it.

## The conversation page

Bart, Dec 15, 2026, after his first real project: "the split screen layout is bad. We should dump it OR have a widget to expand / collapse it", the sources were "presented in an overwhelming manner. It should be a single table with approve boxes in each row, and an affordance above or below to select-all and then bulk approve", "the steps in the plan and Sign Off on the plan ui are confusing", and the text box "should be pinned to the bottom of the viewport like Claude.ai". So:

- The page fills the window (`layout({ fill: true })`): the project's name and the Overview button on top, the messages scroll in `#thread`, the box to write in is pinned below. Nothing floats over the messages, so the box needs no mask around it. Before the first message the box sits in the middle.
- On a phone nothing moves sideways (Bart, 2026-12-15: "it should be locked to the viewport"), not even inside a box: a chart is drawn a second time at 360 wide (`drawChart(..., { narrow: true })`, the stylesheet shows the one that fits), a table too wide for a phone (`tooWide` in `lib/research/markdown.mjs`) becomes a block per row (`table.stack`). Never add `overflow-x: auto` or a `min-width` as the way to fit something there.
- The overview (question, plan, jobs, conversations) is closed until opened with its button; the choice is in the cookie `casbs_agents_overview`, and `?open=info` opens it without the script. A source or an output opens in the same place. On a phone it covers the page.
- Everything proposed in one turn is ONE table (`sourcesHtml`), grouped by `proposals.area`, one form to `POST .../chat/<cid>/sources` with `s<id>=1` per ticked row. When rows are approved and not collected, the button becomes "Collect N approved", which sends that as the person's message. The agent is told not to list the sources itself; if it does (a Markdown table with a "Sources" column), the table with the boxes takes that table's place (`aroundOwnList`). Never go back to a card with its own buttons per source. Paper searches and key requests are single decisions and stay cards.
- A plan waiting for approval is shown whole at the end of the conversation with "Approve and start" (the app then sends "I approve the plan. Go ahead." for the person) or "Approve plan" when sources are already waiting. One word everywhere: approve, not sign off.
- Claude's answer comes in several text blocks when it quotes the web, split in the middle of sentences: join them with `answerText()`, never with blank lines.
- Steps taken by the assistant fold into "N steps" when there are more than three; links to outputs always show.
- What the assistant makes is shown in the conversation where it was made (Bart, Dec 15: "add (previews of) charts and other artifacts inline in the conversation, like we do in Ola and like claude"): `preview()` in `lib/views/outputs.mjs` draws the whole chart, the first five rows of a table, or the opening of a document; a click opens it in the pane. An output made by a job shows under the job's note. There is one version of an output, so one changed later shows at its last change only; before that its line is a link.
- The conversation stays at its end ("the chat window keeps scrolling back to the top", Bart, Dec 15): on opening, while an answer is written, after a reload. Scrolling up lets go, scrolling down takes hold again (`held` in site.js), and a page that reloads while the person reads further up comes back where they were. Addresses end in `#end`, an empty element after the last message: never give the list of messages an id that an address names, because the browser then jumps to its top. `shots.mjs` stops when a send does not end at the bottom.
- Enter sends, Shift+Enter is a new line; what is typed during an answer outlives the reload (sessionStorage). While a job runs the page looks every five seconds and shows its report when it comes.

## The sidebar

Bart, Dec 15, on a rail with small grey headings "Projects" and "You", a project's parts beside another project's name, and the three looks at the bottom: "i hate the eyebrow UI thing, NEVER EVER", "Library Output etc go UNDER the project", "a whole different project is shown as a PEER to Settings", "themes at the bottom are somehow displayed like they are super important". So (`rail()` in `lib/views.mjs`):

- One thing at a time. Inside a project everything on the rail belongs to that project: its name on top opens the list to switch, Conversation, Library, Outputs, Lab Notebook and Settings below. Another project's name never stands in that list. Outside a project: the projects by name, and New project.
- Bart, Dec 16: the names are not indented; "Projects should just be small print with a little underline, not treated like a button or part of the hierarchy". So "Projects" is a small underlined link to the page with all of them (`.rail a.all`), never a row with a fill, and the icons, the names and the plus of New project stand in one column under it.
- What belongs to the person is behind their name at the bottom: Account, Teams, Site admin (the site's owners only), the look, Sign out. Nothing there is in the main list.
- No small grey label above a group, here or on any page ("Projects" above is a link he asked for, not a precedent); a group that needs a name gets a real heading, and one that does not gets space. No coloured bar on the edge of the current item: a fill and darker ink. `flow.mjs` refuses both in the rail.
- Pages do not repeat where you are: no breadcrumb with the person and the project (the rail says it), only the way up from a document or an output. The bar above the messages has the conversation's title, not the project's name.

## The three types of project

Bart, Dec 16: "we will have 3 TYPES of projects: Researcher, Fact Checker (a fact check agent we will build next) and Reporter (a newsletter agent we will build) and when you do New Project you pick one of those 3 types", each with "a simple icon/logo in the sidebar that's not HEAVY", left of the name.

- `TYPES` in `lib/projects.mjs`, column `projects.type`, chosen at `/new` and not changed later. The icons are `TYPE_ICONS` in `lib/views.mjs`: one thin line (1.1 on a 16 grid), no fill, the colour of the text, quieter than the name. A new type gets one in the same hand. Use `typeIcon()` wherever a project is listed.
- `ready: false` means the agent is not built: such a project can be started and has its page (which says so), members and settings; every other address under it answers 404 (`projectOf` in server.mjs). When an agent is built, set `ready: true`, give the type its own page in place of `projectPage` and its own parts in `rail()`, and the projects people already started carry on there.

## The Reviewer

Luke, Dec 16, 2026: a project type that reviews one paper; checking its citations is its first part, other ways of reviewing a paper come later, and Researcher may use the same component. The work is `lib/reviewer/citations.mjs`, the page `lib/views/reviewer.mjs`, the tables `review_*` in the project file (project migration 11). No agent: the page has the steps, each a job: `review_refs` (the reference list read from the PDF by Claude, DOIs from the PDF, the paper's OpenAlex list, then a title search; the list becomes a sheet in the library and a `.bib`), the fetch (Fideaux's own proposal for that sheet, approved by the button), `review_cites` (pages before the reference list, three at a time with one page shared, so a sentence is kept once), `review_checks` (one call per cited paper). The model's words are never trusted for what code can check: a reference's label is as printed; a sentence is kept only as found in the paper, and its marker must point to its reference (`linkOk`: the number inside the marker, or the first author's family name and the year), or the link is `unmatched` and not judged; a verdict other than `could_not_check` needs a quote `checkQuote` finds in the cited paper. Each is sent back once, then kept and marked. Every step is Claude, usage step `reading`, with an estimate shown on its button.

## How the assistant talks

Bart, Dec 15, on an answer that ended in "Three decisions for you: 1. Leave documents 13-22 out ... 2. Leave the duplicates (25 and 29) out as well? 3. ...": "this communication is ANNOYING and PEDANTIC and UNCLEAR". It made the person do the assistant's job and pointed at numbers nobody had seen. The section "Deciding and asking" in SYSTEM (`lib/research/agent.mjs`) is the answer: housekeeping is decided and done, at most one question and only one that changes the findings, sources by name and never by number, two to five sentences. Hold any change to the instructions or to a tool's note to it.

Changing SYSTEM, a tool's text or a project's model in the middle of a conversation: Claude's saved thinking is bound to all three, and Fable 5.2 answers 400 when one changed. Each answer is stored with the setup it was written under (`messages.setup`), and `history()` leaves out the thinking from before the last change. So these can be changed at any time; never send older thinking along.

## The question and the plan beside the conversation

- Luke, Dec 15, 2026: the two fold (`<details open>`, no state kept), each has "Talk about this", and the plan marks each line the assistant named as a step: done, now, or still to come (round marks since Bart, the same day, found the check boxes confusing: they looked like something to tick).
- Nothing is guessed from the Markdown (Luke, after the first real plan: a box on every field of a coding sheet was "over-exuberant"). The agent's tool `set_plan_progress` takes `steps: [{ starts, state }]`: each step named by the opening words of its line, copied from the plan, with `done`, `here` or `todo`; it gives the whole list each time. A step is something to be done that will be finished; descriptive lines (fields, definitions, rules) are not steps.
- `resolveSteps()` in `lib/research/markdown.mjs` finds the one block of the plan (heading, paragraph, list item at any depth) that starts with those words, read as a person reads it: Markdown marks dropped, case and spacing ignored, with or without the line's number. Words that match no block or several are refused with the reason, so the agent corrects itself. At most two lines may be `here`: a line and one line inside it (after it, before the next line of its rank or lower; ranks: headings 1-4, paragraph 5, list item 6, nested item 7).
- Stored as JSON (`[{ block, starts, state }]`, block = the index in `planBlocks()`) in the project file's `meta` table under `plan_progress` (no migration); `replacePlan()` deletes it. A value not in that shape, and the keys `plan_step` / `plan_done` of the first version, count as no progress. Only named lines get a box; everything else renders as before. No progress, no boxes. People do not tick them; step changes are not decisions and do not go in the log; the plan text and its sign-off are never touched.
- "Talk about this" is a link to the conversation with `?say=question` or `?say=plan` (only those two; `SAY` in `lib/views/researcher.mjs`), which renders the message box filled in. The page's script (`data-say`) fills the box in place instead; text already in the box stays, the words go after it on a new line, and nothing is sent.

: uploads in parts, answers by polling

The tunn3l relay in front of the server (and casbs.ola.cx's Vercel forwarding) refuses request bodies over about 1 MB and holds a streamed response back until it ends. Both are shared with other projects and are not changed from here; the app works around them:
- Uploads: the page's script sends each file in parts of about 700 KB (`lib/research/parts.mjs`: `POST /<person>/<project>/uploads` {name, size} -> {id}; `POST .../uploads/<id>/part?offset=<received>` raw bytes with the form token in `X-CSRF-Token`; `POST .../uploads/done` or `.../chat/<cid>/uploads/done` {ids}). An upload belongs to one person; a part out of order answers 409 with what was received, so the script resumes. Unfinished parts are removed after a day. The plain form (no JavaScript) is capped at `FORM_UPLOAD_KB`, and the pages say both limits.
- Answers: the send POST starts the answer in the background (`startTurn`) and returns at once; the answer so far is kept in `answers` (`lib/research/busy.mjs`) and the page asks `GET .../chat/<cid>/live` about once a second, then reloads when it ends. A reload, a second member, and a job's report use the same path. Do not go back to a streamed response.
