// What every route uses to answer: a page, a redirect with a message for the next page, JSON for the page's script and the
// apps. A handler takes one ctx (made in server.mjs): req, res, url, params, form, files, user, session, csrf, flash.
import * as auth from './auth.mjs'
import { sendHtml, redirect, SECURITY_HEADERS } from './http.mjs'

export class Moved extends Error { constructor(location, status) { super('moved'); this.location = location; this.status = status } }
export const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a)
export const STATUS_OK = 'active'

export const wantsJson = ctx => String(ctx.req.headers.accept || '').includes('application/json')
export function sendJson(ctx, status, obj) {
  const body = Buffer.from(JSON.stringify(obj))
  ctx.res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store',
    ...(ctx.setCookies?.length ? { 'Set-Cookie': ctx.setCookies } : {}) })
  ctx.res.end(body)
}
// after a POST from the page's script: the flash for the next page, and where to go
export function finish(ctx, url, message) {
  if (!wantsJson(ctx)) return message ? done(ctx, url, message) : redirect(ctx.res, url)
  if (message) auth.setFlash(ctx.session.id, message)
  sendJson(ctx, 200, { url })
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function page(ctx, status, htmlString, headers = {}) {
  const cookies = [...(ctx.setCookies || []), ...(headers['Set-Cookie'] ? [headers['Set-Cookie']] : [])]
  sendHtml(ctx.res, status, htmlString, { ...headers, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) })
}
// the parts of a signed-in page every view takes
export const view = ctx => ({ user: ctx.user, csrf: ctx.csrf, flash: typeof ctx.flash === 'string' ? ctx.flash : '' })
// after a successful POST: a message for the next page, then there
// A form the page's script sent for a pane (X-Answer-As: json, public/site.js) is told where the answer is, and the
// message waits for that page: following the redirect inside fetch() would spend it on a page nobody sees.
export function done(ctx, location, message) {
  auth.setFlash(ctx.session.id, message)
  if (ctx.req.headers['x-answer-as'] === 'json') return sendJson(ctx, 200, { url: location })
  redirect(ctx.res, location)
}
