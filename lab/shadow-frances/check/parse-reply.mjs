// Made-up model replies in every shape Inkmini has used, and what parseReply must make of them.
import { parseReply } from '../lib/staged.mjs'
const want = { relevant: true, findings: [{ finding: 'A made-up fact.', quote: 'A made-up sentence.', page: 3 }] }
const J = JSON.stringify(want)
const cases = {
  'tool call': { tool_calls: [{ function: { name: 'report', arguments: J } }] },
  'tool call, object arguments': { tool_calls: [{ function: { name: 'report', arguments: want } }] },
  'JSON in text': { content: J },
  'fenced JSON with words around': { content: 'Here it is:\n```json\n' + J + '\n```\nDone.' },
  'schema shell': { content: JSON.stringify({ type: 'object', properties: want }) },
  'call shell, args': { content: JSON.stringify({ name: 'report', args: want }) },
  'call shell, arguments': { content: JSON.stringify({ name: 'report', arguments: want }) },
  'call shell inside schema shell': { content: JSON.stringify({ type: 'object', properties: { name: 'report', parameters: want } }) },
}
let bad = 0
for (const [name, msg] of Object.entries(cases)) {
  const ok = JSON.stringify(parseReply(msg)) === J
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`)
}
for (const [name, msg] of Object.entries({ 'plain words': { content: 'Call report once.' }, 'broken JSON': { content: '{"relevant": true, "findings": [' } })) {
  const ok = parseReply(msg) === null
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} gives nothing`)
}
if (bad) { console.log(`${bad} failed`); process.exit(1) } else console.log('all passed')
// the schema echoed with values filled in
{
  const got = parseReply({ content: JSON.stringify({ type: 'object', properties: { kind: { type: 'string', value: 'reading' }, terms: { type: 'array', items: { type: 'string' } } } }) })
  const ok = JSON.stringify(got) === JSON.stringify({ kind: 'reading' })
  console.log(`${ok ? 'ok  ' : 'FAIL'} schema echoed with values filled in`)
  if (!ok) process.exit(1)
}
// an unescaped quote mark inside a string, and words after the object
{
  const raw = 'Call report once.{"relevant": true, "findings": [{"finding": "They use the "100-year flood" line.", "quote": "a line", "page": 2}]} Done.'
  const got = parseReply({ content: raw })
  const ok = got?.findings?.[0]?.finding === 'They use the "100-year flood" line.'
  console.log(`${ok ? 'ok  ' : 'FAIL'} unescaped quote inside a string`)
  if (!ok) process.exit(1)
}
