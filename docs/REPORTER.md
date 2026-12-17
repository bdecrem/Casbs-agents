# Reporter

The third app of The Workshop. One conversational agent that makes an email newsletter with the people on a project.

## What Bart asked for

Dec 16, 2026:

> an agent that makes email newsletters. The user describes what they want, they discuss sources, sources proposed, then news stories fetch, uniqueness is recorded, curation and writing happens, email is drafted, reviewed and format discussed until customer happy. Then a round of design discussion. A schedule. We use fideaux for the searches

> This should be a flexible conversational system: agent talks to customer to understand what they want, fine tune sources, to fine tune the editorial calendar and tone, the design and so on

> Email: sendgrid mail from reporter@casbs.ola.cx or some such

The mail comes from reporter@ola.cx: the mail service refuses the casbs.ola.cx address, because only ola.cx is verified with it.

Later the same day, on the design:

> Use an opus subagent to make 4 visual design concepts and then the user can pick one of those as a starting point. These should for the most part be fun and bright with a custom name and logo. And the app will need to show them in an inline carousel or some such convenient way to compare them from within the app

After the first real designs (Dec 17, on four loud, primary-coloured ones):

> These are a little amateur for my taste. Too loud, too much primary color vibes. Tell them to go for more artistic / sophisticated - like something an Apple designer would do after hours - not stiff like Apple but excellent taste line a wwdc award winning app

And on the restrained four that followed:

> One of those is fine but that's way too boring now. We need fun and sparkly but sophisticated

His rules for any newsletter:

- Test supply and source access with real searches before agreeing to a volume.
- Write only from pages opened in that run, and link the original.
- Keep a log outside the session and check it every run.
- Let an edition run short before lowering the bar.
- Before go-live, load whatever the customer has already sent into the log.

## How it goes

No wizard and no fixed steps: the person can come back to the topic, the sources, the mix, the calendar, the tone or the design at any point, and the agent changes what is kept.

1. The agent's first words ask what the newsletter is about and who reads it.
2. It asks a few questions at a time and saves what is agreed in the **brief**.
3. It proposes **searches** (PubMed or OpenAlex by query, a feed by its address); a member approves or declines each in the conversation. It says what it cannot reach (Google Scholar cannot be searched by software: it offers PubMed and OpenAlex).
4. Before a volume is agreed it **tests the supply** over a recent window and reports in numbers, per search and per day, and what failed.
5. For an **edition** it runs the approved searches over the window, reads what came in, picks by the brief, and writes from kept text only, with an account of what was found and left out. A thin edition runs short.
6. People read the draft on the Editions page and ask for changes in the conversation; it is written again for the same day.
7. **Design**, first round: once there is an edition, the agent makes **four designs to choose from** (`propose_designs`). An art director call sets four directions that differ in their idea, how a story is set, type, palette and mark, held to his standard of taste (craft and restraint with play; body text dark on a light ground; a logo like an app icon); four designer calls, side by side, build one each: a name (the brief's, when it has one), a logo, an email template, and one plain line for the people choosing. Each is drawn on the newest edition with its real stories and shown in the conversation where it was made, side by side; any one opens at full size. **Start from this one** (any member) makes it the design, gives the brief its name when there was none, redraws the draft, and tells the agent who chose which. The designs stay in the conversation with the chosen one marked, so a person can take another.
8. **Design**, after that: the agent writes a design brief in words from their notes; a designer call changes the design in force (it keeps the logo unless someone asks for a new one); the server tries it on the newest edition and redraws the draft.
9. **Mark as final** (no undo) makes the edition's stories used. **Email it to me** sends the edition to the signed-in person's own address, at most 20 an hour.
10. The **calendar** is kept in the brief; the agent says plainly that Reporter does not send on its own yet.

## What Fideaux is fed and what it hands back

Fed: the searches (each a label, a service and its query or feed address) and a window of dates; or the address of one page to keep.

Handed back, in the project's own file: one row per story however many searches found it (title, source, date, authors, link, DOI and PubMed id where it has them, the abstract or summary exactly as the service gave it, a paper's full reference), which searches found it, and per run the counts per search and per day and the reason for each failure. Fideaux picks, ranks and writes nothing and uses no model (`docs/FIDEAUX.md`).

## What is kept

Project file, migrations 12, 13 and 14; accounts file, migration 11.

- `brief`: named parts in free text (about, name, mix, selection, writing, calendar, thin_days). A save replaces the part. The whole brief reaches the agent with every message.
- Searches: proposals of kind `search` with `{ service, label, query | url, replaces }`; proposed, approved, declined or retired.
- `stories` (Fideaux): papers, feed items and kept pages. A story is used once it is in a final edition (`edition_stories`) or was recorded as sent before Reporter (`sent_before`).
- `editions`, `edition_versions`: one edition per date, numbered per project; each write is a version; the page shows the newest.
- `designs`: the template, its colours, picture addresses, the design brief, its logo and the concept it started from; the newest is in force.
- `design_rounds`, `concepts`: each ask for four designs (what the agent handed over, the edition they are drawn on) and each design made: name, line, the art director's direction, template, colours, logo, the email drawn, and who last started from it.
- `logos`: the PNG of each of a design's pictures (its logo, a masthead picture, an ornament; at twice its shown size) and the SVG as the server rebuilt it after the check, under a 32-character random token. `concepts.pictures` and `designs.pictures` (project migration 16) list the pictures besides the logo as `[{ role, id }]`.
- `mail_sent` (accounts file): the hourly limit on emails to oneself.

