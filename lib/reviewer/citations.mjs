// The Reviewer's first part: checking a paper's citations (Luke, 2026-12-16; docs/PAPER-SPIDER.md for the idea,
// superpowers/specs/2026-12-16-reviewer-citations-design.md for the design). One paper per Reviewer project. Steps:
// the paper's references (read from its PDF, filled in from OpenAlex), the cited papers (Fideaux, through
// lib/fideaux.mjs), the sentences that cite them (read a few pages at a time), and a verdict on each citation that
// rests on a quote code found in the cited paper. Results live in the project's own file (review_* tables).

// what the Reviewer's page shows: the paper and every step's state
export function reviewState(store, project) {
  const paper = store.reviewPaper ? store.reviewPaper() : null
  return { paper }
}
