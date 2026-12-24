// What the nightly backup did, for the first page of Site admin (Bart, Dec 24: "last backup date and status + last
// backup usb drive swap"). The nightly job (ops/backup.mjs) writes it down in <data>/backups.json: each run, the drives
// that were plugged in, and when that changed. The page reads the file, and looks at which drives are plugged in now by
// their names in /Volumes, so a swap shows at once and nothing on a drive is opened by the server.
// Two drives take turns: one is plugged in, the other is away from the building, and they are swapped once a week.
import fs from 'node:fs'
import path from 'node:path'

const DAY = 864e5
export const SWAP_DAYS = 8                 // the same as in Ola's backup.mjs (hilma): the drive that is away is this many days behind
const LATE_MS = 26 * 3600e3                // a night was missed: the last run is older than a day and a bit
const STUCK_MS = 30 * 60e3                 // a run takes a minute or two; macOS asking for permission on the screen makes it wait
const KEPT = 60                            // runs in the file

const recordFile = data => path.join(data, 'backups.json')
export function readRecord(data) {
  let text
  try { text = fs.readFileSync(recordFile(data), 'utf8') } catch (e) { if (e.code === 'ENOENT') return { runs: [], drives: {}, attached: [], swapped: null }; throw e }
  return JSON.parse(text)
}
function save(data, record) {
  const file = recordFile(data)
  fs.writeFileSync(`${file}.new`, JSON.stringify(record, null, 1), { mode: 0o600 })
  fs.renameSync(`${file}.new`, file)
}

// the names in /Volumes, and when a disk was last added or taken away there; null when it cannot be read
function volumesNow(volumes) {
  try { return { names: fs.readdirSync(volumes), changed: fs.statSync(volumes).mtimeMs } } catch { return null }
}
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x))
// when the drives changed: when /Volumes did, if that was since we last looked
const changedAt = (v, since, now) => new Date(v && v.changed > since && v.changed <= now ? v.changed : now).toISOString()

// ---- the nightly job's side
export function runStarted(data, now = Date.now()) {
  const record = readRecord(data)
  record.runs = [...record.runs, { started: new Date(now).toISOString() }].slice(-KEPT)
  save(data, record)
}
// what the drives say, not what the script said: a run is good when its copy is on a drive. `output` is what it printed.
export function runFinished(data, volumes, { code, output }, now = Date.now()) {
  const record = readRecord(data), run = record.runs.at(-1), v = volumesNow(volumes)
  if (!run || run.finished) throw new Error('when it started was not written down')
  const from = Math.floor(Date.parse(run.started) / 1000) * 1000
  const drives = []
  for (const volume of v?.names || []) {
    let name
    try { name = JSON.parse(fs.readFileSync(path.join(volumes, volume, 'ola-backups', 'drive.json'), 'utf8')).name } catch { continue }
    const folder = path.join(volumes, volume, 'casbs-agents-backups')
    let copy = null
    for (const f of fs.existsSync(folder) ? fs.readdirSync(folder) : []) {
      const m = /^casbs-agents-(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z\.tar\.age$/.exec(f)
      if (m && Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) >= from) copy = fs.statSync(path.join(folder, f)).size
    }
    drives.push({ name, volume, copy })
  }
  const written = drives.filter(d => d.copy)
  const lines = String(output || '').split('\n').map(l => l.replace(/^\d{4}-\d{2}-\d{2}T\d{6}Z /, '').trim()).filter(Boolean)
  run.finished = new Date(now).toISOString()
  run.ok = code === 0 && written.length > 0
  run.drives = written.map(d => d.name)
  run.bytes = written[0]?.copy || 0
  run.left = lines.filter(l => l.startsWith('could not copy'))
  if (!run.ok) run.error = lines.at(-1) || 'it stopped before it was done'
  for (const d of drives) record.drives[d.name] = { volume: d.volume, last: d.copy ? run.finished : record.drives[d.name]?.last || null }
  const names = drives.map(d => d.name)
  if (names.length && !same(names, record.attached)) {
    if (record.attached.length) record.swapped = changedAt(v, Date.parse(record.runs.at(-2)?.started || 0), now)
    record.attached = names
  }
  save(data, record)
  return run
}

// ---- the page's side
// last: the last good run, or null. trouble: null, or { kind: 'failed' | 'stuck' | 'missed' | 'none', run }. in, away:
// the drives plugged in and not, each { name, last }. swapped: when they last changed. due: the one away is too far behind
export function backupState(data, volumes, now = Date.now()) {
  const record = readRecord(data), v = volumesNow(volumes)
  const running = record.runs.at(-1) && !record.runs.at(-1).finished && now - Date.parse(record.runs.at(-1).started) < STUCK_MS
  const runs = running ? record.runs.slice(0, -1) : record.runs, run = runs.at(-1)
  const kind = !run ? (running ? null : 'none') : !run.finished ? 'stuck' : !run.ok ? 'failed' : !running && now - Date.parse(run.started) > LATE_MS ? 'missed' : null
  const drives = Object.entries(record.drives).map(([name, d]) => ({ name, last: d.last, plugged: v ? v.names.includes(d.volume) : record.attached.includes(name) }))
  const inn = drives.filter(d => d.plugged), away = drives.filter(d => !d.plugged)
  const moved = inn.length && !same(inn.map(d => d.name), record.attached)
  return {
    last: runs.findLast(r => r.ok) || null, trouble: kind && { kind, run }, in: inn, away,
    swapped: moved ? changedAt(v, Date.parse(record.runs.at(-1)?.started || 0), now) : record.swapped,
    due: away.some(d => d.last && Math.floor((now - Date.parse(d.last)) / DAY) > SWAP_DAYS),
  }
}
