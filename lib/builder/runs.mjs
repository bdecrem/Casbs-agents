// The records of a Builder project's computer, in the project's own file (project migration 20): every command run
// (box_runs) and what made each file in its folder (box_files). The files stay in the computer (lib/builder/box.mjs).
const now = () => new Date().toISOString()
const parse = s => { try { return s ? JSON.parse(s) : [] } catch { return [] } }

export function addRun(store, r) {
  return store.tx(() => {
    const id = Number(store.db.prepare(`INSERT INTO box_runs (conversation_id, by_name, command, scripts, started_at, seconds, exit_code, timed_out, output, changed)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(r.conversation_id ?? null, r.by_name, r.command, JSON.stringify(r.scripts || []), r.started_at, r.seconds ?? null,
      r.exit_code ?? null, r.timed_out ? 1 : 0, r.output ?? '', JSON.stringify(r.changed || [])).lastInsertRowid)
    const put = store.db.prepare(`INSERT INTO box_files (path, made_by, run_id, note, at) VALUES (?, 'run', ?, NULL, ?)
      ON CONFLICT(path) DO UPDATE SET made_by = 'run', run_id = excluded.run_id, note = NULL, at = excluded.at`)
    const del = store.db.prepare('DELETE FROM box_files WHERE path = ?')
    for (const c of r.changed || []) c.change === 'removed' ? del.run(c.path) : put.run(c.path, id, now())
    return id
  })
}
export const runs = (store, limit = 200) => store.db.prepare('SELECT * FROM box_runs ORDER BY id DESC LIMIT ?').all(limit)
  .map(r => ({ ...r, scripts: parse(r.scripts), changed: parse(r.changed) }))
export const runCount = store => store.db.prepare('SELECT count(*) AS n FROM box_runs').get().n

export function madeFile(store, path, by, note = null) {
  store.db.prepare(`INSERT INTO box_files (path, made_by, run_id, note, at) VALUES (?,?,NULL,?,?)
    ON CONFLICT(path) DO UPDATE SET made_by = excluded.made_by, run_id = NULL, note = excluded.note, at = excluded.at`).run(path, by, note, now())
}
export const madeMap = store => new Map(store.db.prepare('SELECT * FROM box_files').all().map(f => [f.path, f]))
// paths the records know of (for naming a run's scripts without asking the computer)
export const knownPaths = store => store.db.prepare('SELECT path FROM box_files').all()
// what made a file, in words
export function madeWords(f) {
  if (!f) return 'uploaded or made before the records'
  if (f.made_by === 'run') return `run ${f.run_id}`
  if (f.made_by === 'library') return `copied from the library: ${f.note}`
  return 'written by the assistant'
}
