# Shadow Frances: an Inkling 2 Mini agent loop over the climate-adaptation corpus

The first experiment for Researcher's second engine (`docs/RESEARCHER.md`, "Decided by Bart, Dec 11"): a copy
of the Adaptation Almanac's corpus, answered by Inkling 2 Mini ("Inkmini") on the Mac Studio instead of by a
Claude agent, so the same questions and the same coding run can be put to both and the answers compared.

No npm dependencies: Node 24 or later (`node:sqlite`, `node:http`). It runs on the Studio, beside the model.

## What is here

| File | What it does |
|---|---|
| `run.mjs` | The command line: `ask` (questions through the agent loop), `check` (quote check of any Markdown answer), `code` (a coding run), `compare` (a coding run against a reference run, cell by cell) |
| `lib/agent.mjs` | The loop: Inkmini with three tools, a budget of tool calls, old tool results shortened when the context fills, every step logged |
| `lib/prompt.mjs` | The Almanac's system prompt, adapted to three tools and no artifacts, kept short |
| `lib/corpus.mjs`, `lib/dbworker.mjs` | Read-only access to `gami.db`: each query in its own child process with a time limit; the file is opened read-only with `query_only` on, and only SELECT statements are taken |
| `lib/model.mjs` | One request at a time to Inkmini's OpenAI-style endpoint; the key is read from its file and never printed |
| `lib/coding.mjs` | A coding run with the Almanac's own coding prompt; Inkmini answers through a `submit` tool whose arguments are checked, and a refused submit goes back with the reason |
| `lib/quotes.mjs` | The quote check: every quoted passage next to a `paper:ID#page` link is looked up in that page's text, then the whole paper |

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
node run.mjs ask --db $D/corpus/gami.db --questions questions.json --project project.md --out out/
node run.mjs code --db $D/corpus/gami.db --reference $D/reference/almanac.db --job <run id> --limit 20 --out coding/
node run.mjs compare --db $D/corpus/gami.db --reference $D/reference/almanac.db --job <run id> --out coding/
node run.mjs check --db $D/corpus/gami.db --file answer.md
```

`questions.json` is `[{ "id": "q1", "author": "Name", "question": "..." }]`. `--project` replaces the default
paragraph about the research project. The model's address and key file can be changed with `SF_MODEL_URL` and
`SF_KEY_FILE` (default `http://127.0.0.1:8080/v1/chat/completions` and `~/.ola/model-key`).

Questions, answers, transcripts and the report are private and are not kept in this repo.
