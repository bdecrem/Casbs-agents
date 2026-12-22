// News Check's tables (store.mjs says what each holds), made when its server starts if they are not there. Plain
// strings with no imports, so ops/move-newscheck.mjs reads the same list.
const V = "('contradicted', 'unconfirmed', 'missing_context', 'supported')"
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS app_claims (
    id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, claim TEXT NOT NULL, norm TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('checking', 'done', 'failed')), verdict TEXT CHECK (verdict IN ${V}), summary TEXT,
    sources TEXT NOT NULL DEFAULT '[]', checked_at TEXT, seconds REAL, error TEXT, post TEXT NOT NULL DEFAULT '{}',
    came_from TEXT NOT NULL CHECK (came_from IN ('extension', 'person', 'assistant')), added_by TEXT, conversation_id INTEGER, brief_id INTEGER,
    human_verdict TEXT CHECK (human_verdict IN ${V}), human_summary TEXT, human_by TEXT, human_at TEXT, created_at TEXT NOT NULL,
    meter_user INTEGER)`,
  'CREATE INDEX IF NOT EXISTS app_claims_norm ON app_claims(norm)',
  'CREATE INDEX IF NOT EXISTS app_claims_created ON app_claims(created_at)',
  'CREATE VIRTUAL TABLE IF NOT EXISTS app_claims_fts USING fts5(claim)',
  `CREATE TABLE IF NOT EXISTS app_reviews (
    id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL REFERENCES app_claims(id) ON DELETE CASCADE,
    by_kind TEXT NOT NULL CHECK (by_kind IN ('person', 'reader')), by_name TEXT, verdict TEXT CHECK (verdict IN ${V}), note TEXT, link TEXT, at TEXT NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS app_reviews_claim ON app_reviews(claim_id, at)',
  `CREATE TABLE IF NOT EXISTS app_rating_changes (
    id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL, by_name TEXT NOT NULL, from_verdict TEXT, to_verdict TEXT NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS app_briefs (
    id INTEGER PRIMARY KEY, topic TEXT NOT NULL, story TEXT, names TEXT NOT NULL, established TEXT NOT NULL, unknown TEXT NOT NULL, misleading TEXT NOT NULL,
    made_by TEXT NOT NULL CHECK (made_by IN ('trending', 'asked')), trended_on TEXT, job_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  'CREATE VIRTUAL TABLE IF NOT EXISTS app_briefs_fts USING fts5(topic, names, facts)',
  `CREATE TABLE IF NOT EXISTS app_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1), hash TEXT NOT NULL, last4 TEXT NOT NULL, created_by INTEGER NOT NULL, created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL, used_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS app_daily (
    id INTEGER PRIMARY KEY CHECK (id = 1), user_id INTEGER NOT NULL, user_name TEXT NOT NULL, set_at TEXT NOT NULL, last_day TEXT)`,
  `CREATE TABLE IF NOT EXISTS app_trend (
    day TEXT PRIMARY KEY, user_id INTEGER NOT NULL, stories TEXT, next INTEGER NOT NULL DEFAULT 0, wrote INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0, started_at TEXT NOT NULL, finished_at TEXT)`,
  // the extension's download: one zip, put here by release.mjs (it carries the project's key, so members only)
  `CREATE TABLE IF NOT EXISTS app_release (
    id INTEGER PRIMARY KEY CHECK (id = 1), version TEXT NOT NULL, file TEXT NOT NULL, zip_base64 TEXT NOT NULL, at TEXT NOT NULL)`,
]
// columns added after a table was first made: [table, column, type]. uid: the brief's id in Calm Filter's first server
export const ADDED = [['app_briefs', 'uid', 'TEXT'], ['app_briefs', 'edited_by', 'TEXT'], ['app_briefs', 'edited_at', 'TEXT']]
