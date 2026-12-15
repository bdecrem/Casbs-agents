# Researcher

Scope for the first app in casbs-agents. Written 2026-12-11 for Bart, Luke and the Claude Code agents building
from it. Anything Bart said is quoted or attributed to him. Everything else marked "Proposed:" is a suggestion
for Bart and Luke to accept or change.

## Decided by Bart, Dec 11

"(1) for now, NOTHING BREAKS: all the other projects just keep working (2) BUT we should use the climate
mitigation project as our test case, so we make Shadow Frances AND here's the best part: (2b) we set her up with
an Inkling 2 Mini agent loop: i'm curious to see how close the quality of that work will get to what we built
with claude agents"

So:

- The four existing projects stay where they are and keep working as they do today. Nothing is moved off them.
- The first project inside Researcher is a copy of the Climate Mitigation project, called Shadow Frances: the same
  studies and PDFs, set up again through Researcher. The real Almanac and its users are not touched.
- Shadow Frances runs on the Inkling 2 Mini engine, with its own agent loop, from the first version. The point is
  to see how close its work comes to what the Claude agents did on the same corpus, so the same questions and the
  same coding runs are put to both and the answers compared.

Where a passage below still proposes something else, this section wins.

## What Researcher is

Researcher gives a fellow a research assistant that works over their own sources. You bring a question and a set
of documents (papers, archive files, laws, government records), and Researcher turns them into a searchable
library. An assistant then answers questions from that library, always with exact quotes and page numbers. It can
also go through hundreds of sources one by one, filling in the same set of questions for each, and hand back
tables, charts and written notes.

Bart, in the project's Discord: "basically we're going to productize the emerging patterns in Climate Mitigation,
Hannelore, MRD, and today's new NIH project. users will be able to self serve. there'll be agent loops that let
users configure their own researcher."

## The pattern the four share

Four projects were built by hand this autumn, each for one researcher. Their code is in the hilma repo
(`apps/almanac` with `apps/gami`, `apps/sorge`, `apps/mrd`, `apps/fda-study`). They share one shape.

| | Climate Mitigation (Almanac) | Hannelore | MRD | FDA study |
|---|---|---|---|---|
| For | Fran, a climate economist | Jim, a historian writing a book | the Migrant Rights Database team | Robert, on FDA drug approvals |
| Sources | 1,682 coded studies from a spreadsheet, about 1,600 PDFs | declassified US documents, oral histories, foreign records: 1,425 documents, 43,557 pages | 46 countries' scores and answers from a public API, about 2,500 laws they cite | 419 drugs from a spreadsheet, FDA records, trial registry, FDA review documents |
| How they got in | scripts fetched PDFs by DOI, some by hand | a manifest per source, written by scripts; since Dec 11 an agent collects | API pull, then a crawl with search and a headless browser | Python loaders against public FDA and trial registry data |
| Stored in | one SQLite file, text by page, keyword index | one SQLite file, text by page, keyword index | Postgres (Supabase) and a file bucket | one SQLite file, text by page, keyword index |
| Agent | chat, plus coding runs | chat, plus collections | batch coding of countries, with checks | none yet: browse and search only |
| Outputs | answers, tables (Excel, CSV), charts, pages, documents, coding runs | answers with quotes, chapters, leads | dossiers: answers, citations, scores | sortable sheets, a page per drug, a document reader |

**Getting sources in.** Every project starts from a list someone already had: a spreadsheet of studies, a list of
drugs, a database's own API, a set of archives. Scripts turn the list into files, and files into text. PDFs are
read from their text layer page by page; pages with almost no words go through OCR (Hannelore uses fewer than 25
words as the trigger). Each project keeps a record of what could not be got and why (GAMI's missing list,
Hannelore's "not online" materials and per-source notes, MRD's per-law status). The fetching was the slow part:
paywalls that need Stanford's network, sites that block scripts, scanned pages, wrong files that had to be
caught by a title check, a spreadsheet whose columns had slipped by one row.

