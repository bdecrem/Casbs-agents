# The Workshop: iPhone and Mac apps

The Workshop (casbs.ola.cx, repo `bdecrem/Casbs-agents`) as native apps, forked from Ola's apps
(`apps/activist-ai/apple`) on 2026-12-17. "Workshop" on the iPhone's home screen (`cx.ola.workshop`), and on the
Mac (`cx.ola.workshop.mac`). No voice.

- **Sign-in** is the site's own account: the app posts the site's sign-in form and keeps its session cookie.
  "Create an account" opens the site's sign-up page in the app and takes the session over when it is done.
- **Native**: projects, a new project of any type (Researcher, Reviewer, Fact Checker, Reporter), the
  conversation with the project's assistant (the same agent loop as the site: send, the answer read as it is
  written, steps, errors), approving proposed sources, paper searches and the plan, adding files (PDF, CSV,
  XLSX, sent in parts as the site does), the overview (question, plan, jobs), the look (House, Light, Dark),
  conversations and new ones.
- **The site's own pages, inside the app** (signed in, without the site's sidebar): Library, Outputs, Lab
  Notebook, Settings, jobs, Reporter's editions, stories and brief, the Reviewer's paper, Account, Teams,
  Site admin. On a Mac and an iPad they open beside the conversation; on a phone they are pushed.
- **Data**: `/api/*` on the Workshop's server (`lib/api.mjs` there), reads only; changes go through the site's
  forms with the CSRF token `/api/me` gives.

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
