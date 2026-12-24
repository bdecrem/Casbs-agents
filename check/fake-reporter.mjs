// The stand-in Claude's answers for Reporter (check/fake-claude.mjs sends its requests here): the newsletter
// assistant and the designer. Rules on the last thing a person wrote:
//   "do <tool> <json>"  -> calls that tool with that input; after the result, one line with the result (check/flow.mjs)
//   a few plain sentences, for the screenshots (check/shots.mjs), each with a plain answer after its tool:
//     "call it <name>"                -> save_brief, the name and what it is
//     "propose searches ... <url>"    -> propose_search twice: PubMed, and the feed at <url>
//     "test the supply"               -> find_stories over 1 to 7 December 2026, as a trial
//     "keep <url>"                    -> keep_page
//     "write the edition"             -> list_stories, then write_edition from the paper, its coverage and a news item
//     "five designs"                  -> propose_designs
//     "every weekday at 7"            -> propose_schedule, weekdays at 07:00, in the approver's zone
//     "skip the format and the design" -> skip_step for those two, with those words
//   Bart's first message ("a daily newsletter with 3-5 stories ...") -> the about part, a daily schedule and two searches
//   the app's "It is time for the edition of <day>" -> write_edition from the first three stories it names
//     "design"                        -> change_design
//   a job report from the app ("Reporter (the app ...") -> a short answer
//   otherwise           -> a question back
// The designer answers with a template of its own, or with a template holding a script when the brief says "bad"; it
// keeps the logo it is given, and draws a new one when asked. The art director gives four directions (with the
// settled name, or four names of its own); each concept's designer draws a logo and a template in its direction's
// colours, and the fourth draws a logo with a script when the look asked for "one bad logo".
export const isReporter = system => system.startsWith('You are the newsletter assistant in Reporter')
export const isDesigner = system => system.startsWith('You design HTML email templates for Reporter')
export const isDirector = system => system.startsWith('You are the art director of Reporter')
export const isConcept = system => system.startsWith('You design one complete look for a newsletter in Reporter')

const id = () => `toolu_${Math.random().toString(36).slice(2, 12)}`
const call = (name, input) => ({ type: 'tool_use', id: id(), name, input })
const text = t => [{ type: 'text', text: t }]
const PLAIN = {
  save_brief: 'I put the name and what the letter is for in the brief. Next: where the stories come from. PubMed covers the health studies; for local news, does the Quay Gazette have a feed?',
  propose_search: 'I proposed two searches: PubMed for studies on work and health at the quays, and the Quay Gazette\'s feed for local news. Approve the ones you want, and I will test how many stories they bring in a week.',
  find_stories: 'I am testing the supply over the first week of December. I will tell you what came in.',
  keep_page: 'I kept the Example Daily\'s article on the night-shift study, so it can go with the paper as its coverage.',
  write_edition: 'Edition 1 is on the Editions page: the night-shift study with its coverage, and the night hall at the fish market. I left out the noise study, which found no effect, because the brief asks for one study a week.',
  change_design: 'I changed the design: Georgia throughout and the section titles in deep green. The draft is drawn again in it.',
  propose_schedule: 'I proposed it: every weekday at 7:00 in the morning, in your time zone. Approve it, and each edition then comes to you by email.',
  skip_step: 'Noted: we pass over the format and the design for now. Now the edition.',
  propose_designs: 'I would take Line: it keeps many short stories easy to scan.',
}

