// Which conversations the agent is answering right now: "<project public id>:<conversation id>" -> the name of the
// person (or "Researcher", for a job's report) whose message is being answered. One answer at a time per conversation.
export const busy = new Map()

// The answer being written, kept so the page can ask for it with short requests (the tunnel in front of the server
// holds a streamed response back until it ends): the text so far, the steps taken, and an error if one came.
// key -> { by, parts: [{ t: 'text' | 'step' | 'error', d }] }
export const answers = new Map()

// starts an answer; returns emit(event) for agent.turn
export function startAnswer(key, by) {
  busy.set(key, by)
  const a = { by, parts: [], started: Date.now() }
  answers.set(key, a)
  return ev => {
    if (!ev || !['text', 'step', 'error'].includes(ev.t)) return
    const last = a.parts[a.parts.length - 1]
    if (ev.t === 'text' && last?.t === 'text') last.d += ev.d
    else a.parts.push({ t: ev.t, d: String(ev.d ?? '') })
  }
}
export function endAnswer(key) { busy.delete(key); answers.delete(key) }
