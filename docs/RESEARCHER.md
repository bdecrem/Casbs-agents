# Researcher

This doc scopes Researcher, the first app in CASBS Agents, a suite of tools that help researchers do excellent research. We wrote it on 2026-12-11 for Bart, Luke, and the Claude Code agents that build from it. We quote Bart's words or attribute them to him. Anything marked "Proposed:" is a suggestion for Bart and Luke to accept or change.

The plan has three steps, done in order, and this doc has a part for each:

1. **Build Researcher** (Part 1). The product: what fellows use to do their research.
2. **Build ShadowFran with Researcher** (Part 2). Rebuild Fran's project as a brand-new Researcher project, set up through the product the way any fellow would set one up. This is dogfooding: our first real use of the product, and an illustration of how a fellow uses it.
3. **Assess ShadowFran with the MetaAssessor** (Part 3). Tool development: a separate process, outside the product, that compares a Researcher project with a reference project to test whether the tool is strong enough to do real work. A fellow never sees it, and it does not decide what the product does.

**Roadmap.** The order of work, in one place (Luke, 2026-12-13):

1. **Researcher, first version**, including coding runs (see "Phases" in Part 1).
2. **Build ShadowFran** through Researcher's setup flow, on Inkling 2 Mini (Part 2).
3. **MetaAssessor, first round**: ShadowFran against the Almanac, with the questions and measures fixed beforehand (Part 3). If ShadowFran falls short, rebuild it on Claude and compare again.
4. **Later Researcher features**, in the order under "After that" in Part 1, then the other apps in the suite (`docs/SUITE.md`).

Note this document was reorganized 2026-12-13 by Luke into these parts. Nothing of Bart's was cut: his passages were moved, not rewritten. Notes and proposals added by Luke are marked as his.

**Names.** "The Almanac" (the Adaptation Almanac) is Fran Moore's project: the app Bart built for her, over the **GAMI** corpus of 1,682 human-coded studies of climate adaptation (`apps/almanac` and `apps/gami` in hilma). Bart's Dec 11 note calls it "Climate Mitigation", and the tables below use that name too. **ShadowFran** is its rebuild in Researcher. Earlier notes and the `lab/` folder spell it "Shadow Frances".



## Researcher is one app in a suite

**CASBS Agents** is the suite: one account, with profiles and teams, and several agent apps inside (see `README.md`). **Researcher** is our first app, and with building it comes a lot of permissions and infrastructure decisions (eg who pays for tokens, etc.)---these larger concerns that we resolve with Researcher will then be ported to the other tools.

The suite and its list of apps are in `docs/SUITE.md`. The third app proposed, Paper Spider, is in `docs/PAPER-SPIDER.md`.

## Core building principles Decided by Bart, Dec 11

"(1) for now, NOTHING BREAKS: all the other projects just keep working (2) BUT we should use the climate
mitigation project as our test case, so we make ShadowFran AND here's the best part: (2b) we set her up with
an Inkling 2 Mini agent loop: i'm curious to see how close the quality of that work will get to what we built
with claude agents"

So:

1. The four existing projects stay where they are and keep working as they do today. Nothing is moved off them.
2. The first project inside Researcher is a copy of the Climate Mitigation project, called ShadowFran: the same
   studies and PDFs, set up again through Researcher. The real Almanac and its users are not touched.

3. ShadowFran runs on the Inkling 2 Mini engine, with its own agent loop, from the first version. The point is
   to see how close its work comes to what the Claude agents did on the same corpus, so the same questions and the
   same coding runs are put to both and the answers compared.

Where a passage below still proposes something else, this section wins.

Luke's reading of the three points (2026-12-13): the first is about the product, Researcher (Part 1). The second makes ShadowFran the first project built with Researcher (Part 2). The third, comparing ShadowFran's work with the Almanac's, is the MetaAssessor's job (Part 3).

## Decided by Bart, Dec 14 (voice call)

Bart described the scope of Researcher and said "Decided, pass this on to the agent." Where a passage below
says something else, this section wins, as the Dec 11 section does. His words are quoted.

1. **Opus runs the loop.** "we're building a research agent loop. And the core agent loop will be using Opus."
2. **The processing under the loop is the customer's choice.** "All the processing done by that loop can be done
   by either Inkling or Opus. That part is up to the customer. That'll be an explicit setting in the user
   settings."
3. **It starts with a conversation, on Claude.** "the user [is] gonna describe their project until the agent
   understands it". Earlier in the call: "a conversation with a cloud agent. That should not be local inference
   for now."