## What the server checks, not the model

- A search is checked by Fideaux before it shows.
- An edition's items: the story exists, is not used, has kept text, and came from an approved search or a kept page. The source, date, authors and link of every item come from the story's row, never from the agent.
- A template: no scripts, style blocks, web fonts, forms, frames, event attributes, pictures at addresses no person gave (the design's own logo excepted); it must show every headline and link of the edition it is tried on; every text colour it sets must have a contrast of 4.5 to 1 with the background it stands on (3 to 1 for large text); a design with a logo must show it at its address, its size, with the name as its alt text.
- A picture: one SVG; a logo at most 12,000 characters, 40 to 560 pixels wide and 24 to 200 high; a masthead picture at most 30,000, 120 to 600 wide and 40 to 260 high; an ornament at most 6,000, 8 to 600 wide and 4 to 80 high; at most these three per design. Only svg, g, rect, circle, ellipse, line, polyline, polygon, path, text and tspan, and gradients (defs, linearGradient, radialGradient, stop) used only as `url(#id)` to an id in the same drawing, and a fixed list of attributes, each with the values it may have; no style, class, links, pictures, use, defs, scripts, comments, declarations, entities, nothing that points outside the drawing. The server rebuilds the SVG from what it allows and turns it into a PNG with macOS's `sips` (text is drawn with the machine's fonts), and checks the PNG's size. A design whose picture or template fails goes back to its designer once with the reason; if it fails again it is not shown, and the agent is told why.
- Logos are served at `/logo/<project id>.<token>.png` with no sign-in (email programs fetch them) and a year's cache; nothing else is behind that route, and SVG is never served. The designs' previews (`/designs/:id/email`) are the email route with the same policy as an edition's, for members only.
- All designer calls run on Opus 5.5 (`DESIGN_MODEL`), whatever the conversation uses, metered as `design`; the allowance is checked before the first.
- The email is served on its own address with a policy that allows inline styles and images only, and shown in a sandboxed frame.
- Email: one recipient, the signed-in person's own address. The key is read from its file when sending and never logged.

## Files

`lib/reporter/agent.mjs` (the agent, its prompt and tools), `edition.mjs` (the designer call, the rules every designer gets, the checks on a template), `concepts.mjs` (the four designs: the art director's and the designers' prompts, choosing), `logo.mjs` (the logo's check, PNG and address), `email.mjs` (the template language, the default template, the contrast check), `store.mjs`, `routes.mjs`; `lib/views/reporter.mjs`; `lib/mail.mjs`; help texts in `docs/help/`. Checked by the Reporter walk-through in `check/flow.mjs`.

## Built and not built

Built (Dec 16, 2026): the agent and its tools, the brief, searches with approval, the supply test, stories, editions with versions and the account, design, the four designs to choose from with their names and logos, the edition pages, Email it to me, Mark as final, the record of what was sent before.

To run the four designs once from a script (the real designer, on the server): `proposeDesigns({ store: storeFor(pid), project: projectByPid(pid), user, cid, input: { about, tone, look } })` from `lib/reporter/concepts.mjs`, with `user` a row of `users` (`id`, `claude_limit`) and `cid` a conversation of the project (or null: then the designs are kept but shown in no conversation). It returns the round's id and what was made or not, and why; the designs are in `concepts` (their email in `html`, open at `/<person>/<project>/designs/<id>`), the logos in `logos` and at `/logo/<project id>.<token>.png`.

Not built: the list of readers, sending to a list, the schedule.

## Next

- **Readers**: a table per project (address, status, a token each), managed by members on a page and never through the model; an unsubscribe link in every email and the `List-Unsubscribe` headers; a postal address in the footer.
- **Sending to a list**: only a final edition, after a member presses Send; each send logged per reader.
- **The schedule**: the calendar as days, an hour, a time zone and the window an edition covers; a timer in the server; when an edition is due, a turn starts in the project's conversation the way a job's report does, and the agent finds stories, writes the edition and tells the people.

## Open questions

- Does a scheduled edition go out without someone looking at it first, or wait for Send, and until when?
- Whose allowance pays for a scheduled run?
- One conversation per project, or several?
- Feeds list only their latest items, and OpenAlex's allowance without a key is about a hundred searches a day for the whole site: a daily newsletter may come up short on some days.
- Should Reporter try for a paper's open full text before writing about a study it knows only by its abstract?
