// The data the iPhone and Mac apps read (lib/api.mjs).
import { ORIGIN, step, expect } from './world.mjs'
import { O, M, N, proj } from './researcher.mjs'

await step('the apps\' data (lib/api.mjs): members read it, an outsider gets 404, the site\'s pages leave the rail out for the app', async () => {
  const me = JSON.parse((await O.get('/api/me')).html)
  expect(me.signedIn && me.csrf && me.projects.some(p => p.path === proj), 'the owner\'s /api/me lacks the project')
  const info = JSON.parse((await M.get(`/api/p${proj}`)).html)
  expect(info.project.path === proj && info.conversations.length > 0, 'a member cannot read the project')
  const c = info.conversations[0].id
  const t = JSON.parse((await M.get(`/api/p${proj}/chat/${c}`)).html)
  expect(Array.isArray(t.items) && t.items.some(i => i.t === 'person'), 'the conversation has no messages')
  for (const u of [`/api/p${proj}`, `/api/p${proj}/chat/${c}`]) { const x = await N.get(u); expect(x.status === 404, `outsider ${u}: ${x.status}`) }
  const all = await Promise.all(info.conversations.map(async k => JSON.parse((await M.get(`/api/p${proj}/chat/${k.id}`)).html).items))
  const charts = all.flat().filter(i => i.t === 'made' && i.kind === 'chart')
  expect(charts.length && charts.every(i => i.svg.startsWith('<svg') && i.svgNarrow.startsWith('<svg')), 'no chart, drawn, in the conversations')
  // build 13 of the apps: the charts and tables placed in a document, and whether to keep looking for a job's report
  const placed = all.flat().filter(i => i.t === 'made' && i.parts).flatMap(i => i.parts)
  expect(placed.some(x => x.made?.kind === 'chart' && x.made.svg.startsWith('<svg')) && placed.some(x => x.made?.kind === 'table' && x.made.rows.length) && placed.some(x => x.text), 'a page\'s chart and table are not in its preview')
  expect(all.flat().filter(i => i.t === 'made').every(i => !/\{\{/.test(i.text || '')), 'an app that shows only the text gets the {{chart}} marks')
  expect(typeof t.watch === 'boolean' && (t.asks === null || (t.asks.text.startsWith('Waiting for you: ') && t.asks.id)), 'the apps are not told of a running job or an open ask')
  const out = JSON.parse((await N.get('/api/me')).html)
  expect(!out.projects.some(p => p.path === proj), 'an outsider\'s /api/me lists the project')
  const page = await (await fetch(`${ORIGIN}${proj}/library`, { headers: { Cookie: O.cookie(), 'User-Agent': 'Workshop TheWorkshopApp/0.1' } })).text()
  expect(page.includes('data-app') && page.includes('class="rail'), 'the app\'s page is not marked for the app')
  const site = await (await fetch(`${ORIGIN}${proj}/library`, { headers: { Cookie: O.cookie() } })).text()
  expect(!site.includes('data-app'), 'a browser\'s page is marked for the app')
})
