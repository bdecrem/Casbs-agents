// Runs one query the agent wrote against a project's database, in a child process so that a runaway query can be
// killed (lib/research/query.mjs gives it 30 seconds). The file is opened read-only, with query_only on top, and only
// one SELECT (or WITH ... SELECT) is taken: nothing the model writes can change the project.
import { DatabaseSync, constants as C } from 'node:sqlite'

// Tables of the project's file that are not the project's work and that no query reads: the copies a site owner's
// notes for the developers keep (lib/notes.mjs), which are shown only to the one who took the note.
const HIDDEN = new Set(['dev_copies'])

function oneStatement(q) {
  const s = String(q || '').trim().replace(/;\s*$/, '')
  const bare = s.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, '')
  if (/;\s*\S/.test(bare)) throw new Error('one statement at a time')
  if (!/^\s*(select|with)\b/i.test(bare)) throw new Error('only SELECT (or WITH ... SELECT) statements')
  return s
}
function cell(v, max) {
  if (typeof v === 'bigint') return Number(v)
  if (v instanceof Uint8Array) return `<file contents, ${v.length} bytes>`
  if (typeof v === 'string' && v.length > max) return v.slice(0, max) + `…[+${v.length - max} characters]`
  return v
}

process.once('message', ({ file, query, maxRows = 200, cellMax = 800 }) => {
  let out
  try {
    const db = new DatabaseSync(file, { readOnly: true })
    db.exec('PRAGMA query_only = 1')
    db.setAuthorizer((code, a) => code === C.SQLITE_READ && HIDDEN.has(String(a).toLowerCase()) ? C.SQLITE_DENY : C.SQLITE_OK)
    const stmt = db.prepare(oneStatement(query))
    const columns = stmt.columns().map(c => c.name)
    stmt.setReturnArrays(true)
    const rows = []; let more = false
    for (const r of stmt.iterate()) {
      if (rows.length >= maxRows) { more = true; break }
      rows.push(r.map(v => cell(v, cellMax)))
    }
    out = { columns, rows, more }
  } catch (e) { out = { error: String(e?.message || e) } }
  process.send(out, () => process.exit(0))
})