4. **Sources: proposed by the agent or brought by the user.** "then the agent will propose sources from which to
   collect data or the user can upload and bring their own data. That's totally fine." Earlier in the call: "the
   agent proposes an approach and the customer signs off on it" and "The user will sign off on the sources."
5. **The agent collects into a database.** "Then the agent will collect the data and store them in a database
   that is a different database for each user." Settled the same evening in the terminal: "one file per project
   seems correct. the point is, it must be downloadable and under the control of the user and not comingled with
   other users' data." So: one SQLite file per project, the owner can download it, and no project's data shares
   a file with another's.
6. **Then the customer directs the work.** "The agent will then get instructions from the customer on what to do
   with that information. The user can have conversations in a chatbot format about them, or the agent can
   build artifacts", a web page, "charts or other artifacts about that, just like in the Francis project. That
   is the scope of the project."
7. **Open-ended, not a fixed sheet.** On coding runs as described to him: "you're too literal. It needs to be
   more open ended. It needs to be loose. The agentic loop needs to be more flexible."

8. **One agent, six model settings** (second call, the same evening). One Opus agent talks with the user, plans,
   analyzes and makes the charts and pages. Reading the sources under it is code calling a model once per
   source, not a second agent. One settings page, the same for every project, with a model choice for each of
   six steps: the conversation with the user, finding sources, reading each source, checking the quotes, the
   analysis, making the charts and pages. Defaults: Inkling 2 Mini for reading each source and checking the
   quotes, Opus for the other four. The customer can change any of them. Bart: "that's what we just decided."
   On why the analysis stays on Opus: "It's about the quality of the analysis, the data in the charts, the
   opinions in the charts."
   Later that evening in the terminal Bart agreed to take quote checking off the settings page: whether a quote
   is on its cited page is checked by code, with no model. So five model settings, and Inkling's default is
   reading each source.

9. **Who pays, limits and owners** (terminal, the same evening). "i pay for claude." Each user has a monthly
   limit of Claude tokens, 100 million by default: "in the user database, we should have a field for that, and
   we can change that per user. and it's shown in the Settings." A single job over 50 million tokens waits for
   an owner's approval: "for jobs >50 million tokens, owners (bart and luke) approval is needed this needs to
   be in the UI, and we need to have a concept of owners (bart and luke)." So: an owner role on accounts (Bart
   and Luke), owners can change a user's limit, and a screen where owners see and approve waiting jobs. For
   scale: reading all 1,682 GAMI papers once on Opus is about 20 million tokens.

