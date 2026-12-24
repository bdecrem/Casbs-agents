// Runs backup.sh. The nightly job starts Node, not bash, because on the Studio it is Node that macOS
// has allowed to write to the removable backup drive; a job started as bash is refused there.
// It also writes down how each run went, for Site admin (lib/backups.mjs). Failing at that never stops a backup.
import { spawn } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runStarted, runFinished } from '../lib/backups.mjs'

const DATA = process.env.CASBS_AGENTS_DATA || path.join(os.homedir(), 'casbs-agents-data')
const note = fn => { try { fn() } catch (e) { console.error(`could not write down how the backup went: ${e.message}`) } }

note(() => runStarted(DATA))
let output = ''
const child = spawn('/bin/bash', [fileURLToPath(new URL('./backup.sh', import.meta.url))], { stdio: ['ignore', 'pipe', 'pipe'] })
for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) from.on('data', d => { output += d; to.write(d) })
const code = await new Promise(r => { child.on('error', e => { output += e.message; r(1) }); child.on('close', c => r(c ?? 1)) })
note(() => runFinished(DATA, '/Volumes', { code, output }))
process.exitCode = code