**Storing and searching.** Text is kept page by page, so every quote can point to a page. Search is keyword
search over that text (SQLite FTS5, stemmed, accents ignored). No project uses meaning-based search; the GAMI
notes say embeddings are "not built yet". Catalogue fields differ by project: GAMI has the coders' fields
(region, hazard, response type), Hannelore has date, type and participants, FDA has drugs and trials.

**What the agent may do.** The chat agents (Almanac, Hannelore) run Claude through the Claude Agent SDK with no
shell and no file access. They get a small set of tools of their own: `sql`, `search`, `read_paper` or
`read_document`. Every query runs read-only in a separate process with a 30-second limit. Anything that writes
(saving a chart, starting a chapter, starting a collection) goes through the app's own code, never through SQL
the model writes. Hannelore's agent may also search and read the web; the Almanac's may not. Hannelore's
collector is a second Claude Code session confined to one folder by the operating system's sandbox, with no
access to the home folder or the app's secrets, and it never writes to the library: it writes a manifest that
the server checks and loads.

**What it is not allowed to do.** Each prompt has hard rules. Never invent a document, quote, date or page. Say
plainly when the library has nothing. Mark anything from the model's own knowledge as not from the library, and
anything from the web with its link. Hannelore's agent never proposes or ranks the book's chapters ("The moments
are Jim's alone to choose"). Machine-written summaries are never quoted.

**Keeping answers honest.** Answers cite as links to a page (`doc:ID#page`), and the app opens the document at
that page. In the Almanac's coding runs every value carries an exact quote and page, and a script checks each
quote against the page text: found on that page, found elsewhere, or not found. The MRD dossiers go further:
one model opens every cited source and checks the quoted words are there, a second model reads the primary
sources and tries to prove the answer wrong, a stronger model redoes shaky answers, and a person settles the rest.

**Spending.** Large jobs wait for a person. The Almanac asks the user before a coding run over 25 papers.
Hannelore starts collections of up to 50 documents at once; more than that, or more than 250 in a week, waits
for a yes from Bart by text message.

**Accounts.** Each app has a short list of names with passcodes in its settings, two to four people. Everyone in
a project sees every conversation, and each conversation records who started it. The FDA study lets a person
pick their own code at first sign-in and locks sign-in after twenty wrong tries. The MRD library is public.

**Where it runs.** The Almanac, Hannelore and the FDA study each run as a small Node server on a Mac mini,
reached through a tunnel. MRD's library runs on Vercel and Supabase. Inkling 2 Mini runs on the Mac Studio.

**Where they differ, and the product has to choose:**

- One generic library shape (documents and pages) or project-specific tables (drugs and trials; countries,
  questions and scores). Three of four needed specific tables.
- SQLite per project or one shared Postgres.
- Who brings sources in: scripts written per project, an agent that collects, or the fellow uploading files.
- Whether the agent may use the web.
- Whether a project has a fixed set of questions to answer for every source (MRD's 64 indicators, Almanac's
  coding sheets) or is open conversation (Hannelore).
- How much checking an answer gets before it is trusted: a quote check, or a full second reader.

## A Researcher project

Proposed: a fellow meets a project as these parts.

- **A question.** A paragraph in the fellow's words: what they are trying to find out and who will read the
  answers. It goes into the assistant's instructions, as Fran's project does in the Almanac's prompt.
- **Sources.** A list of where the material comes from (uploaded files, a spreadsheet of references, a website or
  archive), and for each: how many documents, what is in, what is missing and why.
- **The library.** The documents with their catalogue fields and their text by page, searchable, with a reader
  that opens a document at a page and highlights a quote.
- **The assistant.** A chat with its instructions (the question, the citation rules, anything it must not do,
  written in plain words the fellow can edit) and its tools (search, read, query, save).
- **Coding runs.** A set of questions applied to many sources, every answer with a quote and page, each quote
  checked. Results as a table.
- **Outputs.** Everything the assistant makes (tables, charts, documents, pages, coding results) in one place,
  downloadable.
- **Members.** People from the fellow's team. Bart: "the account holder can create teams and team members can be
  non-casbs folks".
- **Engine.** Claude or Inkling 2 Mini. Bart: "maybe that's set at the project level as a setting, with Claude as
  the default for now."

## Setting one up yourself

Proposed: these steps take the place of what was done by hand in the four projects. A setup assistant leads the
fellow through them in conversation, and each step ends with something the fellow can see and correct.

1. **The question.** The fellow describes their research in a few sentences. The setup assistant writes the
   project's question paragraph and asks who else will use it. (By hand: each project's prompt file.)