10. **How it is built** (terminal, the same evening; Bart's five notes). (1) "we already have a landing page and
    UI, so you're building on top of that." (2) "make sure I can change the design, so separate form from
    function": the look lives in its own stylesheet and page templates, apart from the code that does the work.
    (3) "make sure the app is responsive": every screen works on a phone. (4) "we have a concept of users and
    teams and accounts already, so you're building on top of that and adding to that." (5) "we will have a
    CHATBOT UI for the main user flows and that this app will have artifacts."

11. **Owners set the exact model and effort per project** (terminal, the same evening). "we need per-project
    ability to set custom models (eg fable instead of opus) and effort levels. this is an OWNER level control,
    not something regular users can change, and when it changes, that's shown in the project settings." The
    agent's reading of how this sits with point 8: for each step the user picks Inkling or Claude; which Claude
    model that is (Opus by default, Fable for example) and at what effort is set by an owner for that project,
    and the project's settings show the user what is in force, read-only.
    The default: "the default is Opus ... at whatever the equivalent of Medium is, but OWNERS can come in and
    change that." So every project starts on Opus at medium effort.

12. **Addresses** (terminal, the same evening). Bart: "i just liked the elegance of 'it's all one system, casbs
    is just a different door into it'" and, on a separate casbs name space, "then frances has to think 'is this
    an ola project or a casbs-ola project'". Decided: addresses have the shape `/<person>/<project>`; the site
    runs at `casbs.ola.cx` for now and moves to `ola.cx` itself once the other pages there have moved off it
    (hilma's OLA-108). The site's address is a setting, so the move changes no path. The full scheme:

    | Address | What it is |
    |---|---|
    | `/` | landing page; signed in, goes to your own page |
    | `/signin`, `/signup`, `/reset/<token>`, `/join/<token>` | getting in |
    | `/account` | your profile, password, your Claude use this month and your limit |
    | `/<person>` | that person's projects, as far as you may see them |
    | `/<person>/<project>` | the project: opens on its latest conversation |
    | `/<person>/<project>/chat/<n>` | one conversation |
    | `/<person>/<project>/library` | its documents, with search |
    | `/<person>/<project>/library/<n>` | one document in the reader (`?page=7` opens at a page) |
    | `/<person>/<project>/outputs`, `/outputs/<n>` | tables, charts, pages and documents the agent made |
    | `/<person>/<project>/settings` | models, members, transfer to a new owner, download the database, rename, delete |
    | `/owners`, `/owners/projects`, `/owners/approvals` | Bart and Luke: people and limits, model and effort per project, jobs waiting |

    A person's name in addresses is chosen at sign-up (lowercase letters, digits and hyphens); a project's comes
    from its title. Neither may be a word the site uses itself (`signin`, `account`, `teams`, `owners`, file
    names, and, for the later move, every page name in use on ola.cx). After a rename the old address redirects.
    An address you may not see answers 404.

What this changes in the plans below (the agent's reading, not Bart's words):

- The engine setting no longer picks who runs the whole chat. Opus always runs the loop; the setting picks who
  does the reading and extraction under it. An "Inkling project" therefore still sends its question, plan and
  findings to Claude.
- An agent collecting sources from the web moves into the first version. It was under "Not in the first version".
- Charts and pages as outputs move into the first version.
- Coding runs stop being a separate fixed feature. A table with the same questions for every source is one of
  the things the loop can decide to make when the customer asks.
- `lab/shadow-frances/` (code holds the state, Inkling takes one narrow step) fits as the processing layer
  under an Opus loop, not as the loop itself.

## Decided by Bart, Dec 15: the process

Bart, Dec 15: "I clearly stated that the process is: the user has a conversation with the agent. The user may
provide sources or documents but is not required to do so. If not, the agent proposed an approach, including how
to find sources, then finds sources, upon approval fetches content. If needed, requests help with account or api
creation, with a strong preferences for finding freely available materials first. Re: download tool: yes."

Where a passage in this document says something else, this section wins. What it means in the app (built
2026-12-15):

- A fellow need not bring anything. With no sources of their own, the agent's approach (the plan) says where the
  sources will come from and how it will find them, free material first; once the fellow agrees, the agent finds
  them and proposes them; content is fetched only after a member approves.
- When something the project needs comes only through a service with an account or a key, the agent asks for it
  (`ask_for_key`): which service, what it would get the project, the steps. A member pastes the key into the
  conversation; it is kept on the server outside the project's own file, never sent to the model, never logged,
  shown as its last four characters, and any member can remove it in the settings. The app uses two keys, in a
  paper search: Elsevier's (Article Retrieval API) and Wiley's (text-and-data-mining API). Elsevier and Wiley papers
  are never opened in the browser; without the key they end as needing one.
- The Wiley route was built on Dec 15 from secondary documentation, because Wiley's own page
  (onlinelibrary.wiley.com/library-info/resources/text-and-datamining) could not be read that day (it showed a
  check for robots): the address and the `Wiley-TDM-Client-Token` header as two university guides give them, at
  most 60 requests in 10 minutes and one a second (the stricter of their limits), and the steps only as Wiley's own
  pages state them in search results. It has not been tried with a real token. Any answer the guides do not
  describe fails the row with its status.
- "Download tool: yes": a paper search fetches, after free copies and a key the project has, through the
  institution's access: a browser on the server, on the university network, opens the paper's page and its PDF.
  One paper at a time per publisher, at least 30 seconds apart (Emerald 120), nothing that hides that it is a
  program, no sign-in filled in, and on any check for robots it stops on that site for the search and lists the
  rows as needing a person. The proposal says this before a member approves it. It is off unless the server has
  a browser set (README, settings).

# Part 1: The product, what fellows use to do their work

## What Researcher is

Researcher gives a fellow a research assistant that works over sources the fellow brings, sources it finds with them,
or both. You bring a question, and if you have one a _corpus_ (a set of documents such as papers, archive files, laws,
government records); the assistant proposes how to find what is missing, finds it once you agree, fetches what you
approve (free material first), and turns it all into a searchable library. The Researcher then answers questions from that library, always returning exact quotes and page numbers along with any gloss. It can also systematically go through hundreds of sources one by one, evaluating the same set of questions for each, and hand back tables, charts and written notes that compile the findings across the set of documents.

Bart, in the project's Discord: "basically we're going to productize the emerging patterns in Climate Mitigation,
Hannelore, MRD, and today's new NIH project. users will be able to self serve. there'll be agent loops that let
users configure their own researcher."

## What the four hand-built projects teach

Researcher productizes four projects built by hand this autumn: the Almanac (Fran), Hannelore (Jim), the Migrant Rights Database and the FDA study (Robert). What they share, how each one works and what each gives its researcher are in Appendix A, "The four hand-built projects". Where they differ is where the product has to choose:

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
- **Members.** People the owner adds to the project by email, CASBS fellows or not; owner, editor or member. (Bart
  dropped teams on Dec 23, 2026: "we're going to instead liven up the concept of members".)
- **Engine.** Claude or Inkling 2 Mini. Bart: "maybe that's set at the project level as a setting, with Claude as
  the default for now."

## Setting one up yourself

Proposed: these steps take the place of what was done by hand in the four projects. A setup assistant leads the
fellow through them in conversation, and each step ends with something the fellow can see and correct.

1. **The question.** The fellow describes their research in a few sentences. The setup assistant writes the
   project's question paragraph and asks who else will use it. (By hand: each project's prompt file.)
2. **The starting list.** If the fellow has material, they upload it: PDFs, a spreadsheet of references or items, a list
   of links. They do not have to (Dec 15). The setup assistant reads it and reports back in plain words: how many items, which have a file or
   a DOI or a link, duplicates, rows that look wrong. (Checking data quality is important. For the 4 initial projects: FDA found a drug on two rows and a block of
   columns shifted by a row; GAMI found studies with no DOI.)
3. **More sources.** The approach the setup assistant proposes says how it will find sources, free ones first; once
   the fellow agrees it searches for sources that bear on the question and lists them with an estimated count and
   whether they are online, as Hannelore's leads do. Where a source needs an account or a key, it asks the fellow
   for help getting one (Dec 15). It never chooses the
   research question or its scope for the fellow.
4. **Collecting.** For each source the fellow approves, a confined collector downloads the files under the rules
   in Hannelore's collector brief: respect robots.txt, one request every few seconds, stop at a refusal, never
   work around a block. Over a set size it waits for approval. What could not be got is listed with the reason.
   Papers with no free copy can be fetched with a key the project has, then through the institution's access
   (Dec 15, "download tool: yes"), under the rules in the Dec 15 section.
5. **Reading.** Text by page, OCR where needed, language noted. The setup assistant shows a sample of pages
   and flags documents with no readable text or the wrong title. (By hand: GAMI's title check, OCR of broken
   fonts, German and Russian OCR for Hannelore.)
6. **Catalogue fields.** The setup assistant proposes the fields worth filtering on (date, type, author,
   country) from what the documents hold, and the fellow agrees or edits.
7. **The assistant's rules.** A starting set (specifying exact quotes, page links, say when the library has nothing, mark
   outside knowledge) plus the fellow's own lines, shown as plain text.
