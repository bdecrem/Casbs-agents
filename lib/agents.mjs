// The agent of each type of project (TYPES in lib/projects.mjs) that has one: what lib/loop.mjs runs for a conversation,
// and what tells a conversation a job's report (lib/jobs.mjs). A type's agent is an object (see the top of lib/loop.mjs
// for what it holds) defined beside its own code; a new type is one entry here. A type without an entry has no
// conversation, and a job's report reaches it as a note.
import * as researcher from './research/agent.mjs'
import * as reporter from './reporter/agent.mjs'
import * as newscheck from './newscheck/agent.mjs'
import * as parts from './parts.mjs'
import * as builder from './builder/agent.mjs'

// read when asked, not when this file loads: the agents import lib/jobs.mjs, which imports this file
const AGENTS = {
  researcher: () => researcher.AGENT,
  reporter: () => reporter.AGENT,
  newscheck: () => newscheck.AGENT,
  // the parts an owner opens on their own (TYPES with part: true)
  fideaux: () => parts.FIDEAUX,
  coding: () => parts.CODING,
  validation: () => parts.VALIDATION,
  designer: () => parts.DESIGNER,
  builder: () => builder.AGENT,
}
export const agentFor = type => AGENTS[type]?.() || null
