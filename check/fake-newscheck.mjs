// The stand-in Claude's answers for News Check (check/fake-claude.mjs sends its requests here): the calls
// apps/newscheck/model.mjs makes through the Workshop's door. Made-up claims and addresses only.
//   the web check ("You check one factual claim"): a web search with one result at news.example.org, then the verdict
//     tool, naming that page and one page the search never showed (the app must drop it). A claim with "moon" is
//     contradicted, one with "rumour" unconfirmed, one with "half" missing context, anything else supported; a claim
//     with "nothing comes back" gets no answer at all (the check fails)
//   the matcher ("You compare factual claims"): the stored claim with the same words once "really" and "indeed" are
//     taken out, else 0
//   the scorer ("You read social media posts"): a post with "fools" is inflammatory, one with "unreadable" makes it give
//     no answer for the whole batch, a topic is listed when the post names it, "Claim:" starts the claim a post makes
//   the brief judge: settles a claim with "closed" as contradicted from the brief's first fact; else not settled
//   the trends finder: two stories, one of them the brief given as id 1 when there is one
//   the brief writer: a search with two results, and a brief citing them and one page it never saw
export const isFcModel = s => /^You (check one factual claim|compare factual claims|answer whether a claim holds up|find the ten news stories|read social media posts|write a short brief on one news story)/.test(s)

const id = () => `toolu_${Math.random().toString(36).slice(2, 12)}`
const call = (name, input) => ({ type: 'tool_use', id: id(), name, input })
const search = (q, urls) => {
  const sid = `srvtoolu_${Math.random().toString(36).slice(2, 10)}`
  return [{ type: 'server_tool_use', id: sid, name: 'web_search', input: { query: q } },
    { type: 'web_search_tool_result', tool_use_id: sid, content: urls.map(u => ({ type: 'web_search_result', title: `Page at ${u}`, url: u, encrypted_content: 'enc', page_age: null })) }]
}
const norm = s => String(s).toLowerCase().replace(/\b(really|indeed)\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const userText = msgs => msgs.filter(m => m.role === 'user').flatMap(m => Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]).filter(b => b.type === 'text').map(b => b.text).join('\n')

export function fakeFcModel(system, msgs) {
  const u = userText(msgs)
  if (system.startsWith('You check one factual claim')) {
    const claim = /Claim: (.*)/.exec(u)?.[1] || ''
    if (/nothing comes back/i.test(claim)) return [{ type: 'text', text: 'I looked.' }]
    const slug = norm(claim).split(' ').slice(0, 4).join('-') || 'claim'
    const url = `https://news.example.org/${slug}`
    const verdict = /moon/i.test(claim) ? 'contradicted' : /rumour/i.test(claim) ? 'unconfirmed' : /half/i.test(claim) ? 'missing_context' : 'supported'
    const summary = { contradicted: 'The Example Wire reports the opposite, and the fake claim is false.', unconfirmed: 'No outlet reports it.', missing_context: 'The Example Wire reports it for one quay, not the whole harbour.', supported: 'The Example Wire reports it as stated.' }[verdict]
    return [...search(claim, [url]), call('verdict', { verdict, summary, sources: [
      { outlet: 'Example Wire', title: `On ${slug}`, url, published: '2026-12-01' },
      { outlet: 'Nowhere', title: 'A page from memory', url: 'https://made-up.example.com/never-seen', published: null }] })]
  }
  if (system.startsWith('You read social media posts')) {
    const { posts, topics_that_upset_the_reader: topics } = JSON.parse(u.split('\n')[0])
    if (posts.some(p => /unreadable/.test(p.text))) return [{ type: 'text', text: 'I would rather not.' }]
    return [call('verdicts', { verdicts: posts.map(p => ({ n: p.n, affect: /fools/.test(p.text) ? 'HAN' : 'NEU', inflammatory: /fools/.test(p.text), reason: /fools/.test(p.text) ? 'calls people fools' : 'plain news',
      about: [...topics.filter(t => p.text.includes(t)), 'a topic nobody gave'], claim: /Claim: (.*)/.exec(p.text)?.[1] || null })) })]
  }
  if (system.startsWith('You compare factual claims')) {
    const nw = norm(/New claim: (.*)/.exec(u)?.[1] || '')
    const stored = [...u.matchAll(/^(\d+)\. (.*)$/gm)]
    const hit = stored.find(m => norm(m[2]) === nw)
    return [call('same', { same: hit ? Number(hit[1]) : 0 })]
  }
  if (system.startsWith('You answer whether a claim holds up')) {
    const claim = /Claim: (.*)/.exec(u)?.[1] || ''
    const first = /\(([^,()]*), (https?:\/\/[^)]+)\)/.exec(u.split('Established:')[1] || '')
    if (/closed/i.test(claim) && first) return [call('judge', { settled: true, verdict: 'contradicted', summary: `${first[1]} reports the bridge stayed open.`, urls: [first[2]] })]
    return [call('judge', { settled: false, verdict: 'none', summary: '', urls: [] })]
  }
  if (system.startsWith('You find the ten news stories')) {
    const known = /^(\d+): (.*)$/m.exec(u)
    return [...search('trending united states', ['https://trends.example.org/us']), call('stories', { stories: [
      { topic: 'Harbour bridge', trends: ['#HarbourBridge', 'Quay Road'], story: 'The harbour bridge was inspected after a crack was found.', same_as: known ? Number(known[1]) : 0 },
      { topic: 'Quay market fire', trends: ['Quay market'], story: 'A fire at the quay market was put out within the hour.', same_as: 0 }] })]
  }
  if (system.startsWith('You write a short brief on one news story')) {
    const topic = /The story: ([^.\n]*)/.exec(u)?.[1] || 'A story'
    const slug = norm(topic).replace(/ /g, '-')
    const a = `https://news.example.org/${slug}-1`, b = `https://newscheck.example.org/${slug}`
    return [...search(topic, [a, b]), call('brief', { topic, story: `What happened with ${topic.toLowerCase()}.`, names: [topic, 'Quay Road'],
      established: [{ fact: `${topic}: the bridge stayed open to traffic on 1 December.`, date: '2026-12-01', outlet: 'Example Wire', url: a },
        { fact: 'A fact with a page nobody saw.', date: null, outlet: 'Nowhere', url: 'https://made-up.example.com/brief' }],
      unknown: ['What caused the crack.'],
      misleading: [{ version: 'The bridge was closed for a week', sources_say: 'It stayed open; one lane was shut for two hours.', outlet: 'Example Fact Check', url: b }] })]
  }
  return [{ type: 'text', text: 'No rule for this.' }]
}