8. **A first try.** The setup assistant asks three of the fellow's own questions against the library and shows
   the answers with their quotes. If the fellow wants coding runs, it drafts the coding sheet with them and
   pilots it on 10 to 20 sources first. See the Almanac's prompt for details of how to model this.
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
- Create a project: the question, the engine setting (Claude or Inkling 2 Mini; ShadowFran uses Inkling).
- Upload PDFs and a spreadsheet. Text by page with OCR, keyword search, a reader that opens at a page.
- A chat assistant with `sql`, `search` and `read_document`, read-only queries in a separate process, the
  citation rules from Hannelore's prompt, and page links that open the reader.
- A quote check on chat answers: each quoted passage is looked up on its cited page and marked if it is not
  there. Neither chat app does this today; the Almanac does it for coding runs only.
- Saved tables (CSV and Excel) and documents.
- Everything on the Mac Studio, as Bart said: "the whole thing will live on the Mac Studio".

Luke's note: the Inkling 2 Mini engine can start from the loop already built in `lab/shadow-frances/` (see Part 2). Its main finding belongs in the product: Inkling does well one paper at a time and badly in one long free loop over many papers, so code holds the state and the model takes one narrow step at a time.

**After that.** Proposed, in order:

1. Coding runs with quote checks and approval above a size, from the Almanac.
2. Charts and web pages as outputs.
3. The setup assistant's source search and confined collectors with approval before cost, from Hannelore.
4. The Claude engine inside Researcher, for projects that choose it.
5. Whether an existing project ever moves onto the product is Bart's call, later. Until then they stay put.
6. Fixed instruments with full checks (source check, second reader, redo, a person settles), from MRD.
7. Fact Checker as the second app on the same accounts and teams.

