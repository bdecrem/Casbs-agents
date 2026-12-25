# The Workshop

The site's name is **The Workshop** (Luke, 2026-12-16). The repo, the settings (`CASBS_AGENTS_*`), cookies and file names keep the older name, CASBS Agents.

A web app for fellows of the Center for Advanced Study in the Behavioral Sciences (CASBS) at Stanford: one account, several agent apps inside, each a type of project. **Researcher** sets up a research assistant over a fellow's sources (`docs/RESEARCHER.md`). **Reporter** makes an email newsletter in one conversation, up to a designed edition a person reads on the site and can email to themselves (`docs/REPORTER.md`). **Fact Checker** can be started but is not built yet. **News Check**, one project made by an admin command rather than a type one picks, rates claims in news and social posts against the web (`docs/NEWS-CHECK.md`).

Made by Bart Decrem and Luke Miratrix, CASBS fellows 2026-27. Not an official CASBS or Stanford service.

## Run it locally

Node 24 or newer (it uses `node:sqlite`). No `npm install`: there are no dependencies.

```
CASBS_AGENTS_ORIGIN=http://localhost:4810 node server.mjs
```

Then open http://localhost:4810.

## Settings

All from the environment. The server stops at start when a required one is missing or malformed.

| Setting | Default | What it is |
|---|---|---|
| `CASBS_AGENTS_ORIGIN` | required | The public addresses, comma-separated, e.g. `https://casbs.ola.cx,https://casbs-agents.tunn3l.sh`. The first is the site's own and is used in links the server prints (invitations, resets); a POST must come from one of them; an `https` first address makes the session cookie `Secure` (and `__Host-` prefixed). |
| `PORT` | `4810` | The port the server listens on. |
| `CASBS_AGENTS_DATA` | `./data` | The folder for the SQLite file `casbs-agents.db` (WAL mode). Gitignored. |
| `CASBS_AGENTS_TRUST_PROXY` | off | `1` when the server sits behind a tunnel or proxy: the client's address is then read from `X-Forwarded-For` (used by the sign-in lockout). |
| `CASBS_AGENTS_OWNERS` | none | Comma-separated emails of the site's owners (Bart and Luke). Owners see the Owners pages, change allowances, set the Claude model per project and approve large jobs. Never put real addresses in the repo. |
| `CASBS_AGENTS_CLAUDE_TOKEN_FILE` | none | Path to a file holding the Claude sign-in token, read at every call (so a renewed token needs no restart). Without it the assistant shows as not connected; uploads and the library still work. |
| `CASBS_AGENTS_CLAUDE_URL` | Anthropic's Messages API | Only for checks: `check/flow.mjs` and `check/shots.mjs` point it at the stand-in in `check/fake-claude.mjs`. |
| `CASBS_AGENTS_UPLOAD_MB` | `200` | The most one upload may hold, in MB (sent in parts by the page's script). |
| `CASBS_AGENTS_FORM_UPLOAD_KB` | `900` | The most the plain upload form may send in one request without JavaScript, in KB (the tunnel refuses bodies over about 1 MB). |
| `CASBS_AGENTS_COLLECT_DELAY_MS` | `3000` | The least time between two requests to one site when collecting sources (a site's own crawl delay wins when longer). |
| `CASBS_AGENTS_COLLECT_ALLOW_HOSTS` | none | Only for checks: `host:port` pairs a collection may fetch from although they are not public (the checks' local test site). Never set it on a real server. |
| `CASBS_AGENTS_CONTACT_EMAIL` | none | The server's contact address for the services a paper search asks: sent to Crossref and OpenAlex as `mailto`, and required by Unpaywall, which is skipped while this is unset. Set it on the server only; never put a real address in the repo. |
| `CASBS_AGENTS_OPENALEX_KEY_FILE` | none | Path to the file holding OpenAlex's free API key, read at each request to OpenAlex, sent only as an `Authorization: Bearer` header, never logged or put in an address. With it the server has $1 of OpenAlex a day instead of $0.10, and 30 requests a second instead of 10. When OpenAlex refuses the key (403 `key_not_activated` until its owner clicks the link in OpenAlex's email, or 401), the request is asked again without it and the key is left out for ten minutes. On the server: `~/.casbs-agents-openalex.key`. |
| `CASBS_AGENTS_PAPER_LOOKUP_URL` | none | Only for checks: one address that stands in for Crossref, OpenAlex, Semantic Scholar, Europe PMC, Unpaywall, doi.org and Elsevier's API (each under `/crossref`, `/openalex`, `/s2`, `/epmc`, `/unpaywall`, `/doi`, `/epmc-pdf`, `/elsevier`). Never set it on a real server. |
| `CASBS_AGENTS_BROWSER` | none (off) | Path to a Chrome or Chromium binary on the server. Set, a paper search fetches papers with no free copy through the institution's access: the browser opens each paper's page and its PDF from the server's network (the university's). Unset, only free copies (and Elsevier papers with a project's key) are fetched, and the proposals and the agent say so. The server must sit on the university network. |
| `CASBS_AGENTS_BROWSER_VISIBLE` | `0` | `1` shows the browser's window. Hidden by default. |
| `CASBS_AGENTS_LIBRARY_PROXY` | none | Only if the university's access needs its library proxy: a prefix put before the article's address (`https://login.proxy.example.edu/login?url=`) or the proxy's host, under which the article's host is rewritten (`proxy.example.edu`). Set it on the server only. A proxy that asks to sign in gets no answer: the rows are reported as no access. |
| `CASBS_AGENTS_BROWSER_GAP_S` | `30` | The least time between two articles on one site, at least 30 (Emerald is held to 120). Only checks set it lower. |
| `CASBS_AGENTS_INKLING_URL` | `http://127.0.0.1:8080/v1/chat/completions` | Inkling 2 Mini, for reading each source, analysis, and charts and pages when a project chooses it. |
| `CASBS_AGENTS_INKLING_KEY_FILE` | none | Path to the file holding Inkling's key, read at each call. Never the key itself. Without it, jobs on Inkling are refused in plain words. |
| `CASBS_AGENTS_SITES_FILE` | none | Path to Ola's settings file for the host Builder's pages are published to (`~/.ola/sites.env`), read when a page is published, never changed or logged. Without it the assistant says publishing is not set up. |
| `CASBS_AGENTS_SITES_ORIGIN` | `https://sites.ola.cx` | That host's address. Only checks change it. |
| `CASBS_AGENTS_SENDGRID_KEY_FILE` | none | Path to the file holding the SendGrid key, read at each send, never logged or shown. Without it Reporter's "Email it to me" says email is not set up; everything else works. |
| `CASBS_AGENTS_MAIL_FROM` | `reporter@ola.cx` | The address Reporter's emails come from; the from-name is the newsletter's name. |
| `CASBS_AGENTS_MAIL_URL` | SendGrid's v3 mail send | Only for checks: `check/flow.mjs` and `check/shots.mjs` point it at a stand-in mail service. |
| `CASBS_AGENTS_APPROVAL_TOKENS` | `50000000` | A job estimated above this many Claude tokens waits for an owner. Checks set it low. |

## Admin commands

Run with the same settings as the server:

```
node server.mjs users                       # the accounts: email, name, fellowship year, created, owner
node server.mjs reset-password <email>      # prints a one-time link to set a new password, valid for an hour
```

The app sends three kinds of email, each to one address: a Reporter edition to someone in its project (when they ask, at most 20 an hour, and on the schedule), a word to the same people when an edition is an hour late or did not come, and to the person it goes to when a source stopped working, and an invitation to a project (at most 10 a day per person, `lib/invitations.mjs`). A forgotten password is handled by running `reset-password` and sending the person the link.

## Checks

```
node check/flow.mjs              # walks the whole app over HTTP on a temporary server; exit 0 only if every step passed
node --no-warnings check/fideaux.mjs   # a Reporter project gets a paper, runs story searches and keeps a web page through lib/fideaux.mjs
node check/shots.mjs <dir>       # screenshots of every page, signed out and in, at 1440 and 390 wide (a width after <dir>: only that one)
node check/assets.mjs            # remakes public/og.png from public/og/og.html, and favicon.ico
```

`flow.mjs` walks Researcher and then Reporter (brief, searches, supply test, an edition, the design, email to oneself, Mark as final) against stand-ins for PubMed, a feed, a web page and the mail service (`check/reporter-site.mjs`). It needs nothing but Node; it and `shots.mjs` run the assistant against a stand-in for Claude (`check/fake-claude.mjs`), never the real API. `shots.mjs` and `assets.mjs` need Playwright, which is not a dependency here: they load it from the folder in `PLAYWRIGHT` (default `../hilma`, which has it installed).

## Layout

```
server.mjs        the request pipeline (session, Origin and form-token checks) and the order the routes are registered in
lib/commands.mjs  the admin commands
lib/pages.mjs     what every route answers with: a page, a redirect with a message, JSON
lib/access.mjs    who may open what under /<person>/<project>, and which parts each type of project has
lib/*-routes.mjs  the addresses: account, owner (the site's owners), project (starting one, settings, members)
lib/config.mjs    settings from the environment
lib/db.mjs        the SQLite file and its numbered migrations
lib/auth.mjs      accounts, passwords (scrypt), sessions, the sign-in lockout, password resets
lib/invitations.mjs   adding someone to a project by email
lib/projects.mjs  owners, projects and members, model settings, the usage ledger and allowances, approvals
lib/fideaux.mjs   Fideaux, the paper search: the one door any project type's agent uses (tools, guide, handlers)
lib/keys.mjs      a project's keys for publishers (Elsevier, Wiley)
lib/jobs.mjs      jobs that run in the background, one at a time in each queue (scheduled editions have their own)
lib/research/     Researcher: store.mjs (the per-project SQLite file), agent.mjs (the agent loop and its tools),
                  claude.mjs (the Messages API, streamed), ingest.mjs (PDF, CSV, XLSX), collect.mjs + fetcher.mjs
                  (collecting from the web, politely), papers.mjs (finding the papers for a sheet of studies),
                  read.mjs (reading jobs), query.mjs + queryworker.mjs
                  (read-only SQL in its own process), markdown.mjs (the agent's answers as HTML, quotes checked);
                  the addresses every type shares: conversation-, library-, job- and output-routes.mjs, and turns.mjs
                  (starting an answer, going on after an approval)
lib/reviewer/, lib/reporter/, lib/builder/   the other types of project, each with its own routes.mjs
lib/designer/, lib/coding/   the Designer, and document coding and validation: parts every type may use
lib/http.mjs      security headers, cookies, form and upload bodies, the Origin check, static files
lib/html.mjs      the html`` template tag that escapes every value
lib/views.mjs     the suite's pages (landing, sign-in, joining a project, account) and the shared layout
lib/views/        researcher.mjs and owner.mjs: the app's pages
public/           site.css, site.js, fonts, icons, og.png
check/            flow.mjs (its steps in check/flow/, a file per part), fideaux.mjs, shots.mjs, assets.mjs, fake-claude.mjs
CLAUDE.md         the rules for the next agent; those of one part are in the CLAUDE.md of its folder, or in docs/
```

## Data

`<CASBS_AGENTS_DATA>/casbs-agents.db` holds accounts, projects, members, invitations, settings, the usage ledger and the keys
members entered for a service (an Elsevier key), which are never in the project's own file.
Each project has its own file, `<CASBS_AGENTS_DATA>/projects/<id>/project.db`: its uploaded files, their text,
conversations, question, plan (and where the work is on it), proposed sources, what each job did (and, for a paper search,
which document is the paper of which row of which sheet), outputs and the decision log (what people decided about the data,
the schema or the method, and each earlier version of the plan). The project's owner downloads it from the project's settings.
PDF text comes from `pdftotext` (poppler); a page with almost no words is listed as having no readable text.

## Type and colour

Instrument Sans and Source Serif 4 (SIL Open Font License), self-hosted from `public/fonts`. Three looks a person picks in the menu behind their name, kept on their account: House (the default: charcoal darkening toward the bottom, one copper accent), Light and Dark (one blue accent). Sources and outputs sit on a light paper page in every look.
