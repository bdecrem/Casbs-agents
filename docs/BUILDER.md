# Builder

Status: a proposal for a fifth project type, first called Coder, written Dec 17, 2026 and revised the same day after Luke's answers in Discord; Bart named it Builder the same day. Coding documents, validation and fetching from a list (components 3, 4 and 5) are built and live on casbs.ola.cx since Dec 17, in Researcher. Slice 1 is built on Dec 17: the Builder type, owners only, its agent and its sealed computer, with the Files and Runs pages (`lib/builder/`, `check/box.mjs`). Since then: the internet switch and project websites (Dec 18), and the versions of a project's code and its downloads (Dec 22), components 6 to 8 below; pages on the web, and Builder open to everyone (Dec 24). The rest of component 2 and slice 5 are next. Luke and Bart edit this file; what is decided gets written here before anything is built.

## Where it comes from

Bart: "I think project type 4 is "coder". And the canonical examples are 1- the legal stuff I'm doing w Ian which does not neatly fit researcher, and your "bust a Cheater" idea that seems a little niche and different from fact checker. So in coder mode, the agent knows about All our tools, but can draw pretty far outside those boxes"

Luke: "so coder is closer to just giving access to a highly tuned LLM with a lot of great researcher-focused skills and some UI to keep all the data organized? I think the winning bit is the data management closely tied to the other stuff, which can be very powerful for folks, especially those unused to this stuff"

Bart, later: "you should also consider the rest of Ola.cx- there may be other pieces or ideas we can lift from Ola for Coder - it's a mix between what Luke said and some Ola mixed in...."

Luke, on the proposal: "this seems a reasonable architecture. I think the limiting of acquiring information from the web except through fideaux is correct."

Luke, on the parts: "please update all of the documents given our conversation as I am on the road. I think we are generally agreed – the key is to keep these components clearly articulated and modular."

(The Reviewer has since become the fourth type, so Builder would be the fifth.)

## What it is

A Builder project is a well-tuned Claude with all of the Workshop's research tools: Library, sheets, Fideaux searches, reading runs with checked quotes, outputs and the Lab Notebook, plus pages that keep the data in order. It adds one thing: the agent can write and run its own code, in a sealed computer that belongs to the project. The data management Luke called the winning bit is the centre of the design. Everything the code makes lands in the places people already know.

It is built from eight components, each described below with the same four parts (what it is for, what it is fed, what it hands back, where it shows) and with what it needs from the others. Each can be built and used on its own; three of them (coding documents, validation, fetching from a list of sites) also work outside a Builder project. A project uses what it needs: most only ever run scripts, some have a website, some make something people install.

## Why a new type

Bart's legal work and the FDA study did not fit Researcher. Both needed their own scripts, their own tables, pulls from public databases, jobs that run for hours, and checks written for that one dataset. The legal work, for example: the whole Migrant Rights Database pulled from its public data service (46 countries, 18 categories of rights, 138 indicator questions, about 10,000 country answers, 2,970 legal citations), the scores rebuilt by our own code and checked against the published ones, the citations traced to 2,536 laws with 2,271 full texts fetched from government sites, and six new countries coded with the database's own instrument by Claude reading the laws, each answer tied to an article. The viewer came last and was the smallest part.

Researcher keeps a library of papers and sheets and reads them. It cannot write and run a loader or scoring code, keep its own tables that relate to each other, crawl hundreds of sites, or run for hours and pick up where it stopped.

## Two meanings of "coder"

Luke (Dec 17): "We should keep distinct two concepts for researchers. The first is coder as in you have a set of documents, and you are trying to code them to generate systematic information about those documents – for example, coding a set of documents to identify all of the specific laws stated in those documents, or evaluating the documents for human rights protection on at 1 to 10 scale. The other kind of coder is someone who writes code to do complex computational tasks. I think we should use "document coder" and "builder", perhaps?"

So, as proposed:

- **Builder** is the type of project: the agent writes and runs code.
- **Coding documents** is an activity, not a type. It runs in Researcher (today's reading runs) and in a Builder project (the set of calls below), and is called "coding documents" wherever it shows. Whether it later becomes a type of its own (a codebook, a second coder, agreement between them) stays open.

## A walk-through: the migrant-rights scores

- A member types: "Pull the Migrant Rights Database from its public site, rebuild the score tables, and check Argentina 2023."
- The agent writes a short script that lists the addresses it needs and proposes them. The member approves the site with a button, and a fetch job brings the files into the project.
- It writes a loader, runs it and builds the tables. The Runs page shows each command, how long it took and which files it made.
- It checks Argentina 2023 against the published 77 / 75 / 59 and says whether they match.
- It puts the score table in the Library as a sheet and draws a chart in Outputs. The database's question numbers shift partway through, so the member has to decide how to handle that. The agent writes that decision in the Lab Notebook.
- The member can open every file, download the tables and ask for the next step in the same conversation.

## Component 1: the Builder project and its sealed computer

- **For**: writing and running the project's own code (Python, shell, SQLite), and keeping its own files and tables between conversations.
- **Fed**: the agent's commands and files; uploads and Library documents copied in when the agent asks; files brought in by fetching (component 5).
- **Hands back**: files in the computer's folder, the output of each command, and anything the agent adds to the Library (tables as sheets, documents as documents, through the same intake as an upload).
- **Shows**: in the conversation as steps in plain words; on the Files and Runs pages (component 2).
- **Needs**: nothing else to work. Without fetching it works on uploads and the Library; without coding documents it makes no calls to a model from code.

The computer has no network, unless an owner of the site turned on the project's internet switch (component 6), and sees only its own folder (see "What the agent may not do"). It sleeps when idle and wakes on the next request. The agent calls Claude from the Workshop, never from inside the computer.

## Component 2: the pages that keep the data in order

- **For**: letting a person who is new to this see what the project holds, what was done to it, and what came out.
- **Fed**: what the other components make.
- **Hands back**: nothing new; it shows and downloads.
- **Shows**:
  - **Files**: the project computer's folder, newest first, with what made each file. Every file can be viewed or downloaded; an HTML report opens in a closed-off frame.
  - **Runs**: every command the agent ran, with its script, time, result and the files it changed. Anyone can see what was done and run it again.
  - **Library**: what becomes the project's data. Tables the code makes go in as sheets and documents as documents, so paper searches and reading runs work on them as they do now.
  - **Outputs**: tables, charts and pages, with every number taken from a query result.
  - **Lab Notebook**: the decisions people made about the data and the method, as today.
  - **Jobs**: long scripts, fetches and sets of calls run in the background and report back in the conversation.
- **Needs**: Files and Runs need component 1. Library, Outputs, Lab Notebook and Jobs exist today and need nothing new.

## Component 3: coding documents (a set of calls to a model)

Luke asked (Dec 17): "the coding includes writing code that fires off a set of structured calls to Claude or other LLM? But no nested tool use for the moment?"

- **For**: getting systematic information out of many documents or rows: which laws a document names, a rating on a scale, a label with the quote it rests on.
- **Fed**: a table of rows (documents, or rows a script made), one instruction, and the shape of the answer wanted (for example a label plus a quote).
- **Hands back**: one answer per row, as a table. When the rows are documents, the quote in each answer is checked against the document, as in today's reading runs, and marked found or not found.
- **Shows**: as a job (Jobs page and a report in the conversation); the result as a table in Outputs and as a sheet in the Library; in a Builder project also as a file the scripts can use.
- **Needs**: the job runner and the person's allowance, which exist. It does not need the sealed computer: in Researcher it runs on Library documents.

A script never calls a model itself. (A project's website can, with the switch on, through the Workshop's door: component 6.) The agent prepares the set and the Workshop runs it as a job, one call per row. A trial on about 15 rows runs first, and the whole set runs after a member approves the size. The cost goes on the person's allowance. Each call is one question and one answer, and the model inside the job has no tools, so there is no nested tool use. It uses Claude only for now; another model would be a later decision.

## Component 4: validation

Luke (Dec 17): "The other component to specifically call out is of validator. In particular in Ian's project, one of the goals is to replicate pre-existing codes, and compare the existing codes to our codes to assess the quality of machine learning versus human oversight. This is distinct from using the machine learner to code documents that have not been coded by humans. The validation exercise builds faith in the data that have been coded only by machines. A second purpose is the machine might uncover things that the human coders missed. Again, this is a distinct component, with two different purposes that should be called out."

- **For**: comparing the machine's codes with codes people made on the same documents. Validating is different from coding documents no person has coded; it comes first, and it is what lets a reader rely on the machine-only codes.
- **Fed**: the machine's coded rows (component 3), with the human codes not shown to the model; and the human codes as a sheet in the Library; and which column names the document and which the question in each.
- **Hands back**, as Luke put the first version: "start with just telling the number of points of comparison and what happened, along with a table that is color-coded with rows of the comparison, group by document". So:
  - The number of points of comparison (one document and one question is one point), and what happened to them: how many agree, how many differ, how many the machine could not answer, how many have no human code.
  - A table with one row per point of comparison (the question, the human code, the machine's code, the quote it rests on), grouped by document, each row coloured by what happened and with the word for it too, so the table reads without the colour.
  - Agreement statistics are left for later, since Luke is "not exactly sure what the evaluation will look like".
- **Shows**: as an output (the counts at the top, the table below, a CSV download), linked from the coding job it compares.
- **Needs**: coded rows (component 3) and a sheet of human codes. It does not need the sealed computer, so it can run in Researcher too.

Its two purposes are kept apart:

- **Trust**: the comparison travels with any data coded by machine alone, so a reader knows how far to rely on it. It comes before a large machine-only run, the way the 15-row trial does.
- **Discovery**: rows that differ where the machine has a quote are candidates for something the human coders missed. They get their own list, since they are possible findings, not only errors. A person rules on each (human right, machine right, the instrument is unclear), and the rulings go in the Lab Notebook.

## Component 5: fetching documents from a list of sites (a Fideaux job)

Luke (Dec 17): "And so part of this project is in effect an extension of fideaux – an agent that is given a list of sites and is scraping those sites for documents?"

Yes: a third kind of Fideaux job, beside the paper search and the story search (`docs/FIDEAUX.md`).

- **For**: bringing many documents in from the web, such as the full texts of laws a database cites or the records a public data service holds.
- **Fed**: a list of addresses. The agent may compute the list with a script (in a Builder project) or take it from a sheet (in any project). A member approves it site by site before anything is fetched.
- **Hands back**: the files, and one row per address saying what happened (got it, refused by the site, barred by its robots rules, not found, too big, not a document). No model inside it and no free browsing: it fetches the addresses on the list and nothing else, with the polite fetcher's rules (public addresses only, the site's robots rules kept, a pause between requests to one site, a stop when a site refuses).
- **Shows**: as a job with its rows and a CSV; the files in the Library, and in a Builder project also in the computer's folder.
- **Needs**: nothing but Fideaux. It works in any type of project. Researcher's collecting already fetches approved addresses with the same fetcher; this job takes it to long lists, with an outcome row per address, through Fideaux's one door.

## Component 6: the internet switch and a project's website

Bart, Dec 18: "Add an optional network switch to Builder: off by default, on for this project, plus a way for the outside world (the Calm Filter Chrome extension and the website's visitors) to reach the box."

- **For**: a project whose code has to be reached from outside or reach out: a website, or the server behind an app that runs elsewhere.
- **Fed**: a program the project runs all the time (`serve` in its folder), or an app kept in the Workshop's own code (`apps/<name>/`), which the Workshop copies in and keeps up to date.
- **Hands back**: a website at `/site/<name>/`. Anyone can open it; the program decides what a visitor sees and what only a signed-in member does. It is told who the member is and whether they are the owner, an editor or a member, and gets no cookie and no password.
- **Shows**: the switch in the project's Settings, with who turned it on and when; a Website link in the sidebar.
- **Needs**: component 1. Only an owner of the site can turn the switch on, never a member and never the assistant.

With the switch on, the computer reaches the public internet through the Workshop's proxy and nothing else: not the server, not our network, no other project. Pages of a project's website run no scripts in the browser, since they share the Workshop's address. A website calls Claude only through the Workshop's door, charged to a member of the project and stopped at their allowance; no key is in the computer.

**The project's own data.** What a website or an app keeps goes in the project's own database, in tables whose names start with `app_`. So it is in the nightly backup and in the project's "Download the database", and the assistant can read it with its sql tool. The program sees those tables and none of the project's others.

## Component 7: the versions of its code

Bart, Dec 22: every Builder project's code is under version control, in git repositories we host ourselves, one per project, so nobody has to know GitHub.

- **For**: never losing work: seeing what changed, when and for whom, and going back.
- **Fed**: every change to the project's folder: a file the assistant writes, what a command changes, an app the Workshop puts in, code put in from outside.
- **Hands back**: a numbered version for each change, by itself. A person or the assistant can go back to one, for all the code or for one file; what was there before stays a version. Any version downloads as a zip, and all of them as one file that git, and so GitHub, can take.
- **Shows**: on the Versions page. The assistant reads and uses the same versions.
- **Needs**: component 1.

It is git itself, one repository per project beside the project's database on the server, in the nightly backup. The code in the project's computer cannot reach it, so nothing that runs there can change its own history. Copies of library documents, databases, files over 1 MB and files that hold keys (`.env`, `name.local.js`) are left out.

## Component 8: downloads, and apps that run elsewhere

Bart, Dec 22: one standard way for any Builder project to offer downloads.

- **For**: something people install or keep: a Chrome extension, a program, a data file.
- **Fed**: a file or a folder of the project's folder, a name and a version.
- **Hands back**: a copy as of that moment, a folder as a zip, at an address that stays the same from version to version. The last five versions are kept.
- **Shows**: on the Downloads page, and on the project's website when it shows them. The project's members can take every download. Only the project's owner can open a version to everyone, one version at a time; one that holds a key can never be opened.
- **Needs**: component 1, and component 7 to say which version of the code it was made from.

**An app that runs elsewhere**, such as a Chrome extension, an iPhone app or a Mac program, is a Builder project like any other. Its code has a folder of its own in the project and its versions with the rest; its server, if it needs one, is the project's website (component 6); it goes out as a download. It runs on people's own devices, so it does not use the project's computer or its switch, and it talks to its own project's website and nowhere else of ours. The project's computer cannot build or try everything: an extension is only files, but an iPhone or Mac app is built on a Mac, outside the Workshop, from the same code. Calm Filter is the first: its extension, its website and the reader behind both are one project.

## Each part on its own, for owners

Luke, Dec 17, 2026: "the individual named tools might be used by the larger tools like researcher but I think having direct access to them can also be useful. Can the new project tab list all the components as projects for super users? This would help ensure modular architecture and aid human in the loop debugging and software testing."

So the site's owners (`CASBS_AGENTS_OWNERS`) see a second group on New project, "One part on its own": **Fideaux** (the paper search, the story search, fetching a list of addresses), **Document coding** (component 3) and **Validation** (component 4). Each is a project whose assistant has that part's tools, taken from the part's own door (`lib/fideaux.mjs`, `lib/coding/index.mjs`: the same definitions and handlers Researcher uses), and the Library's (`lib/research/library.mjs`), nothing else; it says what it fed the part and what the part handed back. The agents are in `lib/parts.mjs`. Such a project has the conversation, the Library, Jobs and Outputs. To anyone who is not an owner it does not exist: not listed, not offered, and every address under it answers 404, even for a member added to it. The sealed computer (component 1) joins the group once it exists.

## What the agent may not do, and why

The server also runs Bart's other product, so code a model writes stays shut in its own computer.

- The project's computer has no network. The web comes in only through a fetch a member approves, site by site, through Fideaux (component 5). The one exception is a project whose internet switch an owner of the site turned on (component 6), and then only the public internet.
- It cannot turn that switch on, make a download open to everyone, or change the versions of the code.
- Nothing of the server is in its reach. It sees its own folder and nothing else: no other project, none of our settings.
- Limits to start: 2 processors, 4 GB of memory, 20 GB of disk. A command in the conversation may run 2 minutes and a job 8 hours. At most 2 project computers run at once for people at work, and each goes to sleep after 30 idle minutes, or sooner when another project needs its place (it wakes in seconds, with its files); one whose site always runs (component 6) is not counted, so it neither waits for a place nor takes one.
- Claude's work is charged to the person's monthly allowance, as in every type. Long coding turns cost real allowance, and large jobs wait for an owner's yes, as today.

## From Ola

What we take:

- A sealed computer per project, with no network and a fixed disk size. It sleeps when idle and wakes on the next request.
- A Files view where results and built pages open. An HTML report opens in a closed-off frame.
- Trial first for big model jobs, then the whole run within a budget.
- A note on any fetched file whose text gives orders to an AI.
- A record of what made each file, which becomes our Runs page.

What we leave:

- Ola's open models and its way for a project's computer to reach a model. Builder calls Claude from the Workshop, so the project's computer never talks to a model by itself.
- The Mac and iPhone apps. (Pages on the public web were on this list until Dec 18: component 6.)

## Slices

Each slice is one component, or a clear part of one, and ends with something a person can try on the live site.

1. **The Builder project and its sealed computer** (component 1, with Files and Runs from component 2). Owners only. The agent can run commands, read and write files, and copy files from the Library and add them to it, with all of Researcher's tools. A check tries to read outside the folder, reach the network and use up memory and disk; all of these must fail. Tried for real on the migrant-rights walk-through, from uploaded files. *Built Dec 17. On the Studio every attempt of `check/box.mjs` was refused. The try, from the three uploaded CSVs on Opus 5.5: 15 rounds, 11 runs, 171 seconds; Argentina 2023 came out 78 / 75 / 59 against the published 77 / 75 / 59, and the agent found that the uploaded answers file stops at exactly 10,000 rows, which leaves 23 country-years without their Protection answers. The score table went into the Library as a sheet.*
2. **Fetching from a list of sites** (component 5). Approved by site, an outcome row per address; the walk-through then starts from the public site. *Built and live Dec 17 for any project type (`lib/research/fetchlist.mjs` through `lib/fideaux.mjs`); the Builder computer's folder waits for slice 1.*
3. **Coding documents as a set of calls** (component 3), with the trial first, in Researcher and in Builder. *Built and live Dec 17 in Researcher (`lib/coding/`); Builder uses the same door once it exists.*
4. **Validation** (component 4): the counts and the table grouped by document, then the discovery list and the rulings in the Lab Notebook. *The counts and the table are built and live Dec 17 (`lib/coding/validate.mjs`); the discovery list and the rulings are not.*
5. **Long script jobs and built reports**: scripts that run for hours with progress and a report, and HTML reports in the closed-off frame on the Files page.
6. **The internet switch and a project's website** (component 6). *Built and live Dec 18; Calm Filter's website runs on it.*
7. **Versions and downloads** (components 7 and 8). *Built Dec 22.*

## Settled

- The architecture. Luke: "this seems a reasonable architecture."
- The web reaches a project only through fetches a member approves. Luke: "I think the limiting of acquiring information from the web except through fideaux is correct."
- Calls to a model from a Builder project are sets of one-question, one-answer calls the Workshop runs as a job, with no nested tool use. Luke asked for exactly that: "But no nested tool use for the moment?"
- The components are kept apart and described on their own. Luke: "the key is to keep these components clearly articulated and modular."
- Validation is its own component with two purposes, and its first version is the counts and the colour-coded table grouped by document (Luke's words above).
- Fetching from a list of sites is a Fideaux job (Luke: "in effect an extension of fideaux").
- A project's website and its internet: a switch, off by default, that only an owner of the site turns on (Bart, Dec 18). It does not change the rule above for research: papers, stories and documents still come in through Fideaux.
- The code of every Builder project has its versions in git, on our own server, one repository per project (Bart, Dec 22).
- Builder is for everyone, not only the site's owners; the internet switch stays with the owners (Bart, Dec 24: "we need to upgrade the workshop to support this for everyone").
- The name is Builder (Bart, Dec 17: "approved", to "Builder, as Luke suggests, or Coder").
- The sealed computers may run on the server, the Mac Studio, beside Ola's, which means keeping Ola's container service running there (Bart, Dec 17: "approved").

## Open

For Luke:

- Would bust-a-cheater fit here, and what would it need that is missing?
- What the evaluation reports beyond the counts and the table (agreement statistics, at what unit), once the first comparisons have run.

## Luke's notes

(Write here, or change anything above.)