// the opening text of the turn now under way (the person's or the app's message, not a tool result)
const turnOpening = msgs => {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const c = msgs[i].role === 'user' && Array.isArray(msgs[i].content) ? msgs[i].content : null
    if (c && c.some(b => b.type === 'text')) return c.filter(b => b.type === 'text').map(b => b.text).join('\n')
  }
  return ''
}
const BART = /a daily newsletter with 3-5 stories/i
export function fakeReporter(msgs, result) {
  const last = msgs[msgs.length - 1]
  // a scheduled edition: the app names the date and the stories that came in; write it from the first three
  const opening = turnOpening(msgs)
  const due = /It is time for the edition of[\s\S]*?write_edition for the date (\d{4}-\d{2}-\d{2})/.exec(opening)
  if (due) {
    if (result) return text(result.is_error ? `That did not work: ${result.content}` : 'The edition is written from what came in since the last one, and it goes out now.')
    const ids = [...opening.matchAll(/^(\d+): /gm)].map(m => Number(m[1])).slice(0, 3)
    return [call('write_edition', { date: due[1], subject: `What came in, ${due[1]}`, account: `${ids.length} new stories came in; all of them are here.`,
      sections: [{ title: 'Today', items: ids.map(id => ({ story: id, headline: `Story ${id}`, summary: 'Written from its kept text.' })) }] })]
  }
  // sources that can no longer be read: another address for each, in its place
  if (/^Reporter \(the app[^\n]*can no longer be read/m.test(opening)) {
    if (result) return text(result.is_error ? `That did not work: ${result.content}` : 'I found another address for it.')
    return [...opening.matchAll(/^- id (\d+) "([^"]+)" \(feed: (\S+)\): /gm)].map(m => call('propose_search', { label: `${m[2]}, new address`, service: 'feed', url: m[3].replace('gone.xml?', 'feed.xml?day=2026-12-18&'), why: 'The same paper at the address it uses now.', replaces: Number(m[1]) }))
  }
  const said = msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).reverse().find(b => b.type === 'text' && /^[^:\n]{1,100}: /.test(b.text) && !/^(Newsletter project: |The counts of this search|Reporter \(the app)/.test(b.text))?.text || ''
  if (result && BART.test(said) && !/^[^:]+: do \w+ /.test(said)) return text('I saved what it is about, and proposed a daily schedule and where I would look for stories: PubMed for studies on AI and thinking, and OpenAlex for wider research on human control of AI. Approve the ones you want; then I will test how many stories they bring in a day before we talk about the format.')
  if (result) {
    const prev = msgs[msgs.length - 2].content.find(b => b.type === 'tool_use')
    if (/^[^:]+: do \w+ /.test(said)) return text(result.is_error ? `That did not work: ${result.content}` : `Done (${prev?.name}): ${String(result.content).slice(0, 300)}`)
    if (result.is_error) return text(`That did not work: ${result.content}`)
    if (prev?.name === 'list_stories' && /write the edition/i.test(said)) {
      const all = JSON.parse(result.content).stories
      const paper = all.find(s => s.kind === 'paper' && /Night shifts/.test(s.title)), page = all.find(s => s.kind === 'page'), news = all.find(s => /night hall/.test(s.title))
      return [call('write_edition', { date: '2026-12-07', subject: 'Night shifts cost dock workers an hour of sleep', opening: 'One study and one piece of local news this week.',
        account: 'The searches found four stories in the first week of December: two studies and two local news items. I used one study, with an article about it, and one news item. I left out the noise study, which found no effect, because the brief asks for one study a week, and the ferry timetable, which the board already announced.',
        sections: [{ title: 'Research', items: [{ story: paper.id, headline: 'Night shifts cost dock workers an hour of sleep', summary: 'Researchers followed forty dock workers for six weeks. Those on night shifts slept about an hour less on average than those on days.',
          lines: [{ label: 'Evidence', text: 'One group of forty workers, followed for six weeks; no comparison harbour.' }], coverage: [page.id] }] },
        { title: 'On the quays', items: [{ story: news.id, headline: 'The fish market opens a night hall', summary: 'A night hall opens so the late boats can sell their catch.' }] }] })]
    }
    return text(PLAIN[prev?.name] || 'Done.')
  }
  const report = (Array.isArray(last.content) ? last.content : []).find(b => b.type === 'text' && /^Reporter \(the app/.test(b.text))
  if (report) return /^[^:]+: do \w+ /.test(said) ? text(`The search ended. ${report.text.slice(report.text.indexOf(':') + 2, report.text.indexOf(':') + 160)}`)
    : text('The test is in: in the first week of December PubMed found two studies on quay work and the Gazette two news items, all four new. That is enough for one study and one news item a week, not for a daily letter.')
  if (BART.test(said)) return [call('save_brief', { part: 'about', text: 'A daily newsletter of 3 to 5 stories on AI and human flourishing: some news, mostly how AI changes how we think, efforts to keep people in control of AI, and ways to think about constitutional AI.' }),
    call('propose_schedule', { days: ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'], time: '07:00', why: 'Daily, in the morning.' }),
    call('propose_search', { label: 'PubMed: AI and cognition', service: 'pubmed', query: '"artificial intelligence"[tiab] AND (cognition OR thinking)', why: 'Studies on how AI changes the way people think.' }),
    call('propose_search', { label: 'OpenAlex: human control of AI', service: 'openalex', query: 'human oversight artificial intelligence', why: 'Research on keeping people in control of AI.' })]
  const m = /\bdo (\w+) (\{[\s\S]*\})\s*$/.exec(said)
  if (m) return [call(m[1], JSON.parse(m[2]))]
  let x
  if (/every weekday at 7/i.test(said)) return [call('propose_schedule', { days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'], time: '07:00', why: 'Weekday mornings, before the board meets.' })]
  if (/skip the format and the design/i.test(said)) return [call('skip_step', { steps: ['format', 'design'], words: 'skip the format and the design' })]
  if ((x = /call it ([^.]+)/i.exec(said))) return [call('save_brief', { part: 'name', text: x[1].trim() }), call('save_brief', { part: 'about', text: 'A weekly letter for the harbour board on work and health at the quays: one study and one piece of local news, in plain words.' })]
  if ((x = /propose searches[\s\S]*?(https?:\/\/\S+?)\.?$/i.exec(said))) return [call('propose_search', { label: 'PubMed: quay work and health', service: 'pubmed', query: 'dock workers[tiab] AND (sleep OR health)', why: 'Studies on the health of people who work at the quays.' }),
    call('propose_search', { label: 'Quay Gazette', service: 'feed', url: x[1], why: 'Local news from the harbour.' })]
  if (/test the supply/i.test(said)) return [call('find_stories', { since: '2026-12-01', until: '2026-12-07', trial: true })]
  if ((x = /keep (https?:\/\/\S+?)\.?$/i.exec(said))) return [call('keep_page', { url: x[1] })]
  if (/write the edition/i.test(said)) return [call('list_stories', { since: '2026-12-01', until: '2026-12-07' })]
  if (/: I chose the design "/.test(said)) return text('Would you like any tweaks before I go on: the colors, the picture at the top, the type?')
  if (/five designs/i.test(said)) return [call('propose_designs', { about: 'A weekly letter for the harbour board on work and health at the quays.', tone: 'Plain and friendly.', look: 'Something cheerful.' })]
  if (/design/i.test(said)) return [call('change_design', { brief: 'Georgia throughout, section titles in deep green, generous space between items.' })]
  return text('Who reads it, and how often should it come out? Tell me too what a good week looks like: how many studies, how much local news.')
}

const FONT = 'Georgia, serif'
const GOOD = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;"><tr><td style="font-family:${FONT};color:#111111;">
<p style="margin:0;font-size:30px;line-height:36px;font-weight:bold;">{{newsletter}}</p><p style="margin:6px 0 24px;font-size:15px;line-height:22px;color:#444444;">Edition {{number}}, {{date}}. Designed by the stand-in.</p>
{{#each opening}}<p style="margin:0 0 16px;font-size:17px;line-height:27px;">{{text}}</p>{{/each}}
{{#each sections}}<p style="margin:28px 0 4px;font-size:21px;line-height:28px;font-weight:bold;color:{{color}};border-bottom:2px solid {{color}};padding-bottom:4px;">{{title}}</p>
{{#each items}}<p style="margin:18px 0 4px;font-size:14px;line-height:20px;color:#444444;">{{source}} &middot; {{date}}</p><p style="margin:0 0 8px;font-size:20px;line-height:27px;font-weight:bold;"><a href="{{link}}" style="color:#111111;">{{headline}}</a></p>
{{#each summary}}<p style="margin:0 0 10px;font-size:17px;line-height:27px;">{{text}}</p>{{/each}}{{#each lines}}<p style="margin:0 0 8px;font-size:15px;line-height:23px;"><strong>{{label}}:</strong> {{text}}</p>{{/each}}
{{#each coverage}}<p style="margin:0 0 8px;font-size:15px;line-height:23px;">Also: <a href="{{link}}" style="color:#111111;">{{title}}</a>, {{source}}</p>{{/each}}{{/each}}{{/each}}
</td></tr></table></td></tr></table>`
export function fakeDesigner(t) {
  const brief = (/The design brief:\n([\s\S]*?)\n\n/.exec(t) || [])[1] || ''
  const keep = (/The newsletter's logo, to keep as it is: (<img[^>]*>)/.exec(t) || [])[1] || ''
  const keepArt = (/The masthead picture, to keep as it is unless the brief asks to drop it: (<img[^>]*>)/.exec(t) || [])[1] || ''
  const fresh = (/Its address will be (\S+?)\.\s/.exec(t) || [])[1]
  const logo = fresh ? `LOGO:\n${logoSvg('#0b5d3b', '#ffd23f', 200, 60)}\n` : ''
  const img = fresh ? `<img src="${fresh}" width="200" height="60" alt="{{newsletter}}" style="display:block;border:0;outline:none;">` : keep
  const top = (/\(ART, required\)\. Its address will be (\S+?);/.exec(t) || [])[1]
  // the picture at the top stays unless the brief of a check says the designer forgets it
  const stays = /\bforget\b/i.test(brief) ? null : (/The picture at the top \((\S+?)\) stays/.exec(t) || [])[1]
  const artImg = top ? `<img src="${top}" width="600" height="200" alt="" style="display:block;border:0;">` : keepArt || (stays ? `<img src="${stays}" width="600" alt="" style="display:block;border:0;">` : '')
  const good = GOOD.replace('<p style="margin:0;font-size:30px', `${img}${artImg}<p style="margin:0;font-size:30px`)
  return text(/\bbad\b/i.test(brief) ? `PALETTE: #0b6e4f\nTEMPLATE:\n<script>alert(1)</script>${good}` : `PALETTE: #0b5d3b, #7a2e1f\n${logo}${top ? `ART:\n${logoSvg('#0b5d3b', '#ffd23f', 600, 200)}\n` : ''}TEMPLATE:\n${good}`)
}

// ---- the four concepts
const NAMES = ['Tidewater', 'Quay Notes', 'The Bollard', 'Low Tide']
const LOOKS = [
  { bg: '#ff5a1f', ink: '#111111', accent: '#111111', head: "Impact, 'Arial Black', sans-serif", body: 'Verdana, Arial, sans-serif', line: 'An orange masthead with a buoy, and every story under a big black number.' },
  { bg: '#1857d6', ink: '#ffffff', accent: '#ffd23f', head: "'Arial Black', Arial, sans-serif", body: 'Georgia, serif', line: 'A cobalt front page with the lead story set huge and a yellow wave mark.' },
  { bg: '#ffd23f', ink: '#111111', accent: '#d6246e', head: "'Trebuchet MS', Arial, sans-serif", body: "'Trebuchet MS', Arial, sans-serif", line: 'Lemon yellow bands, pink numbers in circles, and a crane drawn as the logo.' },
  { bg: '#0f3d3e', ink: '#ffffff', accent: '#7fe0c8', head: 'Georgia, serif', body: 'Georgia, serif', line: 'A quiet deep-green masthead with a lighthouse, and stories set like a ledger.' },
]
export function fakeDirector(t) {
  const name = (/Its name, settled: ([^\n]+)/.exec(t) || [])[1]
  return text(JSON.stringify(LOOKS.map((l, i) => ({ name: name || NAMES[i], bright: i < 3, line: l.line, direction: `Direction ${i + 1}: masthead in ${l.bg}, headlines in ${l.head}.` }))))
}
const logoSvg = (bg, fg, w, h, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${extra}<circle cx="${h / 2}" cy="${h / 2}" r="${h / 2 - 4}" fill="${fg}"/><path d="M${h * 0.2} ${h * 0.6} Q${h * 0.35} ${h * 0.4} ${h * 0.5} ${h * 0.6} T${h * 0.8} ${h * 0.6}" fill="none" stroke="${bg}" stroke-width="5" stroke-linecap="round"/><text x="${h + 10}" y="${h * 0.65}" font-family="'Arial Black', Arial" font-size="${Math.round(h * 0.38)}" fill="${fg}">Harbour</text></svg>`
export function fakeConcept(t) {
  const name = (/Your direction, "([^"]+)"/.exec(t) || [])[1] || ''
  const i = Math.max(0, Number((/Direction (\d)/.exec(t) || [])[1] || 1) - 1)
  const l = LOOKS[i]
  const addr = (/the logo (\S+?);/.exec(t) || [])[1]
  const artAddr = (/the masthead picture, if you draw one, (\S+?);/.exec(t) || [])[1]
  const withArt = i <= 1     // the first two draw a masthead picture with gradients
  const art = withArt ? `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200" viewBox="0 0 600 200"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14324a"/><stop offset="1" stop-color="#ff9a6b"/></linearGradient><radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#fff3c4"/><stop offset="1" stop-color="#fff3c4" stop-opacity="0"/></radialGradient></defs><rect width="600" height="200" fill="url(#sky)"/><circle cx="460" cy="80" r="70" fill="url(#glow)"/><path d="M0 160 Q150 130 300 155 T600 150 V200 H0Z" fill="#0b2233" fill-opacity="0.9"/></svg>` : ''
  const bad = i === 3 && /one bad logo/i.test(t)
  const svg = logoSvg(l.bg, l.ink, 240, 72, bad ? '<script>alert(1)</script>' : '')
  const tpl = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;"><tr><td align="center" style="padding:0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td style="background-color:${l.bg};padding:28px 24px;"><img src="${addr}" width="240" height="72" alt="{{newsletter}}" style="display:block;border:0;outline:none;">
<p style="margin:12px 0 0;font-family:${l.body};font-size:15px;line-height:22px;color:${l.ink};">Edition {{number}} &middot; {{date}}</p></td></tr>${withArt ? `<tr><td><img src="${artAddr}" width="600" height="200" alt="" style="display:block;border:0;outline:none;width:100%;max-width:600px;height:auto;"></td></tr>` : ''}
{{#each sections}}<tr><td style="padding:24px 24px 0;font-family:${l.head};font-size:26px;line-height:32px;color:#111111;">{{title}}</td></tr>
{{#each items}}<tr><td style="padding:16px 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="56" valign="top" style="font-family:${l.head};font-size:36px;line-height:40px;color:#111111;">{{number}}</td>
<td valign="top" style="font-family:${l.body};">
<p style="margin:0 0 4px;font-size:14px;line-height:20px;color:#444444;">{{source}} &middot; {{date}}</p>
<p style="margin:0 0 8px;font-size:20px;line-height:26px;font-weight:bold;"><a href="{{link}}" style="color:#111111;text-decoration:underline;">{{headline}}</a></p>
{{#each summary}}<p style="margin:0 0 10px;font-size:16px;line-height:25px;color:#222222;">{{text}}</p>{{/each}}
{{#each lines}}<p style="margin:0 0 8px;font-size:15px;line-height:23px;color:#222222;"><strong>{{label}}:</strong> {{text}}</p>{{/each}}
{{#each coverage}}<p style="margin:0 0 8px;font-size:15px;line-height:23px;color:#222222;">Also: <a href="{{link}}" style="color:#111111;">{{title}}</a>, {{source}}</p>{{/each}}
</td></tr></table></td></tr>{{/each}}{{/each}}
<tr><td style="background-color:${l.bg};padding:20px 24px;font-family:${l.body};font-size:14px;line-height:20px;color:${l.ink};">{{newsletter}} &middot; {{date}}. Drawn by the stand-in for ${name}.</td></tr>
</table></td></tr></table>`
  return text(`PALETTE: ${l.bg}, ${l.accent}\nLOGO:\n${svg}\n${withArt ? `ART:\n${art}\n` : ''}TEMPLATE:\n${tpl}`)
}
