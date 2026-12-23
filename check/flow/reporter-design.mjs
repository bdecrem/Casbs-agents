// Reporter's designs: the five templates, logos, choosing and changing one, and who may see them.
import { DATA, ORIGIN, fake, step, has, expect } from './world.mjs'
import { O, N, proj, lastCall } from './researcher.mjs'
import { rproj, rconv, rpid, rdb, rsay, rdo, rsearch, rjob } from './reporter.mjs'

// ---- Reporter: the five designs to choose from (lib/reporter/concepts.mjs, templates.mjs): the Workshop's own
// templates, Picked, Line, Lights On, Catalog and Press, drawn on the newest edition with the settled name; no model is called
let rconcepts = [], rlogo = ''
export const designCalls = () => fake.calls.map(c => c.body).filter(b => /^You (are the art director|design one complete look|design HTML email templates) /.test(b.system?.[1]?.text || ''))
await step('Reporter: the five designs are the Workshop\'s templates on the newest edition, side by side, with the settled name, and no model is called', async () => {
  const before = designCalls().length
  const r = await rdo('propose_designs', {})
    rconcepts = [...r.html.matchAll(new RegExp(`formaction="${rproj}/designs/(\\d+)/choose"`, 'g'))].map(m => m[1])
  expect(rconcepts.length === 5, `${rconcepts.length} designs to choose from on the page`)
  expect(/<section class="concepts" id="designs-\d+"/.test(r.html) && has(r, 'class="design-row"') && has(r, 'Use Lights On</button>') && r.html.lastIndexOf('class="concepts"') > r.html.lastIndexOf('class="msg msg-agent"') && !has(r, 'Made five designs'), 'the designs are not shown last, with a button each')
  for (const id of rconcepts) expect(has(r, `<iframe src="${rproj}/designs/${id}/email"`) && new RegExp(`designs/${id}/email"[^>]*loading="lazy"`).test(r.html), `design ${id} has no lazy preview`)
  const names = [...r.html.matchAll(/<span class="design-name">([^<]*)<\/span>/g)].map(m => m[1])
  expect(names.join('|') === 'Picked|Line|Lights On|Catalog|Press', `the five are: ${names.join(', ')}`)
  expect(has(r, 'the next story on a yellow band'), 'the lines do not show')
  expect(designCalls().length === before, 'a model was called for the five designs')
  const looks = { 0: '#ffc9cf', 1: '/static/reporter/line-top.png', 2: '#1d2358', 3: '/static/reporter/catalog-top.png', 4: '/static/reporter/press-top.png' }
  for (const [k, colour] of Object.entries(looks)) {
    const mail = await O.get(`${rproj}/designs/${rconcepts[k]}/email`)
    expect(has(mail, 'The fish market opens a night hall') && has(mail, 'The Harbour Letter') && has(mail, colour) && !has(mail, '<script') && !has(mail, '<style'), `design ${Number(k) + 1} is not the newest edition drawn in its look`)
  }
  const mail = await O.get(`${rproj}/designs/${rconcepts[0]}/email`)
  // the templates' pictures are files anyone may fetch, as an email program does
  const { TEMPLATES } = await import('../../lib/reporter/templates.mjs')
  const { picturesIn } = await import('../../lib/reporter/pictures.mjs')
  const shown = TEMPLATES.flatMap(t => picturesIn(t.template)).flatMap(u => u.includes('{{turn}}') ? [1, 2, 3, 4].map(n => u.replace('{{turn}}', n)) : [u])
  expect(shown.length === 24, `${shown.length} pictures in the templates`)
  for (const u of shown) { const p = await fetch(u); expect(p.status === 200 && p.headers.get('content-type') === 'image/png', `${u} answered ${p.status}`) }
  expect(/default-src 'none'/.test(mail.headers.get('content-security-policy')) && /sandbox/.test(mail.headers.get('content-security-policy')), 'a design\'s email is not served under the email policy')
  const full = await O.get(`${rproj}/designs/${rconcepts[1]}`)
  expect(full.status === 200 && has(full, 'Back to the five designs') && has(full, `<iframe class="edition-frame" src="${rproj}/designs/${rconcepts[1]}/email"`) && has(full, 'Design 2 of 5, drawn on edition 2.') && has(full, 'Next: Lights On') && has(full, 'Previous: Picked'), 'the full-size page is wrong')
})
await step('Reporter: a logo with a script, a link or anything from outside is refused', async () => {
  process.env.CASBS_AGENTS_ORIGIN = ORIGIN; process.env.CASBS_AGENTS_DATA = DATA
  const { checkSvg } = await import('../../lib/reporter/logo.mjs')
  const ok = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><rect width="40" height="40" fill="#ff5a1f"/><text x="48" y="28" font-family="Arial" font-size="20" fill="#111111">Hi</text></svg>'
  expect(checkSvg(ok).width === 100, 'a plain logo was refused')
  const grad = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><defs><radialGradient id="g1" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffeeaa"/><stop offset="1" stop-color="#ffeeaa" stop-opacity="0"/></radialGradient></defs><rect width="600" height="200" fill="#14324a"/><circle cx="300" cy="100" r="90" fill="url(#g1)" fill-opacity="0.8"/></svg>'
  { const g = checkSvg(grad, 'art'); expect(g.width === 600 && g.svg.includes('<radialGradient id="g1"') && g.svg.includes('fill="url(#g1)"'), 'a masthead picture with a gradient was refused or rebuilt wrong') }
  const refusedAs = (s, kind) => { try { checkSvg(s, kind); return false } catch { return true } }
  for (const [what, s] of [['a gradient it does not have', grad.replace('fill="url(#g1)"', 'fill="url(#g2)"')], ['a remote gradient', grad.replace('fill="url(#g1)"', 'fill="url(https://example.org/a.svg#g1)"')],
    ['url( in a stop colour', grad.replace('stop-color="#ffeeaa"/>', 'stop-color="url(#g1)"/>')], ['a gradient outside defs', grad.replace('<defs>', '').replace('</defs>', '')], ['an id on a shape', grad.replace('<rect ', '<rect id="r" ')],
    ['a masthead picture wider than the email', grad.replace('width="600"', 'width="900"')]])
    expect(refusedAs(s, 'art'), `a masthead picture with ${what} was allowed`)
  expect(refusedAs(grad, 'logo') && refusedAs(grad, 'ornament'), 'a picture the size of a masthead was allowed as a logo or an ornament')
  { const { templateProblem } = await import('../../lib/reporter/email.mjs'); const a = ['https://x.test/logo/a.png', 'https://x.test/logo/b.png', 'https://x.test/logo/c.png']
    const t = n => [...a, 'https://x.test/logo/d.png'].slice(0, n).map(u => `<img src="${u}" width="10" height="10" alt="">`).join('') + '{{newsletter}}'
    expect(!templateProblem(t(3), a) && /not one the person gave/.test(templateProblem(t(4), a) || ''), 'a fourth picture was allowed') }
  const refused = s => { try { checkSvg(s); return false } catch { return true } }
  for (const [what, s] of [['a script', ok.replace('<rect', '<script>alert(1)</script><rect')], ['a link', ok.replace('<rect', '<a href="https://example.org/"><circle r="4"/></a><rect')],
    ['an xlink', ok.replace('<rect', '<use xlink:href="#x"/><rect')], ['a remote fill', ok.replace('fill="#ff5a1f"', 'fill="url(https://example.org/x.svg#a)"')],
    ['a picture', ok.replace('<rect', '<image href="https://example.org/x.png" width="4" height="4"/><rect')], ['an event', ok.replace('<rect', '<rect onclick="x()"')],
    ['a style', ok.replace('<rect', '<style>@import url(https://example.org/x.css)</style><rect')], ['a foreign object', ok.replace('<rect', '<foreignObject><p>x</p></foreignObject><rect')],
    ['an entity', ok.replace('Hi', '&ext;')], ['a doctype', `<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]>${ok}`], ['too large', ok.replace('width="100"', 'width="5000"')]])
    expect(refused(s), `a logo with ${what} was allowed`)
})
await step('Reporter: choosing makes the design, shrinks the choice to a line and shows the draft redrawn; the name stays the newsletter\'s; the agent hears who chose which', async () => {
  await O.get(rconv)
  const r = await O.submit(`${rproj}/designs/${rconcepts[0]}/choose`, {})
  expect(has(r, 'Edition 2 is now in the design Picked.') && has(r, 'Your design: Picked.') && !/<section class="concepts"[^>]*><form/.test(r.html), 'the choice is not one line, or the draft was not drawn again')
  expect(r.html.lastIndexOf('class="draft-frame"') > r.html.lastIndexOf('Edition 2 is now in the design') && (r.html.match(/class="draft-frame"/g) || []).length === 1, 'the draft is not shown whole, once, last')
  const brief = await O.get(`${rproj}/brief`)
  expect(has(brief, 'The Harbour Letter') && !has(brief, '>Picked<'), 'the brief lost its name or took the design\'s')
  const two = await O.get(`${rproj}/editions/2/email`), one = await O.get(`${rproj}/editions/1/email`)
  expect(has(two, '#ffc9cf') && has(two, 'The Harbour Letter') && !has(one, '#ffc9cf'), 'the draft was not redrawn in the chosen design, or the final edition was')
  await rsay('Thanks.')
  expect(lastCall().messages.at(-1).content.some(c => c.type === 'text' && /Olga[^"]* chose the design "Picked" \(one of the five shown\) to start from; edition 2 is drawn again in it/.test(c.text)), 'the agent did not hear who chose which')
  expect(lastCall().messages.at(-1).content.some(c => c.type === 'text' && /design started from "Picked"/.test(c.text)), 'the agent does not see which design is in force')
})
await step('Reporter: a design change starts from the chosen one; a new logo is a PNG at twice its size, served without sign-in at its token address and nowhere else', async () => {
  const before = (() => { const db = rdb(); const d = db.prepare('SELECT logo_id, concept_id FROM designs ORDER BY id DESC LIMIT 1').get(); db.close(); return d })()
  const d = await rdo('change_design', { brief: 'Bigger section titles.' })
  expect(has(d, 'Changed the design.'), 'the design was not changed')
  const designer = designCalls().at(-1)
  expect(designer.model === 'claude-opus-5-6' && designer.max_tokens === 128000 && designer.messages[0].content[0].text.includes('The newsletter has no logo: draw none') && designer.messages[0].content[0].text.includes('#ffc9cf'), 'the designer did not start from the chosen design, or is not on Opus 5.6 with room for a long design')
  const after = (() => { const db = rdb(); const x = db.prepare('SELECT logo_id, concept_id FROM designs ORDER BY id DESC LIMIT 1').get(); db.close(); return x })()
  expect(after.logo_id === null && after.concept_id === before.concept_id, 'the change lost the design it started from')
  const drawn = await O.get(`${rproj}/editions/2/email`)
  expect(has(drawn, 'Designed by the stand-in'), 'the draft was not redrawn')
  // Dec 21: a softer colour in the header took the drawing away, and the assistant said the rest had stayed
  const lost = await rdo('change_design', { brief: 'A softer header colour, and forget the drawing.' })
  expect(has(lost, 'The design was not changed.') && lost.html.includes('left out the picture at the top') && (await O.get(`${rproj}/editions/2/email`)).html.replace(/nonce="[^"]*"/g, '') === drawn.html.replace(/nonce="[^"]*"/g, ''), 'a change nobody asked for took the picture at the top away')
  // the picture at the top, from the drawing there is; then again, from the one just made
  await rdo('change_design', { brief: 'Put two rowing boats in the picture at the top.', new_art: true })
  const top = () => { const db = rdb(); const x = db.prepare('SELECT d.logo_id, d.pictures FROM designs d ORDER BY d.id DESC LIMIT 1').get(); db.close(); return x }
  expect(top().logo_id === null && JSON.parse(top().pictures).some(x => x.role === 'art'), 'no new picture at the top was kept, or it came with a logo')
  await rdo('change_design', { brief: 'Make the boats red.', new_art: true })
  expect(/this is its drawing[\s\S]*<svg [^>]*width="600" height="200"/.test(designCalls().at(-1).messages[0].content[0].text), 'the designer did not get the drawing there is')
  const n = await rdo('change_design', { brief: 'A new logo with a seed.', new_logo: true })
  expect(has(n, 'Changed the design.'), 'the design with a new logo was refused')
  const fresh = (() => { const db = rdb(); const x = db.prepare('SELECT d.logo_id, l.token, l.width, l.svg FROM designs d JOIN logos l ON l.id = d.logo_id ORDER BY d.id DESC LIMIT 1').get(); db.close(); return x })()
  expect(fresh && fresh.width === 200 && fresh.svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"'), 'no new logo was kept, or not its checked drawing')
  rlogo = `${ORIGIN}/logo/${rpid}.${fresh.token}.png`
  const res = await fetch(rlogo)
  const png = Buffer.from(await res.arrayBuffer())
  expect(res.status === 200 && res.headers.get('content-type') === 'image/png' && /immutable/.test(res.headers.get('cache-control')) && !res.headers.get('set-cookie'), `the logo answered ${res.status} ${res.headers.get('content-type')}`)
  expect(png.toString('latin1', 1, 4) === 'PNG' && png.readUInt32BE(16) === 400 && png.readUInt32BE(20) === 120, `the logo is not a 400 by 120 PNG: ${png.length} bytes`)
  for (const u of [`/logo/${rpid}.${fresh.token}.svg`, `/logo/${rpid}.${fresh.token.replace(/^./, c => c === 'A' ? 'B' : 'A')}.png`, `/logo/${rpid}.png`, `/logo/${fresh.token}.png`, `/logo/AAAAAAAAAAAA.${fresh.token}.png`]) {
    const x = await fetch(ORIGIN + u)
    expect(x.status === 404, `${u} answered ${x.status}`)
  }
  const signedOut = await fetch(`${ORIGIN}${rproj}/designs/${rconcepts[0]}/email`, { redirect: 'manual' })
  expect(signedOut.status === 303 || signedOut.status === 302, `a design's email answered ${signedOut.status} without sign-in`)
  const again = await O.get(`${rproj}/editions/2/email`)
  expect(has(again, `/logo/${rpid}.${fresh.token}.png" width="200" height="60" alt="The Harbour Letter"`), 'the draft does not show the new logo')
})
await step('Reporter: someone outside the project gets 404 on the designs, their previews and the button', async () => {
  await N.get('/account')
  for (const u of [`/designs/${rconcepts[0]}`, `/designs/${rconcepts[0]}/email`]) { const x = await N.get(rproj + u); expect(x.status === 404, `outsider ${u}: ${x.status}`) }
  expect((await N.post(`${rproj}/designs/${rconcepts[0]}/choose`, {})).status === 404, 'an outsider could choose a design')
  await O.get(proj)
  expect((await O.get(`${proj}/designs/1`)).status === 404, 'a design answered on a Researcher project')
})
await step('Reporter: an outsider gets 404 everywhere; each type\'s own parts answer 404 on the other type', async () => {
  await N.get('/account')
  for (const u of ['', '/editions', '/editions/1', '/editions/1/email', '/stories', '/brief', '/settings', `/jobs/${rjob}`, rconv.slice(rproj.length)]) {
    const x = await N.get(rproj + u); expect(x.status === 404, `${u || '/'} answered ${x.status} to an outsider`)
  }
  for (const u of ['/editions/2/final', '/send']) { const x = await N.post(rproj + u, { text: 'x' }); expect(x.status === 404, `outsider POST ${u}: ${x.status}`) }
  for (const u of ['/library', '/library/1', '/outputs', '/decisions']) { const x = await O.get(rproj + u); expect(x.status === 404, `Reporter ${u} answered ${x.status}`) }
  await O.get(`${rproj}/settings`)
  for (const u of ['/settings/steps', `${rconv.slice(rproj.length)}/sources`, '/plan/sign', `/sources/${rsearch[0]}/approve`]) { const x = await O.post(rproj + u, {}); expect(x.status === 404, `Reporter POST ${u} answered ${x.status}`) }
  for (const u of ['/editions', '/stories', '/brief']) { const x = await O.get(proj + u); expect(x.status === 404, `Researcher ${u} answered ${x.status}`) }
  await O.get(proj)
  expect((await O.post(`${proj}/searches/1/approve`, {})).status === 404, 'a Reporter route answered on a Researcher project')
  const s = await O.get(`${rproj}/settings`)
  expect(has(s, 'Claude for this project') && !has(s, 'Which model does each step') && has(s, 'the brief, the sources'), 'the Reporter settings page is wrong')
})
