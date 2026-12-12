// Made-up answer lines: each quote must be tied to the link written right after it, even when the row
// starts with a link to the same paper without a page.
import { extractQuotes } from '../lib/quotes.mjs'
const cases = [
  ['| [Smith 2020](paper:1001) | "The council voted to move the harbour road inland after the third storm in a decade." [Smith 2020, p. 4](paper:1001#4) |', '1001', 4],
  ['Plain text "a short made-up quote here" [Lee 2019, p. 2](paper:2002#2) and more.', '2002', 2],
  ['Before [Ng 2018, p. 9](paper:3003#9): "a quote with its link before it, nothing after"', '3003', 9],
]
let bad = 0
for (const [line, id, page] of cases) {
  const q = extractQuotes(line).quotes[0]
  const ok = q && q.id === id && q.page === page
  if (!ok) bad++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${line.slice(0, 50)} -> ${q?.id}#${q?.page}`)
}
if (bad) process.exit(1); else console.log('all passed')
