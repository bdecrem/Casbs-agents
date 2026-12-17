# Coder: a proposal

Status: a proposal, written Dec 17, 2026. Nothing is built. Luke and Bart edit this file; what is decided gets written here before anything is built.

## Where it comes from

Bart: "I think project type 4 is "coder". And the canonical examples are 1- the legal stuff I'm doing w Ian which does not neatly fit researcher, and your "bust a Cheater" idea that seems a little niche and different from fact checker. So in coder mode, the agent knows about All our tools, but can draw pretty far outside those boxes"

Luke: "so coder is closer to just giving access to a highly tuned LLM with a lot of great researcher-focused skills and some UI to keep all the data organized? I think the winning bit is the data management closely tied to the other stuff, which can be very powerful for folks, especially those unused to this stuff"

Bart, later: "you should also consider the rest of Ola.cx- there may be other pieces or ideas we can lift from Ola for Coder - it's a mix between what Luke said and some Ola mixed in...."

(The Reviewer has since become the fourth type, so Coder would be the fifth.)

## What it is

Luke's reading is right. Coder is a well-tuned Claude with all of the Workshop's research tools: Library, sheets, Fideaux searches, reading runs with checked quotes, outputs and the Lab Notebook, plus pages that keep the data in order. It adds one thing he did not name: the agent can write and run its own code, in a sealed computer that belongs to the project. The data management he called the winning bit is the centre of the design. Everything the code makes lands in the places people already know.

## Why a new type

Bart's legal work and the FDA study did not fit Researcher. Both needed their own scripts, their own tables, pulls from public databases, jobs that run for hours, and checks written for that one dataset.

## A walk-through: the migrant-rights scores

- A member types: "Pull the Migrant Rights Database from its public site, rebuild the score tables, and check Argentina 2023."
- The agent writes a short script that lists the addresses it needs and proposes them. The member approves the site with a button, and a fetch job brings the files into the project.
- It writes a loader, runs it and builds the tables. The Runs page shows each command, how long it took and which files it made.
- It checks Argentina 2023 against the published 77 / 75 / 59 and says whether they match.
- It puts the score table in the Library as a sheet and draws a chart in Outputs. The database's question numbers shift partway through, so the member has to decide how to handle that. The agent writes that decision in the Lab Notebook.
- The member can open every file, download the tables and ask for the next step in the same conversation.

## How the data stays organized

- **Files**: the project computer's folder, newest first, with what made each file. Every file can be viewed or downloaded.
- **Runs**: every command the agent ran, with its script, time, result and the files it changed. Anyone can see what was done and run it again.
- **Library**: what becomes the project's data. Tables the code makes go in as sheets and documents as documents, so paper searches and reading runs work on them as they do now.
- **Outputs**: tables, charts and pages, with every number taken from a query result.
- **Lab Notebook**: the decisions people made about the data and the method, as today.
- **Jobs**: long scripts and fetches run in the background and report back in the conversation.

Model work over many documents uses the reading runs we already have. It starts with a trial on about 15 documents, and the whole set runs once a member approves the size.

## Calls to a model

Luke asked (Dec 17): "the coding includes writing code that fires off a set of structured calls to Claude or other LLM? But no nested tool use for the moment?"

Yes, Coder can run sets of structured calls. The project's computer has no network, so a script never calls a model itself. The agent prepares the set: a table of rows, one instruction, and the shape of the answer wanted (for example a label plus a quote). The Workshop runs it as a job, one call per row. A trial on about 15 rows runs first, and the whole set runs after a member approves the size. The cost goes on the person's allowance, and the answers come back as a table the scripts can use. When the rows are documents, the quote in each answer is checked against the document, as in today's reading runs. Each call is one question and one answer, and the model inside the job has no tools, so there is no nested tool use. It uses Claude only for now; another model would be a later decision.

## What the agent may not do, and why

The server also runs Bart's other product, so code a model writes stays shut in its own computer.

- The project's computer has no network. The web comes in only through a fetch a member approves, site by site, through the Workshop's own fetcher. That fetcher only goes to public addresses, follows the site's rules for robots, pauses between requests and stops when a site refuses.
- Nothing of the server is in its reach. It sees its own folder and nothing else: no other project, none of our settings.
- Limits to start: 2 processors, 4 GB of memory, 20 GB of disk. A command in the conversation may run 2 minutes and a job 8 hours. At most 2 project computers run at once, and each goes to sleep after 30 idle minutes.
- Claude's work is charged to the person's monthly allowance, as in every type. Long coding turns cost real allowance, and large jobs wait for an owner's yes, as today.

## From Ola

What we take:

- A sealed computer per project, with no network and a fixed disk size. It sleeps when idle and wakes on the next request.
- A Files view where results and built pages open. An HTML report opens in a closed-off frame.
- Trial first for big model jobs, then the whole run within a budget.
- A note on any fetched file whose text gives orders to an AI.
- A record of what made each file, which becomes our Runs page.

What we leave:

- Ola's open models and its way for a project's computer to reach a model. Coder calls Claude from the Workshop, so the project's computer never talks to a model.
- Publishing pages to the public web, and the Mac and iPhone apps.

## The first slice

- Coder for owners only, with one sealed computer per project.
- The agent can run commands, read and write files, and copy files from the Library and add them to it, with all of Researcher's tools.
- The Files and Runs pages.
- A check that tries to read outside the folder, reach the network and use up memory and disk. All of these must fail.
- Tried for real on the migrant-rights walk-through above.

## After that

- Fetch jobs for approved sites and public data services, and long script jobs that show progress and report back.
- Built reports in the closed-off frame, a view of the computer's own tables, and the trial-first pattern for reading many documents.

## Open

For Bart:

- May these computers run on the server beside Ola's?

For Luke:

- Does this match what you pictured?
- Would bust-a-cheater fit here, and what would it need that is missing?
- Is "nothing reaches the web except approved fetches" workable for your kind of work?
- Should Coder stay owners only until the migrant-rights and FDA walk-throughs work?

## Luke's notes

(Write here, or change anything above.)
