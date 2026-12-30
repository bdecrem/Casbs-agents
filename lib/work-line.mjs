// What an answer did, in words, for the one folded line above it: the site (lib/views/researcher.mjs foldSteps,
// lib/views/reporter.mjs) and the apps (lib/api.mjs) show the same. Before Dec 21, 2026 that line was a count
// ("15 steps"), which told the person nothing.
//   workLine(steps)     "Searched the web 5 times, read 4 web pages"; a step is a string, { text, title?, href? }, or
//                       { said } for a sentence the assistant wrote on the way
//   narrated(messages)  the ids of the messages whose words belong in that fold: a short sentence said between steps
//                       ("I'll look for outlets first"), out of date once the answer is there
//   worthALine(steps)   the steps that get a line; none when only sentences said on the way are left. Left out: a step
//                       whose result stands right under the answer (what it proposed, the designs), or a
//                       proposal the server refused, which the assistant sets right itself: neither needs a line
//   eventOf(m)          the app's own line in the conversation (a search that ended), short: { text, href }
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const wordsOf = s => typeof s === 'string' ? s : [s.text, s.title].filter(Boolean).join(' ')

// each: what the step line looks like, and the words for all of them together. n: how many; m: their matches
const KINDS = [
  [/^Searched the web for /, n => n === 1 ? 'searched the web' : `searched the web ${n} times`],
  [/^Read (?:https?:|a web page|a page on )/, n => `read ${plural(n, 'web page')}`],
  [/^Kept a page/, n => `kept ${plural(n, 'web page')} as ${n === 1 ? 'a story' : 'stories'}`],
  [/^Read (\d+) stor(?:y|ies)\.$/, (n, m) => `read ${plural(m.reduce((a, x) => a + Number(x[1]), 0), 'story', 'stories')}`],
  [/^(?:Saved|Updated) the brief/, () => 'updated the brief'],
  [/^(?:Wrote|Changed) edition (\d+)/, (n, m) => m.some(x => x[0].startsWith('Wrote')) ? `wrote edition ${m[0][1]}` : `changed edition ${m[0][1]}`],
  [/^Looked something up /, () => 'looked things up in the library'],
]
const PARTS_MAX = 4, WORDS_MAX = 70

export function workLine(steps) {
  const groups = new Map()
  for (const s of steps) {
    if (s?.said) continue
    const w = wordsOf(s).trim()
    const kind = KINDS.findIndex(([re]) => re.test(w))
    const key = kind >= 0 ? kind : w
    if (!groups.has(key)) groups.set(key, { kind, w, matches: [] })
    groups.get(key).matches.push(kind >= 0 ? KINDS[kind][0].exec(w) : [w])
  }
  const parts = [...groups.values()].map(g => g.kind >= 0 ? KINDS[g.kind][1](g.matches.length, g.matches)
    : g.w.length > WORDS_MAX ? null : (g.w[0].toLowerCase() + g.w.slice(1)).replace(/[.:]$/, ''))
  const known = parts.filter(Boolean), shown = known.slice(0, PARTS_MAX), more = parts.length - shown.length
  if (!shown.length) return plural(steps.filter(s => !s?.said).length, 'step')
  const line = `${shown.join(', ')}${more ? `, and ${more} more` : ''}`
  return line[0].toUpperCase() + line.slice(1)
}

const ASIDE_MAX = 240
export function narrated(messages) {
  const out = new Set()
  let turn = []
  const end = () => { for (const { id, text } of turn.slice(0, -1)) if (text.length <= ASIDE_MAX && !/\n|\?/.test(text)) out.add(id); turn = [] }
  for (const m of messages) {
    if (m.kind === 'said' || m.kind === 'error') { end(); continue }
    if (m.kind !== 'reply' || !m.content) continue
    const text = JSON.parse(m.content).filter(b => b.type === 'text').map(b => b.text).join('').trim()
    if (text) turn.push({ id: m.id, text })
  }
  end()
  return out
}

const isShownBelow = s => !!s?.round || /^(Proposed (a search|a source: .*|a schedule|the format)|Could not propose .*)\.$/.test(wordsOf(s))
export const worthALine = steps => { const list = steps.filter(s => !isShownBelow(s)); return list.some(s => !s?.said) ? list : [] }

// a search for stories used to report itself with every count in the conversation; those messages are read as the short
// line too
export function eventOf(m, base) {
  const job = JSON.parse(m.steps || '[]').find(s => s?.href && /\/jobs\/\d+$/.test(s.href))
  if (job) return { text: m.shown, href: job.href }
  const old = /^Story search (\d+) \([\s\S]*?\) (has finished|was stopped|stopped)\./.exec(m.shown || '')
  if (!old) return { text: m.shown, href: null }
  const all = /In all ([\d,]+) stor(?:y|ies)/.exec(m.shown)
  return { text: all ? `Found ${all[1]} ${all[1] === '1' ? 'story' : 'stories'}.` : m.shown, href: `${base}/jobs/${old[1]}` }
}

// A job's report in its parts, for the short line the page draws (lib/views/researcher.mjs eventHtml): { word, n, title
// (cut over 90 characters), ended, said (the rest, without the list), missed ("31 addresses"), list (what it could not
// get, one entry per reason) }. A line that is not a job's report has word and n null and its words in said.
// "Collection 4 (a title) has finished. It added ... Could not get 31 addresses: a, b and 2 more (why); c (why)."
const REPORT = /^([A-Z][A-Za-z ]{2,40}?) (\d{1,9}) \(([\s\S]*?)\) (has finished|was stopped|was declined|stopped)\.\s*([\s\S]*)$/
const TITLE_MAX = 90
export function eventParts(text) {
  const t = String(text || '')
  const m = REPORT.exec(t)
  let rest = m ? m[5] : t, missed = '', list = []
  // the sentence that lists what could not be fetched: the last one of the report that starts so, to its end
  const at = rest.lastIndexOf('Could not get ')
  const mm = at >= 0 ? /^Could not get (\d[\d,]* address(?:es)?): ([\s\S]*)$/.exec(rest.slice(at)) : null
  if (mm && (at === 0 || /\s/.test(rest[at - 1]))) {
    missed = mm[1]
    list = mm[2].replace(/\.\s*$/, '').split(/(?<=\));\s+/).map(x => x.trim()).filter(Boolean)
    rest = rest.slice(0, at).trim()
  }
  if (!m) return { word: null, n: null, title: '', ended: '', said: rest, missed, list }
  const letters = Array.from(m[3])      // by letter, so a cut never falls inside one
  const title = letters.length > TITLE_MAX ? `${letters.slice(0, TITLE_MAX).join('').trimEnd()}…` : m[3]
  return { word: m[1], n: m[2], title, ended: m[4], said: rest, missed, list }
}

// A step that failed, by the app's own words for it: the lines are stored as text, so old ones are read the same. Only
// the line the app wrote counts (a string, or the text before a title), and the whole of it: a title, a query or a
// decision that happens to say "could not start" is not a failure (found by the review before the push, Dec 30, 2026).
const FAILED = /^(The [\w ’'-]{1,60}? (could not (start|run)|(was|were) not (shown|changed|chosen|made|passed over))(: [^.]{0,200})?|Could not [^.]{1,160})\.$/
export const isFailed = s => FAILED.test(typeof s === 'string' ? s : s?.said ? '' : String(s?.text || ''))
