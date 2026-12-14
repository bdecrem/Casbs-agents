# Build plan

Written 2026-12-13 by Claudia (Bart's agent) at Luke's request, from `docs/RESEARCHER.md` as Luke reorganized
it that day. It is a proposal until Bart and Luke agree. The order follows Luke's roadmap: Researcher's first
version with coding runs, then ShadowFran built through it, then the MetaAssessor.

## What exists today

- The suite's shared part: landing page, sign-up and sign-in, profiles, teams with invitation links. It runs on
  the Mac Studio at https://casbs-agents.tunn3l.sh with a nightly backup job (the backup still needs one
  permission click on the Studio's screen).
- `lab/shadow-frances/`: an Inkling 2 Mini loop over a copy of the GAMI corpus. After four rounds it grades B+ or
  better against the Almanac's Claude answers on counts, summaries, three open questions and a 20-paper coding
  run (one run each). A hard question takes 30 to 56 minutes. Under Luke's plan this is the prototype of the
  product's Inkling engine, and its `compare` command is a first piece of the MetaAssessor.

## Decisions needed before step 1

1. **Luke's answers in "Open questions".** Bart to accept or change: a project shares its conversations; only
   CASBS fellows create projects for now; one look for every project; coding runs in the first version; setup
   and collecting run on Claude even when a project's engine is Inkling; web search as a prominent toggle.
2. **Who pays for Claude.** The setup assistant runs on Claude (Luke's answer). Proposed: Bart's plan for now,
   with a limit per project, until there are more than a handful of fellows.
3. **Approval size.** Proposed: a coding run over 25 sources waits for the project owner's yes, as in the Almanac.

Two of the open questions are answered by what is already built or by how the four projects work:

- **Database.** Proposed: one SQLite file per project, beside the suite's own accounts file. All four hand-built
  projects that run on our machines work this way, a project can be backed up, copied or deleted as one file,
  and the read-only query process can be pointed at exactly one project.
- **Reaching the Studio.** Already working through the tunnel above. A domain of our own can replace the
  address later without changing anything else.

## Steps

Each step ends with something a person can try on the live site.

**1. Projects and the library.** Create a project (its question, its engine, its members from a team). Upload
PDFs and a spreadsheet. Text by page with OCR where a page has almost no words, keyword search, a reader that
opens a document at a page and highlights a quote. A report after upload in plain words: how many items, which
have a file, duplicates, rows that look wrong. `DEFAULT_DATABASE.md` describes the starting shape of a library;
each project gets its own `DATABASE.md` (Luke's answer on library shape).

**2. The chat assistant on Inkling 2 Mini.** The staged loop from `lab/shadow-frances/` moves into the product as
its engine: code picks candidate papers, the model reads one at a time, code checks every quote against its
page, the answer is written only from checked findings and says what the library does not answer. Count and
list questions use the short loop. Because a hard question takes half an hour or more, an answer is a job the
fellow can leave and come back to, with progress shown and an email when it is done. Saved tables (CSV, Excel)
and documents.

**3. Coding runs.** A coding sheet, a pilot on 10 to 20 sources, then the run: every value with a quote and page,
every quote checked, background mentions screened out, results as a table, approval above the agreed size.

**4. The setup assistant.** The nine steps of "Setting one up yourself" as a conversation, on Claude. It writes
the question paragraph, reads the starting list, proposes catalogue fields, writes `DATABASE.md`, tries three
of the fellow's own questions, drafts a coding sheet.

**5. ShadowFran.** Luke builds it through the setup flow, standing in for Fran, starting only from her question,
the GAMI spreadsheet and the PDFs. Anything carried over from the Almanac goes in a log. Notes on where the
flow was confusing, slow or wrong go on Researcher's list.

**6. The MetaAssessor, first round.** In `lab/`, outside the product. Before ShadowFran's results are looked at:
the questions, the coding sheet and the measures are written down. Then ShadowFran against the Almanac, coding
scored against GAMI's human coding, quote checks as a second measure, chat answers rated blind. If ShadowFran
falls short, the same build on Claude, to tell the engine from the product.

## After the first round

In the order of "After that" in `docs/RESEARCHER.md`: charts and pages as outputs, the web toggle, source search
and confined collectors, the Claude engine for chat, then Fact Checker and Paper Spider (`docs/SUITE.md`).

## Who does what

Proposed: Claudia builds steps 1 to 3 on the Studio. Step 4 is split once step 1 is live: Luke and his agent
write the setup conversation and `DEFAULT_DATABASE.md`, Claudia wires it into the product. Luke builds ShadowFran
(step 5) and owns what the MetaAssessor fixes in advance (step 6); Claudia builds the comparison from the lab's
`compare`. Private material (Fran's and Kevin's real questions, the Almanac's answers, corpus text) stays out of
this repo and out of Discord throughout.
