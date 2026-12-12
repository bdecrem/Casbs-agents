# Shadow Frances: an Inkling 2 Mini agent loop over the climate-adaptation corpus

The first experiment for Researcher's second engine (`docs/RESEARCHER.md`, "Decided by Bart, Dec 11"): a copy
of the Adaptation Almanac's corpus, answered by Inkling 2 Mini ("Inkmini") on the Mac Studio instead of by a
Claude agent, so the same questions and the same coding run can be put to both and the answers compared.

No npm dependencies: Node 24 or later (`node:sqlite`, `node:http`). It runs on the Studio, beside the model.

## What is here

| File | What it does |
|---|---|
| `run.mjs` | The command line: `ask` (questions through the agent loop), `check` (quote check of any Markdown answer), `code` (a coding run), `compare` (a coding run against a reference run, cell by cell) |
| `lib/staged.mjs` | The staged loop for questions that need reading (below) |
| `lib/agent.mjs` | The free tool loop: Inkmini with three tools, a budget of tool calls, old tool results shortened when the context fills, every step logged. Used for questions answered from the coded fields |
| `lib/prompt.mjs` | The Almanac's system prompt, adapted to three tools and no artifacts, kept short |
| `lib/corpus.mjs`, `lib/dbworker.mjs` | Read-only access to `gami.db`: each query in its own child process with a time limit; the file is opened read-only with `query_only` on, and only SELECT statements are taken |
| `lib/model.mjs` | One request at a time to Inkmini's OpenAI-style endpoint; the key is read from its file and never printed |
| `lib/coding.mjs` | A coding run with the Almanac's own coding prompt; Inkmini answers through a `submit` tool whose arguments are checked, and a refused submit goes back with the reason |
| `check/` | Made-up tests: `parse-reply.mjs` (every reply shape Inkmini has used), `quote-links.mjs` (a quote tied to its own link) |
| `lib/quotes.mjs` | The quote check: every quoted passage next to a `paper:ID#page` link is looked up in that page's text, then the whole paper. Also `locate`, which snaps a near-miss quote to the paper's own words |

## The staged loop (Dec 11, widened Dec 12)

