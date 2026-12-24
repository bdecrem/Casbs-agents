# The Workshop: iPhone and Mac apps

The Workshop (casbs.ola.cx, this repo) as native apps, forked from Ola's apps (hilma
`apps/activist-ai/apple`) on 2026-12-17; moved here from hilma `apps/workshop` on 2026-12-21, with their history. The
TestFlight scripts use Ola's App Store Connect helper from the hilma checkout beside this one (`HILMA` to point elsewhere). "Workshop" on the iPhone's home screen (`cx.ola.workshop`), and on the
Mac (the same id: one App Store Connect record, "CASBS Workshop"). No voice.

- **Sign-in** is the site's own account: the app posts the site's sign-in form and keeps its session cookie.
  "Create an account" opens the site's sign-up page in the app and takes the session over when it is done.
- **Native**: projects, a new project of any type (Researcher, Reviewer, Fact Checker, Reporter), the
  conversation with the project's assistant (the same agent loop as the site: send, the answer read as it is
  written, steps, errors), the sources table (Select all, Approve, Collect, each source's state), paper and story
  searches with Approve and Decline, a key typed in and saved, the plan card, adding files (PDF, CSV, XLSX, sent
  in parts as the site does, a line per file over the box while they go up), a line over the box to an older ask still
  open, the report of a job that ends while the conversation is open (`ConversationModel.watch`), what the assistant made
  (charts, tables, a comparison of codes, the start of a document with its charts, a spreadsheet to download), Reporter's
  drafts live with their thumbs (`Shared/LiveEmail.swift`), Reporter's designs to choose from (a picture of each email, drawn in a web view
  nobody sees; Mac: as many 300-point columns as fit with Previous and Next; phone: one at a time), and the look
  (House, Light, Dark, Blueprint). The small drawings (type icons, up-down, plus, check, send, attach, the help icon, the
  X) are the site's own SVG paths, drawn by `Shared/Icons.swift`. "What is this?" and Close are icons (Bart, Dec 18:
  "just the question mark, as an icon ... with a circle around it", "replace CLOSE with an X"): `IconButton`, 18
  points in a 1.3 line in the look's soft grey, a 36-point target (44 on a phone), the ink on the raised background
  under the pointer; the words are their accessibility labels.
- **Moving around: the Claude app's navigation** (Bart, Dec 17: "Copy the Claude iPhone app's navigation"). No page
  to pick a project first. **iPhone and iPad** (`PhoneShell` in `iOS/WorkshopPhoneApp.swift`): two views side by side,
  the list of projects (`ProjectList` in `Shared/Screens.swift`: "The Workshop" and the person's menu at the top, the
  projects most recently opened first, the person's initials, a search and the new-project button at the bottom) and
  the open project. On the list the project rests 43 points in from the right edge, its content hidden: only its
  surface and its edge, a one-pixel line that curves away at the top and bottom with the display's corner (55 on a
  Face ID iPhone), show it is there; the list's content ends 22 to 27 points before that line. All of it measured from
  the Claude app (Bart, Dec 17), the numbers in comments in `ProjectList` and `PhoneShell`. A tap on a project slides it in from the
  right while the list moves out to the left (a cross-fade with Reduce Motion); the back arrow at the top left, a
  drag from the left edge or along the top bar, slides back; a drag to the left on the list slides into the open
  project again. Inside: back arrow, the project's name, a "..." menu (Conversation, Overview above Library, the other
  pages, "What is this?"), the conversation, the box to write in. One project at a time, no tabs. The app opens on the project the person was
  last in on this device (`Workshop.lastProject`, kept per person as `recent.<handle>` in the app's defaults: the
  site's `/api/me` does not say when a project was last used, so the list's order is this device's memory, then the
  site's order); with none, on the list. **Mac** (`MacRoot`): the same list as a sidebar that is always there
  (`NavigationSplitView`), the person's menu under it; the open project beside it, opened on the last project (or
  the first in the list, or a new project when there are none). The sidebar has the app's mark and "Workshop" at its
  top, as the iPhone list and the site's rail, and under the open project its pages, Overview first where it has one,
  drawn as the site's rail draws them (Bart, Dec 18): 13 points, indented to the project's name, on a hairline from
  its icon, the open one in the ink. A click opens the page in the pane beside the conversation (in place of it in a
  project without one) and Overview opens or shuts the overview; a click on the open project's own row closes the
  pane. `SideNav` (`Shared/Project.swift`) keeps the sidebar and the project in step. The Mac has no "..." menu.
