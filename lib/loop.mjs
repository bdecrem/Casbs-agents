// The conversation loop every project type's agent runs on: the person's message, then Claude and the agent's tools
// until Claude answers. It exists once; what differs per type is the agent (lib/agents.mjs), an object with:
//   name       the name it speaks under in a conversation when the app reports a job ('Researcher')
//   system     its system prompt
//   toolsFor(p)  its tools for a project (p: the project's row, for settings that change the tools)
//   run(name, input, ctx)  a tool call's handler: the result the model gets, or an Error with the reason
//   stepLine(call, out, isError, ctx)  the line shown on the page for a tool call: a string, or { text, title, href }
//   usageStep(content)  the step of the work a round is metered under ('conversation', 'sources', ...)
//   opening(store, project)  the text that starts a conversation's first message: where the project stands
//   turnNote(store, project)  optional: text put before the person's words in every later message, for what the agent
//              must see fresh each turn (Reporter: the newsletter's brief and searches as kept now; Builder: the
//              website its project runs), or null for nothing
//   maxRounds  optional: the tool rounds one turn may take (40 when unset)
//   jobDetail(job, store)  optional: more on a job's report for the model only (Reporter: a story search per search and
//              per day); the page shows the report itself (lib/jobs.mjs)
// ctx is { store, cid, user, project, proposals: [], jobs: [], made: [], logged: [] }: the handlers push the
// proposals they add (set to the round's message), and what they made or logged (for their step lines).
//
// Every Claude call is metered into the usage ledger and refused once the person is over their monthly limit. The
// history sent to Claude is append-only, but for the oldest part of a very long conversation (makeRoom in
// lib/research/store.mjs): the system prompt and the tools stay the same within a version of the app
// (after a change of either, or of the model, history() leaves out the thinking from before), and what changed in the
// project since the agent last spoke (an upload, a decision on a source) is added to the next user message as a short
// note. That keeps earlier thinking blocks valid and the prompt cache warm.
import crypto from 'node:crypto'
import { callClaude, ClaudeError } from './research/claude.mjs'
import { recordUsage, overLimit, projectById } from './projects.mjs'

const MAX_ROUNDS = 40          // tool rounds in one turn, unless the agent sets its own (agent.maxRounds)

// what an answer was written under; stored with it (see history in store.mjs)
export const setupHash = (model, system, tools) => crypto.createHash('sha256').update(JSON.stringify([model, system, tools])).digest('hex').slice(0, 16)

const clean = content => content.map(b => { const { _bad, ...rest } = b; return rest })
// a plain line for the page when Claude used the web
function serverStep(b) {
  if (b.type !== 'server_tool_use') return null
  if (b.name === 'web_search') return `Searched the web for “${String(b.input?.query || '').slice(0, 80)}”.`
  if (b.name === 'web_fetch') { try { return `Read a page on ${new URL(b.input.url).hostname.replace(/^www\./, '')}.` } catch { return 'Read a web page.' } }
  return null
}

