// The one SQLite file. The schema is a numbered list of migrations: each runs once, in order, inside a transaction,
// and PRAGMA user_version records how far this file has come. Add a migration at the end; never edit one that has run.
import { DatabaseSync } from 'node:sqlite'
import { DB_FILE } from './config.mjs'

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
]

export const db = new DatabaseSync(DB_FILE)
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL')

export function migrate() {
  const at = db.prepare('PRAGMA user_version').get().user_version
  for (let i = at; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN')
    try {
      db.exec(MIGRATIONS[i])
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
