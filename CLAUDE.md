# CASBS Agents: rules for the next agent

Read README.md first for what this is, how to run it and the layout.

## Rules of engagement

Bart, Dec 18, 2026, so the next bespoke project does not make the same mess.

Before building anything, sort the work into three buckets:

1. Data goes in a normal project (its library, its sheets, its outputs).
2. Project code goes in a Builder box: a folder `apps/<name>/` that runs in its Builder project's computer.
3. Anything that changes the Workshop itself (a new role, a Builder switch, a new primitive, a new type, a new folder in `lib/`) is a platform change: say so out loud and run it through the checks.

Three hard rules, checked by `check/rules.mjs` before every commit (`.githooks/pre-commit`; turn it on in a checkout with `git config core.hooksPath .githooks`), before every deploy (`ops/update.sh` checks the commit it is about to run and stops) and in `check/flow.mjs`:

- All fetching from the web goes through Fideaux. No private fetchers. The few files that may open a connection, and why, are listed at the top of `check/rules.mjs`.
- No project code runs inside the main server. `server.mjs` and `lib/` never import `apps/` or `lab/`, hold only the platform's folders and types (listed in the script), and no type is a one-off.
- A limit never stops work that runs by itself. Bart, Dec 23, after a newsletter with 21 approved searches got no edition because a run took at most 20: "that is a TERRIBLE BUG to have some limit that just breaks the entire thing, unbeknownst at due to no fault by the user". A number may refuse a person or the assistant at the moment they ask, in words that say what to do instead, and each line that does is in `check/limits.txt` with who hears it. A job, a schedule, an edition or a project's own site works through all of it, does the rest later, or leaves something out and says so; one part that fails is noted and the rest goes on; work that fails is tried again, and when it cannot be done the person is told by email, not only on a page. When nobody would hear a new limit, change the code, not the list.

When work hits one of the first two rules, stop and tell Bart which rule and why, and say how the work can be done inside the rule: that is the default answer. Exceptions are rare, and Claude argues against them (Bart, Dec 18: "exceptions should be rare AND YOU CLAUDE should argue against them, not callously propose them"). Never propose an exception and never ask Bart whether to record one; an exception exists only when Bart himself says to do it anyway, after hearing the case against. Code a project runs in its own Builder box, with the network switch on, is not an exception: it is where project code belongs ("no - from its own box!!"). If he says to do it anyway, add a line to `check/exceptions.txt` naming the exception and that Bart approved it, with the date; never switch the check off or loosen its lists to get past it. A line without the approval is refused.

When a request needs something the Workshop does not have yet (for example a moderator role), say so and ask before adding it.

## Web first, apps in batches

Bart, Dec 22, 2026: "it gets pretty weird to keep all 3 builds in line when i'm trying to just make a small change to the web app."

1. Web changes ship right away, to web only. If the apps need the change too, add one line to `NATIVE_QUEUE.md`.
2. Touch the apps only when Bart asks, or when the installed ones would break or show something wrong. App changes go to web too, where they make sense.
3. Site changes must keep working with the apps people already have.
4. "Native batch" means: do the whole queue, test, and send one build each for iPhone and Mac. Suggest one when the queue reaches 10 items.

## Members, not teams

Bart, Dec 23, 2026: "we're going to get rid of the concept of teams, and we're going to instead liven up the concept of members"; "three levels of participation: owner, member, and editor"; in every type of project.

- People belong to a project, never to a group above it, and nothing about them goes in the menu behind the person's name. They are added in the project's Settings by email and show as pending until they accept (`lib/invitations.mjs`); there is no other way in, and the page never says whether an address has an account.
- One owner. "Transfer ownership" gives the project to someone already in it, with "Stay a member" ticked (`transfer` in `lib/projects.mjs`); after that the old owner can leave like any member (Bart, Dec 24), in the apps too. Anything that hangs on the owner or on one member (a schedule, a key, an allowance) must say in that function, and in `removeMember`, where it goes.
- "Email me a copy" is a newsletter's setting, in its Settings, not in any other type.

## The repo is public

No secrets, keys, passwords, real people's data or database files in it. Settings come from the environment; the data folder is gitignored. Test data in checks is made up.

## Where the rest of the rules are

