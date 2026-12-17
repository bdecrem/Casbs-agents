# Build plan

Rewritten 2026-12-14 to follow Bart's decisions of Dec 14 in `docs/RESEARCHER.md` (that section wins over
anything else). Researcher is one Claude agent in a chat that understands the project, proposes sources, collects
them into one SQLite file per project, and then does what the people in the project ask: answers, analyses,
charts and pages. Reading each source under it is code calling a model once per source, Inkling 2 Mini or Claude
as the project chooses. Five slices, each ending with something a person can try on the live site.

## A. Foundations (built Dec 14)

- Owners: accounts whose email is in `CASBS_AGENTS_OWNERS` (Bart and Luke). Owner pages answer 404 to everyone else.
- A monthly Claude allowance per person (`users.claude_limit`, 100 million tokens by default), a ledger of every
  Claude call (`usage`: who, project, step, model, tokens), the allowance and this month's use on the account page,
  and an owner page listing people with their use and a form to change an allowance.
- Projects: a name, an owner, members added from the owner's teams. One SQLite file per project
  (`<data>/projects/<id>/project.db`) holds its library, conversations and later its collected data and artifacts;
  the accounts file holds only the project row, its members, its settings and the usage ledger. The project's
  owner downloads the file (a consistent copy). Someone outside the project gets 404 for every address in it.
- Project settings: Inkling 2 Mini or Claude for each of five steps (the conversation, finding sources, reading
  each source, analysis, charts and pages; Inkling by default only for reading), changed by the project's owner.
  As built, only reading each source can be switched; the other four run on Claude and the page says so.
  The Claude model and effort per project (Opus 5.5 at medium by default) are changed only by site owners, and
  shown read-only to members with who changed them and when.
- An approvals screen for owners: a job estimated above 50 million tokens waits there. The `jobs` table exists;
  nothing creates jobs until slice D.

## B. Chat, setup and the library (built Dec 14)

- The project page is a conversation with the agent: plain Node against the Messages API, streamed to the
  browser, every call metered and refused in plain words once a person's allowance is used up. Conversations are
  stored in the project file and shared by its members.
- The first conversation is the setup: the agent asks until it understands, writes the question paragraph and a
  plan, proposes sources (shown with Approve and Decline), and a member signs off on the plan. Not a fixed form.
- Uploads: PDFs, CSV and XLSX. Text page by page (pdftotext), full-text search, a reader that opens a document at
  a page with a quote marked, the original file kept. After an upload the agent says what came in: how many,
  duplicates skipped, rows that look wrong, files with no readable text (there is no OCR on the Studio yet).
- The agent's tools: save the question and plan, propose sources, list, search and read the library, the upload
  report, and a read-only SQL query in a separate process with a time limit. Quotes it cites are checked by code
  against the cited page and marked when they are not there.

## C. Collecting from the web, with sign-off

The agent finds sources (the "finding sources" step) and, once a member approves a proposal, collects it: pages
and PDFs fetched into the project file, or a catalogue table filled from a search. Each collection reports what
came in the same way an upload does. Collectors are confined: no access outside the project's file and the
fetched addresses.

## D. Reading each source, as jobs

Code calls the chosen model once per source (Inkling 2 Mini on the Studio, or Claude) with the agent's
instructions, stores the findings in the project file, and checks every quote against its page in code. A run is
a job with progress the people in the project can leave and come back to, an email when it is done, and an
estimate before it starts; above 50 million tokens it waits on the owners' approvals screen.

## E. Artifacts

Tables (CSV, Excel), charts and web pages made by the agent from the project's data, stored in the project file,
shown in the conversation and downloadable. The "charts and pages" step chooses the model.

Built (Dec 14): tables, charts (bar, stacked bar, line, scatter, histogram, drawn as SVG by the server from a
query's rows), documents and pages (the agent's Markdown with tables and charts placed in it), at
`/<person>/<project>/outputs`, with CSV, SVG and Markdown downloads, the query under "How this was made", and a
"Run it again" button. A reading job's results also become a table. Not built: Excel downloads. Reading each
source, analysis and charts and pages can each be set to Inkling (an output is then made by an Inkling job from the
agent's brief, the server still running every query). The conversation and finding sources are greyed out on Claude,
for Bart to revisit.

## Not in these slices

ShadowFran and the MetaAssessor (Luke's, in `lab/`), Fact Checker and Paper Spider (`docs/SUITE.md`).
Builder (first called Coder), a proposed fifth type with its own slices, is in `docs/CODER.md`. Private
material (Fran's and Kevin's real questions, the Almanac's answers, corpus text) stays out of this repo and out
of Discord.