// One turn. emit(event) streams to the browser: { t: 'text', d } as Claude writes, { t: 'step', d } per tool call,
// { t: 'error', d }. from: who is speaking, shown on the page; the agent's name for the app's own report of a job
// (metered to user). shown: what the page says instead of text, for a report whose text is for the model; about: what that
// line links to, as a step ([{ text, href }]).
export async function turn({ agent, store, project, user, cid, text, emit = () => {}, from = null, detail = null, shown = text, steps: about = null }) {
  if (!agent) throw new Error(`no agent for projects of type ${project.type}`)
  const who = from || user.name
  const limit = overLimit(user)
  if (limit) {
    store.addMessage(cid, { role: 'assistant', kind: 'error', shown: limit, api: 0 })
    emit({ t: 'error', d: limit })
    return
  }
  const first = !store.history(cid).length
  const notes = first ? [] : store.takeNotes(cid)
  if (first) store.skipNotes(cid)
  const content = []
  if (first) content.push({ type: 'text', text: agent.opening(store, project) })
  const note = first ? null : agent.turnNote?.(store, project)
  if (note) content.push({ type: 'text', text: note })
  if (notes.length) content.push({ type: 'text', text: `Since your last message:\n${notes.map(n => `- ${n}`).join('\n')}` })
  content.push({ type: 'text', text: from ? `${who} (the app, not a person): ${text} Go on with the work, then tell the people the upshot in two or three plain sentences.` : `${who}: ${text}` })
  if (detail) content.push({ type: 'text', text: detail })
  store.addMessage(cid, { role: 'user', kind: 'said', author: who, shown, content, steps: about })
  const flat = text.replace(/\s+/g, ' ').trim()
  if (!from) store.setTitle(cid, flat.length <= 60 ? flat : `${flat.slice(0, 60).replace(/\s+\S*$/, '')}…`)

  store.makeRoom(cid)          // a long conversation is sent with its oldest part cut, so it never gets too long to answer

  const ctx = { store, cid, user, project, proposals: [], jobs: [], made: [], logged: [] }
  const p = projectById(project.id)          // the model and effort in force now, kept for the whole turn
  const tools = agent.toolsFor(p)
  const setup = setupHash(p.claude_model, agent.system, tools)
  for (let round = 0; round < (agent.maxRounds || MAX_ROUNDS); round++) {
    const serverSteps = []
    if (round && overLimit(user)) { const m = overLimit(user); store.addMessage(cid, { role: 'assistant', kind: 'error', shown: m, api: 0 }); emit({ t: 'error', d: m }); return }
    let r
    try {
      r = await callClaude({ model: p.claude_model, effort: p.claude_effort, system: agent.system, tools, messages: store.history(cid, setup),
        onText: d => emit({ t: 'text', d }), onBlock: b => { const s = serverStep(b); if (s) { serverSteps.push(s); emit({ t: 'step', d: s }) } } })
    } catch (e) {
      if (e.tooLong && store.makeRoom(cid, { hard: true })) { round--; continue }
      if (e.usage && (e.usage.input_tokens || e.usage.output_tokens)) recordUsage({ userId: user.id, projectId: project.id, step: 'conversation', model: p.claude_model, usage: e.usage })
      const msg = e instanceof ClaudeError ? e.message : 'Something went wrong while Claude was answering. Try again.'
      if (!(e instanceof ClaudeError)) console.error(new Date().toISOString().slice(0, 19), 'agent', e?.stack || e)
      store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, api: 0 })
      emit({ t: 'error', d: msg })
      return
    }
    recordUsage({ userId: user.id, projectId: project.id, step: agent.usageStep(r.content), model: r.model || p.claude_model, usage: r.usage })

    if (r.stop_reason === 'pause_turn') {         // a long web search paused: send it back as it is and let Claude go on
      store.addMessage(cid, { role: 'assistant', kind: 'reply', content: clean(r.content), model: r.model, setup, steps: serverSteps })
      continue
    }
    if (r.stop_reason === 'refusal' || r.stop_reason === 'max_tokens' || !['end_turn', 'tool_use', 'stop_sequence'].includes(r.stop_reason)) {
      const full = r.stop_reason === 'model_context_window_exceeded'
      if (full) store.makeRoom(cid, { hard: true })          // the next try has room
      const msg = full ? 'I ran out of room before the end. Ask again, or for one part at a time.'
        : r.stop_reason === 'refusal' ? 'Claude declined to answer this. Try putting the question another way.'
        : r.stop_reason === 'max_tokens' ? 'The answer was cut off because it ran too long. Ask for less at once.'
        : 'Claude stopped before it finished. Try again.'
      const partial = r.content.filter(b => b.type === 'text').map(b => b.text).join('\n\n')
      store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, content: partial ? [{ type: 'text', text: partial }] : null, api: 0, model: r.model })
      emit({ t: 'error', d: msg })
      return
    }
    const calls = r.content.filter(b => b.type === 'tool_use')
    if (r.stop_reason !== 'tool_use' || !calls.length) {
      store.addMessage(cid, { role: 'assistant', kind: 'reply', content: clean(r.content), model: r.model, setup, steps: serverSteps })
      return
    }
    // run the tools, then store the reply and its results together, so the history never ends in a call without a result
    const results = [], steps = []
    ctx.proposals = []
    agent.ahead?.(calls, ctx)          // checks that can run side by side start here (Reporter: the feeds it proposes)
    for (const c of calls) {
      let out, isError = false
      try {
        if (c._bad) throw new Error('the tool input was not valid JSON')
        out = await agent.run(c.name, c.input || {}, ctx)
      } catch (e) { out = { error: String(e.message || e) }; isError = true }
      const step = agent.stepLine(c, out, isError, ctx)
      steps.push(step); emit({ t: 'step', d: typeof step === 'string' ? step : [step.text, step.title].filter(Boolean).join(' ') })
      let s = JSON.stringify(out)
      if (s.length > 250_000) s = s.slice(0, 250_000) + '…[cut: ask for less]'
      results.push({ type: 'tool_result', tool_use_id: c.id, content: s, ...(isError ? { is_error: true } : {}) })
    }
    const replyContent = clean(r.content)
    store.tx(() => {
      const mid = store.addMessage(cid, { role: 'assistant', kind: 'reply', content: replyContent, model: r.model, setup, steps: serverSteps })
      if (ctx.proposals.length) store.setProposalMessage(ctx.proposals, mid)
      store.addMessage(cid, { role: 'user', kind: 'results', content: results, steps })
    })
  }
  const msg = 'This took more steps than one answer allows. Ask again, or ask for one part at a time.'
  store.addMessage(cid, { role: 'assistant', kind: 'error', shown: msg, api: 0 })
  emit({ t: 'error', d: msg })
}