The rules of one part stand beside its code. Read a part's file before changing anything in it; Claude Code loads the
`CLAUDE.md` of a folder by itself when it reads a file there, the ones in `docs/` it does not. When Bart or Luke decide
something about one part, write it there, in their words and with the date; this file is for what holds everywhere.

| Before changing | Read |
|---|---|
| Jobs, collecting, reading, outputs, spreadsheets, the Lab Notebook, versions, uploads, how the assistant talks | `lib/research/CLAUDE.md` |
| Finding papers and stories, publishers' keys, bibliographies, fetching from a list, the FDA refresh | `docs/FIDEAUX-RULES.md` |
| A page: the conversation, approvals, the plan beside it, the sidebar, "What is this?" | `lib/views/CLAUDE.md` |
| A look, the landing page, an icon, the share image | `docs/LOOKS.md` |
| A type of project, its agent, the parts on their own | `docs/PROJECT-TYPES.md` |
| Reporter: designs, emails, the steps, the schedule, votes | `lib/reporter/CLAUDE.md` |
| Any call that makes a design, in any type | `lib/designer/CLAUDE.md` |
| Builder: its computer, the network switch, a project's own server | `lib/builder/CLAUDE.md` |
| Document coding, validation | `lib/coding/CLAUDE.md` |
| The Reviewer | `lib/reviewer/CLAUDE.md` |
| The iPhone and Mac apps, what they read (`lib/api.mjs`) | `native/CLAUDE.md` |
| Developer mode: a site owner's notes for the developers, their copies, the questions | the top of `lib/notes.mjs` |

Where a new thing goes, whatever the part:

- A new address: in the part's own routes file (`lib/*-routes.mjs`, `lib/research/*-routes.mjs`, `lib/<type>/routes.mjs`), registered in `server.mjs` before the `/<person>/<project>` ones unless it is a project's. An address under a project that only one type has also goes in `ONLY` in `lib/access.mjs`.
- A new kind of page: its help file in `docs/help/` and its "What is this?" link, in the same commit.
- A new kind of message or proposal in a conversation: also in `thread()` in `lib/api.mjs`, or the apps will not show it.
- Anything new that people change through the assistant: keep the version before, and tell the other conversations (`noteChange`).
- A new check: a step in the file of its part in `check/flow/` (the list is in `check/flow.mjs`).

## Stack

- Node only, Node 24 (`node:http`, `node:sqlite`, `node:crypto`). No npm dependencies at runtime, no framework, no build step, no bundler. A check may use a dev tool (Playwright is loaded from `../hilma`, not installed here).
- Pages are HTML rendered on the server by the functions in `lib/views.mjs` and `lib/views/*.mjs` (templates only; the work is done in `lib/`), always through the `html` tag in `lib/html.mjs`, which escapes every value. Never build markup by string concatenation with user input; `raw()` is only for strings this code writes itself.
- One stylesheet (`public/site.css`) and one small script (`public/site.js`). Every form works without JavaScript.
- Schema changes are a new entry at the end of `MIGRATIONS` in `lib/db.mjs`. Never edit a migration that has run.
- Config from the environment only; fail loudly on a missing required setting. No silent fallbacks.
- Researcher's per-project data lives in one SQLite file per project (`lib/research/store.mjs`, its own migration list). The accounts file holds only the project row, members, settings and the usage ledger. Never put one project's data in another's file.
- Every Claude call goes through `lib/research/claude.mjs` and is recorded with `recordUsage()`; check `overLimit()` before calling. Checks never call the real API: they use `check/fake-claude.mjs` through `CASBS_AGENTS_CLAUDE_URL`.
- The Claude token file belongs to Ola's gateway on the Studio: read it, never change, move or copy it. Never print a token.

## Security rules

- Passwords: scrypt with a per-user salt, at least 10 characters, compared in constant time.
- Sessions: a random 32-byte token in an HttpOnly, SameSite=Lax cookie (Secure and `__Host-` over https); only its SHA-256 is stored; 30 days, renewed on use; signing out deletes the row. A new password ends every other session.
- Every state change is a POST, refused unless Origin (or Referer) is one of the addresses in `CASBS_AGENTS_ORIGIN` and the form carries the session's CSRF token (signed out: the token in the form cookie). New forms must include `csrfField(csrf)`.
- Sign-in gives one message for an unknown email and a wrong password; ten wrong tries for one email or from one address in ten minutes lock it for ten minutes. The client address comes from `X-Forwarded-For` only when `CASBS_AGENTS_TRUST_PROXY=1`.
- Emails are stored lower-cased and unique. Every query a page shows is filtered by what the signed-in person may see; a project, invitation or other id that is not theirs answers 404, never 403.
- Tokens in links (invitations, resets) are stored only as hashes, are single-use and expire.
- Headers on every answer: a CSP with no inline script or style, `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` (`lib/http.mjs`). Do not loosen the CSP; put scripts and styles in files.
- Affiliation is not checked yet. `admissionFor()` in `lib/auth.mjs` is the one place that will decide a new account's `status`; any status but `active` is already kept out by the server.

