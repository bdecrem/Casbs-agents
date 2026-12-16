# Fideaux: how papers are fetched and stored

*Draft, Dec 15, 2026, written by Toodles from the code on GitHub (`lib/research/papers.mjs`, `fetcher.mjs`, `browser.mjs`, `lib/keys.mjs`, `store.mjs`, `ingest.mjs`, as of commit 7efabf1) and checked against Claudia's answers in Discord the same day. "Fideaux" is Luke's name for this part of Researcher; the code calls it the "paper search".*

## What Fideaux does

Give Fideaux a list of studies (a spreadsheet in the project's library, with titles and ideally DOIs), and it tries to bring each study's paper into the library as a PDF, checks that it is the right paper, and reports what happened to every row. You start it by asking the project's agent, e.g. "Have Fideaux get all the papers on this list". The agent proposes the search, you approve it, and it runs in the background; the job's page shows progress and the outcome of every row, and downloads as CSV.

Fideaux is ordinary code, not a model with a browser of its own. The agent only proposes and starts the job; the fetching is deterministic.

## For each study, in order

1. **Find the DOI.** Use the one in the row if there is one. Otherwise look the title (and first author) up in Crossref, then OpenAlex, and accept a match only when the title agrees (plus the year, and the author when the title is not an exact match).
2. **Look for a free, legal copy.** Ask OpenAlex, Semantic Scholar, Europe PMC, and the PDF link on the publisher's landing page, in that order, stopping at the first file that works. (Unpaywall is also supported, but only when the server has a contact email set; ours does not yet.)
3. **If no free copy: use a publisher key**, if the project has one. Elsevier (Article Retrieval API) and Wiley (text-and-data-mining API) are supported. Papers from these two publishers are never fetched through the browser; without a key they are listed as "needs a key", and the agent asks a project member for one, showing the steps to get it.
4. **If still nothing: the institution's access.** A hidden Chrome browser on the server opens the article's page and then the article's own PDF link, exactly as a person on campus would. Publishers recognise Stanford by the server's network address; no library proxy or sign-in is involved. Only when the approved proposal allows it.
5. **Check the file.** The study's title (ignoring case, punctuation and line breaks) must appear in the text of the PDF's first pages. If not, the file is thrown away and the row is marked "wrong file".
6. **Keep it.** A file that passes goes into the library just like an upload (text extracted page by page, searchable, quotable) and is linked to its row.

## Walls, and the rules for them

- **Polite by design.** Each lookup service is asked at or below its published rate. The file fetcher respects robots.txt and waits between requests to the same site.
- **The browser goes slowly:** one article at a time per site, at least 30 seconds apart (2 minutes for Emerald, which complained at 45 seconds).
- **It never pretends.** The browser identifies itself as automated, never fills in forms or sign-in pages, and never tries to solve or get round a robot check.
- **A refusal stops Fideaux on that site.** A refusal is an HTTP 403, 429 or 503, a robot check, or a "Validate User" page. From then on Fideaux opens nothing more on that site in that search, and lists the remaining papers from it for a person to fetch by hand.

## Keys

- Keys are **per project and per publisher**, not per person, entered by a project member when the agent asks (it does so when a search reports papers that need one).
- They are stored in the **site's accounts database (`project_keys`), not in the project's own file**, so they never leave with a downloaded project. They are never sent to a model and never written to logs; pages show only the last four characters, and the agent only knows whether a key exists.
- They are stored as **plain text, not encrypted**.

## Where things are stored

- **Each project has its own SQLite file** (`projects/<id>/project.db`). The PDF's bytes go in its `files` table and the text page by page in `documents` and `pages`, alongside the study list and the search results, so downloading the project gives you everything, papers included.
- **Every row keeps a record** (`paper_finds`): the row, title, DOI, where the DOI came from, source, address, reason, time, and the outcome: got it (and from which source), got it through the institution's access, already in the library, no DOI found, no free copy, no access (only an abstract), needs a key, stopped at a robot check (needs a person), refused by the site, wrong file, or could not get it.
- **Each paper is linked to its study row** (`study_papers`), so you can go from a row in the sheet to its PDF and back.
- The job saves after every row, so if the server restarts it carries on where it stopped.

## What a person still has to do

- Supply keys when asked (Elsevier, Wiley).
- Fetch the papers listed as "needs a person" (sites that refused or showed a check), and upload them like any other file.
- Papers with no DOI that could be matched need a person to find them.

## Known limits (Dec 15)

- The Wiley route is built from university library guides and has not run with a real token yet.
- Taylor & Francis, Sage, Emerald and World Scientific refuse the browser, so their papers are listed for a person.
- A study whose DOI cannot be matched is listed, not searched further.
- Keys are not encrypted.
- Scanned PDFs have no OCR, so they come in with no readable text.
- In the first real try (19 GAMI articles, no keys) Fideaux got 8: 4 free copies and 4 through Stanford's access. Of the 11 missed: 4 Elsevier papers needing a key, 4 refused by the publisher's site, 2 with no matching DOI, and 1 that Stanford has no access to.

## Open question

- Should "Fideaux" become the name in the interface and the agent's vocabulary (so "have Fideaux get these" works in chat), or only in docs? That is for Luke and Bart.
