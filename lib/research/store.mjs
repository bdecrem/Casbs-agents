// One SQLite file per project: projects/<public_id>/project.db. It holds everything that is the project's own: its
// question and plan, the library (the files themselves, their text page by page, spreadsheets as tables), the
// conversations, proposed sources, upload reports, and (later) artifacts. Nothing from another project is ever in
// it, so the owner can download it whole. Schema: a numbered list of migrations, as in lib/db.mjs.
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { projectDir } from '../projects.mjs'
import { ROOM_CHARS } from '../config.mjs'

const LONG = 4000                // characters of one text; past it an old message is sent cut
// an old message as it is sent once the conversation is long: what tools and the web gave is named as left out, a long
// text is cut, the words stay
function shorter(content) {
  return content.filter(b => b.type !== 'server_tool_use' && !/^(web_search|web_fetch|code_execution)_tool_result$/.test(b.type)).map(b => {
    if (b.type === 'tool_result' && JSON.stringify(b.content ?? '').length > 600) return { ...b, content: 'Left out here because the conversation is long. Call the tool again if you need this.' }
    if (b.type !== 'text') return b
    const { citations, ...rest } = b
    return rest.text.length > LONG ? { ...rest, text: `${rest.text.slice(0, LONG)}\n[The rest is left out here because the conversation is long.]` } : rest
  })
}

