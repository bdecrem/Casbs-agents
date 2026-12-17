// How a comparison of machine and human codes looks (lib/coding/validate.mjs): the counts, the rule in one plain line,
// then one row per point of comparison grouped by document, each row tinted by what happened and saying it in words,
// so the table reads without the colour. Drawn from the output's rows, so it is the same wherever the output shows.
import { html } from '../html.mjs'
import { OUTCOMES, RULE, comparisonCounts } from './validate.mjs'

const plural = (n, one, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const CLASS = Object.fromEntries(Object.entries(OUTCOMES).map(([k, w]) => [w, `cmp-${k.replace('_', '-')}`]))

// compact: in the conversation, where the column is narrow, the quotes are left to the output's own page
export function comparisonHtml(result, { max = 5000, compact = false } = {}) {
  const c = comparisonCounts(result)
  const total = result.rows.length
  const at = name => result.columns.indexOf(name)
  const [D, Q, H, M, QU, P, W] = ['Document', 'Question', 'Human code', 'Machine code', 'Quote', 'Page', 'What happened'].map(at)
  const groups = []
  for (const r of result.rows.slice(0, max)) {
    if (!groups.length || groups.at(-1).doc !== r[D]) groups.push({ doc: r[D], rows: [] })
    groups.at(-1).rows.push(r)
  }
  const parts = [`${c.agree.toLocaleString('en-US')} agree`, `${c.differ.toLocaleString('en-US')} differ`, `the machine could not answer ${c.no_answer.toLocaleString('en-US')}`, `${c.no_human.toLocaleString('en-US')} have no human code`]
  if (c.to_read) parts.push(`${c.to_read.toLocaleString('en-US')} are free text to read`)
  return html`<div class="comparison">
  <p class="comparison-counts">${plural(total, 'point')} of comparison: ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}.</p>
  <p class="muted">${RULE}</p>
  <table class="docs comparison-table${compact ? ' compact' : ''}">
    <thead><tr><th scope="col">Question</th><th scope="col">Human code</th><th scope="col">Machine code</th>${compact ? '' : html`<th scope="col">Quote</th>`}<th scope="col">What happened</th></tr></thead>
    ${groups.map(g => html`<tbody>
      <tr class="cmp-doc"><th scope="rowgroup" colspan="${compact ? 4 : 5}">${g.doc}</th></tr>
      ${g.rows.map(r => html`<tr class="${CLASS[r[W]] || ''}">
        <td data-label="Question">${r[Q]}</td>
        <td data-label="Human code">${r[H] ?? html`<span class="muted">none</span>`}</td>
        <td data-label="Machine code">${r[M] ?? html`<span class="muted">none</span>`}</td>
        ${compact ? '' : html`<td data-label="Quote">${r[QU] ? html`<span class="finding-quote">“${r[QU]}”${r[P] ? ` p. ${r[P]}` : ''}</span>` : ''}</td>`}
        <td data-label="What happened" class="cmp-word">${r[W]}</td>
      </tr>`)}
    </tbody>`)}
  </table>
  ${total > max ? html`<p class="made-more">${plural(total - max, 'more point')}; the CSV has them all.</p>` : ''}
</div>`
}
