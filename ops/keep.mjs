// Which old backup copies go (Bart, 2026-12-15: "every night, last 3 nights. one a week, last 2 weeks, one a
// month, last month"). Kept, at most six: the newest copy of each of the last 3 days that have one, the last
// copy of each of the 2 weeks (from Monday) before the newest copy's week, and the last copy of the month before
// it. It counts copies, not age: when the backups stop, or a drive has been in a drawer, nothing more goes.
// The same file as apps/activist-ai/ops/keep.mjs in the hilma repo, where Ola and Bart's own projects use it:
// change both.
//   node keep.mjs <name> <folder> …    deletes the old <name>-<UTC time>.tar.age copies in each folder
import { readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const KEEP = { nights: 3, weeks: 2, months: 1 }
const day = (t) => Math.floor(t / 86_400_000)
const week = (t) => Math.floor((day(t) + 3) / 7) // weeks since a Monday, UTC
const month = (t) => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth()

/** The copies to delete, from [{ name, at }] (at in ms). The newest always stays. */
export function toPrune(copies) {
  const newestFirst = [...copies].sort((a, b) => b.at - a.at)
  if (!newestFirst.length) return []
  const keep = new Set()
  const last = (period, count, from) => {
    const seen = new Set()
    for (const c of newestFirst) {
      const p = period(c.at)
      if (p > from || seen.has(p)) continue
      if (seen.size === count) break
      seen.add(p)
      keep.add(c.name)
    }
  }
  const now = newestFirst[0].at
  last(day, KEEP.nights, day(now))
  last(week, KEEP.weeks, week(now) - 1)
  last(month, KEEP.months, month(now) - 1)
  return copies.filter((c) => !keep.has(c.name))
}

export function pruneFolder(name, folder) {
  const re = new RegExp(`^${name}-(\\d{4}-\\d{2}-\\d{2})T(\\d{2})(\\d{2})(\\d{2})Z\\.tar\\.age$`)
  const copies = []
  for (const f of readdirSync(folder)) {
    const m = re.exec(f)
    if (m) copies.push({ name: f, at: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) })
    // what an interrupted run left behind
    else if (f.startsWith(`${name}-`) && f.endsWith('.part') && Date.now() - statSync(path.join(folder, f)).mtimeMs > 86_400_000) rmSync(path.join(folder, f))
  }
  const old = toPrune(copies)
  for (const c of old) rmSync(path.join(folder, c.name))
  return { deleted: old.length, kept: copies.length - old.length }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, ...folders] = process.argv.slice(2)
  if (!/^[a-z0-9-]+$/.test(name ?? '') || !folders.length) {
    console.error('usage: node keep.mjs <name> <folder> …')
    process.exit(2)
  }
  for (const f of folders) {
    const r = pruneFolder(name, f)
    console.log(`${name}: ${r.kept} copies kept in ${f}, ${r.deleted} old ones deleted`)
  }
}