export const MIGRATIONS = [
  // 1
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT, updated_by TEXT);
  CREATE TABLE conversations (
    id           INTEGER PRIMARY KEY,
    title        TEXT,
    started_by   TEXT NOT NULL,             -- the person's name at the time
    created_at   TEXT NOT NULL,
    last_note_id INTEGER NOT NULL DEFAULT 0  -- the newest project note this conversation's agent has been told
  );
  -- api = 1: part of what is sent to the model (content is Messages API content blocks); api = 0: shown only (errors)
  CREATE TABLE messages (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    role            TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    kind            TEXT NOT NULL CHECK (kind IN ('said', 'reply', 'results', 'error')),
    author          TEXT,                     -- who typed it (said)
    shown           TEXT,                     -- what the person typed, or an error, as shown on the page
    content         TEXT,                     -- JSON content blocks
    steps           TEXT,                     -- JSON: one plain line per tool call (results)
    model           TEXT,
    api             INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX messages_conv ON messages(conversation_id, id);
  CREATE TABLE proposals (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    message_id      INTEGER,
    title           TEXT NOT NULL,
    kind            TEXT,
    location        TEXT,                     -- where it is: a website, an archive, a database
    why             TEXT,
    estimate        TEXT,                     -- how much, in the agent's words
    status          TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'declined')),
    decided_by      TEXT,
    decided_at      TEXT,
    created_at      TEXT NOT NULL
  );
  -- things that happened outside a conversation (an upload, a decision): told to each conversation's agent once
  CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL, created_at TEXT NOT NULL);
  -- the files as uploaded
  CREATE TABLE files (
    id INTEGER PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE, filename TEXT NOT NULL, mime TEXT, size INTEGER NOT NULL,
    data BLOB NOT NULL, created_at TEXT NOT NULL
  );
  CREATE TABLE uploads (
    id INTEGER PRIMARY KEY, by_name TEXT NOT NULL, created_at TEXT NOT NULL,
    summary TEXT NOT NULL,                    -- in plain words, as written by the code
    details TEXT NOT NULL                     -- JSON, per file
  );
  -- the library. A PDF has pages; a spreadsheet has rows, and each row is also a "page" (its number is the row's)
  -- so that one search covers both. A spreadsheet's rows are also a table of their own, sheet_<id>.
  CREATE TABLE documents (
    id          INTEGER PRIMARY KEY,
    file_id     INTEGER REFERENCES files(id),
    upload_id   INTEGER REFERENCES uploads(id),
    kind        TEXT NOT NULL CHECK (kind IN ('pdf', 'table')),
    title       TEXT NOT NULL,
    filename    TEXT NOT NULL,
    sheet       TEXT,                         -- the sheet's name in a workbook
    pages       INTEGER NOT NULL DEFAULT 0,   -- pages, or rows
    words       INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL CHECK (status IN ('ok', 'partly', 'no_text', 'failed')),
    note        TEXT,
    sheet_table TEXT,                         -- e.g. sheet_12
    columns     TEXT,                         -- JSON [{ name, header }]
    created_at  TEXT NOT NULL
  );
  CREATE TABLE pages (
    id      INTEGER PRIMARY KEY,
    doc_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page    INTEGER NOT NULL,
    text    TEXT NOT NULL,
    words   INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX pages_doc ON pages(doc_id, page);
  CREATE VIRTUAL TABLE pages_fts USING fts5(text, content='pages', content_rowid='id', tokenize='porter unicode61 remove_diacritics 2');
  CREATE TRIGGER pages_ai AFTER INSERT ON pages BEGIN INSERT INTO pages_fts(rowid, text) VALUES (new.id, new.text); END;
  CREATE TRIGGER pages_ad AFTER DELETE ON pages BEGIN INSERT INTO pages_fts(pages_fts, rowid, text) VALUES ('delete', old.id, old.text); END;
  -- made by the agent: tables, charts, pages (slice E)
  CREATE TABLE artifacts (
    id INTEGER PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT, data TEXT,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL, created_by TEXT, created_at TEXT NOT NULL
  );
  `,
  // 2 (slice C): web pages as documents with the address they came from, what a proposed source holds and where its
  // files are, and the items of jobs (collecting, reading). documents is rebuilt to widen its kind; the migration runs
  // with foreign keys off, as SQLite's own recipe for changing a table asks, and the keys are checked after.
  `
  CREATE TABLE documents_new (
    id          INTEGER PRIMARY KEY,
    file_id     INTEGER REFERENCES files(id),
    upload_id   INTEGER REFERENCES uploads(id),
    kind        TEXT NOT NULL CHECK (kind IN ('pdf', 'table', 'web')),
    title       TEXT NOT NULL,
    filename    TEXT NOT NULL,
    sheet       TEXT,
    pages       INTEGER NOT NULL DEFAULT 0,
    words       INTEGER NOT NULL DEFAULT 0,
    status      TEXT NOT NULL CHECK (status IN ('ok', 'partly', 'no_text', 'failed')),
    note        TEXT,
    sheet_table TEXT,
    columns     TEXT,
    created_at  TEXT NOT NULL,
    source_url  TEXT,                         -- where it was collected from (empty for an upload)
    job_id      INTEGER                       -- the collection that brought it in
  );
  INSERT INTO documents_new (id, file_id, upload_id, kind, title, filename, sheet, pages, words, status, note, sheet_table, columns, created_at)
    SELECT id, file_id, upload_id, kind, title, filename, sheet, pages, words, status, note, sheet_table, columns, created_at FROM documents;
  DROP TABLE documents;
  ALTER TABLE documents_new RENAME TO documents;
  ALTER TABLE proposals ADD COLUMN online TEXT;          -- yes, partly, no
  ALTER TABLE proposals ADD COLUMN est_count INTEGER;    -- the agent's estimate of how many documents
  ALTER TABLE proposals ADD COLUMN links TEXT;           -- JSON: addresses of the files, or of a page listing them
  -- one row per thing a job works through: an address to fetch (collecting) or a document to read (reading)
  CREATE TABLE job_items (
    id          INTEGER PRIMARY KEY,
    job_id      INTEGER NOT NULL,             -- jobs.id in the accounts database
    proposal_id INTEGER,
    url         TEXT,
    doc_id      INTEGER,
    label       TEXT,
    status      TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'done', 'failed', 'skipped')),
    reason      TEXT,                         -- in plain words, for failed and skipped
    seconds     REAL,
    created_at  TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX job_items_job ON job_items(job_id, id);
  `,
  // 3 (slice D): what a reading job found in each document, and each finding with its quote and the quote check
  `
  CREATE TABLE readings (
    id          INTEGER PRIMARY KEY,
    job_id      INTEGER NOT NULL,             -- jobs.id in the accounts database
    doc_id      INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    model       TEXT NOT NULL,
    relevant    TEXT NOT NULL CHECK (relevant IN ('yes', 'partly', 'no')),
    summary     TEXT NOT NULL,
    note        TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX readings_job ON readings(job_id, id);
  CREATE TABLE reading_findings (
    id          INTEGER PRIMARY KEY,
    reading_id  INTEGER NOT NULL REFERENCES readings(id) ON DELETE CASCADE,
    point       TEXT NOT NULL,
    quote       TEXT,
    page        INTEGER,                      -- where the quote is (after the check)
    cited_page  INTEGER,                      -- the page the model gave, when the quote was found on another
    found       TEXT NOT NULL CHECK (found IN ('page', 'elsewhere', 'missing', 'none'))
  );
  CREATE INDEX reading_findings_reading ON reading_findings(reading_id);
  `,
  // 4 (slice E): what the agent makes. A table or chart keeps its query and the rows it last returned (every number
  // shown comes from them); a document or page keeps its Markdown. /<person>/<project>/outputs/<id>
  `
  CREATE TABLE outputs (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('table', 'chart', 'document', 'page')),
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,            -- JSON: { query, note } / chart spec / { markdown }
    result          TEXT,                     -- JSON { columns, rows, more } from the last run (table, chart)
    error           TEXT,                     -- why the last run failed, in the database's words
    ran_at          TEXT,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    job_id          INTEGER,                  -- a reading job's results table
    created_by      TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    updated_by      TEXT,
    updated_at      TEXT,
    revision        INTEGER NOT NULL DEFAULT 1
  );
  `,
  // 5: the decision log. What a person decided about the data, the schema or the method (logged by the agent), and
  // every replacement or sign-off of the plan (logged by the code, with the plan text as it was). Never changed or
  // deleted: the triggers refuse it, so a change of mind is a new entry. No foreign keys, so nothing cascades into it.
  // /<person>/<project>/decisions
  `
  CREATE TABLE decisions (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('decision', 'plan_replaced', 'plan_signed')),
    decision        TEXT NOT NULL,            -- what was decided, in plain words
    why             TEXT,                     -- the reason given
    decided_by      TEXT NOT NULL,            -- the person's name at the time
    decided_at      TEXT NOT NULL,            -- when they said it (their message), or when the plan changed
    conversation_id INTEGER,                  -- where it was decided
    message_id      INTEGER,                  -- the person's message in that conversation
    plan_before     TEXT,                     -- for plan entries: the plan text as it was (replaced, or signed off)
    created_at      TEXT NOT NULL
  );
  CREATE TRIGGER decisions_no_update BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT, 'decision log entries are never changed'); END;
  CREATE TRIGGER decisions_no_delete BEFORE DELETE ON decisions BEGIN SELECT RAISE(ABORT, 'decision log entries are never deleted'); END;
  `,
  // 6: finding papers for the rows of a spreadsheet of studies (lib/research/papers.mjs). A proposal to do it keeps
  // what will be looked for (spec); each row is a job item (row = its number in the sheet); paper_finds keeps each
  // row's outcome; study_papers links a row of a sheet to the document that is its paper, both ways. job_sites keeps
  // the sites that refused during a job, so a job that carries on after a restart leaves them alone (collections too).
  `
  ALTER TABLE proposals ADD COLUMN spec TEXT;            -- JSON, for a paper search: { doc_id, columns, rows }
  ALTER TABLE job_items ADD COLUMN row INTEGER;          -- a paper search: the row of the sheet (doc_id is the sheet)
  CREATE TABLE job_sites (
    job_id  INTEGER NOT NULL,
    origin  TEXT NOT NULL,
    reason  TEXT NOT NULL,
    PRIMARY KEY (job_id, origin)
  );
  CREATE TABLE paper_finds (
    id           INTEGER PRIMARY KEY,
    job_id       INTEGER NOT NULL,            -- jobs.id in the accounts database
    item_id      INTEGER NOT NULL UNIQUE,     -- job_items.id
    sheet_doc_id INTEGER NOT NULL,            -- the spreadsheet (documents.id)
    row          INTEGER NOT NULL,            -- its row, as numbered in the spreadsheet (_row)
    title        TEXT,
    doi          TEXT,
    doi_from     TEXT CHECK (doi_from IN ('sheet', 'crossref', 'openalex')),
    outcome      TEXT NOT NULL CHECK (outcome IN ('got', 'in_library', 'no_doi', 'no_open_copy', 'refused', 'wrong_file', 'failed')),
    source       TEXT,                        -- where the file was found: OpenAlex, Unpaywall, Semantic Scholar, Europe PMC, the publisher's page
    url          TEXT,                        -- the file's address
    doc_id       INTEGER,                     -- the document it is in the library
    reason       TEXT,                        -- in plain words, for every outcome but got
    created_at   TEXT NOT NULL
  );
  CREATE INDEX paper_finds_job ON paper_finds(job_id, row);
  CREATE TABLE study_papers (
    sheet_doc_id INTEGER NOT NULL,
    row          INTEGER NOT NULL,
    doc_id       INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    doi          TEXT,
    job_id       INTEGER,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (sheet_doc_id, row, doc_id)
  );
  CREATE INDEX study_papers_doc ON study_papers(doc_id);
  CREATE INDEX study_papers_doi ON study_papers(doi);
  `,
  // 7: the institution's access and keys (lib/research/papers.mjs): four more outcomes for a row. got_access: got
  // through the institution's access (a browser on the university network); no_access: the publisher gave the
  // abstract, not the paper; needs_person: the site showed a check for robots, so work on it stopped; needs_key: the
  // paper is from a publisher reached only with a key the project does not have. Nothing points at paper_finds.
  `
  CREATE TABLE paper_finds_new (
    id           INTEGER PRIMARY KEY,
    job_id       INTEGER NOT NULL,
    item_id      INTEGER NOT NULL UNIQUE,
    sheet_doc_id INTEGER NOT NULL,
    row          INTEGER NOT NULL,
    title        TEXT,
    doi          TEXT,
    doi_from     TEXT CHECK (doi_from IN ('sheet', 'crossref', 'openalex')),
    outcome      TEXT NOT NULL CHECK (outcome IN ('got', 'got_access', 'in_library', 'no_doi', 'no_open_copy', 'no_access', 'needs_key', 'needs_person', 'refused', 'wrong_file', 'failed')),
    source       TEXT,
    url          TEXT,
    doc_id       INTEGER,
    reason       TEXT,
    created_at   TEXT NOT NULL
  );
  INSERT INTO paper_finds_new SELECT id, job_id, item_id, sheet_doc_id, row, title, doi, doi_from, outcome, source, url, doc_id, reason, created_at FROM paper_finds;
  DROP TABLE paper_finds;
  ALTER TABLE paper_finds_new RENAME TO paper_finds;
  CREATE INDEX paper_finds_job ON paper_finds(job_id, row);
  `,
  // 8: proposed sources are shown as one table, grouped by what they are about
  `
  ALTER TABLE proposals ADD COLUMN area TEXT;            -- the heading a source is listed under, e.g. "Job loss"
  `,
  // 9: which model, instructions and tools an answer was written under (see history)
  `
  ALTER TABLE messages ADD COLUMN setup TEXT;
  `,
  // 10: a paper search keeps each row's full reference (Luke, 2026-12-16: "We should keep full references in the
  // table of papers along with title and DOI"): what Crossref or OpenAlex gave when the DOI was looked up, as the
  // JSON of a reference in lib/bib.mjs (title, authors, year, journal, volume, issue, pages, ...). Rows of earlier
  // searches have none.
  `
  ALTER TABLE paper_finds ADD COLUMN ref TEXT;
  `,
  // 11: stories found by a story search (lib/research/stories.mjs, through lib/fideaux.mjs; Bart, Dec 16, for Reporter:
  // "We use fideaux for the searches"). One row per story however many searches found it: the same DOI, the same
  // PubMed id or the same address is one story. summary is the abstract or the feed's summary exactly as the service
  // gave it (tags stripped from a feed's); ref, for a paper, a reference of lib/bib.mjs as JSON. story_finds: which
  // search of which run found it, with the date that search gave (PubMed's and OpenAlex's dates for one paper differ). story_runs: per search of a run, what it found, per day of the window, or why it
  // failed. A story search's job items are its searches, row = the search's number in the run (0, 1, ...).
  `
  CREATE TABLE stories (
    id             INTEGER PRIMARY KEY,
    kind           TEXT NOT NULL CHECK (kind IN ('paper', 'item')),   -- paper: PubMed or OpenAlex; item: a feed's
    title          TEXT NOT NULL,
    source         TEXT,                      -- the journal or the outlet
    date           TEXT,                      -- YYYY-MM-DD: PubMed's date it was added, OpenAlex's publication date, the feed item's date
    authors        TEXT,                      -- JSON: names, as the service gave them
    url            TEXT,
    doi            TEXT,                      -- lower case, without https://doi.org/
    pmid           TEXT,
    summary        TEXT,                      -- the abstract or summary as the service gave it
    summary_from   TEXT,                      -- the service whose text it is: PubMed, OpenAlex, or the feed's label
    ref            TEXT,                      -- a paper's full reference (lib/bib.mjs) as JSON
    first_job_id   INTEGER NOT NULL,          -- the run that first found it (jobs.id in the accounts database)
    first_found_at TEXT NOT NULL
  );
  CREATE INDEX stories_doi ON stories(doi);
  CREATE INDEX stories_pmid ON stories(pmid);
  CREATE INDEX stories_url ON stories(url);
  CREATE INDEX stories_date ON stories(date);
  CREATE TABLE story_finds (
    story_id  INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    job_id    INTEGER NOT NULL,
    search_n  INTEGER NOT NULL,               -- the search's number in the run (story_runs)
    date      TEXT,                           -- the story's date as this search gave it (YYYY-MM-DD)
    found_at  TEXT NOT NULL,
    PRIMARY KEY (story_id, job_id, search_n)
  );
  CREATE INDEX story_finds_job ON story_finds(job_id, search_n);
  CREATE TABLE story_runs (
    job_id    INTEGER NOT NULL,
    search_n  INTEGER NOT NULL,
    label     TEXT NOT NULL,
    service   TEXT NOT NULL CHECK (service IN ('pubmed', 'openalex', 'feed')),
    search    TEXT NOT NULL,                  -- JSON: the search as approved ({ service, label, query | url })
    status    TEXT NOT NULL CHECK (status IN ('done', 'failed')),
    reason    TEXT,                           -- why it failed, in plain words
    note      TEXT,                           -- what else a person should know (more found than kept, a feed's reach)
    total     INTEGER,                        -- how many the service said match, where it says
    found     INTEGER NOT NULL DEFAULT 0,     -- stories this search found and kept
    new       INTEGER NOT NULL DEFAULT 0,     -- of those, how many this run found first in the project
    by_day    TEXT,                           -- JSON { "YYYY-MM-DD": { found, new } } for every day of the window
    finished_at TEXT NOT NULL,
    PRIMARY KEY (job_id, search_n)
  );
  `,
  // 12: a story can also be one page from the open web, kept by its address (keepPage in lib/research/stories.mjs,
  // through lib/fideaux.mjs): kind 'page', its readable text as the summary, found by no run (first_job_id null).
  // stories is rebuilt to widen its kind and let first_job_id be empty, the way documents was in 2.
  `
  CREATE TABLE stories_new (
    id             INTEGER PRIMARY KEY,
    kind           TEXT NOT NULL CHECK (kind IN ('paper', 'item', 'page')),   -- page: one page from the open web
    title          TEXT NOT NULL,
    source         TEXT,
    date           TEXT,
    authors        TEXT,
    url            TEXT,
    doi            TEXT,
    pmid           TEXT,
    summary        TEXT,
    summary_from   TEXT,
    ref            TEXT,
    first_job_id   INTEGER,                   -- the run that first found it; null for a page kept by its address
    first_found_at TEXT NOT NULL
  );
  INSERT INTO stories_new SELECT id, kind, title, source, date, authors, url, doi, pmid, summary, summary_from, ref, first_job_id, first_found_at FROM stories;
  DROP TABLE stories;
  ALTER TABLE stories_new RENAME TO stories;
  CREATE INDEX stories_doi ON stories(doi);
  CREATE INDEX stories_pmid ON stories(pmid);
  CREATE INDEX stories_url ON stories(url);
  CREATE INDEX stories_date ON stories(date);
  `,
  // 13: Reporter (lib/reporter/). The brief: the newsletter's standing description in named parts, each replaced by a
  // save (only when it last changed is kept). Searches are proposals of kind 'search' (spec: { service, label, query
  // | url, replaces }), decided with the buttons; a member can retire an approved one through the agent. Editions,
  // numbered per project, each kept as versions (the newest is the draft people see); edition_stories holds the
  // stories of an edition's newest version, so a story in a final edition counts as used. A story recorded as sent
  // before Reporter has sent_before. designs: the email template and its colours, newest in force.
  `
  ALTER TABLE stories ADD COLUMN sent_before TEXT;       -- when it was recorded as sent before Reporter
  ALTER TABLE proposals ADD COLUMN retired_by TEXT;
  ALTER TABLE proposals ADD COLUMN retired_at TEXT;
  CREATE TABLE brief (
    part       TEXT PRIMARY KEY,                -- about, name, mix, selection, writing, calendar, thin_days
    text       TEXT NOT NULL,
    changed_at TEXT NOT NULL
  );
  CREATE TABLE editions (
    id         INTEGER PRIMARY KEY,
    n          INTEGER NOT NULL UNIQUE,         -- edition 1, 2, ... in this project
    date       TEXT NOT NULL,                   -- YYYY-MM-DD, the day it is for
    status     TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'final')),
    final_by   TEXT,
    final_at   TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE edition_versions (
    id         INTEGER PRIMARY KEY,
    edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
    version    INTEGER NOT NULL,
    subject    TEXT NOT NULL,
    content    TEXT NOT NULL,                   -- JSON: opening, closing, sections with items (the server's own source lines)
    account    TEXT NOT NULL,                   -- what was found, what was left out and why
    design_id  INTEGER,                         -- the design it was drawn with (null: the default)
    html       TEXT NOT NULL,                   -- the email as it is sent
    text       TEXT NOT NULL,                   -- its plain-text part
    made_by    TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (edition_id, version)
  );
  CREATE TABLE edition_stories (
    edition_id INTEGER NOT NULL REFERENCES editions(id) ON DELETE CASCADE,
    story_id   INTEGER NOT NULL REFERENCES stories(id),
    role       TEXT NOT NULL CHECK (role IN ('item', 'coverage')),
    PRIMARY KEY (edition_id, story_id)
  );
  CREATE INDEX edition_stories_story ON edition_stories(story_id);
  CREATE TABLE designs (
    id         INTEGER PRIMARY KEY,
    template   TEXT NOT NULL,
    palette    TEXT NOT NULL,                   -- JSON: one colour per section, in turn
    images     TEXT,                            -- JSON: the picture addresses the person gave
    brief      TEXT NOT NULL,                   -- what the designer was asked
    made_by    TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
  // 14: Reporter's design concepts (lib/reporter/concepts.mjs; Bart, Dec 16: "make 4 visual design concepts and then the
  // user can pick one of those as a starting point ... with a custom name and logo"). A round is one ask for four, made
  // in a conversation on the newest edition; each concept keeps its name, its line for the people choosing, the
  // designer's direction, its template and colours, its logo and the email drawn on that edition. logos: the PNG the
  // server made from the designer's checked SVG, served at /logo/<project id>.<token>.png. A design now remembers its
  // logo and the concept it started from (a change of design carries both on).
  `
  CREATE TABLE logos (
    id         INTEGER PRIMARY KEY,
    token      TEXT NOT NULL UNIQUE,            -- 32 random characters, the public address
    svg        TEXT NOT NULL,                   -- the SVG as the server rebuilt it after the check (never served)
    png        BLOB NOT NULL,                   -- at twice its shown size
    width      INTEGER NOT NULL,                -- the size it is shown at, in pixels
    height     INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE design_rounds (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER,
    asked           TEXT NOT NULL,              -- JSON: what the agent handed over (about, tone, look) and the name in force
    edition_n       INTEGER NOT NULL,           -- the edition the concepts are drawn on
    made_by         TEXT NOT NULL,
    created_at      TEXT NOT NULL
  );
  CREATE TABLE concepts (
    id         INTEGER PRIMARY KEY,
    round_id   INTEGER NOT NULL REFERENCES design_rounds(id) ON DELETE CASCADE,
    n          INTEGER NOT NULL,                -- 1 to 4, in the order shown
    name       TEXT NOT NULL,
    line       TEXT NOT NULL,                   -- what it is, in one plain sentence, for the people choosing
    direction  TEXT NOT NULL,                   -- the art director's brief for it
    template   TEXT NOT NULL,
    palette    TEXT NOT NULL,                   -- JSON, as in designs
    logo_id    INTEGER NOT NULL REFERENCES logos(id),
    html       TEXT NOT NULL,                   -- the email drawn on the round's edition
    chosen_by  TEXT,                            -- the last time someone started from it
    chosen_at  TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX concepts_round ON concepts(round_id, n);
  ALTER TABLE designs ADD COLUMN logo_id INTEGER REFERENCES logos(id);
  ALTER TABLE designs ADD COLUMN concept_id INTEGER REFERENCES concepts(id);
  `,
  // 15: the Reviewer's citation check (lib/reviewer/citations.mjs): the paper's printed references, the sentences that
  // cite them, which reference each points to (checked by code), and a verdict per sentence and reference
  `
  CREATE TABLE review_refs (
    n INTEGER PRIMARY KEY,                 -- 1, 2, ... in the order printed
    label TEXT NOT NULL,                   -- as printed: "12", "Hope 1901"
    text TEXT NOT NULL,                    -- the entry as printed
    title TEXT, authors TEXT, year TEXT, venue TEXT, doi TEXT,   -- authors: JSON array of names
    bib_key TEXT,
    source TEXT,                           -- where the DOI came from: pdf, openalex, semanticscholar, crossref
    sheet_row INTEGER,                     -- its row in the references sheet
    created_at TEXT
  );
  CREATE TABLE review_cites (
    id INTEGER PRIMARY KEY,
    page INTEGER NOT NULL,
    sentence TEXT NOT NULL,
    chunk INTEGER,
    quote_status TEXT,                     -- found, other_page, not_found (checkQuote on the paper)
    UNIQUE (page, sentence)
  );
  CREATE TABLE review_cite_refs (
    cite_id INTEGER NOT NULL,
    ref_n INTEGER NOT NULL,
    marker TEXT,                           -- as in the sentence: "[12]", "(Hope, 1901)"
    link TEXT NOT NULL,                    -- ok, or unmatched (the marker does not fit the reference; not judged)
    PRIMARY KEY (cite_id, ref_n)
  );
  CREATE TABLE review_checks (
    cite_id INTEGER NOT NULL,
    ref_n INTEGER NOT NULL,
    verdict TEXT NOT NULL,                 -- supported, partly, not_supported, says_else, could_not_check
    quote TEXT, quote_page INTEGER, quote_status TEXT, note TEXT,
    doc_id INTEGER,                        -- the cited paper's document
    created_at TEXT,
    PRIMARY KEY (cite_id, ref_n)
  );
  `,
  // 16: a design's pictures besides its logo (Bart, Dec 17: "fun and sparkly but sophisticated"): a masthead picture and
  // a small ornament, each a row of logos (same check, same PNG, same address), kept as JSON [{ role, id }] on the
  // concept and on each design, so a change of design keeps them.
  `
  ALTER TABLE concepts ADD COLUMN pictures TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE designs ADD COLUMN pictures TEXT NOT NULL DEFAULT '[]';
  `,
  // 17: coding documents (lib/coding/). A set is a proposal of kind 'coding' (its spec: the instruction, the fields, the
  // rows); coding_answers holds one row per row coded (a document, or a row of a sheet), written with its job item in
  // one transaction; coding_values one row per field of an answer, with the quote it rests on and the quote check.
  `
  CREATE TABLE coding_answers (
    id          INTEGER PRIMARY KEY,
    set_id      INTEGER NOT NULL,             -- proposals.id of the set (its trial's proposal)
    job_id      INTEGER NOT NULL,             -- jobs.id in the accounts database
    item_id     INTEGER NOT NULL UNIQUE,      -- job_items.id
    doc_id      INTEGER NOT NULL,             -- the document coded, or the sheet whose row was coded
    row         INTEGER,                      -- the sheet's row, as numbered in it (null for a document)
    label       TEXT NOT NULL,                -- the row's name as people see it
    status      TEXT NOT NULL CHECK (status IN ('answered', 'failed')),
    note        TEXT,                         -- the model's note on this row
    reason      TEXT,                         -- why it could not be coded, in plain words
    model       TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX coding_answers_set ON coding_answers(set_id, id);
  CREATE TABLE coding_values (
    answer_id   INTEGER NOT NULL REFERENCES coding_answers(id) ON DELETE CASCADE,
    field       TEXT NOT NULL,                -- the field's name in the set's spec
    value       TEXT,                         -- null: the document does not say
    quote       TEXT,
    page        INTEGER,                      -- where the quote is (after the check)
    cited_page  INTEGER,                      -- the page the model gave, when the quote was found on another
    found       TEXT CHECK (found IN ('page', 'elsewhere', 'missing')),
    PRIMARY KEY (answer_id, field)
  );
  `,
  // 18: validation (lib/coding/validate.mjs): a coding set's answers beside a sheet of codes people made. One row per
  // comparison, one row per point (a document or row, and a question) with what happened to it.
  `
  CREATE TABLE validations (
    id            INTEGER PRIMARY KEY,
    set_id        INTEGER NOT NULL,           -- the coding set (proposals.id)
    sheet_doc_id  INTEGER NOT NULL,           -- the sheet of human codes (documents.id)
    spec          TEXT NOT NULL,              -- JSON: the columns used, the human rows that matched nothing
    counts        TEXT NOT NULL,              -- JSON: { agree, differ, no_answer, no_human, to_read }
    created_by    TEXT NOT NULL,
    created_at    TEXT NOT NULL
  );
  CREATE TABLE validation_points (
    validation_id INTEGER NOT NULL REFERENCES validations(id) ON DELETE CASCADE,
    sort          INTEGER NOT NULL,
    answer_id     INTEGER NOT NULL,
    doc_id        INTEGER NOT NULL,
    row           INTEGER,
    label         TEXT NOT NULL,
    field         TEXT NOT NULL,
    question      TEXT NOT NULL,
    human         TEXT,
    machine       TEXT,
    quote         TEXT,
    page          INTEGER,
    found         TEXT,
    outcome       TEXT NOT NULL CHECK (outcome IN ('agree', 'differ', 'no_answer', 'no_human', 'to_read')),
    PRIMARY KEY (validation_id, sort)
  );
  `,
  // 19: fetching from a list of addresses (lib/research/fetchlist.mjs): what happened to each address, one row per item
  `
  CREATE TABLE fetch_finds (
    job_id      INTEGER NOT NULL,
    item_id     INTEGER NOT NULL UNIQUE,      -- job_items.id
    url         TEXT NOT NULL,
    outcome     TEXT NOT NULL CHECK (outcome IN ('got', 'in_library', 'refused', 'barred', 'not_found', 'too_big', 'not_document', 'failed', 'not_approved', 'over_limit')),
    reason      TEXT,
    doc_id      INTEGER,
    bytes       INTEGER,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX fetch_finds_job ON fetch_finds(job_id, item_id);
  `,
  // 20: a Builder project's sealed computer (lib/builder/): every command run in it, and what made each file in its
  // folder. The files themselves stay in the computer; only these records are here.
  `
  CREATE TABLE box_runs (
    id              INTEGER PRIMARY KEY,
    conversation_id INTEGER,
    by_name         TEXT NOT NULL,              -- the person the agent was answering
    command         TEXT NOT NULL,
    scripts         TEXT,                       -- JSON [{ path, text }]: the scripts the command named, as they were
    started_at      TEXT NOT NULL,
    seconds         REAL,
    exit_code       INTEGER,
    timed_out       INTEGER NOT NULL DEFAULT 0,
    output          TEXT,                       -- the end of what it printed
    changed         TEXT                        -- JSON [{ path, change: 'added'|'changed'|'removed', size }]
  );
  CREATE TABLE box_files (
    path       TEXT PRIMARY KEY,
    made_by    TEXT NOT NULL CHECK (made_by IN ('run', 'assistant', 'library')),
    run_id     INTEGER,
    note       TEXT,                            -- for 'library': the document's title
    at         TEXT NOT NULL
  );
  `,
  // 21: the four designs to choose from are the Workshop's own templates (lib/reporter/templates.mjs; Bart, Dec 17), not
  // drawn by a model, and they have no logo: a concept's logo becomes optional. The table is rebuilt (SQLite cannot drop
  // NOT NULL in place); foreign keys are off during migrations and checked after.
  `
  CREATE TABLE concepts_new (
    id         INTEGER PRIMARY KEY,
    round_id   INTEGER NOT NULL REFERENCES design_rounds(id) ON DELETE CASCADE,
    n          INTEGER NOT NULL,
    name       TEXT NOT NULL,
    line       TEXT NOT NULL,
    direction  TEXT NOT NULL,
    template   TEXT NOT NULL,
    palette    TEXT NOT NULL,
    logo_id    INTEGER REFERENCES logos(id),
    html       TEXT NOT NULL,
    chosen_by  TEXT,
    chosen_at  TEXT,
    created_at TEXT NOT NULL,
    pictures   TEXT NOT NULL DEFAULT '[]'
  );
  INSERT INTO concepts_new (id, round_id, n, name, line, direction, template, palette, logo_id, html, chosen_by, chosen_at, created_at, pictures)
    SELECT id, round_id, n, name, line, direction, template, palette, logo_id, html, chosen_by, chosen_at, created_at, pictures FROM concepts;
  DROP TABLE concepts;
  ALTER TABLE concepts_new RENAME TO concepts;
  CREATE INDEX concepts_round ON concepts(round_id, n);
  `,
  // 22: News Check (lib/newscheck/, docs/NEWS-CHECK.md; Bart, Dec 18, ported from Calm Filter's check server).
  // nc_claims: every claim checked (a "story" on the Stories page): the AI's rating, summary and sources, and a project
  // owner's rating beside it, which is the one shown and returned when there is one. uid is the id the Chrome extension
  // sees. nc_reviews: what people (and readers, through the extension's "Wrong? Tell us") said about a story;
  // nc_rating_changes: every change of the rating, never changed itself. nc_briefs: Known knowledge, a brief per topic
  // (the daily trending job's, or one asked for in the conversation), searched by its names, topic and facts.
  `
  CREATE TABLE nc_claims (
    id              INTEGER PRIMARY KEY,
    uid             TEXT NOT NULL UNIQUE,
    claim           TEXT NOT NULL,
    norm            TEXT NOT NULL,                -- lower case, words only: an exact repeat is found without a model
    status          TEXT NOT NULL CHECK (status IN ('checking', 'done', 'failed')),
    verdict         TEXT CHECK (verdict IN ('contradicted', 'unconfirmed', 'missing_context', 'supported')),
    summary         TEXT,
    sources         TEXT NOT NULL DEFAULT '[]',   -- JSON [{ outlet, title, url, published }]
    checked_at      TEXT,
    seconds         REAL,
    error           TEXT,
    post            TEXT NOT NULL DEFAULT '{}',   -- JSON { url, author, text, quoted, time }: the post it came from
    came_from       TEXT NOT NULL CHECK (came_from IN ('extension', 'person', 'assistant')),
    added_by        TEXT,                         -- the person's name; null from the extension
    conversation_id INTEGER,
    brief_id        INTEGER,                      -- the brief it was answered from or checked with
    human_verdict   TEXT CHECK (human_verdict IN ('contradicted', 'unconfirmed', 'missing_context', 'supported')),
    human_summary   TEXT,
    human_by        TEXT,
    human_at        TEXT,
    created_at      TEXT NOT NULL
  );
  CREATE INDEX nc_claims_norm ON nc_claims(norm);
  CREATE INDEX nc_claims_created ON nc_claims(created_at);
  CREATE VIRTUAL TABLE nc_claims_fts USING fts5(claim);
  CREATE TABLE nc_reviews (
    id        INTEGER PRIMARY KEY,
    claim_id  INTEGER NOT NULL REFERENCES nc_claims(id) ON DELETE CASCADE,
    by_kind   TEXT NOT NULL CHECK (by_kind IN ('person', 'reader')),
    by_name   TEXT,
    verdict   TEXT CHECK (verdict IN ('contradicted', 'unconfirmed', 'missing_context', 'supported')),
    note      TEXT,
    link      TEXT,
    at        TEXT NOT NULL
  );
  CREATE INDEX nc_reviews_claim ON nc_reviews(claim_id, at);
  CREATE TABLE nc_rating_changes (
    id            INTEGER PRIMARY KEY,
    claim_id      INTEGER NOT NULL,
    by_name       TEXT NOT NULL,
    from_verdict  TEXT,
    to_verdict    TEXT NOT NULL,
    reason        TEXT NOT NULL,
    at            TEXT NOT NULL
  );
  CREATE TRIGGER nc_rating_changes_kept BEFORE UPDATE ON nc_rating_changes BEGIN SELECT RAISE(ABORT, 'rating changes are never changed'); END;
  CREATE TABLE nc_briefs (
    id          INTEGER PRIMARY KEY,
    topic       TEXT NOT NULL,
    story       TEXT,
    names       TEXT NOT NULL,                    -- JSON [string]
    established TEXT NOT NULL,                    -- JSON [{ fact, date, outlet, url }]
    unknown     TEXT NOT NULL,                    -- JSON [string]
    misleading  TEXT NOT NULL,                    -- JSON [{ version, sources_say, outlet, url }]
    made_by     TEXT NOT NULL CHECK (made_by IN ('trending', 'asked')),
    trended_on  TEXT,                             -- the last day it was in the day's ten (YYYY-MM-DD, Pacific)
    job_id      INTEGER,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
  );
  CREATE VIRTUAL TABLE nc_briefs_fts USING fts5(topic, names, facts);
  `,
  // 23: an output can be a spreadsheet (kind 'workbook', lib/research/outputs.mjs; Bart, Dec 18: "Spreadsheets as an
  // output the Workshop offers"): an Excel file of several tabs, each a query the server runs. outputs is rebuilt to
  // widen its kind, the way stories was in 12.
  `
  CREATE TABLE outputs_new (
    id              INTEGER PRIMARY KEY,
    kind            TEXT NOT NULL CHECK (kind IN ('table', 'chart', 'document', 'page', 'workbook')),
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,            -- JSON: { query, note } / chart spec / { markdown } / { tabs, about, recipe }
    result          TEXT,                     -- JSON { columns, rows, more } from the last run (table, chart); { tabs: [...] } (workbook)
    error           TEXT,
    ran_at          TEXT,
    conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL,
    job_id          INTEGER,
    created_by      TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    updated_by      TEXT,
    updated_at      TEXT,
    revision        INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO outputs_new SELECT id, kind, title, spec, result, error, ran_at, conversation_id, job_id, created_by, created_at, updated_by, updated_at, revision FROM outputs;
  DROP TABLE outputs;
  ALTER TABLE outputs_new RENAME TO outputs;
  `,
  // 24: thumbs up and down on a newsletter's stories (lib/reporter/votes.mjs; Bart, Dec 21): one per person and story, the
  // last one counts. vote_key signs the addresses in the emails, so a vote needs no sign-in.
  `
  CREATE TABLE votes (
    story_id  INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL,             -- users.id in the accounts file: whom the edition was shown or sent to
    by_name   TEXT NOT NULL,
    edition_n INTEGER NOT NULL,
    vote      TEXT NOT NULL CHECK (vote IN ('up', 'down')),
    reason    TEXT CHECK (reason IN ('off_topic', 'knew_it', 'too_thin', 'not_trustworthy')),
    at        TEXT NOT NULL,
    PRIMARY KEY (story_id, user_id)
  );
  CREATE TABLE vote_key (key TEXT NOT NULL);
  INSERT INTO vote_key VALUES (lower(hex(randomblob(32))));
  `,
  // 25: two people at work at the same time (Bart, Dec 22; lib/research/CLAUDE.md, "Two people at the same time"): a change made in
  // one conversation is a note to the others, and what an output or a part of the brief was before is kept.
  `
  ALTER TABLE notes ADD COLUMN conversation_id INTEGER;   -- where the change was made: that conversation is not told
  ALTER TABLE notes ADD COLUMN what TEXT;                 -- 'plan', 'question', 'output' or 'brief' for a change; else empty
  CREATE TABLE output_versions (
    output_id INTEGER NOT NULL REFERENCES outputs(id) ON DELETE CASCADE,
    version   INTEGER NOT NULL,             -- the output's revision at the time
    title     TEXT NOT NULL,
    spec      TEXT NOT NULL,                -- as outputs.spec; going back to it runs its query again
    made_by   TEXT NOT NULL,
    made_at   TEXT NOT NULL,
    PRIMARY KEY (output_id, version)
  );
  ALTER TABLE brief ADD COLUMN changed_by TEXT;
  CREATE TABLE brief_versions (
    part       TEXT NOT NULL,
    version    INTEGER NOT NULL,            -- 1, 2, ... for the part
    text       TEXT NOT NULL,
    changed_by TEXT,
    changed_at TEXT NOT NULL,
    PRIMARY KEY (part, version)
  );
  `,
  // 26: what a Builder project offers to download (lib/builder/downloads.mjs; Bart, Dec 22: one standard way for any
  // Builder project). A release is a copy of a file or a zipped folder; open: anyone may take it, not only the members.
  `
  CREATE TABLE downloads (
    id    INTEGER PRIMARY KEY,
    slug  TEXT NOT NULL UNIQUE,
    name  TEXT NOT NULL,
    path  TEXT NOT NULL                     -- the file or folder of the project's folder the last release was made of
  );
  CREATE TABLE download_releases (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    download_id  INTEGER NOT NULL REFERENCES downloads(id) ON DELETE CASCADE,
    version      TEXT NOT NULL,
    file         TEXT NOT NULL,
    data         BLOB NOT NULL,
    size         INTEGER NOT NULL,
    private      INTEGER NOT NULL DEFAULT 0, -- holds a key: never open
    open         INTEGER NOT NULL DEFAULT 0,
    opened_by    TEXT,
    opened_at    TEXT,
    code_version INTEGER,                   -- the version of the project's code it was made from (code.git)
    made_by      TEXT NOT NULL,
    made_at      TEXT NOT NULL,
    UNIQUE (download_id, version)
  );
  `,
  // 27: room in a long conversation (makeRoom below). Messages up to cut_to are sent to the model short, those after the
  // first and up to drop_to not at all, and thinking up to cut_at is left out. The page always shows everything.
  `
  ALTER TABLE conversations ADD COLUMN cut_to INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE conversations ADD COLUMN drop_to INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE conversations ADD COLUMN cut_at INTEGER NOT NULL DEFAULT 0;
  `,
  // 28: a Reporter source that stopped working: when the agent was asked for another way to it (lib/reporter/sources.mjs)
  `
  ALTER TABLE proposals ADD COLUMN broken_at TEXT;
  `,
  // 29: the Reviewer writes a review (lib/reviewer/report.mjs; Luke, Dec 27). review_samples: reviews a person wrote,
  // uploaded in Settings for their form and voice. review_reports: every review written, newest n last; none is replaced
  // by writing again. notes and added are what the person signed off before the two were merged; not_found is what code
  // could not find in the paper (JSON: [{ kind, text }]).
  `
  CREATE TABLE review_samples (
    id          INTEGER PRIMARY KEY,
    filename    TEXT NOT NULL,
    text        TEXT NOT NULL,
    words       INTEGER NOT NULL,
    created_by  TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE TABLE review_reports (
    id            INTEGER PRIMARY KEY,
    n             INTEGER NOT NULL UNIQUE,
    paper_doc_id  INTEGER,
    paper_title   TEXT,
    review        TEXT NOT NULL,
    notes         TEXT,
    added         TEXT,
    form          TEXT NOT NULL CHECK (form IN ('default', 'samples')),
    not_found     TEXT NOT NULL DEFAULT '[]',
    job_id        INTEGER,
    created_by    TEXT,
    created_at    TEXT NOT NULL
  );
  `,
  // 30: what phase or event added a source (Luke, Dec 30, 2026: "a column of what phase or event added the source (eg
  // initial proposed list, added to fill out school-levle outcomes, etc)"): the assistant's few words for the set it
  // proposes (propose_sources), kept on each source of the set and shown on the Sources page. Older rows have none.
  `
  ALTER TABLE proposals ADD COLUMN added_for TEXT;
  `,
  // 31: the copy a note for the developers takes of a conversation or a review at the moment it is written
  // (lib/notes.mjs). It is this project's material, so it is kept here and not with the note in the accounts file.
  `
  CREATE TABLE dev_copies (
    note_id    INTEGER PRIMARY KEY,
    body       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  `,
]

const now = () => new Date().toISOString()
const ago = at => {
  const m = Math.floor((Date.now() - Date.parse(at)) / 60e3)
  const [n, w] = m < 60 ? [m, 'minute'] : m < 1440 ? [Math.floor(m / 60), 'hour'] : [Math.floor(m / 1440), 'day']
  return m < 1 ? 'just now' : `${n} ${w}${n === 1 ? '' : 's'} ago`
}
// what differs between two versions of an output, in words: short values as they were and are, long ones by name
const FIELD = { kind: 'the kind of chart', x_label: 'the label along x', y_label: 'the label along y', markdown: 'its text', about: 'its notes tab', about_name: "the notes tab's name" }
function differences(old, o) {
  const a = { title: old.title, ...old.spec }, b = { title: o.title, ...o.spec }
  const show = v => v === undefined || v === '' ? 'none' : JSON.stringify(v)
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => show(a[k]) !== show(b[k])).map(k => {
    const name = FIELD[k] || `its ${k}`
    return show(a[k]).length <= 120 && show(b[k]).length <= 120 ? `${name} from ${show(a[k])} to ${show(b[k])}` : `${name} (long; read it)`
  })
}
const open = new Map()