Luke's note on order: the Almanac's core is its coding runs, so ShadowFran (Part 2) cannot be finished until Researcher has coding runs, item 1 above. Luke's answer (see "Open questions"): coding runs come into the first version.

## Not in the first version

Proposed:

- ~~Collecting sources from the web by an agent. Fellows upload what they have.~~ Moved into the first version
  (Dec 14), and Dec 15: fellows need not upload anything.
- The Claude engine inside Researcher (the first project runs on Inkling 2 Mini).
- Meaning-based search.
- Translation and English summaries of non-English documents.
- Second-reader checks and fixed instruments like MRD's.
- A check of CASBS affiliation at sign-up (Bart: later).
- Text messages to approve spending.
- Public pages over a project's library, as MRD has.
- Billing.

# Part 2: ShadowFran, the first project built with Researcher

Moved here from "Phases" (Bart):

The first project is ShadowFran (see "Decided by Bart" above): a copy of the Climate Mitigation corpus on the
Inkling 2 Mini engine. The Almanac's code is the most complete starting point for the assistant itself
(artifacts, coding runs, quote checks), and its past conversations and coding runs are what ShadowFran's
answers get compared with.

## Built as a new project (proposed by Luke)

ShadowFran is an ordinary Researcher project, not a special build. Someone sets it up through Researcher's own setup flow ("Setting one up yourself", Part 1), the way a fellow arriving with Fran's question and materials would. That makes it dogfooding, and an illustration of the product for other fellows. Rules:

