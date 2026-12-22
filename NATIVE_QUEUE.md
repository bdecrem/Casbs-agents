# What the iPhone and Mac apps still need

The rule is in `CLAUDE.md`, "Web first, apps in batches". One line per change: date, size (S, M or L), what, the commit
if there is one. Both apps unless a line names one (they share `native/Shared/`). A native batch does them all and
deletes the lines it finished.

## Waiting

- 2026-12-22, S: anything new the site puts in a conversation is a blank spot in the apps (`Item.init` in `Models.swift`, its `default`). Show "Open this on the website" with a link.
- 2026-12-22, M: a Researcher conversation left open does not show the report when a job ends (collecting, a paper search); it appears after leaving and coming back. The site watches for it (`data-watch`); the apps' `watch()` runs only when the server sends `working`, which it does for Reporter alone.
- 2026-12-22, S: "Waiting for you: 2 sources to approve above", the line over the message box when an older ask is still open (`waitingLine`), is missing.
- 2026-12-22, M: a draft newsletter in the conversation is a picture of its top, so the thumbs up and down work only after "Read edition". On the site they work in the conversation (d876cae, e7436b7).
- 2026-12-22, S: under designs shown with made-up or sample stories, the site says so (`drawnOn` in `lib/views/designs.mjs`); the apps do not. The server has to send the line too.
- 2026-12-22, S: a newsletter source does not show its exact search or feed address. The server already sends it (`query`).
- 2026-12-22, S: a spreadsheet the assistant made has no "Download as Excel" in the conversation, only on its own page. The server already sends `download`.
- 2026-12-22, M: a comparison (Validation) shows as a plain table of 5 rows, and a document's charts and tables are left out of its preview. The site draws both (`preview` in `lib/views/outputs.mjs`).
- 2026-12-22, S: adding files shows no progress; the site shows how far each file has got.
- 2026-12-22, S, iPhone: the step under the newsletter's name ("Step 3 of 7") is not a link; on the site and the Mac it opens the brief or the editions.
- 2026-12-22, S, Mac: the page beside the conversation has a fixed width; on the site its edge can be dragged.
- 2026-12-22, S, site owners only: "New project" lists the single parts (Fideaux, Document coding, Validation, Designer) among the main types; the site keeps them under "Advanced project options". The server has to send which are parts.