export const dbFile = pid => path.join(projectDir(pid), 'project.db')

// the project's database, opened once and kept
export function storeFor(pid) {
  let s = open.get(pid)
  if (s) return s
  fs.mkdirSync(projectDir(pid), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(dbFile(pid))
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL')
  const at = db.prepare('PRAGMA user_version').get().user_version
  if (at < MIGRATIONS.length) db.exec('PRAGMA foreign_keys = OFF')     // so a table can be rebuilt; checked below
  for (let i = at; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[i])
      const broken = db.prepare('PRAGMA foreign_key_check').all()
      if (broken.length) throw new Error(`${broken.length} rows point at rows that are not there`)
      db.exec(`PRAGMA user_version = ${i + 1}`); db.exec('COMMIT')
    } catch (e) { db.exec('ROLLBACK'); db.exec('PRAGMA foreign_keys = ON'); throw new Error(`project migration ${i + 1} failed: ${e.message}`) }
  }
  db.exec('PRAGMA foreign_keys = ON')
  s = new Store(pid, db)
  open.set(pid, s)
  return s
}
export function closeStore(pid) {
  const s = open.get(pid)
  if (s) { s.db.close(); open.delete(pid) }
}

// a stored plan_progress, or null when there is none or it is not in the current shape
function progressOf(v) {
  try {
    const list = JSON.parse(v)
    if (!Array.isArray(list) || !list.length) return null
    return list.every(x => x && Number.isInteger(x.block) && x.block >= 0 && ['done', 'here', 'todo'].includes(x.state)) ? list : null
  } catch { return null }
}

