// Read-only access to the corpus (gami.db): each call runs in its own short-lived child process with a time limit.
import { fork } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const WORKER = fileURLToPath(new URL('./dbworker.mjs', import.meta.url))
let FILE = null
export const useCorpus = file => { FILE = file }

export function runDb(op, args = {}, { timeout = 30000 } = {}) {
  if (!FILE) throw new Error('no corpus set (useCorpus)')
  return new Promise((resolve, reject) => {
    const child = fork(WORKER, [], { serialization: 'advanced', execArgv: ['--no-warnings'], stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    let settled = false, stderr = ''
    child.stderr.on('data', d => { stderr += d })
    const done = fn => v => { if (settled) return; settled = true; clearTimeout(timer); if (child.exitCode === null) child.kill('SIGKILL'); fn(v) }
    const ok = done(resolve), bad = done(reject)
    const timer = setTimeout(() => bad(new Error(`the query ran longer than ${timeout / 1000} s and was stopped; narrow it down`)), timeout)
    child.once('message', m => (m.error ? bad(new Error(m.error)) : ok(m.result)))
    child.once('error', bad)
    child.once('exit', code => bad(new Error(`query process exited (${code}) ${stderr.slice(0, 300)}`)))
    child.send({ file: FILE, op, args })
  })
}
