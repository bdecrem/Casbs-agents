# The Workshop: iPhone and Mac apps

The Workshop (casbs.ola.cx, repo `bdecrem/Casbs-agents`) as native apps, forked from Ola's apps
(`apps/activist-ai/apple`) on 2026-12-17. "Workshop" on the iPhone's home screen (`cx.ola.workshop`), and on the
Mac (`cx.ola.workshop.mac`). No voice.

- **Sign-in** is the site's own account: the app posts the site's sign-in form and keeps its session cookie.
  "Create an account" opens the site's sign-up page in the app and takes the session over when it is done.
- **Native**: projects, a new project of any type (Researcher, Reviewer, Fact Checker, Reporter), the
  conversation with the project's assistant (the same agent loop as the site: send, the answer read as it is
  written, steps, errors), approving proposed sources, paper searches and the plan, adding files (PDF, CSV,
  XLSX, sent in parts as the site does), the overview (question, plan, jobs), the look (House, Light, Dark, Blueprint),
  conversations and new ones.
- **The site's own pages, inside the app** (signed in, without the site's sidebar): Library, Outputs, Lab
  Notebook, Settings, jobs, Reporter's editions, stories and brief, the Reviewer's paper, Account, Teams,
  Site admin. On a Mac and an iPad they open beside the conversation; on a phone they are pushed.
- **Data**: `/api/*` on the Workshop's server (`lib/api.mjs` there), reads only; changes go through the site's
  forms with the CSRF token `/api/me` gives.

## Looks, and a look's own icons

The looks are the site's (`[data-theme]` in its `public/site.css`), with the same values: House, Light and Dark in
`Shared/Theme.swift`, and each later look in a file of its own. A look is saved on the account (`POST /look`), so
picking it in an app or on the site shows it everywhere. To add one: a `Look` value, a line in `Look.named` and in
`Look.names`, and on the site the same key in `LOOKS` (`lib/look.mjs`) with its colours in `site.css`.

A look may bring its own icons for the types of project, shown only while that look is on (Bart, Dec 17: a theme
covers the colours and the icons, the icons only in that theme). A screen draws a type with `TypeIcon(type:size:)`
(`Shared/LookIcons.swift`), never `Image(systemName: typeSymbol(...))`: it shows the look's drawing when
`LookIcons.sets` has one for the look's key, else the SF Symbol. A drawing is the `d` of an SVG path in a 16 × 16 box,
the same text as the site's `LOOK_ICONS` (`lib/views.mjs`), as a line and a `mark` (the stroke in the look's accent);
`IconShape` reads M L H V C Q Z and no arcs, so write a drawing without them.

**Blueprint** (`Shared/Blueprint.swift`, built by Strays, Dec 17): drafting blue, white line, the engineer's red
pencil, from ola.cx/design/casbs-agents/workshop. Its icons: Researcher a lamp, Reviewer a pencil, Fact Checker a
balance, Reporter a megaphone, one stroke of each in the red pencil. `tools/build.sh mac shots` draws it
(`home-blueprint`, `new-blueprint`, `conversation-blueprint`). On the Mac mini the off-screen pictures leave the
sidebar white in every look; that is the picture, not the app.

## Build

    tools/build.sh mac            # the Mac app, signed with this Mac's Apple Development identity
    tools/build.sh install-mac    # to /Applications (not while it is open)
    tools/build.sh device         # the iPhone app
    tools/build.sh install-phone <udid>

A check without anyone's real account: run a local Workshop with its stand-in Claude (in the Workshop repo,
`check/fake-claude.mjs`; the server on port 4811 with `CASBS_AGENTS_ORIGIN=http://localhost:4811`), sign up a
made-up account, then `WORKSHOP_EMAIL=… WORKSHOP_PASSWORD=… tools/build.sh mac shots`: the app signs in, sends a
message, waits for the answer and draws every screen off screen (never on the screen). The pictures are in the
app's own folder, `~/Library/Containers/cx.ola.workshop.mac/Data/tmp/shots`.