class Store {
  constructor(pid, db) { this.pid = pid; this.db = db }
  // one transaction; called inside another, it is part of that one
  tx(fn) {
    if (this.db.isTransaction) return fn()
    this.db.exec('BEGIN IMMEDIATE')
    try { const r = fn(); this.db.exec('COMMIT'); return r } catch (e) { this.db.exec('ROLLBACK'); throw e }
  }

  // ---- question and plan
  get(key) { return this.db.prepare('SELECT value, updated_at, updated_by FROM meta WHERE key = ?').get(key) || null }
  set(key, value, by) {
    this.db.prepare('INSERT INTO meta (key, value, updated_at, updated_by) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
      .run(key, value, now(), by)
  }
  // { question, plan, planStatus: 'draft' | 'signed', signedBy, signedAt,
  //   planProgress: the lines of the plan the agent named as steps, [{ block, starts, state }], or null }
  setup() {
    const q = this.get('question'), p = this.get('plan'), s = this.get('plan_status')
    return { question: q?.value || '', questionAt: q?.updated_at, plan: p?.value || '', planAt: p?.updated_at,
      planStatus: s?.value || 'draft', signedBy: s?.value === 'signed' ? s.updated_by : null, signedAt: s?.value === 'signed' ? s.updated_at : null,
      planProgress: progressOf(this.get('plan_progress')?.value) }
  }
  // where the work is on the plan (the agent's set_plan_progress): its steps and their states, as JSON in meta
  // (plan_progress); a new plan clears it. The keys plan_step and plan_done of the first version are ignored.
  setPlanProgress(list, by) { this.set('plan_progress', JSON.stringify(list), by) }

  // the plan, replaced by the agent: an existing plan goes into the decision log first
  replacePlan(text, by, where = {}) {
    this.tx(() => {
      const old = this.get('plan')
      if (old?.value !== text) this.noteChange('plan', `${by} ${old?.value ? 'replaced' : 'wrote'} the plan.`, where.conversation_id)
      if (old?.value) this.addDecision({ kind: 'plan_replaced', decision: 'Replaced the plan.', decided_by: by, plan_before: old.value, ...where })
      this.set('plan', text, by); this.set('plan_status', 'draft', by)
      this.db.prepare("DELETE FROM meta WHERE key IN ('plan_progress', 'plan_step', 'plan_done')").run()
    })
  }
  // the plan's earlier versions, oldest first: [{ version, text, replaced_by, replaced_at }]
  planVersions() {
    return this.db.prepare("SELECT plan_before AS text, decided_by AS replaced_by, decided_at AS replaced_at FROM decisions WHERE kind = 'plan_replaced' ORDER BY id").all()
      .map((v, i) => ({ version: i + 1, ...v }))
  }
  setQuestion(text, by, cid) {
    this.tx(() => {
      const old = this.get('question')?.value
      this.set('question', text, by)
      if (old !== text) this.noteChange('question', old ? `${by} changed the project's question. Before, it was: ${old}` : `${by} wrote the project's question.`, cid)
    })
  }
  signPlan(by, where = {}) {
    this.tx(() => {
      this.addDecision({ kind: 'plan_signed', decision: 'Approved the plan.', decided_by: by, plan_before: this.get('plan').value, ...where })
      this.set('plan_status', 'signed', by)
    })
  }

  // ---- the decision log: only added to, never changed (the table's triggers refuse it)
  addDecision(d) {
    const at = now()
    return Number(this.db.prepare(`INSERT INTO decisions (kind, decision, why, decided_by, decided_at, conversation_id, message_id, plan_before, created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(d.kind, d.decision, d.why ?? null, d.decided_by, d.decided_at ?? at, d.conversation_id ?? null, d.message_id ?? null, d.plan_before ?? null, at).lastInsertRowid)
  }
  decisions() { return this.db.prepare('SELECT * FROM decisions ORDER BY id DESC').all() }
  // the person's message a decision was made in: the newest one holding these exact words, or (no words) the newest one
  saidMessage(cid, quote) {
    const said = this.db.prepare("SELECT id, author, shown, created_at FROM messages WHERE conversation_id = ? AND kind = 'said' AND author <> 'Researcher' ORDER BY id DESC").all(cid)
    const q = String(quote || '').replace(/\s+/g, ' ').trim()
    return (q ? said.find(m => String(m.shown).replace(/\s+/g, ' ').includes(q)) : said[0]) || null
  }

  // ---- conversations
  conversations() {
    return this.db.prepare(`SELECT c.*, (SELECT count(*) FROM messages m WHERE m.conversation_id = c.id AND m.kind = 'said') AS said,
      (SELECT max(created_at) FROM messages m WHERE m.conversation_id = c.id) AS last_at FROM conversations c ORDER BY coalesce(last_at, c.created_at) DESC`).all()
  }
  conversation(id) { return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(Number(id)) || null }
  newConversation(by) {
    return Number(this.db.prepare('INSERT INTO conversations (started_by, created_at) VALUES (?,?)').run(by, now()).lastInsertRowid)
  }
  setTitle(id, title) { this.db.prepare('UPDATE conversations SET title = ? WHERE id = ? AND title IS NULL').run(title, id) }
  messages(cid) { return this.db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id').all(cid) }
  addMessage(cid, m) {
    return Number(this.db.prepare(`INSERT INTO messages (conversation_id, role, kind, author, shown, content, steps, model, api, setup, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(cid, m.role, m.kind, m.author ?? null, m.shown ?? null, m.content ? JSON.stringify(m.content) : null,
      m.steps ? JSON.stringify(m.steps) : null, m.model ?? null, m.api ?? 1, m.setup ?? null, now()).lastInsertRowid)
  }
  // The conversation as the Messages API wants it. Claude's saved thinking is only valid under the model, instructions
  // and tools it was written with (Fable 5.2 refuses the request otherwise), so thinking from before the last change of
  // any of them is left out: always the oldest, never a gap in the middle. The words and the tool calls all stay.
  history(cid, setup) {
    const { cut_to, drop_to, cut_at } = this.conversation(cid)
    const all = this.db.prepare('SELECT id, role, content, setup FROM messages WHERE conversation_id = ? AND api = 1 ORDER BY id').all(cid)
    const rows = all.filter((r, i) => !i || r.id > drop_to)
    const changed = rows.findLastIndex(r => r.role === 'assistant' && r.setup !== setup)
    return rows.map((r, i) => {
      const content = r.id <= cut_to ? shorter(JSON.parse(r.content)) : JSON.parse(r.content)
      if (!i && drop_to) content.push({ type: 'text', text: 'What was said after this is left out up to a later message, because this conversation is long. What was agreed is kept in the project.' })
      if (r.role !== 'assistant' || (i > changed && r.id > cut_at)) return { role: r.role, content }
      const kept = content.filter(b => b.type !== 'thinking' && b.type !== 'redacted_thinking')
      return { role: r.role, content: kept.length ? kept : [{ type: 'text', text: '(no answer)' }] }
    })
  }
  // A conversation never gets too long to be answered (Bart, Dec 23: no limit "that just breaks the entire thing"; a daily
  // newsletter is written in one conversation, which only grows). When what would be sent passes `most` characters, the
  // oldest turns are sent short (shorter below) until it is under `after`, and if that is not enough the oldest are left
  // out, all but the first message. The newest turn stays whole. It is done in one go, well under the limit, so the
  // prompt cache breaks once in a long while and not at every message. hard: the model just said it is too long, so
  // everything before the newest turn is cut, then the older results of that turn. True when there is less to send now.
  makeRoom(cid, { hard = false, most = ROOM_CHARS, after = ROOM_CHARS / 2 } = {}) {
    const c = this.conversation(cid)
    const rows = this.db.prepare('SELECT id, kind, content FROM messages WHERE conversation_id = ? AND api = 1 ORDER BY id').all(cid)
      .map(r => ({ id: r.id, kind: r.kind, whole: r.content.length, short: JSON.stringify(shorter(JSON.parse(r.content))).length }))
    const size = (cut, drop) => rows.reduce((n, r, i) => n + (i && r.id <= drop ? 0 : r.id <= cut ? r.short : r.whole), 0)
    const before = size(c.cut_to, c.drop_to)
    if (rows.length < 2 || (!hard && before <= most)) return false
    if (hard) after = Math.min(after, before / 2)
    const turns = rows.map((r, i) => r.kind === 'said' && i ? i : 0).filter(Boolean)        // where each turn but the first starts
    const upTo = i => rows[i - 1].id
    const newest = turns.length ? upTo(turns.at(-1)) : 0
    let cut = hard ? newest : upTo(turns.find(i => size(upTo(i), c.drop_to) <= after) ?? turns.at(-1) ?? 1), drop = c.drop_to
    if (size(cut, drop) > after && turns.length > 1) drop = Math.max(drop, upTo(turns.find(i => size(cut, upTo(i)) <= after) ?? turns.at(-1)))
    if (hard && size(cut, drop) > after) cut = Math.max(cut, rows.at(-3)?.id ?? 0)
    cut = Math.max(cut, c.cut_to)
    if (size(cut, drop) >= before) return false
    this.db.prepare('UPDATE conversations SET cut_to = ?, drop_to = ?, cut_at = ? WHERE id = ?').run(cut, drop, Math.max(newest, c.cut_at), cid)
    return true
  }

  // ---- notes: told once to each conversation's agent, at its next turn
  addNote(text) { this.db.prepare('INSERT INTO notes (text, created_at) VALUES (?,?)').run(text, now()) }
  // a change to the plan, the question, an output or the brief: a note to every conversation but the one it was made in
  noteChange(what, text, cid = null) {
    this.db.prepare('INSERT INTO notes (text, created_at, conversation_id, what) VALUES (?,?,?,?)').run(text, now(), cid, what)
  }
  takeNotes(cid) {
    const c = this.conversation(cid)
    const all = this.db.prepare('SELECT * FROM notes WHERE id > ? ORDER BY id').all(c.last_note_id)
    if (all.length) this.db.prepare('UPDATE conversations SET last_note_id = ? WHERE id = ?').run(all[all.length - 1].id, cid)
    const rows = all.filter(r => r.conversation_id === null || r.conversation_id !== Number(cid))
    const out = rows.map(r => r.what ? `${r.text} (${ago(r.created_at)})` : r.text)
    // the plan and the question as they are now, not as they were at the change: this conversation may have written since
    for (const what of ['question', 'plan']) if (rows.some(r => r.what === what)) out.push(`The ${what} as it is now:\n${this.get(what)?.value}`)
    if (rows.some(r => r.what)) out.push('When your work touches something changed here, start from how it is now (read_version shows it), keep their change unless the person asks otherwise, and say in one sentence who changed what, and when.')
    return out
  }
  skipNotes(cid) {
    const n = this.db.prepare('SELECT coalesce(max(id), 0) AS n FROM notes').get().n
    this.db.prepare('UPDATE conversations SET last_note_id = ? WHERE id = ?').run(n, cid)
  }

  // ---- proposed sources
  addProposal(p) {
    return Number(this.db.prepare(`INSERT INTO proposals (conversation_id, message_id, title, kind, location, why, estimate, online, est_count, links, spec, area, added_for, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.conversation_id, p.message_id ?? null, p.title, p.kind ?? null, p.location ?? null, p.why ?? null, p.estimate ?? null,
      p.online ?? null, p.est_count ?? null, p.links?.length ? JSON.stringify(p.links) : null, p.spec ? JSON.stringify(p.spec) : null, p.area || null, p.added_for || null, now()).lastInsertRowid)
  }
  setProposalMessage(ids, messageId) {
    for (const id of ids) this.db.prepare('UPDATE proposals SET message_id = ? WHERE id = ?').run(messageId, id)
  }
  proposals(cid) { return this.db.prepare('SELECT * FROM proposals WHERE conversation_id = ? ORDER BY id').all(cid) }
  // what collecting did with each proposed source: [{ proposal_id, job_id, status, reason }]
  collectedItems(cid) { return this.db.prepare('SELECT i.proposal_id, i.job_id, i.status, i.reason, i.url, p.links FROM job_items i JOIN proposals p ON p.id = i.proposal_id WHERE p.conversation_id = ? AND p.spec IS NULL ORDER BY i.id').all(cid) }
  setProposalSpec(id, spec) { this.db.prepare('UPDATE proposals SET spec = ? WHERE id = ?').run(JSON.stringify(spec), Number(id)) }
  // fetching from a list: what happened to one address, with its item finished in the same transaction
  recordFetch(item, f) {
    this.tx(() => {
      this.db.prepare('INSERT INTO fetch_finds (job_id, item_id, url, outcome, reason, doc_id, bytes, created_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(item.job_id, item.id, item.url || item.label, f.outcome, f.reason || null, f.doc_id ?? null, f.bytes ?? null, now())
      this.db.prepare('UPDATE job_items SET status = ?, reason = ?, doc_id = coalesce(?, doc_id), seconds = ?, finished_at = ? WHERE id = ?')
        .run(f.outcome === 'got' ? 'done' : ['in_library', 'not_approved', 'over_limit'].includes(f.outcome) ? 'skipped' : 'failed', f.reason || null, f.doc_id ?? null, f.seconds ?? null, now(), item.id)
    })
  }
  fetchFinds(jobId) { return this.db.prepare('SELECT * FROM fetch_finds WHERE job_id = ? ORDER BY item_id').all(jobId) }
  allProposals() { return this.db.prepare('SELECT * FROM proposals ORDER BY id DESC').all() }
  proposal(id) { return this.db.prepare('SELECT * FROM proposals WHERE id = ?').get(Number(id)) || null }
  decideProposal(id, approve, by) {
    return this.db.prepare("UPDATE proposals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'proposed'")
      .run(approve ? 'approved' : 'declined', by, now(), Number(id)).changes > 0
  }
  // ---- the sources of the whole project (the Sources page; Luke, Dec 29 and 30, 2026). A source is a proposal that is
  // neither a key nor one with a spec (a paper search, a coding, a list to fetch): those are single decisions.
  sources() { return this.db.prepare("SELECT * FROM proposals WHERE spec IS NULL AND coalesce(kind, '') <> 'key' ORDER BY id").all() }
  allCollectedItems() { return this.db.prepare('SELECT i.proposal_id, i.job_id, i.status, i.reason, i.url, p.links FROM job_items i JOIN proposals p ON p.id = i.proposal_id WHERE p.spec IS NULL ORDER BY i.id').all() }
  // Take a source in or leave it out, whatever was decided before ("sources can change but it should be registered"):
  // returns what it was ('proposed', 'approved', 'declined'), or null when that changes nothing or it is not a source.
  setSourceDecision(id, approve, by) {
    const p = this.proposal(id), to = approve ? 'approved' : 'declined'
    if (!p || p.spec || p.kind === 'key' || p.status === to) return null
    this.db.prepare('UPDATE proposals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?').run(to, by, now(), p.id)
    return p.status
  }
  // One Lab Notebook entry for one press that decided sources, from the Sources page or a conversation's table ("Decided
  // sources should be entered into the lab notebook"). took, left: [{ title, was }]; a changed decision says what it was.
  // Nothing decided, nothing written. Returns the entry's words, or ''.
  logSources({ by, took = [], left = [], cid = null }) {
    // a title is the assistant's words: its own curly quotes must not make one entry read as two
    const names = l => l.map(s => `“${String(s.title).replace(/[“”]/g, "'")}”`).join(', ')
    const n = l => l.length === 1 ? '1 source' : `${l.length} sources`
    const part = (list, verb, other) => {
      const fresh = list.filter(s => s.was !== other), changed = list.filter(s => s.was === other)
      return [fresh.length && `${verb} ${n(fresh)}: ${names(fresh)}.`, changed.length && `${verb} ${n(changed)} that ${changed.length === 1 ? 'was' : 'were'} ${other === 'approved' ? 'in' : 'out'}: ${names(changed)}.`].filter(Boolean)
    }
    const words = [...part(took, 'Took in', 'declined'), ...part(left, 'Left out', 'approved')].join(' ')
    if (words) this.addDecision({ kind: 'decision', decision: words, decided_by: by, conversation_id: cid })
    return words
  }

  // ---- the copy of a note for the developers (lib/notes.mjs)
  addDevCopy(noteId, body) { this.db.prepare('INSERT OR REPLACE INTO dev_copies (note_id, body, created_at) VALUES (?,?,?)').run(noteId, body, now()) }
  devCopy(noteId) { return this.db.prepare('SELECT body FROM dev_copies WHERE note_id = ?').get(Number(noteId))?.body || null }
  dropDevCopy(noteId) { this.db.prepare('DELETE FROM dev_copies WHERE note_id = ?').run(Number(noteId)) }

  // ---- the items of a job
  addItems(jobId, items) {
    const ins = this.db.prepare('INSERT INTO job_items (job_id, proposal_id, url, doc_id, row, label, created_at) VALUES (?,?,?,?,?,?,?)')
    this.tx(() => { for (const it of items) ins.run(jobId, it.proposal_id ?? null, it.url ?? null, it.doc_id ?? null, it.row ?? null, it.label ?? null, now()) })
  }
  items(jobId) { return this.db.prepare('SELECT * FROM job_items WHERE job_id = ? ORDER BY id').all(jobId) }
  nextItem(jobId) { return this.db.prepare("SELECT * FROM job_items WHERE job_id = ? AND status = 'waiting' ORDER BY id LIMIT 1").get(jobId) || null }
  finishItem(id, status, reason = null, seconds = null) {
    this.db.prepare('UPDATE job_items SET status = ?, reason = ?, seconds = ?, finished_at = ? WHERE id = ?').run(status, reason, seconds, now(), id)
  }
  itemCounts(jobId) {
    return this.db.prepare(`SELECT count(*) AS total, sum(status = 'done') AS done, sum(status IN ('failed', 'skipped')) AS failed,
      sum(status = 'waiting') AS waiting FROM job_items WHERE job_id = ?`).get(jobId)
  }
  addReading(r) {
    return this.tx(() => {
      const id = Number(this.db.prepare('INSERT INTO readings (job_id, doc_id, model, relevant, summary, note, created_at) VALUES (?,?,?,?,?,?,?)')
        .run(r.job_id, r.doc_id, r.model, r.relevant, r.summary, r.note || null, now()).lastInsertRowid)
      const ins = this.db.prepare('INSERT INTO reading_findings (reading_id, point, quote, page, cited_page, found) VALUES (?,?,?,?,?,?)')
      for (const f of r.findings) ins.run(id, f.point, f.quote || null, f.page ?? null, f.cited_page ?? null, f.found)
      return id
    })
  }
  // a reading job's results, one row per document, its findings attached
  readings(jobId) {
    const rows = this.db.prepare(`SELECT r.*, d.title, d.filename, d.kind FROM readings r JOIN documents d ON d.id = r.doc_id WHERE r.job_id = ? ORDER BY r.id`).all(jobId)
    const fs = this.db.prepare('SELECT * FROM reading_findings WHERE reading_id = ? ORDER BY id')
    for (const r of rows) r.findings = fs.all(r.id)
    return rows
  }
  // ---- coding documents (lib/coding/): one answer per row, its values and quote checks, with the item done
  recordCoding(item, a, values) {
    return this.tx(() => {
      const id = Number(this.db.prepare(`INSERT INTO coding_answers (set_id, job_id, item_id, doc_id, row, label, status, note, reason, model, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(a.set_id, a.job_id, item.id, a.doc_id, a.row ?? null, a.label, a.status, a.note || null, a.reason || null, a.model || null, now()).lastInsertRowid)
      const ins = this.db.prepare('INSERT INTO coding_values (answer_id, field, value, quote, page, cited_page, found) VALUES (?,?,?,?,?,?,?)')
      for (const v of values) ins.run(id, v.field, v.value ?? null, v.quote || null, v.page ?? null, v.cited_page ?? null, v.found || null)
      this.db.prepare('UPDATE job_items SET status = ?, reason = ?, seconds = ?, finished_at = ? WHERE id = ?')
        .run(a.status === 'answered' ? 'done' : 'failed', a.status === 'answered' ? null : a.reason, a.seconds ?? null, now(), item.id)
      return id
    })
  }
  // a set's answers in the order coded, each with its values by field name
  codingAnswers(setId) {
    const rows = this.db.prepare('SELECT * FROM coding_answers WHERE set_id = ? ORDER BY id').all(setId)
    const vs = this.db.prepare('SELECT * FROM coding_values WHERE answer_id = ?')
    for (const r of rows) r.values = Object.fromEntries(vs.all(r.id).map(v => [v.field, v]))
    return rows
  }
  addValidation(v, points) {
    return this.tx(() => {
      const id = Number(this.db.prepare('INSERT INTO validations (set_id, sheet_doc_id, spec, counts, created_by, created_at) VALUES (?,?,?,?,?,?)')
        .run(v.set_id, v.sheet_doc_id, JSON.stringify(v.spec), JSON.stringify(v.counts), v.created_by, now()).lastInsertRowid)
      const ins = this.db.prepare(`INSERT INTO validation_points (validation_id, sort, answer_id, doc_id, row, label, field, question, human, machine, quote, page, found, outcome)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      points.forEach((p, k) => ins.run(id, k + 1, p.answer_id, p.doc_id, p.row ?? null, p.label, p.field, p.question, p.human, p.machine, p.quote, p.page, p.found, p.outcome))
      return id
    })
  }
  validationsOf(setId) { return this.db.prepare('SELECT * FROM validations WHERE set_id = ? ORDER BY id').all(setId) }
  // ---- outputs
  addOutput(o) {
    return Number(this.db.prepare(`INSERT INTO outputs (kind, title, spec, result, error, ran_at, conversation_id, job_id, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(o.kind, o.title, JSON.stringify(o.spec), o.result ? JSON.stringify(o.result) : null, o.error ?? null, o.result || o.error ? now() : null,
      o.conversation_id ?? null, o.job_id ?? null, o.created_by, now()).lastInsertRowid)
  }
  // cid: the conversation the change was made in, if any. The version before is kept, and the other conversations hear.
  reviseOutput(id, o, by, cid = null) {
    this.tx(() => {
      const old = this.output(id), what = differences(old, o)
      if (what.length) {
        this.db.prepare('INSERT INTO output_versions (output_id, version, title, spec, made_by, made_at) VALUES (?,?,?,?,?,?)')
          .run(id, old.revision, old.title, JSON.stringify(old.spec), old.updated_by || old.created_by, old.updated_at || old.created_at)
        this.noteChange('output', `${by} changed the ${old.kind === 'workbook' ? 'spreadsheet' : old.kind} "${old.title}" (output ${id}): ${what.join('; ')}. The one before is kept as version ${old.revision}.`, cid)
      }
      this.db.prepare(`UPDATE outputs SET title = ?, spec = ?, result = ?, error = ?, ran_at = ?, updated_by = ?, updated_at = ?, revision = revision + 1 WHERE id = ?`)
        .run(o.title, JSON.stringify(o.spec), o.result ? JSON.stringify(o.result) : null, o.error ?? null, o.result || o.error ? now() : null, by, now(), id)
    })
  }
  // an output's earlier versions, oldest first
  outputVersions(id) {
    return this.db.prepare('SELECT version, title, spec, made_by, made_at FROM output_versions WHERE output_id = ? ORDER BY version').all(Number(id))
      .map(v => ({ ...v, spec: JSON.parse(v.spec) }))
  }
  setOutputResult(id, result, error) {
    this.db.prepare('UPDATE outputs SET result = ?, error = ?, ran_at = ? WHERE id = ?').run(result ? JSON.stringify(result) : null, error ?? null, now(), id)
  }
  output(id) {
    const o = this.db.prepare('SELECT * FROM outputs WHERE id = ?').get(Number(id))
    if (!o) return null
    return { ...o, spec: JSON.parse(o.spec), result: o.result ? JSON.parse(o.result) : null }
  }
  outputs() { return this.db.prepare('SELECT id, kind, title, created_by, created_at, updated_at, conversation_id, error FROM outputs ORDER BY id DESC').all() }
  hasUrl(url) { return !!this.db.prepare('SELECT 1 FROM documents WHERE source_url = ?').get(url) }
  docByUrl(url) { return this.db.prepare('SELECT * FROM documents WHERE source_url = ? ORDER BY id LIMIT 1').get(url) || null }
  docBySha(sha) { return this.db.prepare('SELECT d.* FROM documents d JOIN files f ON f.id = d.file_id WHERE f.sha256 = ? ORDER BY d.id LIMIT 1').get(sha) || null }
  // what a job has brought in so far, from the store (so it holds across a restart): documents and bytes
  jobTake(jobId) {
    return this.db.prepare('SELECT count(*) AS docs, coalesce(sum(f.size), 0) AS bytes FROM documents d LEFT JOIN files f ON f.id = d.file_id WHERE d.job_id = ?').get(jobId)
  }

  // ---- sites that refused during a job: kept, so the job leaves them alone after a restart
  refusedSites(jobId) { return Object.fromEntries(this.db.prepare('SELECT origin, reason FROM job_sites WHERE job_id = ?').all(jobId).map(r => [r.origin, r.reason])) }
  addRefusedSite(jobId, origin, reason) { this.db.prepare('INSERT OR IGNORE INTO job_sites (job_id, origin, reason) VALUES (?,?,?)').run(jobId, origin, reason) }

  // ---- papers for the rows of a sheet of studies
  // a row's outcome, and (got or already in the library) the link from the row to its document, with the item done,
  // in one transaction, so a restart never leaves a row half recorded
  recordPaper(item, f) {
    this.tx(() => {
      this.db.prepare(`INSERT OR REPLACE INTO paper_finds (job_id, item_id, sheet_doc_id, row, title, doi, doi_from, outcome, source, url, doc_id, reason, ref, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(item.job_id, item.id, item.doc_id, item.row, f.title ?? null, f.doi ?? null, f.doi_from ?? null, f.outcome,
        f.source ?? null, f.url ?? null, f.doc_id ?? null, f.reason ?? null, f.ref ?? null, now())
      if (f.doc_id) this.linkStudy(item.doc_id, item.row, f.doc_id, f.doi, item.job_id)
      const got = f.outcome === 'got' || f.outcome === 'got_access'
      const status = got ? 'done' : f.outcome === 'in_library' ? 'skipped' : 'failed'
      this.finishItem(item.id, status, got ? null : f.reason, f.seconds ?? null)
    })
  }
  linkStudy(sheetDocId, row, docId, doi, jobId) {
    this.db.prepare('INSERT OR IGNORE INTO study_papers (sheet_doc_id, row, doc_id, doi, job_id, created_at) VALUES (?,?,?,?,?,?)').run(sheetDocId, row, docId, doi ?? null, jobId ?? null, now())
  }
  // the document already linked to a row, or to a paper with this DOI (from any sheet)
  studyDoc(sheetDocId, row) { return this.db.prepare('SELECT * FROM study_papers WHERE sheet_doc_id = ? AND row = ? ORDER BY created_at LIMIT 1').get(sheetDocId, row) || null }
  docForDoi(doi) { return doi ? this.db.prepare('SELECT * FROM study_papers WHERE doi = ? ORDER BY created_at LIMIT 1').get(doi) || null : null }
  // the reference an earlier row with this DOI kept, or null
  refForDoi(doi) {
    const r = doi ? this.db.prepare('SELECT ref FROM paper_finds WHERE doi = ? AND ref IS NOT NULL ORDER BY id DESC LIMIT 1').get(doi) : null
    try { return r ? JSON.parse(r.ref) : null } catch { return null }
  }
  // a paper search's rows: every item with its outcome (none yet while it waits)
  paperFinds(jobId) {
    return this.db.prepare(`SELECT i.id AS item_id, i.row, i.label, i.status, i.doc_id AS sheet_doc_id, f.title, f.doi, f.doi_from, f.outcome, f.source, f.url, f.doc_id, f.reason, f.ref
      FROM job_items i LEFT JOIN paper_finds f ON f.item_id = i.id WHERE i.job_id = ? ORDER BY i.id`).all(jobId)
  }

  // ---- stories (lib/research/stories.mjs)
  // a search's stories, its record and its item done, in one transaction, so a restart never leaves a search half
  // recorded. stories: [{ kind, title, source, date, authors, url, doi, pmid, summary, summary_from, ref }]. A story
  // already in the project (the same DOI, PubMed id or address) keeps its row; fields it lacks are filled. new: first
  // found by this run (first_job_id), which holds when the run carries on after a restart.
  recordStorySearch(item, run, stories) {
    return this.tx(() => {
      const at = now(), byId = new Map()
      const find = this.db.prepare(`SELECT * FROM stories WHERE (? IS NOT NULL AND doi = ?) OR (? IS NOT NULL AND pmid = ?) OR (? IS NOT NULL AND url = ?)
        ORDER BY (doi = ?) DESC, (pmid = ?) DESC, id LIMIT 1`)
      const ins = this.db.prepare(`INSERT INTO stories (kind, title, source, date, authors, url, doi, pmid, summary, summary_from, ref, first_job_id, first_found_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      const fill = this.db.prepare(`UPDATE stories SET url = coalesce(url, ?), doi = coalesce(doi, ?), pmid = coalesce(pmid, ?), source = coalesce(source, ?),
        date = coalesce(date, ?), summary = CASE WHEN coalesce(summary, '') = '' THEN ? ELSE summary END,
        summary_from = CASE WHEN coalesce(summary, '') = '' THEN ? ELSE summary_from END, ref = ?, authors = coalesce(authors, ?) WHERE id = ?`)
      const link = this.db.prepare('INSERT OR IGNORE INTO story_finds (story_id, job_id, search_n, date, found_at) VALUES (?,?,?,?,?)')
      for (const s of stories) {
        const authors = s.authors?.length ? JSON.stringify(s.authors) : null
        const old = find.get(s.doi ?? null, s.doi ?? null, s.pmid ?? null, s.pmid ?? null, s.url ?? null, s.url ?? null, s.doi ?? null, s.pmid ?? null)
        let id, isNew
        if (old) {
          let ref = old.ref
          if (s.ref) {                     // the reference kept first stays; a later one fills what it lacked
            const r = old.ref ? JSON.parse(old.ref) : {}
            for (const [k, v] of Object.entries(s.ref)) if (v != null && v !== '' && !(Array.isArray(v) && !v.length) && (r[k] == null || r[k] === '' || (Array.isArray(r[k]) && !r[k].length))) r[k] = v
            ref = JSON.stringify(r)
          }
          fill.run(s.url ?? null, s.doi ?? null, s.pmid ?? null, s.source ?? null, s.date ?? null, s.summary ?? null, s.summary ? s.summary_from : null, ref ?? null, authors, old.id)
          id = old.id; isNew = old.first_job_id === item.job_id
        } else {
          id = Number(ins.run(s.kind, s.title, s.source ?? null, s.date ?? null, authors, s.url ?? null, s.doi ?? null, s.pmid ?? null, s.summary ?? null,
            s.summary ? s.summary_from : null, s.ref ? JSON.stringify(s.ref) : null, item.job_id, at).lastInsertRowid)
          isNew = true
        }
        link.run(id, item.job_id, item.row, s.date ?? null, at)
        byId.set(id, { date: s.date, isNew })
      }
      const days = Object.fromEntries((run.days || []).map(d => [d, { found: 0, new: 0 }]))
      for (const { date, isNew } of byId.values()) {
        const d = days[date] ??= { found: 0, new: 0 }
        d.found++; if (isNew) d.new++
      }
      const found = byId.size, fresh = [...byId.values()].filter(x => x.isNew).length
      this.db.prepare(`INSERT OR REPLACE INTO story_runs (job_id, search_n, label, service, search, status, reason, note, total, found, new, by_day, finished_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(item.job_id, item.row, run.search.label, run.search.service, JSON.stringify(run.search), run.status, run.reason ?? null,
        run.note ?? null, run.total ?? null, found, fresh, JSON.stringify(days), at)
      this.finishItem(item.id, run.status === 'done' ? 'done' : 'failed', run.reason ?? null, run.seconds ?? null)
      return { found, new: fresh }
    })
  }
  storyRuns(jobId) {
    return this.db.prepare('SELECT * FROM story_runs WHERE job_id = ? ORDER BY search_n').all(jobId)
      .map(r => ({ ...r, search: JSON.parse(r.search), by_day: r.by_day ? JSON.parse(r.by_day) : {} }))
  }
  // stories, each with the searches that found it ([{ job_id, search_n, label, service, date, found_at }])
  #withFinds(rows) {
    const finds = this.db.prepare(`SELECT f.job_id, f.search_n, r.label, r.service, f.date, f.found_at FROM story_finds f
      LEFT JOIN story_runs r ON r.job_id = f.job_id AND r.search_n = f.search_n WHERE f.story_id = ? ORDER BY f.found_at, f.job_id, f.search_n`)
    return rows.map(s => ({ ...s, authors: s.authors ? JSON.parse(s.authors) : [], ref: s.ref ? JSON.parse(s.ref) : null, found_by: finds.all(s.id) }))
  }
  storiesOfJob(jobId) {
    return this.#withFinds(this.db.prepare('SELECT s.* FROM stories s WHERE s.id IN (SELECT story_id FROM story_finds WHERE job_id = ?) ORDER BY s.date DESC, s.id').all(jobId))
  }
  storiesBetween(since, until) {
    return this.#withFinds(this.db.prepare('SELECT * FROM stories WHERE date BETWEEN ? AND ? ORDER BY date DESC, id').all(since, until))
  }
  story(id) { const s = this.db.prepare('SELECT * FROM stories WHERE id = ?').get(Number(id)); return s ? this.#withFinds([s])[0] : null }
  // one page from the open web, kept by its address (keepPage): { id, isNew }. The same address, asked for or arrived
  // at, is one story; a page already kept keeps its row and its text.
  keepPageStory(p) {
    return this.tx(() => {
      const old = this.db.prepare('SELECT id FROM stories WHERE url IN (?, ?) ORDER BY id LIMIT 1').get(p.asked, p.url)
      if (old) return { id: old.id, isNew: false }
      const id = Number(this.db.prepare(`INSERT INTO stories (kind, title, source, date, authors, url, summary, summary_from, first_job_id, first_found_at)
        VALUES ('page',?,?,?,?,?,?,?,NULL,?)`).run(p.title, p.source ?? null, p.date ?? null, p.authors?.length ? JSON.stringify(p.authors) : null, p.url, p.text, 'the page itself', now()).lastInsertRowid)
      return { id, isNew: true }
    })
  }

  // ---- the library
  fileBySha(sha) { return this.db.prepare('SELECT id, filename FROM files WHERE sha256 = ?').get(sha) || null }
  addFile({ sha256, filename, mime, data }) {
    return Number(this.db.prepare('INSERT INTO files (sha256, filename, mime, size, data, created_at) VALUES (?,?,?,?,?,?)')
      .run(sha256, filename, mime, data.length, data, now()).lastInsertRowid)
  }
  file(id) { return this.db.prepare('SELECT * FROM files WHERE id = ?').get(Number(id)) || null }
  addUpload(by, summary, details) {
    return Number(this.db.prepare('INSERT INTO uploads (by_name, created_at, summary, details) VALUES (?,?,?,?)').run(by, now(), summary, JSON.stringify(details)).lastInsertRowid)
  }
  uploads(limit = 20) { return this.db.prepare('SELECT * FROM uploads ORDER BY id DESC LIMIT ?').all(limit).map(u => ({ ...u, details: JSON.parse(u.details) })) }
  // ---- the Reviewer's reviews and the samples they follow (lib/reviewer/report.mjs, lib/reviewer/samples.mjs)
  reviewSamples() { return this.db.prepare('SELECT * FROM review_samples ORDER BY id DESC').all() }
  addReviewSample(r) { return Number(this.db.prepare('INSERT INTO review_samples (filename, text, words, created_by, created_at) VALUES (?,?,?,?,?)').run(r.filename, r.text, r.words, r.created_by ?? null, now()).lastInsertRowid) }
  removeReviewSample(id) { return this.db.prepare('DELETE FROM review_samples WHERE id = ?').run(Number(id)).changes > 0 }
  reviewReports() { return this.db.prepare('SELECT * FROM review_reports ORDER BY n DESC').all().map(r => ({ ...r, not_found: JSON.parse(r.not_found) })) }
  reviewReport(n) { const r = this.db.prepare('SELECT * FROM review_reports WHERE n = ?').get(Number(n)); return r ? { ...r, not_found: JSON.parse(r.not_found) } : null }
  addReviewReport(r) {
    return this.tx(() => {
      const n = this.db.prepare('SELECT coalesce(max(n), 0) + 1 AS n FROM review_reports').get().n
      this.db.prepare('INSERT INTO review_reports (n, paper_doc_id, paper_title, review, notes, added, form, not_found, job_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .run(n, r.paper_doc_id ?? null, r.paper_title ?? null, r.review, r.notes ?? null, r.added ?? null, r.form, JSON.stringify(r.not_found || []), r.job_id ?? null, r.created_by ?? null, now())
      return n
    })
  }
  // ---- the Reviewer (lib/reviewer/citations.mjs). Each step's rows replace that step's and every later step's.
  reviewPaper() { const v = this.get('review_paper')?.value; return v ? this.document(v) : null }
  setReviewPaper(docId, by) { this.set('review_paper', String(docId), by) }
  setReviewRefs(rows) {
    this.tx(() => {
      this.db.exec('DELETE FROM review_checks; DELETE FROM review_cite_refs; DELETE FROM review_cites; DELETE FROM review_refs')
      const ins = this.db.prepare('INSERT INTO review_refs (n, label, text, title, authors, year, venue, doi, bib_key, source, sheet_row, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      rows.forEach((r, i) => ins.run(r.n ?? i + 1, String(r.label), String(r.text), r.title ?? null, JSON.stringify(r.authors || []), r.year == null ? null : String(r.year),
        r.venue ?? null, r.doi ?? null, r.bib_key ?? null, r.source ?? null, r.sheet_row ?? null, now()))
    })
  }
  reviewRefs() { return this.db.prepare('SELECT * FROM review_refs ORDER BY n').all().map(r => ({ ...r, authors: JSON.parse(r.authors || '[]') })) }
  setReviewRefRows(rows) { const u = this.db.prepare('UPDATE review_refs SET sheet_row = ? WHERE n = ?'); this.tx(() => { for (const r of rows) u.run(r.sheet_row, r.n) }) }
  setReviewCites(list) {
    this.tx(() => {
      this.db.exec('DELETE FROM review_checks; DELETE FROM review_cite_refs; DELETE FROM review_cites')
      this.insertCites(list)
    })
  }
  // adds sentences; one already there (an overlap page read twice) keeps its row and gains any new links
  addReviewCites(list) { this.tx(() => this.insertCites(list)) }
  // one sentence is one row whatever its punctuation and spacing (letters and digits compared), as the quote check reads it
  insertCites(list) {
    const key = t => String(t).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
    const ins = this.db.prepare('INSERT INTO review_cites (page, sentence, chunk, quote_status) VALUES (?,?,?,?) ON CONFLICT (page, sentence) DO NOTHING RETURNING id')
    const onPage = this.db.prepare('SELECT id, sentence FROM review_cites WHERE page = ?')
    const link = this.db.prepare(`INSERT INTO review_cite_refs (cite_id, ref_n, marker, link) VALUES (?,?,?,?)
      ON CONFLICT (cite_id, ref_n) DO UPDATE SET marker = excluded.marker, link = excluded.link WHERE excluded.link = 'ok' AND review_cite_refs.link <> 'ok'`)
    for (const c of list) {
      const page = Number(c.page), k = key(c.sentence)
      const row = onPage.all(page).find(r => key(r.sentence) === k) || ins.get(page, String(c.sentence), c.chunk ?? null, c.quote_status ?? null)
      for (const r of c.refs || []) link.run(row.id, Number(r.n), r.marker ?? null, r.link)
    }
  }
  reviewCites() {
    const refs = this.db.prepare('SELECT * FROM review_cite_refs ORDER BY ref_n').all()
    return this.db.prepare('SELECT * FROM review_cites ORDER BY page, id').all().map(c => ({ ...c, refs: refs.filter(r => r.cite_id === c.id).map(({ cite_id, ref_n, ...r }) => ({ n: ref_n, ...r })) }))
  }
  setReviewChecks(rows, { only = null } = {}) {
    this.tx(() => {
      if (only) { const d = this.db.prepare('DELETE FROM review_checks WHERE ref_n = ?'); for (const n of only) d.run(n) }
      else this.db.exec('DELETE FROM review_checks')
      const ins = this.db.prepare('INSERT OR REPLACE INTO review_checks (cite_id, ref_n, verdict, quote, quote_page, quote_status, note, doc_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      for (const r of rows) ins.run(r.cite_id, r.ref_n, r.verdict, r.quote ?? null, r.quote_page ?? null, r.quote_status ?? null, r.note ?? null, r.doc_id ?? null, now())
    })
  }
  reviewChecks() { return this.db.prepare('SELECT * FROM review_checks ORDER BY cite_id, ref_n').all() }
  // one row per citing sentence and reference, for the result table and its CSV
  reviewTable() {
    return this.db.prepare(`SELECT c.id AS cite_id, c.page, c.sentence, c.quote_status AS sentence_status, l.ref_n, l.marker, l.link,
        r.label, r.title, r.doi, k.verdict, k.quote, k.quote_page, k.quote_status, k.note, k.doc_id
      FROM review_cites c JOIN review_cite_refs l ON l.cite_id = c.id JOIN review_refs r ON r.n = l.ref_n
      LEFT JOIN review_checks k ON k.cite_id = c.id AND k.ref_n = l.ref_n ORDER BY c.page, c.id, l.ref_n`).all()
  }
  addDocument(d) {
    return Number(this.db.prepare(`INSERT INTO documents (file_id, upload_id, kind, title, filename, sheet, pages, words, status, note, sheet_table, columns, created_at, source_url, job_id)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(d.file_id ?? null, d.upload_id ?? null, d.kind, d.title, d.filename, d.sheet ?? null, d.pages || 0, d.words || 0,
      d.status, d.note ?? null, d.sheet_table ?? null, d.columns ? JSON.stringify(d.columns) : null, now(), d.source_url ?? null, d.job_id ?? null).lastInsertRowid)
  }
  updateDocument(id, fields) {
    const keys = Object.keys(fields)
    this.db.prepare(`UPDATE documents SET ${keys.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map(k => fields[k]), id)
  }
  addPage(docId, page, text) {
    const words = (text.match(/\S+/g) || []).length
    this.db.prepare('INSERT INTO pages (doc_id, page, text, words) VALUES (?,?,?,?)').run(docId, page, text, words)
    return words
  }
  documents() { return this.db.prepare('SELECT * FROM documents ORDER BY id DESC').all() }
  document(id) { return this.db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(id)) || null }
  page(docId, n) { return this.db.prepare('SELECT * FROM pages WHERE doc_id = ? AND page = ?').get(Number(docId), Number(n)) || null }
  pagesOf(docId) { return this.db.prepare('SELECT page, text, words FROM pages WHERE doc_id = ? ORDER BY page').all(Number(docId)) }
  counts() {
    return this.db.prepare(`SELECT (SELECT count(*) FROM documents WHERE kind = 'pdf') AS pdfs, (SELECT count(*) FROM documents WHERE kind = 'table') AS tables,
      (SELECT count(*) FROM documents WHERE kind = 'web') AS webs,
      (SELECT coalesce(sum(pages), 0) FROM documents WHERE kind = 'pdf') AS pages, (SELECT coalesce(sum(pages), 0) FROM documents WHERE kind = 'table') AS rows,
      (SELECT count(*) FROM documents WHERE status IN ('no_text', 'failed')) AS unreadable`).get()
  }
  // keyword search over every page and row. The query is taken as plain words (each matched as a prefix-free term).
  search(q, limit = 30) {
    const match = ftsQuery(q)
    if (!match) return { total: 0, hits: [] }
    const total = this.db.prepare('SELECT count(*) AS n FROM pages_fts WHERE pages_fts MATCH ?').get(match).n
    const hits = this.db.prepare(`SELECT p.doc_id, p.page, d.title, d.kind, snippet(pages_fts, 0, '\u0001', '\u0002', '…', 24) AS snippet
      FROM pages_fts f JOIN pages p ON p.id = f.rowid JOIN documents d ON d.id = p.doc_id WHERE pages_fts MATCH ? ORDER BY f.rank LIMIT ?`).all(match, limit)
    return { total, hits }
  }

  // a consistent copy of the whole file, for download. The caller deletes it.
  snapshot() {
    const out = path.join(os.tmpdir(), `casbs-project-${this.pid}-${crypto.randomBytes(6).toString('hex')}.db`)
    this.db.prepare('VACUUM INTO ?').run(out)
    // without the copies of notes for the developers (lib/notes.mjs): each is for the one who took its note
    const copy = new DatabaseSync(out)
    try { copy.exec('DELETE FROM dev_copies; VACUUM') } finally { copy.close() }
    return out
  }
}

// plain words to an FTS5 query: each word quoted, all of them required
export function ftsQuery(q) {
  const words = String(q || '').normalize('NFKC').match(/[\p{L}\p{N}]+/gu) || []
  return words.slice(0, 20).map(w => `"${w}"`).join(' ')
}