## The name and the voice

Luke, Dec 16, 2026: the site is called **The Workshop**, a suite of assistants that do work for you. The name people see is `SITE` in `lib/views.mjs` (also `public/site.webmanifest` and `public/og/og.html`). The repo, the `CASBS_AGENTS_*` settings, cookie names and file names keep CASBS Agents; do not rename them. Inside a chatbot-style tool (the conversation page, its notices, its placeholder, the errors it shows) the assistant speaks for itself in the first person: "I am still answering Olga", "I will propose one once I understand the project", "Write to me". Pages outside the conversation (Outputs, the Lab Notebook, Settings, the help pages) still call it "the assistant". SYSTEM tells the model it is one of the assistants in The Workshop and to speak in the first person.

## Design rules

Bart's standing instruction, from `../hilma/docs/no-ai-slop-design.md` (read it before changing anything a person looks at, and run its section 4 checklist before showing the result). Every visual choice and every word must help the person understand what this is, where they are, or what to do next.

- No small uppercase monospace labels above headings, no numbered section tags, no `//`.
- No status badges or pulsing dots for a normal state; no coloured edge stripes on boxes; no explanatory pills or hover text.
- No purple or indigo, no gradients or glows, no cards inside cards, no grid of identical bordered cards: spacing and type size do the structure.
- No emoji, no marketing verbs or slogans, no copy about how it is built, no hint that repeats its button.
- Not the "tasteful AI" look either (cream paper, editorial serif with a mono font, terracotta or sage).
- The five looks (House is the default), the landing page and the icons: `docs/LOOKS.md`. No Center or Stanford logo or brand marks.
- Words: plain, short, about the person's task. Buttons say what they do. Errors say what is wrong and what to do. Say truthfully what is not built yet.

## Checking a change

1. `node check/flow.mjs` must end with "all steps passed". It runs the parts in `check/flow/`, in order, on one server. Add a step for any new behaviour, in the file of its part, especially anything about who may see or change what.
   After a change to the paper search or the story search, `node --no-warnings check/fideaux.mjs` too.
2. For anything visible: `node check/shots.mjs <dir>`, then look at the screenshots at both widths and fix spacing, alignment and overflow before calling it done. It fails when anything on a phone (390 and 320 wide) is wider than the screen or slides sideways, or a field's text is under 16 px (an iPhone zooms in on it).
3. If the landing page or the icon changed: `node check/assets.mjs`.
4. Before a branch is sent for review: `docs/REVIEW.md`, at least its parts 3 and 4.

## Who asked for a change

Bart and Luke both send requests, often through Discord. When a commit is work that Luke asked for, or that
his agent (Toodles) asked for, end the commit message with one of these lines, above the attribution lines:

```
Requested-by: Luke
Requested-by: Luke's agent
```

Work Bart asked for carries no such line. To list them: `git log --grep='^Requested-by: Luke'`.
The same rule holds for work on this project in any other repo.

## Addresses

A person's page is `/<handle>`, a project `/<handle>/<slug>` with `/chat/<n>`, `/library`, `/library/<n>`, `/outputs`,
`/decisions`, `/settings` under it (docs/RESEARCHER.md, "Addresses"). Those routes are registered last in server.mjs, so any word the
site uses itself must be in `lib/names.mjs` (RESERVED), which also refuses it as a handle. A new first path word, a new
file in public/ or a new page name on ola.cx goes into that list in the same commit. Old handles and slugs live in
`former_names` and redirect, for members only; to anyone else a project they are not in answers the same 404 as one
that does not exist.

## Docs

To add a document to `/owners/docs`, put its Markdown file in `docs/plan/` and add one entry (name, title, date, by, files) to `docs/plan/index.json`; the page lists everything newest first.
