// The one SQLite file. The schema is a numbered list of migrations: each runs once, in order, inside a transaction,
// and PRAGMA user_version records how far this file has come. Add a migration at the end; never edit one that has run.
import { DatabaseSync } from 'node:sqlite'
import { DB_FILE } from './config.mjs'
import { suggestHandle, slugFrom } from './names.mjs'

const MIGRATIONS = [
  // 1: accounts, sessions, sign-in failures, password resets, teams, members, invitations
  `
  CREATE TABLE users (
    id              INTEGER PRIMARY KEY,
    email           TEXT NOT NULL UNIQUE,              -- stored lower-cased
    name            TEXT NOT NULL,
    password_salt   TEXT NOT NULL,
    password_hash   TEXT NOT NULL,
    fellowship_year TEXT,                               -- e.g. 2026-27, optional
    affiliation     TEXT,                               -- optional, checked later
    status          TEXT NOT NULL DEFAULT 'active',     -- active; later also pending / refused once affiliation is checked
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE TABLE sessions (
    id           INTEGER PRIMARY KEY,
    token_hash   TEXT NOT NULL UNIQUE,                  -- SHA-256 of the cookie's token; the token itself is never stored
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    csrf         TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    last_used_at TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    user_agent   TEXT,
    ip           TEXT,
    flash        TEXT                                   -- one message shown on the next page, then cleared
  );
  CREATE INDEX sessions_user ON sessions(user_id);
  CREATE TABLE login_failures (
    id    INTEGER PRIMARY KEY,
    email TEXT,
    ip    TEXT,
    at    INTEGER NOT NULL                              -- ms since epoch
  );
  CREATE INDEX login_failures_email ON login_failures(email, at);
  CREATE INDEX login_failures_ip ON login_failures(ip, at);
  CREATE TABLE password_resets (
    id         INTEGER PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at    TEXT
  );
  CREATE TABLE teams (
    id         INTEGER PRIMARY KEY,
    public_id  TEXT NOT NULL UNIQUE,                    -- the id in URLs, random
    name       TEXT NOT NULL,
    owner_id   INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL
  );
  CREATE TABLE team_members (
    team_id   INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role      TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    joined_at TEXT NOT NULL,
    PRIMARY KEY (team_id, user_id)
  );
  CREATE INDEX team_members_user ON team_members(user_id);
  CREATE TABLE invitations (
    id           INTEGER PRIMARY KEY,
    token_hash   TEXT NOT NULL UNIQUE,
    team_id      INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    email        TEXT,                                  -- when set, only this address can use it
    created_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    used_at      TEXT,
    used_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    withdrawn_at TEXT
  );
  CREATE INDEX invitations_team ON invitations(team_id);
  `,
  // 2: Researcher. Each project's own data (library, conversations, artifacts) is in its own file under
  // projects/<public_id>/project.db; this file holds only the project's row, its members, its settings and the usage
  // ledger. Owners (the suite's owners) come from CASBS_AGENTS_OWNERS.
  `
  ALTER TABLE users ADD COLUMN claude_limit INTEGER NOT NULL DEFAULT 100000000;   -- Claude tokens a month
  CREATE TABLE projects (
    id             INTEGER PRIMARY KEY,
    public_id      TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    owner_id       INTEGER NOT NULL REFERENCES users(id),
    -- for each step: 'claude' or 'inkling'
    step_conversation TEXT NOT NULL DEFAULT 'claude',
    step_sources      TEXT NOT NULL DEFAULT 'claude',
    step_reading      TEXT NOT NULL DEFAULT 'inkling',
    step_analysis     TEXT NOT NULL DEFAULT 'claude',
    step_artifacts    TEXT NOT NULL DEFAULT 'claude',
    -- set by an owner only
    claude_model   TEXT NOT NULL DEFAULT 'claude-opus-5-5',
    claude_effort  TEXT NOT NULL DEFAULT 'medium',
    claude_set_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    claude_set_at  TEXT,
    created_at     TEXT NOT NULL
  );
  CREATE TABLE project_members (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('owner', 'member')),
    added_at   TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );
  CREATE INDEX project_members_user ON project_members(user_id);
  -- every Claude call, from the API's usage
  CREATE TABLE usage (
    id            INTEGER PRIMARY KEY,
    user_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
    project_id    INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    step          TEXT NOT NULL,                  -- conversation, sources, reading, analysis, artifacts
    model         TEXT NOT NULL,
    input_tokens  INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    cache_write_tokens INTEGER NOT NULL DEFAULT 0,
    cache_read_tokens  INTEGER NOT NULL DEFAULT 0,
    month         TEXT NOT NULL,                  -- YYYY-MM in Pacific time
    at            TEXT NOT NULL
  );
  CREATE INDEX usage_user_month ON usage(user_id, month);
  CREATE INDEX usage_project ON usage(project_id);
  -- jobs estimated over the approval size wait here for an owner (collecting and reading jobs fill it later)
  CREATE TABLE jobs (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER REFERENCES projects(id) ON DELETE CASCADE,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    kind        TEXT NOT NULL,                    -- e.g. collect, read
    description TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL,
    status      TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'approved', 'declined', 'running', 'done', 'failed')),
    decided_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at  TEXT,
    created_at  TEXT NOT NULL
  );
  CREATE INDEX jobs_status ON jobs(status);
  `,
  // 3: addresses (docs/RESEARCHER.md, "Addresses"): a handle per person, a slug per project unique for its owner, and
  // the names they had before, which keep redirecting and stay reserved for their owner. Existing accounts get a
  // handle from their first name; existing projects a slug from their name.
  d => {
    d.exec(`ALTER TABLE users ADD COLUMN handle TEXT;
      ALTER TABLE projects ADD COLUMN slug TEXT;
      CREATE TABLE former_names (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL CHECK (kind IN ('handle', 'slug')),
        user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,       -- the person, or the project's owner
        project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,             -- for a slug
        name       TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX former_names_name ON former_names(kind, name);`)
    const taken = new Set()
    for (const u of d.prepare('SELECT id, name FROM users ORDER BY id').all()) {
      const h = suggestHandle(u.name, x => taken.has(x))
      taken.add(h)
      d.prepare('UPDATE users SET handle = ? WHERE id = ?').run(h, u.id)
    }
    const slugs = new Map()
    for (const p of d.prepare('SELECT id, name, owner_id FROM projects ORDER BY id').all()) {
      const mine = slugs.get(p.owner_id) || new Set(); slugs.set(p.owner_id, mine)
      const s = slugFrom(p.name, x => mine.has(x))
      mine.add(s)
      d.prepare('UPDATE projects SET slug = ? WHERE id = ?').run(s, p.id)
    }
    d.exec(`CREATE UNIQUE INDEX users_handle ON users(handle);
      CREATE UNIQUE INDEX projects_owner_slug ON projects(owner_id, slug);`)
  },
  // 4 (slices C and D): jobs a person can leave running: collecting sources from the web, reading every source with
  // a model. The table from migration 2 was never used (no rows), so it is replaced. A job is waiting (for an owner,
  // when its estimate passes APPROVAL_TOKENS), queued, running, then done or failed; or declined, or cancelled. Its
  // items (what it fetches or reads) are in the project's own file, job_items. lane says which queue runs it: one job
  // at a time per lane for the whole site (web, inkling, claude).
  `
  DROP TABLE jobs;
  CREATE TABLE jobs (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,                 -- its number in the project: /<person>/<project>/jobs/<n>
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,   -- whose request (metered to them)
    conversation_id INTEGER,                          -- in the project's file; the report goes there
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'read')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,                             -- the model that reads, for read jobs
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,                    -- JSON, as the agent asked for it
    estimate_tokens INTEGER NOT NULL DEFAULT 0,       -- Claude tokens; 0 for web and Inkling
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,                             -- measured on the job's own first items
    report          TEXT,                             -- in plain words, written by the code when it ends
    reported        INTEGER NOT NULL DEFAULT 0,       -- 1 once the agent has told the conversation
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 5: a third kind of job, "make": an output (table, chart, document, page) made by Inkling 2 Mini when the
  // project has "analysis" or "charts and pages" set to it. Nothing points at jobs, so the table is rebuilt in place.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'read', 'make')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 6: the look each person chose (house, light, dark; empty means the default, House)
  `ALTER TABLE users ADD COLUMN theme TEXT;`,
  // 7: a fourth kind of job, "papers": finding the papers for the rows of a sheet of studies (lib/research/papers.mjs).
  // Rebuilt in place as in 5.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'read', 'make')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 8: keys a project's members entered for a service (an API key: Elsevier's, for the paper search). Here, not in the
  // project's own file, because members can download that file. Never sent to a model, never logged, shown as its
  // last four characters only (lib/keys.mjs).
  `
  CREATE TABLE project_keys (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    service    TEXT NOT NULL,                 -- lower case, e.g. elsevier
    name       TEXT NOT NULL,                 -- as shown, e.g. Elsevier
    secret     TEXT NOT NULL,
    added_by   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    added_at   TEXT NOT NULL,
    PRIMARY KEY (project_id, service)
  );
  `,
  // 9: what kind of agent a project is for (TYPES in lib/projects.mjs); every project before this is Researcher's
  `
  ALTER TABLE projects ADD COLUMN type TEXT NOT NULL DEFAULT 'researcher';
  `,
  // 10: a fifth kind of job, "stories": a story search over approved searches and a window of dates (Fideaux,
  // lib/research/stories.mjs). Rebuilt in place as in 5.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 11: every email a person sent themselves from Reporter ("Email it to me"), for the limit per hour across the site
  // (MAIL_PER_HOUR in lib/config.mjs). Only who and when; what was sent stays in the project.
  `
  CREATE TABLE mail_sent (
    id      INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    sent_at TEXT NOT NULL
  );
  CREATE INDEX mail_sent_user ON mail_sent(user_id, sent_at);
  `,
  // 12: the Reviewer's jobs (lib/reviewer/citations.mjs): listing a paper's references, finding the sentences that
  // cite them, checking each against the cited paper. Rebuilt in place as in 5.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 13: coding documents (lib/coding/; Luke, Dec 17: "the coding includes writing code that fires off a set of
  // structured calls to Claude"): a seventh kind of job, "code", one call to Claude per row. Rebuilt in place as in 5.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 14: fetching from a list of addresses (lib/research/fetchlist.mjs, a Fideaux job; Luke, Dec 17: "in effect an
  // extension of fideaux"): job kind "fetchlist". Rebuilt in place as in 13.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code', 'fetchlist')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // 15: Reporter's schedule (lib/reporter/schedule.mjs; Bart, Dec 17: "A SCHEDULE is a critical part of the process:
  // users needs to say what it wants it to be, and then content analysis needs to consider that, and then a crontab
  // or similar scheduler needs to be set up"). One schedule per project; one run per project and date, claimed before
  // anything is made, so an edition is never made or sent twice; job kind "edition". Jobs rebuilt in place as in 14.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code', 'fetchlist', 'edition')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  CREATE TABLE schedules (
    project_id      INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- who set it: the edition is emailed to them
    conversation_id INTEGER,                     -- where it was set: the edition is written there
    days            TEXT NOT NULL,               -- JSON: the days of the week it comes out, 0 = Sunday
    time            TEXT NOT NULL,               -- HH:MM, in tz
    tz              TEXT NOT NULL,               -- an IANA time zone, e.g. America/Los_Angeles
    status          TEXT NOT NULL CHECK (status IN ('active', 'paused', 'stopped')),
    paused_why      TEXT,                        -- 'failures' when it paused itself; null when a person paused it
    failures        INTEGER NOT NULL DEFAULT 0,  -- failed editions in a row
    from_at         TEXT NOT NULL,               -- set or resumed then: nothing due before counts
    set_by          TEXT NOT NULL,
    changed_by      TEXT,
    created_at      TEXT NOT NULL,
    changed_at      TEXT NOT NULL
  );
  CREATE TABLE schedule_runs (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    date            TEXT NOT NULL,               -- the edition's day, in the schedule's zone
    due_at          TEXT NOT NULL,
    since           TEXT NOT NULL,               -- the period it covers, both days included
    until           TEXT NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    status          TEXT NOT NULL CHECK (status IN ('running', 'sent', 'empty', 'failed', 'missed', 'held')),
    step            TEXT,                        -- running: search, writing, sending
    tries           INTEGER NOT NULL DEFAULT 0,  -- times the writing was started
    writing_from    TEXT,                        -- when the writing last started: pages kept since may go in
    job_id          INTEGER,
    stories_job_id  INTEGER,
    edition_n       INTEGER,
    reason          TEXT,                        -- why no edition came, in plain words
    claimed_at      TEXT NOT NULL,
    finished_at     TEXT,
    UNIQUE (project_id, date)
  );
  CREATE INDEX schedule_runs_claimed ON schedule_runs(claimed_at);
  `,
  // 16: News Check (lib/newscheck/; Bart, Dec 18). newscheck_keys: the key a project's Chrome extension sends, kept
  // only as its SHA-256 and its last four characters (shown once when made). newscheck_daily: a project's daily briefs on
  // the day's trending stories, on or off, metered to the member who turned them on; the day of the last run, claimed
  // before the job starts so a day runs once. Job kind "trending". Jobs rebuilt in place as in 14.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code', 'fetchlist', 'edition', 'trending')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  CREATE TABLE newscheck_keys (
    project_id  INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    hash        TEXT NOT NULL,
    last4       TEXT NOT NULL,
    created_by  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at  TEXT NOT NULL,
    used_at     TEXT
  );
  CREATE TABLE newscheck_daily (
    project_id  INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_day    TEXT,
    set_at      TEXT NOT NULL
  );
  `,
  // 17: Bart, Dec 18: "Add an editor role, so people other than the owner can contribute to the repository of checked
  // stories", and "an optional network switch to Builder: off by default". project_members gets the role editor (the
  // table rebuilt in place, since its CHECK cannot be altered). box_network: a Builder project whose computer has the
  // network on (lib/builder/network.mjs); no row is off. app: a folder of apps/ the server installs into the computer and
  // keeps running (null: the project's own /work/serve). News Check left the server the same day: newscheck_keys and
  // newscheck_daily stay only for ops/move-newscheck.mjs, which carries them into the project's own file.
  `
  CREATE TABLE project_members_new (
    project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'member')),
    added_at   TEXT NOT NULL,
    PRIMARY KEY (project_id, user_id)
  );
  INSERT INTO project_members_new SELECT project_id, user_id, role, added_at FROM project_members;
  DROP TABLE project_members;
  ALTER TABLE project_members_new RENAME TO project_members;
  CREATE INDEX project_members_user ON project_members(user_id);
  CREATE TABLE box_network (
    project_id  INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
    app         TEXT,
    set_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    set_at      TEXT NOT NULL
  );
  `,
  // 18: refreshing the FDA study (lib/research/fdastudy.mjs, a Fideaux job; Bart, Dec 18: "make them run through Fideaux,
  // so a later refresh of the data ... runs from the Workshop project"): job kind "fdarefresh". Jobs rebuilt in place as in 14.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code', 'fetchlist', 'edition', 'trending', 'fdarefresh')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,

  // Opus 5.6 and Sonnet 5.6 take the place of 5.5 (Bart, Dec 21, 2026): projects on the 5.5 models move, others stay.
  // A new project's model is DEFAULT_MODEL in projects.mjs, not the column's default.
  `
  UPDATE projects SET claude_model = 'claude-opus-5-6' WHERE claude_model = 'claude-opus-5-5';
  UPDATE projects SET claude_model = 'claude-sonnet-5-6' WHERE claude_model = 'claude-sonnet-5-5';
  `,

  // A Builder project's code changed from outside the site (lib/builder/outside.mjs; Bart, Dec 22): what a command of
  // server.mjs asks the running server to do, until it is answered. Never kept: the command deletes its row.
  `
  CREATE TABLE box_requests (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('put', 'download')),
    args        TEXT NOT NULL,
    data        BLOB,
    asked_at    TEXT NOT NULL,
    done_at     TEXT,
    ok          INTEGER,
    result      TEXT
  );
  `,
  // Teams are gone and a project's members are invited by email (lib/invitations.mjs; Bart, Dec 23: "get rid of the
  // concept of teams ... liven up the concept of members"). Nobody had made a team or an invitation on the live site.
  // edition_copies: the members besides the one who gets a newsletter's editions who get each by email too; a row goes
  // with the membership. mail_sent says what was sent, for the limits: an edition a person sent themselves, or an invitation.
  `
  DROP TABLE invitations;
  DROP TABLE team_members;
  DROP TABLE teams;
  CREATE TABLE invitations (
    id           INTEGER PRIMARY KEY,
    token_hash   TEXT NOT NULL UNIQUE,
    project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    email        TEXT NOT NULL,                         -- only this address can use it
    role         TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'editor')),
    created_by   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at   TEXT NOT NULL,
    expires_at   TEXT NOT NULL,
    used_at      TEXT,
    withdrawn_at TEXT
  );
  CREATE INDEX invitations_project ON invitations(project_id);
  CREATE TABLE edition_copies (
    project_id INTEGER NOT NULL,
    user_id    INTEGER NOT NULL,
    PRIMARY KEY (project_id, user_id),
    FOREIGN KEY (project_id, user_id) REFERENCES project_members(project_id, user_id) ON DELETE CASCADE
  );
  ALTER TABLE mail_sent ADD COLUMN kind TEXT NOT NULL DEFAULT 'edition';
  `,
  // 22: an edition that could not be made is tried again until its day is over (lib/reporter/schedule.mjs; Bart, Dec 23,
  // of a limit of 20 searches that stopped a newsletter: "that is a TERRIBLE BUG to have some limit that just breaks the
  // entire thing, unbeknownst at due to no fault by the user"). schedule_runs: fails, the tries that did not make it;
  // try_at, when the next one is; noticed, what its readers were told by email ('late', 'none'). A newsletter no longer
  // pauses itself, so those that did are on again. A day lost to that limit is tried again if it is not over.
  `
  ALTER TABLE schedule_runs ADD COLUMN fails INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE schedule_runs ADD COLUMN try_at TEXT;
  ALTER TABLE schedule_runs ADD COLUMN noticed TEXT;
  UPDATE schedule_runs SET noticed = 'none' WHERE status <> 'running';
  UPDATE schedules SET status = 'active', paused_why = NULL, failures = 0 WHERE paused_why = 'failures';
  UPDATE schedule_runs SET status = 'running', step = 'search', finished_at = NULL, try_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE status = 'failed' AND reason LIKE '%one run takes at most%';
  `,
  // 23: when each person last did something here (seen in lib/auth.mjs), for "Active users" on Site admin (Bart, Dec 24).
  // Until they come back it is when their newest session was last used.
  `
  ALTER TABLE users ADD COLUMN seen_at TEXT;
  UPDATE users SET seen_at = (SELECT max(last_used_at) FROM sessions WHERE user_id = users.id);
  `,
  // 24: someone with no session left was here at least when they made their account
  `
  UPDATE users SET seen_at = created_at WHERE seen_at IS NULL;
  `,
  // 25: the pages Builder projects have on the public web (lib/builder/publish.mjs; Bart, Dec 24). name: the last part of the
  // address; path: what was published, a page or a folder of the project. A row without a project is one to take off the web.
  `
  CREATE TABLE web_pages (
    name       TEXT PRIMARY KEY,
    project_id INTEGER UNIQUE REFERENCES projects(id) ON DELETE SET NULL,
    path       TEXT,
    files      INTEGER,
    bytes      INTEGER,
    by_name    TEXT,
    at         TEXT
  );
  -- and publishing one from outside the site (outside.mjs): the table is made again, since what it holds is never kept
  DROP TABLE box_requests;
  CREATE TABLE box_requests (
    id          INTEGER PRIMARY KEY,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind        TEXT NOT NULL CHECK (kind IN ('put', 'download', 'publish')),
    args        TEXT NOT NULL,
    data        BLOB,
    asked_at    TEXT NOT NULL,
    done_at     TEXT,
    ok          INTEGER,
    result      TEXT
  );
  `,
  // 26: the website a Builder project runs gets a name for its address, /site/<name>, like a published page has one. The
  // address with the project's public id stays good: the Chrome extension people have holds it.
  `
  ALTER TABLE box_network ADD COLUMN name TEXT;
  UPDATE box_network SET name = (SELECT p.slug || CASE WHEN EXISTS (SELECT 1 FROM box_network o JOIN projects q ON q.id = o.project_id
    WHERE q.slug = p.slug AND o.project_id < p.id) THEN '-' || p.id ELSE '' END FROM projects p WHERE p.id = box_network.project_id);
  CREATE UNIQUE INDEX box_network_name ON box_network(name);
  `,
  // The Reviewer writes a review (lib/reviewer/report.mjs; Luke, Dec 27): job kind "review_report", one kind for its
  // three steps (the step is in the job's spec), so the table is rebuilt once. Jobs rebuilt in place as before.
  `
  CREATE TABLE jobs_new (
    id              INTEGER PRIMARY KEY,
    project_id      INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    n               INTEGER NOT NULL,
    user_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    conversation_id INTEGER,
    kind            TEXT NOT NULL CHECK (kind IN ('collect', 'papers', 'stories', 'read', 'make', 'review_refs', 'review_cites', 'review_checks', 'code', 'fetchlist', 'edition', 'trending', 'fdarefresh', 'review_report')),
    lane            TEXT NOT NULL CHECK (lane IN ('web', 'inkling', 'claude')),
    model           TEXT,
    title           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    estimate_tokens INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL CHECK (status IN ('waiting', 'queued', 'running', 'done', 'failed', 'declined', 'cancelled')),
    total           INTEGER NOT NULL DEFAULT 0,
    done            INTEGER NOT NULL DEFAULT 0,
    failed          INTEGER NOT NULL DEFAULT 0,
    seconds_each    REAL,
    report          TEXT,
    reported        INTEGER NOT NULL DEFAULT 0,
    decided_by      INTEGER REFERENCES users(id) ON DELETE SET NULL,
    decided_at      TEXT,
    created_at      TEXT NOT NULL,
    started_at      TEXT,
    finished_at     TEXT,
    UNIQUE (project_id, n)
  );
  INSERT INTO jobs_new SELECT id, project_id, n, user_id, conversation_id, kind, lane, model, title, spec, estimate_tokens, status, total, done, failed,
    seconds_each, report, reported, decided_by, decided_at, created_at, started_at, finished_at FROM jobs;
  DROP TABLE jobs;
  ALTER TABLE jobs_new RENAME TO jobs;
  CREATE INDEX jobs_status ON jobs(status, lane);
  `,
  // Developer mode (Luke, Dec 30, 2026: "when someone is using the workbench they can make side comments about how the
  // platform should be changed. These notes should be compiled into a document"): a site owner's own switch, and the
  // notes they take (lib/notes.mjs). A note's copy of a conversation is NOT here: it stays in its project's own file.
  `
  ALTER TABLE users ADD COLUMN dev_mode INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE dev_notes (
    id          INTEGER PRIMARY KEY,
    user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
    by_name     TEXT NOT NULL,
    created_at  TEXT NOT NULL,
    path        TEXT NOT NULL,                 -- the page the note was taken on
    about       TEXT NOT NULL,                 -- that page in words, as it was: "Researcher project “X”, conversation 2"
    project_pid TEXT,                          -- the project whose file holds the copy, when there is one
    has_copy    INTEGER NOT NULL DEFAULT 0,
    words       TEXT NOT NULL,
    state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'aside')),
    state_by    TEXT,
    state_at    TEXT,
    asked       TEXT,                          -- null (not asked), asking, done, failed
    asked_at    TEXT,
    questions   TEXT,                          -- JSON array of the assistant's questions
    answers     TEXT
  );
  CREATE INDEX dev_notes_state ON dev_notes(state, id);
  `,
]

export const db = new DatabaseSync(DB_FILE)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL')

export function migrate() {
  const at = db.prepare('PRAGMA user_version').get().user_version
  for (let i = at; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN')
    try {
      if (typeof MIGRATIONS[i] === 'function') MIGRATIONS[i](db); else db.exec(MIGRATIONS[i])
      db.exec(`PRAGMA user_version = ${i + 1}`)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw new Error(`migration ${i + 1} failed: ${e.message}`)
    }
  }
  return MIGRATIONS.length
}

// run fn inside one transaction
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  try { const r = fn(); db.exec('COMMIT'); return r } catch (e) { db.exec('ROLLBACK'); throw e }
}

export const now = () => new Date().toISOString()
export const later = ms => new Date(Date.now() + ms).toISOString()
