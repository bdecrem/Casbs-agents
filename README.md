# CASBS Agents

A web app for fellows of the Center for Advanced Study in the Behavioral Sciences (CASBS) at Stanford: one account, several agent apps inside. The first app will be **Researcher** (a fellow sets up a research assistant over their own sources), the second **Fact Checker**. Neither is open yet. This version is the landing page, accounts, teams and the server they will sit on.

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
| `CASBS_AGENTS_ORIGIN` | required | The public address, e.g. `https://agents.example.org`. Used in links the server prints; every POST must come from it; an `https` origin makes the session cookie `Secure` (and `__Host-` prefixed). |
| `PORT` | `4810` | The port the server listens on. |
| `CASBS_AGENTS_DATA` | `./data` | The folder for the SQLite file `casbs-agents.db` (WAL mode). Gitignored. |
| `CASBS_AGENTS_TRUST_PROXY` | off | `1` when the server sits behind a tunnel or proxy: the client's address is then read from `X-Forwarded-For` (used by the sign-in lockout). |

## Admin commands

Run with the same settings as the server:

```
node server.mjs users                       # the accounts: email, name, fellowship year, created
node server.mjs reset-password <email>      # prints a one-time link to set a new password, valid for an hour
```

The app sends no email yet. A forgotten password is handled by running `reset-password` and sending the person the link; an invitation link is copied by the team owner and sent by them.

## Checks

```
node check/flow.mjs              # walks the whole app over HTTP on a temporary server; exit 0 only if every step passed
node check/shots.mjs <dir>       # screenshots of every page, signed out and in, at 1440 and 390 wide
node check/assets.mjs            # remakes public/og.png, apple-touch-icon.png and favicon.ico from the site
```

`flow.mjs` needs nothing but Node. `shots.mjs` and `assets.mjs` need Playwright, which is not a dependency here: they load it from the folder in `PLAYWRIGHT` (default `../hilma`, which has it installed).

## Layout

```
server.mjs        routes, the request pipeline (session, Origin and form-token checks), admin commands
lib/config.mjs    settings from the environment
lib/db.mjs        the SQLite file and its numbered migrations
lib/auth.mjs      accounts, passwords (scrypt), sessions, the sign-in lockout, password resets
lib/teams.mjs     teams, members, invitation links
lib/http.mjs      security headers, cookies, form bodies, the Origin check, static files
lib/html.mjs      the html`` template tag that escapes every value
lib/views.mjs     every page, as template functions
public/           site.css, site.js, fonts, icons, og.png
check/            flow.mjs, shots.mjs, assets.mjs
```

## Type and colour

Public Sans (SIL Open Font License), self-hosted from `public/fonts`, with Source Serif 4 (same license) only for the book page in the landing page's picture. Public Sans descends from Franklin Gothic, the American grotesque of the Center's mid-century years, and reads plainly in forms and tables at small sizes.
White page, near-black ink, and one accent (the landing page opens on a field of it, with a yellow highlight `#f4d35e` marking the quote), a dark stained redwood (`#6a2e1b`), with a deeper redwood (`#3a1d12`) for the footer band: the colours of the Center's Wurster buildings, not of its or Stanford's brand.
