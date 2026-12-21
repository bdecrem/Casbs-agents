// The designer's call: one Claude call on DESIGN_MODEL, whatever the project's model, metered as the step "design".
// Every design-making call in the Workshop goes through askDesigner (lib/designer/index.mjs is the door that offers it).
import { callClaude, ClaudeError } from '../research/claude.mjs'
import { recordUsage } from '../projects.mjs'

// the designer's model, for every design (Bart, Dec 16: "Use an opus subagent")
export const DESIGN_MODEL = 'claude-opus-5-6'
export const DESIGN_EFFORT = 'high'

// the text of the designer's answer. before: earlier turns of the same exchange ([{ role, text }]), for a second try
// with the server's reason
export async function askDesigner({ user, project, system, text, maxTokens = 32000, before = [] }) {
  let r
  const messages = [...before, { role: 'user', text }].map(m => ({ role: m.role, content: [{ type: 'text', text: m.text }] }))
  try {
    r = await callClaude({ model: DESIGN_MODEL, effort: DESIGN_EFFORT, system, messages, maxTokens })
  } catch (e) {
    if (e.usage) recordUsage({ userId: user.id, projectId: project.id, step: 'design', model: DESIGN_MODEL, usage: e.usage })
    throw new Error(e instanceof ClaudeError ? e.message : 'the designer could not be reached')
  }
  recordUsage({ userId: user.id, projectId: project.id, step: 'design', model: r.model || DESIGN_MODEL, usage: r.usage })
  if (r.stop_reason !== 'end_turn') throw new Error('the designer did not finish its answer; try again')
  return r.content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
}