2. **The starting list.** The fellow uploads what they have: PDFs, a spreadsheet of references or items, a list
   of links. The setup assistant reads it and reports back in plain words: how many items, which have a file or
   a DOI or a link, duplicates, rows that look wrong. (By hand: FDA found a drug on two rows and a block of
   columns shifted by a row; GAMI found studies with no DOI.)
3. **More sources.** When asked, the setup assistant searches for sources that bear on the question and lists
   them with an estimated count and whether they are online, as Hannelore's leads do. It never chooses the
   research question or its scope for the fellow.
4. **Collecting.** For each source the fellow approves, a confined collector downloads the files under the rules
   in Hannelore's collector brief: respect robots.txt, one request every few seconds, stop at a refusal, never
   work around a block. Over a set size it waits for approval. What could not be got is listed with the reason.
5. **Reading.** Text by page, OCR where needed, language noted. The setup assistant shows a sample of pages
   and flags documents with no readable text or the wrong title. (By hand: GAMI's title check, OCR of broken
   fonts, German and Russian OCR for Hannelore.)
6. **Catalogue fields.** The setup assistant proposes the fields worth filtering on (date, type, author,
   country) from what the documents hold, and the fellow agrees or edits.
7. **The assistant's rules.** A starting set (exact quotes, page links, say when the library has nothing, mark
   outside knowledge) plus the fellow's own lines, shown as plain text.
8. **A first try.** The setup assistant asks three of the fellow's own questions against the library and shows
   the answers with their quotes. If the fellow wants coding runs, it drafts the coding sheet with them and
   pilots it on 10 to 20 sources first, as the Almanac's prompt requires.
9. **Members and engine.** Invite people, pick the engine.

## The two engines

What the four projects show, from their code and notes:

