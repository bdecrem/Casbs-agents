// The addresses of developer mode (lib/notes.mjs): a site owner's switch, taking a note, the note's own page, and the
// Notes page of Site admin with its download. Every one answers 404 to anyone who is not a site owner; a note's own
// page, its copy, its answers and its removal answer 404 to everyone but the owner who took it.
import * as notes from './notes.mjs'
import * as views from './views.mjs'
import * as ov from './views/owner.mjs'
import { HttpError, redirect, SECURITY_HEADERS } from './http.mjs'
import { log, page, view, done } from './pages.mjs'
import { ownerOnly } from './access.mjs'

const WAIT = 6000       // how long the page waits for the questions before it says "Noted." and lets them come later

export function register({ route }) {
  const mine = ctx => { ownerOnly(ctx); const n = notes.get(ctx.params.id); if (!n || n.user_id !== ctx.user.id) throw new HttpError(404, 'not found'); return n }
  const notePage = (ctx, n, status = 200, extra = {}) => page(ctx, status, views.note({ ...view(ctx), note: notes.withQuestions(n), asking: notes.asking(n), copy: !!notes.copyOf(n, ctx.user), ...extra }))

  route('POST', '/account/developer-mode', ctx => {
    ownerOnly(ctx)
    const on = ctx.form.on === '1'
    notes.setMode(ctx.user.id, on)
    done(ctx, notes.sitePath(ctx.form.from), on ? 'Developer mode is on: the pencil beside a page\'s question mark takes a note for the developers.' : 'Developer mode is off.')
  }, { signedIn: true })

  route('GET', '/notes/new', ctx => {
    ownerOnly(ctx)
    const from = notes.sitePath(ctx.url.searchParams.get('from'))
    page(ctx, 200, views.noteNew({ ...view(ctx), from, place: notes.placeOf(ctx.user, from), canAsk: notes.canAsk(ctx.user) }))
  }, { signedIn: true })

  route('POST', '/notes', async ctx => {
    ownerOnly(ctx)
    const from = notes.sitePath(ctx.form.from)
    const words = notes.typed(ctx.form.words)
    const again = error => page(ctx, 422, views.noteNew({ ...view(ctx), from, place: notes.placeOf(ctx.user, from), canAsk: notes.canAsk(ctx.user), words, error, copy: ctx.form.copy === '1', ask: ctx.form.ask === '1' }))
    if (!words) return again('Write the note first.')
    if (Array.from(words).length > notes.WORDS_MAX) return again(`A note can be at most ${notes.WORDS_MAX.toLocaleString('en-US')} characters, and this one has ${Array.from(words).length.toLocaleString('en-US')}. Shorten it, or split it into two notes.`)
    const id = notes.add({ user: ctx.user, at: from, words, withCopy: ctx.form.copy === '1' })
    log('note', id, ctx.user.id)
    // the questions never stand in the way: asked in the background, waited for a few seconds, shown later if slower
    if (ctx.form.ask === '1' && notes.canAsk(ctx.user)) {
      const asked = notes.ask(id, ctx.user).catch(e => log('error', 'note questions', id, e?.message || e))
      await Promise.race([asked, new Promise(r => setTimeout(r, WAIT))])
    }
    redirect(ctx.res, `/notes/${id}?from=${encodeURIComponent(from)}`)
  }, { signedIn: true, long: true })      // long: what is over the limit is refused in words, with the text kept

  route('GET', '/notes/(?<id>\\d+)', ctx => notePage(ctx, mine(ctx), 200, { from: notes.sitePath(ctx.url.searchParams.get('from')) }), { signedIn: true })
  route('GET', '/notes/(?<id>\\d+)/copy', ctx => {
    const n = mine(ctx)
    const copy = notes.copyOf(n, ctx.user)
    if (!copy) throw new HttpError(404, 'not found')
    page(ctx, 200, views.noteCopy({ ...view(ctx), note: n, copy }))
  }, { signedIn: true })
  route('POST', '/notes/(?<id>\\d+)/answer', ctx => {
    const n = mine(ctx)
    const text = notes.typed(ctx.form.answers)
    const from = notes.sitePath(ctx.form.from)
    if (!text) return notePage(ctx, n, 422, { from, error: 'Write your answers first, or close this.' })
    if (Array.from(text).length > notes.WORDS_MAX) return notePage(ctx, n, 422, { from, answers: text, error: `The answers can be at most ${notes.WORDS_MAX.toLocaleString('en-US')} characters. Shorten them.` })
    if (!notes.answer(n, ctx.user, text)) throw new HttpError(404, 'not found')
    redirect(ctx.res, `/notes/${n.id}?from=${encodeURIComponent(from)}`)
  }, { signedIn: true, long: true })
  route('POST', '/notes/(?<id>\\d+)/delete', ctx => {
    const n = mine(ctx)
    if (!notes.remove(n, ctx.user)) return done(ctx, '/owners/notes', 'Only a note that is still open can be removed.')
    log('note removed', n.id, ctx.user.id)
    done(ctx, '/owners/notes', 'The note is removed.')
  }, { signedIn: true })

  route('GET', '/owners/notes', ctx => { ownerOnly(ctx); page(ctx, 200, ov.notes({ ...view(ctx), notes: notes.all().map(n => ({ ...notes.withQuestions(n), copy: !!notes.copyOf(n, ctx.user) })), states: notes.STATES, on: notes.modeOn(ctx.user) })) }, { signedIn: true })
  route('GET', '/owners/notes/download.md', ctx => {
    ownerOnly(ctx)
    const body = Buffer.from(notes.download(ctx.user))
    ctx.res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store',
      'Content-Disposition': `attachment; filename="workshop-notes-${new Date().toISOString().slice(0, 10)}.md"` })
    ctx.res.end(body)
  }, { signedIn: true })
  route('POST', '/owners/notes/(?<id>\\d+)/state', ctx => {
    ownerOnly(ctx)
    const n = notes.get(ctx.params.id)
    if (!n || !notes.setState(n.id, String(ctx.form.state || ''), ctx.user)) throw new HttpError(404, 'not found')
    done(ctx, '/owners/notes', `Note ${n.id} is ${notes.STATES[ctx.form.state].toLowerCase()}.`)
  }, { signedIn: true })
}