The first runs showed that Inkmini does well one paper at a time and badly in one long free loop over many
papers: it took shortcuts (answering from GAMI's coded labels instead of reading), read the wrong pages, and
quoted loosely. So for a question that needs reading, code holds the state and the model does one narrow step
at a time, each in a fresh small context:

1. **Plan.** One call: is this a "data" question (counts, lists, named papers) or a "reading" one; what to pull
   out of each paper; 8 to 15 search terms in the papers' own words; a few words to match in GAMI's coded text;
   what GAMI's coded fields do not record. Two plan calls run fresh and their terms are joined; a third call adds
   terms both missed (asked again if fewer than 12 good terms remain). One plan alone came out narrow on some runs.
   Code turns every term into a plain phrase (Inkmini's own FTS5 syntax was often invalid, and loose words match
   almost every long paper) and cuts a prefix back to a root the stemmed index knows ("relocat*" found 5 papers,
   "reloc*" 268). A term that matches more than a quarter of the full texts is dropped as too generic. Data questions go to the free tool loop, which already answers them well.
2. **Pool.** Code runs every term over the full texts and over titles and summaries, adds the coded-field
   matches, and scores each paper: a rare term counts more than a common one, a match in the title or summary
   three times. The top 120 are the candidates: the same papers for the same terms on every run.
3. **Screen.** One short call per candidate (title, summary, its two best-matching passages): yes, maybe or no.
   The ten best-scored papers are never screened out.
4. **Read.** Every yes, then every maybe, up to 40, one paper a call, the whole text (long papers: the pages that
   match and their neighbours). Each finding carries an exact quote and page, says whether it is the paper's own
   study or cited background, who in the paper uses it ("authors" when only the authors do), and whether it is
   about the decision (what the decision-makers in the paper decide, use or are bound by) or something the
   researchers measured. Code passes on only findings marked "decision" and not used by the authors alone.
5. **Verify.** Code checks every quote against its page. A quote on another page gets its page fixed; a near
   miss is replaced by the paper's own words (`locate`); anything else is dropped, and so is a finding without a
   quote. Only decision findings go on.
6. **Write.** One call with only the verified decision findings, the counts and what was and was not read. Every
   table row carries a quote. The answer ends with "What the corpus does not answer".
7. **Check.** Code checks the answer's quotes (each is tied to the link right after it). A failing answer goes
   back once; lines that still carry an unverified quote are cut. A table row stays only if its quote is on its
   page and is one of that paper's decision findings. Each bullet in the closing part that says something is
   absent goes, with the answer's own table, to one short call; a claim the table contradicts is cut. Code writes
   the coverage line, and a paper whose read failed is named there in bold and in the log as `UNREAD`.

Inkmini's replies are read wherever it puts the result: a tool call, JSON in the text, or JSON wrapped in the
schema's shell or a call shell (`parseReply`; `node check/parse-reply.mjs` tries every shape seen so far). A
missed call is asked again as JSON text, with a filled-in shape rather than the schema (shown the schema, it
copied it back).

`node run.mjs pool ... --expect ids.json` runs only the plan and the pool and prints where a list of papers
ranks, to measure recall without reading.

`--mode staged` forces it, `--mode loop` uses only the free loop, `--read N` changes how many papers are read (40).

**Coding runs** got two steps after the model's `submit`: the same quote repair (page fix, snap, one re-ask,
drop), and a screen of each item in a fresh small context: the item, the passages it rests on with the text
around them, the start of the paper and the other items, and one question, whether the paper itself studies
it, gives a concrete account of it, or only mentions it, judged by the researcher's own instructions, leaning
to keep when unsure. A case whose most specific name is on at least 30% of the paper's pages is kept without asking, and the screen never drops every case of a paper. `--no-screen`
turns the screen off.

## The tools the model has

Equal in meaning to the Almanac's read-only corpus tools:

- `sql`: one SELECT against the corpus, up to 300 rows, long cells cut, at most about 20,000 characters back.
- `search`: FTS5 search over title, GAMI summary and full text; papers by relevance with hit counts and the best page.
- `read_document`: a paper's metadata, the GAMI summary and its pages, at most about 30,000 characters a call.

There are no artifacts (tables, charts, files) and no coding runs from inside a chat: the answer carries its
table. A coding run is started from the command line instead.

## Settings, and why (from the factory handbook in hilma, sections 3, 8 and 12c)

- Thinking at medium (`reasoning_effort: medium`): high was no better on reading and research work and took
  60% longer; on code it ran away.
- 24,000 tokens a reply at most; a reply cut at that limit gets one note to think briefly.
- 40 tool calls a question, with the number left said at 10, 5 and 2.
- When a request's prompt passes 90,000 tokens, the oldest two thirds of the long tool results are cut to their
  first 1,200 characters (the MRD loop's rule for a 131k context).
- A short system prompt with few rules: the model is weak at many constraints at once.

## Running it

```
D=~/casbs-agents-data/projects/shadow-frances
node run.mjs ask --db $D/corpus/gami.db --questions questions.json --project project.md --out out/ [--mode auto|staged|loop]
node run.mjs code --db $D/corpus/gami.db --reference $D/reference/almanac.db --job <run id> --limit 20 --out coding/ [--no-screen]
node run.mjs compare --db $D/corpus/gami.db --reference $D/reference/almanac.db --job <run id> --out coding/
node run.mjs check --db $D/corpus/gami.db --file answer.md
```

`questions.json` is `[{ "id": "q1", "author": "Name", "question": "..." }]`. `--project` replaces the default
paragraph about the research project. The model's address and key file can be changed with `SF_MODEL_URL` and
`SF_KEY_FILE` (default `http://127.0.0.1:8080/v1/chat/completions` and `~/.ola/model-key`).

Questions, answers, transcripts and the report are private and are not kept in this repo.
