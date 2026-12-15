// One read-only query in its own process, killed after 30 seconds.
import { fork } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'queryworker.mjs')

export function readOnlyQuery(file, query, { timeoutMs = 30e3, maxRows = 200, cellMax = 800 } = {}) {
  return new Promise(resolve => {
    const child = fork(WORKER, [], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'], execArgv: ['--no-warnings'] })
    let done = false
    const finish = r => { if (done) return; done = true; clearTimeout(timer); child.kill(); resolve(r) }
    const timer = setTimeout(() => finish({ error: `the query ran longer than ${timeoutMs / 1000} seconds and was stopped` }), timeoutMs)
    child.on('message', finish)
    child.on('exit', code => finish({ error: `the query stopped (${code})` }))
    child.send({ file, query, maxRows, cellMax })
  })
}