- **Tool use.** Every Claude path runs through the Claude Agent SDK: the app's own tools as an in-process MCP
  server, Claude Code's own web search and fetch (Hannelore), structured output against a JSON schema (coding
  runs), and a sandboxed Claude Code session with a shell (Hannelore's collector). Inkling 2 Mini is reached
  over an OpenAI-style chat endpoint on the Studio; the MRD test (`apps/mrd/dossiers/ink/ink.py`) wrote its own
  agent loop, its own web search and its own page reader for it. So the Inkling engine needs its own loop and
  tools in the product; none of the Agent SDK features come with it.
- **Long documents.** The read tools cut a document at 250,000 characters and ask for a page range. The MRD test
  notes Inkling 2 Mini's context as 131k tokens; its loop shortens the oldest page reads when the context fills.
- **Quality, where measured.** Coding Chile's 64 MRD indicators from scratch, Inkling 2 Mini alone matched the
  human coders on 48, Opus 5.5 alone on 50. Checking whether quoted words are really in a source, it agreed with
  Sonnet 5.5 on 58 of 64. As a second reader trying to overturn answers it was "not usable": it passed 11 of the
  13 answers Opus failed. Its best use in MRD was gathering passages for Opus to decide from.
- **Cost.** The Claude projects run on Bart's own Claude plan, never an API key. Hannelore's collecting came to
  about 40 cents a document at API prices; a full-text coding run over the whole GAMI corpus is about 20 million
  input tokens. Inkling 2 Mini runs on our own hardware.
- **Private material.** With Claude, the text goes to Anthropic. With Inkling 2 Mini it stays on the Studio. This
  matters for unpublished material, such as the FDA study's spreadsheet and a book in progress, which the hilma
  notes already keep out of the public repo.

Proposed: Claude is the default, as Bart said. The engine setting applies to the chat assistant and coding runs.
The collector stays on Claude in every project, because it depends on Claude Code's sandbox and shell.

## Phases

**First version, one to two weeks.** Proposed:

- Sign up, sign in, a profile, a team with invited members (open sign-up, per Bart; a CASBS check later).
- Create a project: the question, the engine setting (Claude or Inkling 2 Mini; Shadow Frances uses Inkling).
- Upload PDFs and a spreadsheet. Text by page with OCR, keyword search, a reader that opens at a page.
- A chat assistant with `sql`, `search` and `read_document`, read-only queries in a separate process, the
  citation rules from Hannelore's prompt, and page links that open the reader.
- A quote check on chat answers: each quoted passage is looked up on its cited page and marked if it is not
  there. Neither chat app does this today; the Almanac does it for coding runs only.
- Saved tables (CSV and Excel) and documents.
- Everything on the Mac Studio, as Bart said: "the whole thing will live on the Mac Studio".

The first project is Shadow Frances (see "Decided by Bart" above): a copy of the Climate Mitigation corpus on the
Inkling 2 Mini engine. The Almanac's code is the most complete starting point for the assistant itself
(artifacts, coding runs, quote checks), and its past conversations and coding runs are what Shadow Frances's
answers get compared with.

**After that.** Proposed, in order:

1. Coding runs with quote checks and approval above a size, from the Almanac.
2. Charts and web pages as outputs.
3. The setup assistant's source search and confined collectors with approval before cost, from Hannelore.
4. The Claude engine inside Researcher, for projects that choose it.
5. Whether an existing project ever moves onto the product is Bart's call, later. Until then they stay put.
6. Fixed instruments with full checks (source check, second reader, redo, a person settles), from MRD.
7. Fact Checker as the second app on the same accounts and teams.

## Not in the first version

Proposed:

- Collecting sources from the web by an agent. Fellows upload what they have.
- The Claude engine inside Researcher (the first project runs on Inkling 2 Mini).
- Meaning-based search.
- Translation and English summaries of non-English documents.
- Second-reader checks and fixed instruments like MRD's.
- A check of CASBS affiliation at sign-up (Bart: later).
- Text messages to approve spending.
- Public pages over a project's library, as MRD has.
- Billing.

## Open questions for Bart and Luke

1. The four existing projects run Claude on Bart's personal Claude plan. Whose Claude account pays for the
   assistants of other fellows in Researcher, and is there a limit per fellow or per project?
2. Should a project's library be one generic shape (documents, pages, catalogue fields), or may the setup
   assistant create project-specific tables, the way the FDA study has drugs and trials and MRD has countries
   and scores?
3. One SQLite file per project, or one shared Postgres database for every project?
4. In the first version, may the chat assistant search and read the web (Hannelore's may, the Almanac's may not),
   or only the fellow's own library?
5. Settled Dec 11: the first project is Shadow Frances, a copy of the Climate Mitigation project on Inkling 2 Mini.
6. When Inkling 2 Mini is the engine, must nothing from the project ever reach Claude, including the collector
   and the setup assistant?
7. Who on a team may see what: does every member see every conversation, as in the four projects today, or does
   each person have private conversations too?
8. Can a team member who is not a CASBS fellow create their own projects, or only join one a fellow made?
9. Above what size should a coding run or a collection wait for approval, and whose approval: the project owner's
   or an administrator's?
10. Files fellows upload may be unpublished or under copyright. How long are they kept after a project is deleted,
    and are they ever used for anything outside that project?
11. The four apps each have their own look. Does Researcher have one look for every project, or may a project
    have its own?
12. How will people reach the Mac Studio from outside: under which domain, and through which tunnel or network?