- **It starts only from what Fran brought**: her question in her own words, and the word "GAMI". Nothing else: Bart, Dec 15: "Fran did not bring a spreadsheet- she just said 'gami'". Bart, Dec 15: "Frances just told us about the gami site and then the agents built the data store incl downloading all those files. I may have obtained one or two logins or api keys by request from the agents. We did not provide any pdfs". So Researcher collects the papers itself, and the Almanac's already-collected PDFs are not handed over. [Corrected 2026-12-15. This rule first said Fran would bring the spreadsheet and the PDFs, and that the collected PDFs may be reused.]
- **How the Almanac's papers were got** (its own record, 1,618 of 1,682 held): about 280 open copies found by DOI, 1,211 through a browser on Stanford's network, 32 through Elsevier's API with a key Bart asked for, 69 found by Fran and her postdoc by hand. Researcher's collector has to be able to do the same kind of work for any fellow's list of studies. Built 2026-12-15 for the open copies: a paper search takes a sheet of studies in the library (title; authors, year, DOI where given), finds each DOI by title where missing, looks for an open copy (OpenAlex, Unpaywall when the server has a contact address, Semantic Scholar, Europe PMC, the publisher's page), fetches it politely, keeps it only if the title is on its first pages, and links it to its row; every row's outcome is listed on the job page. Built the same day after Bart's "download tool: yes": after the open copies, an Elsevier key the project has (the agent asks for one), then the institution's access through a browser on the server, as in "Decided by Bart, Dec 15". A row a publisher shows only the abstract for, one that needs a key, and one stopped at a site's check are each reported as such, and a later search can take exactly the rows an earlier one left (`retry_from_job`).
- **Nothing is carried over from the Almanac's work**: not its answers, coding sheets, prompts or artifacts. Anything that does cross over is written down in a log kept with the project, so the MetaAssessor knows about it.
  The log, Dec 15:
  - The first ShadowFran project (Luke's, Dec 14) holds the GAMI spreadsheet because the agent session handed
    Luke our copy of it. That is a crossover from the Almanac's work.
  - A real try on Dec 15, on a fresh scratch project started from a question and "GAMI" only: Researcher's agent
    found GAMI's public article list on Zenodo (record 4836470), collected its 1,682 rows after approval, and ran a
    19-article pilot paper search: 4 open copies, 13 with no open copy, 2 with no DOI matched.
- **It runs on Inkling 2 Mini only**, as Bart decided. A second build on Claude is held in reserve (see Part 3).
- **No special code for ShadowFran.** When building it shows that Researcher lacks something, that goes on Researcher's list as a feature to add for every fellow, not as a fix for this one project.
- **What building it was like is a result too**: where the setup flow was confusing, slow or wrong. Keep notes as it is built.

**The `lab/shadow-frances/` folder.** It holds a hand-built Inkling 2 Mini loop over a copy of the GAMI corpus (with `ask`, `check`, `code` and `compare` commands), made before this plan. Under this plan it is not ShadowFran itself. Its loop is a prototype of Researcher's Inkling 2 Mini engine (Part 1), and its `compare` command is a first piece of the MetaAssessor (Part 3).

# Part 3: The MetaAssessor, testing whether the tool is strong enough

Some of the work is about us, not the fellows: finding out whether the tool we are building is strong enough to do real research work. These are experiments on the tool. A fellow never sees them, and they should not shape the product's screens or a project's setup. Keep the two apart in planning, in code and in this doc.

## What the MetaAssessor is (proposed by Luke)

A separate process, outside Researcher and kept in `lab/`, that compares a Researcher project with a reference project built some other way. It is general: its first use is ShadowFran against the Almanac, and later it could assess a rebuild of Hannelore, a new version of Researcher against the last one, or one engine against another.

For ShadowFran:

- **The comparison.** ShadowFran on Inkling 2 Mini against the Almanac. The question set should change little between the two; what matters is the content of the answers and the coding.
- **Ground truth.** The Almanac's answers are a reference, not the truth. For coding runs, both are scored against the GAMI human coding of the 1,682 studies. Quote checks (is each quoted passage on its cited page?) are a second measure. Chat answers can be rated blind, for example by Fran, without knowing which project wrote them.
- **Fixed in advance.** The questions, the coding sheet to compare and the measures are written down before ShadowFran's results are looked at, so the assessment cannot drift toward whatever the results show.
- **If ShadowFran falls short.** Rebuild it on Claude with the same setup and run the comparison again, to triangulate. A shortfall then traces either to the engine (Claude does well, Inkling does not) or to the self-serve setup and the product (both fall short of the Almanac).

## Earlier tests

What the four projects measured (moved here from "The two engines"):

- **Quality, where measured.** Coding Chile's 64 MRD indicators from scratch, Inkling 2 Mini alone matched the
  human coders on 48, Opus 5.5 alone on 50. Checking whether quoted words are really in a source, it agreed with
  Sonnet 5.5 on 58 of 64. As a second reader trying to overturn answers it was "not usable": it passed 11 of the
  13 answers Opus failed. Its best use in MRD was gathering passages for Opus to decide from.

| Test | Project it used | What it asked | Result |
|---|---|---|---|
| Inkling 2 Mini vs. Opus vs. human coders | MRD | Can Inkling code Chile's 64 indicators from scratch? | Matched the human coders on 48; Opus on 50 |
| Inkling 2 Mini as a quote checker | MRD | Can it tell whether quoted words are really in a source? | Agreed with Sonnet 5.5 on 58 of 64 |
| Inkling 2 Mini as a second reader | MRD | Can it overturn wrong answers? | Not usable: passed 11 of the 13 answers Opus failed |
| MetaAssessor: ShadowFran vs. the Almanac (planned) | Climate Mitigation | Can a project built with Researcher on Inkling 2 Mini match the hand-built Almanac? | Not run yet |

# Open questions for Bart and Luke

Grouped by part (regrouped 2026-12-13; the old numbers are dropped). Answers from Luke are given under each question; they stand as proposals until Bart agrees.

## The suite (every CASBS Agents app)

- **Who pays.** The four existing projects run Claude on Bart's personal Claude plan. Whose Claude account pays for the assistants of other fellows in Researcher, and is there a limit per fellow or per project?
- **Database.** One SQLite file per project, or one shared Postgres database for every project?
  - Luke: TO DISCUSS
- **Who sees what.** Who on a team may see what: does every member see every conversation, as in the four projects today, or does each person have private conversations too?
  - Luke: PROJECT SHARES CONVERSATION
- **Non-fellows.** Can a team member who is not a CASBS fellow create their own projects, or only join one a fellow made?
  - Luke: CASBS ONLY FOR NOW
- **Uploaded files.** Files fellows upload may be unpublished or under copyright. How long are they kept after a project is deleted, and are they ever used for anything outside that project?
  - Luke: ACADEMIC USE MAKES THIS RESEARCH AND GENERALLY OK, AS LONG AS THEY ARE NOT USED OUTSIDE THE PROJECT. FUTURE WORK WOULD BE FORKING A PROJECT, HOWEVER. PUT IN A PENDING/DREAMS DOCUMENT (now in `docs/DREAMS.md`)
- **Reaching the Studio.** How will people reach the Mac Studio from outside: under which domain, and through which tunnel or network?
  - Luke: to discuss

## Researcher (Part 1)

- **Library shape.** Should a project's library be one generic shape (documents, pages, catalogue fields), or may the setup assistant create project-specific tables, the way the FDA study has drugs and trials and MRD has countries and scores?
  - Luke: The setup assistant should write a DATABASE.md document that describes the format based on a back and forth with user about what is stored (and the initial prompt). This can then be updated later. An initial DEFAULT_DATABASE.md should be built and used by assistant as a starting point.
- **The web.** In the first version, may the chat assistant search and read the web, or only the fellow's own library? (Neither chat agent may today; Hannelore's collector may. Corrected 2026-12-13 per Hannelore's README; this question first said Hannelore's chat agent may.)
  - Luke: MAKE a PROMINENT TOGGLE MODE
