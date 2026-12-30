// The next answer of a conversation, for every type of project: starting it, what is written so far, and going on by itself
// after an approval.
import * as projects from '../projects.mjs'
import { storeFor } from './store.mjs'
import { turn } from '../loop.mjs'
import { agentFor } from '../agents.mjs'
import { connected } from './claude.mjs'
import { busy, answers, startAnswer, endAnswer } from './busy.mjs'
import { redirect } from '../http.mjs'
import { log, finish } from '../pages.mjs'
import { conversationOf } from '../access.mjs'

export const liveOf = key => answers.get(key) || (busy.has(key) ? { by: busy.get(key), parts: [] } : null)
// A turn of the conversation. The POST starts the answer and returns at once; the answer is written in the
// background into answers (lib/research/busy.mjs), and the page asks for it about once a second at
// /chat/<cid>/live (short requests, each answered at once). A reload in the middle of an answer, or a second member
// watching, uses the same path. Without JavaScript the page says the answer is being written; a reload shows it.
// starts an answer in the background; returns a reason when one is already being written
export function startTurn(p, user, cid, text) {
  const key = `${p.public_id}:${cid}`
  if (busy.has(key)) return `I am still answering ${busy.get(key)}. Wait for that answer, then send yours.`
  const emit = startAnswer(key, user.name)
  turn({ agent: agentFor(p.type), store: storeFor(p.public_id), project: p, user, cid, text, emit })
    .catch(e => {
      log('turn failed', p.public_id, cid, e?.stack || e)
      // deleted while it was being answered: there is nowhere to say it, and opening its store would make its folder again
      if (!projects.projectById(p.id)) return
      try { storeFor(p.public_id).addMessage(cid, { role: 'assistant', kind: 'error', shown: 'Something went wrong while Claude was answering. Try again.', api: 0 }) } catch (e2) { log('turn failed, not said', p.public_id, cid, e2?.message || e2) }
    })
    .finally(() => endAnswer(key))
  return null
}
// approving is the go-ahead: once nothing else from the same turn waits for a yes, the assistant carries on by itself
// below (Bart, Dec 21). kind: a table's own kind, whose unticked rows were left out and do not wait.
export function goOn(ctx, p, s, back, text, kind = null) {
  if (!s.conversation_id) return redirect(ctx.res, back)
  const end = `${p.path}/chat/${s.conversation_id}#end`
  if (!connected()) return redirect(ctx.res, end)
  const store = storeFor(p.public_id)
  const said = store.messages(s.conversation_id).filter(m => m.kind === 'said').map(m => m.id)
  const from = Math.max(0, ...said.filter(id => id < s.message_id)), to = Math.min(Infinity, ...said.filter(id => id > s.message_id))
  if (store.proposals(s.conversation_id).some(x => x.status === 'proposed' && !x.retired_at && x.message_id > from && x.message_id < to && (!kind || x.kind !== kind))) return redirect(ctx.res, end)
  finish(ctx, end, startTurn(p, ctx.user, s.conversation_id, text))
}
// Decline under a table: every row still open in it (the field "all")
export function declineTable(ctx, p, c, mine, after = null) {
  const store = storeFor(p.public_id)
  const ids = new Set(String(ctx.form.all || '').split(',').map(Number))
  const gone = store.proposals(c.id).filter(s => ids.has(s.id) && mine(s) && s.status === 'proposed' && store.decideProposal(s.id, false, ctx.user.name))
  if (gone.length) store.addNote(`${ctx.user.name} declined the proposed ${gone[0].kind === 'search' ? 'search' : 'source'}${gone.length === 1 ? '' : gone[0].kind === 'search' ? 'es:' : 's:'} ${gone.map(s => `"${s.title}" (id ${s.id})`).join(', ')}.`)
  if (gone.length) after?.(store, gone)
  redirect(ctx.res, `${p.path}/chat/${c.id}#end`)
}
export const ensureConversation = (ctx, p) => ctx.params.cid ? conversationOf(storeFor(p.public_id), ctx.params.cid).id : storeFor(p.public_id).newConversation(ctx.user.name)
