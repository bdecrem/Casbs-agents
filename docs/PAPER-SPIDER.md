# Paper Spider

Proposed by Luke as the third app in the CASBS Agents suite (see `docs/SUITE.md`). Moved here from `docs/RESEARCHER.md` on 2026-12-13.

A fellow brings a set of academic papers: their own drafts, a literature they are reviewing, or a corpus such as GAMI. Paper Spider then:

1. **Build an initial database of papers** Make sure all the papers in the corpus have ids so they can be tracked and sorted.
2. **Reads the references** of every paper and resolves each to a DOI or other identifier, merging references that point to the same work. These are put in a bib database for future reference and browsing. The database lists the core papers that cited the work.
3. **Fetches the cited works**, under the same collecting rules as Researcher (respect robots.txt, a pause between requests, never work around a block), and records what could not be got and why.
4. **Finds the citing sentences**: every sentence in each paper that cites a given reference, with its page.
5. **Assesses each citation** against the cited work: does the cited work support what the sentence says it does?   These are stored in a fact checking database with references to all relevant papers and final findings with any caveats and notes.

The final output is a table with one row per citing sentence and reference:

| Paper | Citing sentence (with page) | Reference | Assessment of correctness | Evidence from the cited work |
|---|---|---|---|---|

The assessment is one of a short fixed list, for example *supported*, *partly supported*, *not supported*, *cited work says something else*, or *could not check* (not fetched, or no matching passage). Every assessment except *could not check* carries an exact quote and page from the cited work, checked against its text the way Researcher checks quotes.

It reuses Researcher's parts: collecting, text by page with OCR, keyword search, and the quote check. Checking whether a source supports a claim is close to what Fact Checker will need too, so the two may share the assessment step.