- **Privacy under Inkling.** When Inkling 2 Mini is the engine, must nothing from the project ever reach Claude, including the collector and the setup assistant?
  - Luke: SETUP AND COLLECTOR USE CLAUDE. ALL DESIGN WORK SHOULD BE CLAUDE SO IT IS HIGH QUALITY. THE GOAL IS TO USE INKLING FOR DATA WORK AND MANIPULATION (EG CODING DOCUMENTS)
- **Approval before cost.** Above what size should a coding run or a collection wait for approval, and whose approval: the project owner's or an administrator's?
  - Luke: TO DISCUSS
- **Look.** The four apps each have their own look. Does Researcher have one look for every project, or may a project have its own?
  - Luke: INITIAL SINGLE LOOK, with option to customize as a future extension.
- **Coding runs in the first version.** Do coding runs come into Researcher's first version, so that ShadowFran can be finished, or is ShadowFran built in two stages (see Luke's note under "Phases")?
  - Luke: First version.

## ShadowFran (Part 2)

- Settled Dec 11: the first project is ShadowFran, a copy of the Climate Mitigation project on Inkling 2 Mini.
- **Who builds it.** Who builds ShadowFran through the setup flow, standing in for Fran: Luke, Bart, or an agent playing the fellow? And does Fran herself take part, for example by rating answers blind for the MetaAssessor?
  - Luke: probably Luke, and we will ask Fran when we reach that phase

## The MetaAssessor (Part 3)

- **What it compares.** Which questions and which coding sheet does the MetaAssessor compare, and who writes them down before ShadowFran's results are seen?
  - Luke: To decide once we reach that phase.

# Appendix A: The four hand-built projects

## The pattern the four share

Four projects were built by hand this autumn, each for one researcher. Their code is in the hilma repo
(`apps/almanac` with `apps/gami`, `apps/sorge`, `apps/mrd`, `apps/fda-study`). They share an overall similar shape:

| | Climate Mitigation (Almanac) | Hannelore | Migrant Rights Database | FDA study |
|---|---|---|---|---|
| For | Fran, a climate economist | Jim, a historian writing a book | the Migrant Rights Database team | Robert, on FDA drug approvals |
| Sources | 1,682 coded studies from a spreadsheet, about 1,600 PDFs | declassified US documents, oral histories, foreign records: 1,425 documents, 43,557 pages | 46 countries' scores and answers from a public API, about 2,500 laws they cite | 419 drugs from a spreadsheet, FDA records, trial registry, FDA review documents |
| How they got in | scripts fetched PDFs by DOI, some by hand | a manifest per source, written by scripts; since Dec 11 an agent collects | API pull, then a crawl with search and a headless browser | Python loaders against public FDA and trial registry data |
| Stored in | one SQLite file, text by page, keyword index | one SQLite file, text by page, keyword index | Postgres (Supabase) and a file bucket | one SQLite file, text by page, keyword index |
| Agent | chat, plus coding runs | chat, plus collections | batch coding of countries, with checks | none yet: browse and search only |
| Outputs | answers, tables (Excel, CSV), charts, pages, documents, coding runs | answers with quotes, chapters, leads | dossiers: answers, citations, scores | sortable sheets, a page per drug, a document reader |

### What each project does

What each project gives its researcher to do their work, traced from its README in hilma (2026-12-13). "No" means the README does not describe it. Tests of the tools themselves are kept apart, in Part 3.