- **The conversation's top bar and the overview** as on the site: title and the help icon (the Overview moved to the
  sidebar on the Mac and to the "..." menu on an iPhone and iPad, Dec 18). Mac and iPad: a 360-point panel on the
  right, open or shut as it was left; an opened source or output takes its place at half the width. On a Mac the line
  between them is dragged (`PaneGrip`; a double click puts the width back). Phone: the
  overview covers the conversation from the right. The overview
  has the question and the plan (each folding, with "Talk about this", the plan's steps marked), jobs, the
  conversations and "Start a new conversation". Reporter has no overview and opens its latest conversation.
- **The site's own pages, inside the app** (signed in, without the site's sidebar): Library, Outputs, Lab
  Notebook, Settings, jobs, Reporter's editions, stories and brief, the Reviewer's paper, Account,
  Site admin. On a Mac and an iPad they open beside the conversation; on a phone they are pushed.
- **Data**: `/api/*` on the Workshop's server (`lib/api.mjs` there), reads only; changes go through the site's
  forms with the CSRF token `/api/me` gives.

## Looks, and a look's own icons

The looks are the site's (`[data-theme]` in its `public/site.css`), with the same values: House, Light and Dark in
`Shared/Theme.swift`, and each later look in a file of its own. A look is saved on the account (`POST /look`), so
picking it in an app or on the site shows it everywhere. The looks are chosen from tiles (`Shared/LookChooser.swift`, Bart, Dec 17: "put
the themes in a better place where the user can choose from 4 options"): one per look in `Look.names`, each a small
picture of the app in that look's colours with its own icon for a Researcher, the name under it, the current one
ringed and checked; a tap changes the look at once. Mac: the Settings window (⌘, or "Look…" in the person's menu),
four across, the arrow keys move the choice. iPhone: "Look" in the person's menu opens a sheet, two by two (one a row
at the accessibility text sizes). `Workshop -WorkshopSnapshot looks -WorkshopLooksOnly` draws the tiles in every look
off screen without a Workshop (`looks-<key>`, `looks-narrow-<key>` at an iPhone SE's width); on the simulator,
`-WorkshopBase http://localhost:1 -WorkshopLook 1 -look <key>` opens the sheet. To add one: a `Look` value, a line in `Look.named` and in
`Look.names`, and on the site the same key in `LOOKS` (`lib/look.mjs`) with its colours in `site.css`.

A look may bring its own icons for the types of project, shown only while that look is on (Bart, Dec 17: a theme
covers the colours and the icons, the icons only in that theme). A screen draws a type with
`WIcon(kind: .type(...))` (`Shared/Icons.swift`): it shows the look's drawing when `LookIcons.sets`
(`Shared/LookIcons.swift`) has one for the look's key, else the site's own. A drawing is the `d` of an SVG path in a
16 × 16 box, the same text as the site's `LOOK_ICONS` (`lib/views.mjs`), as a line and a `mark` (the stroke in the
look's accent).

**Blueprint** (`Shared/Blueprint.swift`, built by Strays, Dec 17): drafting blue, white line, the engineer's red
pencil, from ola.cx/design/casbs-agents/workshop. Its icons: Researcher a lamp, Reviewer a pencil, Fact Checker a
balance, Reporter a megaphone, one stroke of each in the red pencil. `tools/build.sh mac shots` draws it
(`home-blueprint`, `new-blueprint`, `conversation-blueprint`, `sidebar-blueprint`). On the Mac mini the off-screen pictures leave the
sidebar white in every look; that is the picture, not the app.

**Night** (`Shared/Night.swift`, Dec 17, from the approved mockup at claude.ai/artifact/DCc4k3TLRPpwNUrvaQXLfx) is
the apps' default and the first tile. Page #0b0a09, pane #171513, ink #f3e9df, cream heads #fdebdb, copper #f39a5c.
Fonts belong to the look: Night sets Public Sans 400/500/600 (`Shared/Fonts/PublicSans-*.ttf`, instanced from the
site's woff2) with body 17; the other looks keep Instrument Sans (`WFont.use(look)` switches it). Layout and motion
are the same in every look. The first launch of a build with Night moves the device to it once (`look.movedToNight`
in UserDefaults); after that the person's pick holds. If the server refuses `night` (a site without it), the key is
kept on the device only (`look.localOnly`) and the account's look is not applied over it. The site's default stays
House.

**The opening** (iPhone, cold start only, 2.5 s; Bart, Dec 18: slow enough to watch the light come on): the icon's
scene full size on #3a1806, dark for a beat, the glass lights over 0.65 s, the book lights, "Workshop" fades in, a
0.4 s hold, then the scene shrinks onto the header mark while the brown fades to the list under it. Every time is in
`Opening` in `Night.swift`; the scene is vectors (`WorkshopScene`), a pure function of time. It is a picture over the
app and nothing more (`OpeningOverlay` in `iOS/WorkshopPhoneApp.swift`): it never waits for the app, nothing in the
app is drawn in step with it, it takes no touches, and it lands on a fixed place (`Opening.mark`, which must match
`ProjectList.header`). The last `/api/me` is cached as `me.cache`, so the list is under it at once. The launch screen
is the opening's first frame: `Workshop -WorkshopLaunchImages <dir>` on the Mac renders
`iOS/Assets.xcassets/LaunchScene.imageset`, rerun it after changing the scene. Reduce Motion: no opening, sway or
breathing; cross-fades instead of slides. All curves are `Motion.curve` (cubic-bezier .3,.7,.2,1).

**The lamp**: an empty Researcher conversation shows the desk lamp (`DeskLamp`) at 44% of the screen height,
swaying over 7 s, its beam and book breathing over 5.2 s; it lifts away on the first message. In other looks it
takes that look's colours.

Launch lands on the list alone, with no project loaded beside it, exactly as after signing in. Reopening the last
project is kept behind `PhoneRoot.reopenLastProject` (false).

**Checking it without a server**: `-WorkshopDemo 1 -WorkshopBase http://localhost:1` answers `/api/*` from made-up
data (`Shared/Demo.swift`). On the simulator: `-WorkshopNoOpening 1`, `-WorkshopOpeningAt <s>` (freeze one frame), `-WorkshopOpen /bea/birds`
(the lamp), `-WorkshopOpen /bea/sleep` (designs), `-WorkshopSlide 0.5`. On the Mac, the same demo arguments with
`-WorkshopSnapshot <dir>` draw every look.

## Build

    tools/build.sh mac            # the Mac app, signed with this Mac's Apple Development identity
    tools/build.sh install-mac    # to /Applications (not while it is open)
    tools/build.sh device         # the iPhone app
    tools/build.sh install-phone <udid>

A check without anyone's real account: run a local Workshop with its stand-in Claude (in the Workshop repo,
`check/fake-claude.mjs`; the server on port 4811 with `CASBS_AGENTS_ORIGIN=http://localhost:4811`), sign up a
made-up account, then `WORKSHOP_EMAIL=… WORKSHOP_PASSWORD=… tools/build.sh mac shots`: the app signs in, goes
through every screen (`window-<look>-*`: the whole window with the sidebar's tree, the overview shut and open,
Library and the help beside the conversation; needs a Researcher and a Reporter project with designs and searches waiting; with
`WORKSHOP_SAY` it also sends a message), approves and declines a search with the app's own code, and draws each
screen off screen (never on the screen). Opened site pages draw blank there: a web view does not paint off screen. The pictures are in the
app's own folder, `~/Library/Containers/cx.ola.workshop.shots/Data/tmp/shots` (this copy has its own id, so the
installed app never remembers the made-up account). `WORKSHOP_SHOTS=-WorkshopReporterOnly` draws only Reporter's screens;
`-WorkshopConversationOnly` a Researcher's outputs, and tries the upload lines, the download, the dragged edge and the wheel
over a draft (macOS slows a window nobody sees, so the wheel's count is sometimes 0: run it again);
`-WorkshopMembersOnly` gives a project to its member and leaves it, on Settings in the app's own web view, saves a download
and draws a Builder project's sidebar (it must print "members: all right").
A Workshop with both kinds of project: `node check/stage.mjs <new folder>` (port 4811, or `PORT`).

On the iPhone simulator (never Simulator.app; `xcrun simctl launch`), against a local Workshop only: launch with
`-WorkshopBase http://localhost:<port> -WorkshopEmail … -WorkshopPassword …` and `-WorkshopOpen /<person>/<project>`,
`-WorkshopOverview 1`, `-WorkshopSub /library` or `-WorkshopAt designs` to open a given screen, `-WorkshopList 1` to
start on the list with that project beside it, `-WorkshopSlide 0.5` to hold the slide halfway; then
`xcrun simctl io <udid> screenshot`. These arguments do nothing against any other address.

## TestFlight

Both apps ship to one record, "CASBS Workshop", with the groups Internal (every build) and Public beta
(https://testflight.apple.com/join/Mm2GzvRe). `testflight/asc-setup.mjs` once per Mac (profiles, groups, test
information), then for each release: raise `CURRENT_PROJECT_VERSION`, commit, `testflight/ship.sh ios` and
`testflight/ship.sh mac` (archived on the mini, signed here, submitted for Apple's beta review).
The icon's masters are in `brand/`.

## Before every upload to TestFlight: `tools/launch-check.sh`

Build 6 went to TestFlight after being looked at only in pictures drawn off screen and with made-up data, and froze
on launch on Bart's phone (Dec 18, 2026: "App freezes on launch for me"). `tools/launch-check.sh [dir]` launches the
Release build in its own simulator (no window) against a throwaway Workshop on this computer, three ways: from the
state the build before leaves on a phone (signed in, a stored look, a last project, nothing remembered), with a site
that never answers, with a site that never answers but the list remembered, and used with a finger on the mini
(sign in, open a project, type, go back, quit, start again, open a project). It fails if the app is not running,
is busy when it should sit still, or the opening or a blank page is on the screen where the list should be; it writes
`sheet.png` to look at. No upload without "launch check passed" on the commit being uploaded, and a look at the sheet.
When a build changes what a phone stores (a new key, a moved default), add that state to the check's first case.

When a build changes the conversation, Reporter's screens or how the site's pages open in the app, also run
`tools/flows-on-mini.sh [dir]` (about four minutes): with a finger, on two simulators at once, it takes made-up newsletters through the app (approve the schedule, the sources
and the format, use a design, press a thumb in the draft, read the edition) and a Researcher's conversations (a job that
reports, a plan, every kind of output, a download, the line to an open ask), gives a project to its member and leaves it,
opens a Builder project's pages and an invitation from an email, and leaves a picture of each step to look at.
The newsletters' pictures are empty boxes there: iOS 26 refuses them over plain http, and the site is https.

**What froze builds 6 to 8** (Bart, Dec 18): from build 6 the list was rebuilt from `me.cache` in `Workshop.init`, so
it existed from the app's very first frame, before the window was on the screen. A project opened from a list made
that early laid out at zero size: a blank page with no way back. Never after a fresh sign-in (the list is made
later), always on a restart. The cache is now applied by `Workshop.remember()` a moment after the first frame; keep
it out of `init`. The pictures-only check missed it three times: case 4 (`tools/taps-on-mini.sh`, `UITests/Taps.swift`)
uses the app with a finger on the mini and failed on builds 6 to 8's code. No `TimelineView` may wrap any of the
app's content, and nothing that runs at launch may wait on the site without a time limit.

## The TestFlight archive is compiled by an older Xcode

The archive is built on the Mac mini with Xcode 26.3, which is stricter about type inference than the Xcode on
the iMac: a build that succeeds here can still fail there with "ambiguous use of operator '-'" (builds 5 and 6
each lost one line to it). In view code, and always inside `.opacity()`, `.scaleEffect()` and `.offset()`: write a
`CGFloat` as `Double(p)` and literals as `1.0`, `0.0`, e.g. `max(0.0, 1.0 - Double(p) / 0.3)`, and keep a
ternary's branches the same spelled-out type.

## Overview (moved from the root CLAUDE.md, 2026-12-21)

### The Workshop apps (iPhone + Mac)

**The Workshop apps (iPhone + Mac)**: `native/`. Deploy: Mac: `tools/build.sh mac` then `install-mac`; iPhone: `tools/build.sh device` then `install-phone <udid>`.

Native apps for The Workshop (casbs.ola.cx), forked from Ola's apps 2026-12-17, "Workshop" on the springboard: the site's sign-in, projects of every type, the conversation with the agent loop, approvals, uploads; the site's other pages in an in-app web view. The looks are the site's, and a look may bring its own icons for the types of project (Blueprint, 2026-12-17, is the first: `Shared/Blueprint.swift`, `Shared/LookIcons.swift`).
