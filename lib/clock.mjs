// The one place the schedule (lib/reporter/schedule.mjs) takes "now" from. On a server people use it is the machine's
// clock. A check sets CASBS_AGENTS_CLOCK_FILE to a file holding an ISO time and moves the clock by writing that file
// (check/flow.mjs); nothing else reads it.
import fs from 'node:fs'
import { CLOCK_FILE } from './config.mjs'

export function nowMs() {
  if (!CLOCK_FILE) return Date.now()
  const t = Date.parse(fs.readFileSync(CLOCK_FILE, 'utf8').trim())
  if (Number.isNaN(t)) throw new Error(`the clock file ${CLOCK_FILE} does not hold a time`)
  return t
}
export const nowIso = () => new Date(nowMs()).toISOString()