| | Climate Mitigation (Almanac) | Hannelore | MRD | FDA study |
|---|---|---|---|---|
| **Getting the corpus** | | | | |
| Store a large document corpus, text by page | Yes: 1,618 of 1,682 papers, SQLite | Yes: 1,425 documents, 43,557 pages, SQLite | Yes: about 1,677 law texts, Postgres and a file bucket | Yes: FDA letters, labels and reviews, SQLite |
| Structured data beside the documents | Yes: GAMI's human-coded fields per study (region, sector, hazard, response) | Yes: catalogue fields (date, type, participants, repository, who asked for it) | Yes: countries, 138 indicators, scores, 10,000 answers, 2,970 citations | Yes: drugs, approvals since 1985, applications, trials |
| Start from an existing list | Yes: the GAMI spreadsheet, fetched by DOI | No: built source by source from archive listings | Yes: the MRD's public API | Yes: Robert's spreadsheet, then FDA and trial registry data |
| Fetch documents by script | Yes: by DOI, plus a browser for publishers that block scripts | Yes: a manifest per source, written by builders | Yes: web search, then a headless browser | Yes: Python loaders |
| An agent finds and collects new sources | No | Yes: a sandboxed collector, with Leads it proposes | Partly: Haiku ranks search results inside a scripted crawl | No |
| Record what could not be got, and why | Yes: a list of missing papers with reasons | Yes: "not online" materials and a note per source | Yes: a status per law (found, link only, paywalled, not found) | Yes: how each drug was matched to FDA, or why not |
| OCR for scanned pages | Yes, for a few | Yes: under 25 words on a page; German and Russian | No: scanned laws have no text yet | Yes |
| Checks on the incoming data | Yes: a title check on every PDF | Yes: the server checks each manifest | Yes: repairs of broken character encodings | Yes: duplicate rows, a shifted column block, date mismatches |
| Separate collections inside one project (e.g. chapters) | No | Yes: chapters, one per moment in the book | No | No |
| Non-English documents | No | Yes: English summaries; translate a page on request | Yes: translate a page on request; cited articles translated ahead | No |
| **Finding and reading** | | | | |
| Keyword search over the full text | Yes | Yes | Yes | Yes |
| Meaning-based (embedding) search | No | No | No | No |
| A reader that opens a document at a page | Yes: the PDF | Yes: highlights the quoted words | Yes: jumps to a cited article | Yes: links to the page at FDA |
| Browse the corpus in tables and pages | No: chat and the artifacts made from it | Yes: Library, Sources and Leads, by chapter | Yes: public pages by country, category and law | Yes: sortable sheets, a page per drug |
| **The agent** | | | | |
| Chat for asking questions of the corpus | Yes: Opus | Yes: Opus | No | No |
| Agent tools: read-only SQL, search, read a document | Yes | Yes | No | No |
| Agent makes outputs (tables, charts, documents, pages) | Yes | No | No | No |
| Agent changes the project itself (new chapters, collections) | No | Yes | No | No |
| Fixed questions answered for many sources (coding) | Yes: coding runs from a coding sheet | No | Yes: dossiers on 64 indicators per country | No |
| Every coded value carries a quote and page | Yes | No (no coding) | Yes | No |
| Quotes checked automatically | Yes: in coding runs (on the page, elsewhere, not found) | No: rules in the prompt only | Yes: a source check, a second reader, a redo, then a person | No |
| A person approves large or costly jobs | Yes: coding runs over 25 papers | Yes: over 50 documents, or 250 a week, by text to Bart | No | No |
| **Running it** | | | | |
| Accounts | 4 names with passcodes | 2 names with passcodes | None: the library is public | 2 names; each picks a code; sign-in lockout |
| Where it runs | Mac mini, through a tunnel | Mac mini, through a tunnel | Vercel and Supabase | Mac mini, through a tunnel |
| Stack | Node, Claude Agent SDK | Node, Claude Agent SDK (copies the Almanac) | Python scripts, Next.js, Postgres | Node with no dependencies, Python loaders |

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
the model writes. Neither chat agent may search or read the web; Hannelore's collector may (see below). [Corrected 2026-12-13 by Luke, as stated by Hannelore's README, `apps/sorge/README.md`: its chat agent's tools are `sql`, `search` and `read_document` plus tools that write through the app's code, and only the collector has web search and fetch. This sentence first said Hannelore's agent may search and read the web.] Hannelore's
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
