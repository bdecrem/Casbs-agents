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

## The steps before the first edition: the product's rule

Dec 17, after the Reporter answered his first message ("a daily newsletter with 3-5 stories on the loose theme of AI and human flourishing ...") by first saying it could not run on a schedule and then going straight to a draft:

> that's complete nonsense! A SCHEDULE is a critical part of the process: users needs to say what it wants it to be, and then content analysis needs to consider that, and then a crontab or similar scheduler needs to be set up.

> I was never shown a proposed list of sources. (2) i was never shown "yes i can do this, there's enough new stories based on a prelimiary test" or whatever (3) we never discussed format (how long should the summaires be? featured stories and a few short links? etc etc (4) i was never asked to discuss design (and name) - instead if just created a first draft of the newsletter. that's all wrong. FIX.

So a newsletter is made in these steps, in this order, each shown to the people and settled with them before the next:

1. **What it is, and when**: the subject and angle (the brief's about part), and the schedule (proposed by the agent, approved by a member).
2. **Where the stories come from**: a proposed list of searches by name (feeds of journals and outlets, PubMed and OpenAlex with their queries), each approved or declined by a member.
3. **A test**: the approved searches run once over a recent window, and the agent says plainly how many stories fit, a few by title and source, and whether that is enough for the schedule.
4. **The format**: how many stories, how long each summary, featured stories and short links, sections, tone; proposed by the agent (`propose_format`), approved by a member, then it is the brief's mix and writing rules.
5. **The name, then the design**: the brief's name, then the five designs (drawn on a preview of real stories the test found, before there is an edition), and a member picks one.
6. **Only then the first edition**, and the schedule starts.

This is held in code, not only in the prompt (a prompt line failed): `lib/reporter/steps.mjs` reads the steps from what the project already holds (the brief, approved searches, the supply test's job, the approved format, the name, the design in force, the schedule) and `write_edition` and `propose_designs` refuse with the missing step named (an edition needs all seven; the designs need about, sources, test and format). A person passes over steps only in their own words (`skip_step`: the words must be in their last message; kept in the project file's `meta` under `reporter_skips` with who and when). The test's jobs are `reporter_test_jobs`, the approved format `reporter_format`, both in `meta` (no migration). The Brief page shows the steps until the first edition. A project that has sent an edition (one marked final) counts every step as settled; a draft alone does not. The timer makes no scheduled edition until every step is settled.

## How it goes

After the first edition the person can come back to the topic, the sources, the mix, the schedule, the tone or the design at any point, and the agent changes what is kept.

1. The agent's first words ask what the newsletter is about and who reads it.
2. It asks a few questions at a time and saves what is agreed in the **brief**.
3. It proposes **searches** (PubMed or OpenAlex by query, a feed by its address); a member approves or declines each in the conversation. It says what it cannot reach (Google Scholar cannot be searched by software: it offers PubMed and OpenAlex).
4. Before a volume is agreed it **tests the supply** over a recent window and reports in numbers, per search and per day, and what failed.
5. For an **edition** it runs the approved searches over the window, reads what came in, picks by the brief, and writes from kept text only, with an account of what was found and left out. A thin edition runs short.
6. People read the draft on the Editions page and ask for changes in the conversation; it is written again for the same day.
7. **Design**, first round: once there is an edition, the agent shows **five designs to choose from** (`propose_designs`): the Workshop's own templates (`lib/reporter/templates.mjs`, since Dec 17; the set of five since Dec 21): **Picked** (every story a piece of fruit, its source on the sticker), **Line** (a subway map, a stop per story, a line per section), **Lights On** (an apartment building at dusk, every story a lit window), **Catalog** (a library card catalog: a drawer per section, the lead on an index card, the rest a list with the source beside each) and **Press** (a newspaper coming off the press: the lead large, the second story on a yellow band, the rest in two columns). Their pictures are fixed files in `public/reporter/`, drawn by `node check/pictures.mjs`; editions already sent point at them, so never remove or rename one. Index, Front page, Margins and Tiles were dropped on Dec 21; a newsletter that started from one keeps it. Each is drawn on the newest edition with its real stories and the newsletter's name; no model is called, so they cost nothing and come at once. They are shown last in their turn, under the answer that says which one it would take: five small pictures, the one looked at large, and one button (**Use Press**). Choosing (any member, by the button or by naming it, `choose_design`) makes it the design and shrinks the choice to one line with **Change**. With no edition yet, choosing is the go-ahead: the assistant writes the first draft at once from the stories the test kept. A draft there is comes back drawn in the new design. The newest draft is shown whole in the conversation, last; the ones before it stay as lines. A draft for a day the schedule is due is what goes out that day, as people left it. The name of a design never becomes the newsletter's. The picture at the top can be changed in words (`change_design` with `new_art`): the designer gets the drawing there is, as SVG, and draws it again. (Until Dec 17 an art director and four designer calls drew four new looks each time, each with a name and a logo; that code is in git history.)
8. **Tweaks** (Bart, Dec 22: "i was not given an opportunity to make CHANGES to the theme after selecting one"): a design chosen before the first edition is followed by one question, whether they want anything changed in it. The first draft waits for the answer (`needTweaks` in `lib/reporter/steps.mjs` refuses `write_edition` until a person has written after the choice; a scheduled run is not held); a change is shown as a round of one design, on the newsletter's own stories. Their "no" is the go-ahead for the draft.
9. **Design**, after that: the agent writes a design brief in words from their notes; a designer call changes the design in force (it keeps the logo unless someone asks for a new one); the server tries it on the newest edition and redraws the draft.
10. **Mark as final** (no undo) makes the edition's stories used. **Email me a copy now** sends the edition to the signed-in person's own address, at most 20 an hour.
11. The **schedule** (see below) makes each edition at its time and emails it.

## The schedule

Built Dec 17 (`lib/reporter/schedule.mjs`, accounts migration 15: `schedules`, `schedule_runs`, job kind `edition`).

- **Set**: the agent proposes days and an hour (`propose_schedule`; a proposal of kind `schedule` with Approve and Decline, like a search). A member's Approve sets it; the zone is the one the agent named, else the approver's browser's (`input[data-tz]`, filled by site.js; without it the page asks them to say where they are). The member who approves the first schedule gets each edition at their account's address, and its work counts against their allowance; other days or another hour approved by someone else do not change that. Any other member gets a copy by turning on "Email me a copy" in the newsletter's Settings (Bart, Dec 23; `edition_copies`, accounts migration 21). When the project is transferred by the person who gets the editions, they go to the new owner, with a copy to the old one if they stay; when that person leaves or is removed, they go to the owner. There is no list of readers outside the project.
- **Seen and changed**: the Editions page has one line (when the next edition comes, and to which addresses), the last day no edition came and why, Pause or Resume, and "Change the schedule" (other days, another hour, or stop for good). The Brief page has the line too. The agent can pause, resume or stop it when a member asks (`change_schedule`); new days or hour go through a new proposal.
- **The period**: an edition covers the day of the edition before it (by the schedule) through its own day: a daily one yesterday and today, a weekday one on Monday Friday to Monday, a weekly one the week. The approved searches run over the period; the agent is handed the stories they found that were never used and have kept text, and `write_edition` refuses any other story while that edition is being written (pages it keeps on the way are allowed). Nothing new: no model call, no email, and the Editions page says so. Too few that fit: a shorter edition. A sent edition is marked final, so its stories are never used again.
- **The timer**: `start()` from server.mjs, every `SCHEDULE_TICK_MS` (60 s). A due run is claimed in `schedule_runs` (unique per project and date) before anything starts, then a job `edition` in a queue of its own (four newsletters side by side): search, the agent's turn in the conversation the schedule was set in (metered to the person the editions go to), email, final, copies. A restart requeues the job, which carries on from its step (`step`: search, writing, sending); one cut while its email was going out is never sent again.
- **When something goes wrong** (Bart, Dec 23: no limit "that just breaks the entire thing, unbeknownst at due to no fault by the user"): there is no number of searches, stories or newsletters that costs an edition. A search that fails is noted and the others go on. A try that fails is made again after 5, 15, 60 and then every 120 minutes, from the step it had reached, until its day is over in the schedule's zone (or three hours after its time, when that is later). An edition an hour late is told by email to everyone who gets it, with the reason, and once more if the day ends without it (`noticeOf`; accounts migration 22: `fails`, `try_at`, `noticed`). The next edition covers the days that had none, a month back at most. A newsletter never pauses itself.
- **When a source stops working** (Bart, Dec 23, of a feed that would fail in every edition: "i want our 'machine' to get better"): `lib/reporter/sources.mjs`. A feed is tried before it is proposed. An approved source that failed in two runs for different days, and still cannot be read, is given to the agent in the schedule's conversation, which proposes another way to it (`replaces`); the person the newsletter goes to gets one email with the link to approve it. Asked once per source (`proposals.broken_at`, project migration 28; cleared when it works again). A service that is down does not count against a query. The approval starts nothing: the source is used from the next edition.
- **Checks**: `lib/clock.mjs` is the one "now"; `check/flow.mjs` sets `CASBS_AGENTS_CLOCK_FILE` to a file it writes and `CASBS_AGENTS_SCHEDULE_TICK_MS=300`, then moves the clock through: Bart's first message, the steps, the first edition (one email; a second look sends nothing), a restart in the middle, pause, a day the server was off and the edition that catches up, a start hours late, a day with nothing, a day of failures with its two emails, 60 searches with one that cannot be read, the mail service and Claude away for a while, a conversation too long for the model.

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
- `design_rounds`, `concepts`: each ask for the five designs (the edition they are drawn on) and each design shown: name, line, template, colours, the email drawn, and who last started from it. A concept's logo is optional since project migration 21 (the templates have none; a logo comes later, from a design change that asks for one).
- `logos`: the PNG of each of a design's pictures (its logo, a masthead picture, an ornament; at twice its shown size) and the SVG as the server rebuilt it after the check, under a 32-character random token. `concepts.pictures` and `designs.pictures` (project migration 16) list the pictures besides the logo as `[{ role, id }]`.
- `votes` (project migration 24): a person's thumbs up or down on a story, with the reason for a thumbs down; one per person and story, the last one counts. `vote_key`: the key that signs the addresses in the emails.
- `mail_sent` (accounts file): the hourly limit on emails to oneself (`kind` `edition`), and the daily one on invitations (`invitation`).

## What the server checks, not the model

- A search is checked by Fideaux before it shows.
- An edition's items: the story exists, is not used, has kept text, and came from an approved search or a kept page. The source, date, authors and link of every item come from the story's row, never from the agent.
- A template: no scripts, style blocks, web fonts, forms, frames, event attributes, pictures at addresses no person gave (the design's own logo and the Workshop's template pictures excepted); it must show every headline and link of the edition it is tried on; every text colour it sets must have a contrast of 4.5 to 1 with the background it stands on (3 to 1 for large text); a design with a logo must show it at its address, its size, with the name as its alt text.
- A picture: one SVG; a logo at most 12,000 characters, 40 to 560 pixels wide and 24 to 200 high; a masthead picture at most 30,000, 120 to 600 wide and 40 to 260 high; an ornament at most 6,000, 8 to 600 wide and 4 to 80 high; at most these three per design. Only svg, g, rect, circle, ellipse, line, polyline, polygon, path, text and tspan, and gradients (defs, linearGradient, radialGradient, stop) used only as `url(#id)` to an id in the same drawing, and a fixed list of attributes, each with the values it may have; no style, class, links, pictures, use, defs, scripts, comments, declarations, entities, nothing that points outside the drawing. The server rebuilds the SVG from what it allows and turns it into a PNG with macOS's `sips` (text is drawn with the machine's fonts), and checks the PNG's size. A design whose picture or template fails goes back to its designer once with the reason; if it fails again it is not shown, and the agent is told why.
- Logos are served at `/logo/<project id>.<token>.png` with no sign-in (email programs fetch them) and a year's cache; nothing else is behind that route, and SVG is never served. The designs' previews (`/designs/:id/email`) are the email route with the same policy as an edition's, for members only.
- All designer calls run on Opus 5.6 (`DESIGN_MODEL`), whatever the conversation uses, metered as `design`; the allowance is checked before the first.
- The email is served on its own address with a policy that allows inline styles and images only, and shown in a sandboxed frame. On an edition's page one script runs in that frame, the server's own for the thumbs, by its nonce; the frame keeps no origin (never add `allow-same-origin`).
- Columns (Bart, Dec 22, on Catalog in Gmail): Gmail keeps `display:flex` and drops `flex`, `flex-wrap`, `gap`, `align-items` and negative margins, so columns ran into each other. `templateProblem` refuses all of them; columns are inline blocks (`beside` and `half` in `templates.mjs`). A design kept from before is still drawn as it is.
- A vote (`votes.mjs`; Bart, Dec 21): `/vote/<project>.<edition>.<story>.<reader>.<signature>`, no sign-in, signed with the project's key. Opening it saves nothing, since mail scanners open every link: the page sends its form. A vote never changes the brief or a search; the agent sees the votes, the reasons and a count per search (`standing`) and suggests, people approve.
- Email: one recipient, the signed-in person's own address. The key is read from its file when sending and never logged.

## Files

`lib/reporter/agent.mjs` (the agent, its prompt and tools), `edition.mjs` (the designer call, the rules every designer gets, the checks on a template), `templates.mjs` (the five designs to choose from), `concepts.mjs` (drawing them on the edition, choosing), `logo.mjs` (the logo's check, PNG and address), `email.mjs` (the template language, the default template, the contrast check), `votes.mjs` (thumbs up and down), `store.mjs`, `routes.mjs`; `lib/views/reporter.mjs`; `lib/mail.mjs`; help texts in `docs/help/`. Checked by the Reporter walk-through in `check/flow.mjs`.

## Built and not built

Built (Dec 16, 2026): the agent and its tools, the brief, searches with approval, the supply test, stories, editions with versions and the account, design, the five designs to choose from (the Workshop's templates since Dec 17), the edition pages, Email it to me, Mark as final, the record of what was sent before.

To show the five designs from a script: `proposeDesigns({ store: storeFor(pid), project: projectByPid(pid), user, cid })` from `lib/reporter/concepts.mjs`, with `cid` a conversation of the project (or null: then they are kept but shown in no conversation). The designs are in `concepts` (their email in `html`, open at `/<person>/<project>/designs/<id>`).

Not built: the list of readers, sending to a list.

## Next

- **Readers**: a table per project (address, status, a token each), managed by members on a page and never through the model; an unsubscribe link in every email and the `List-Unsubscribe` headers; a postal address in the footer.
- **Sending to a list**: only a final edition, after a member presses Send; each send logged per reader.

## Open questions

- A scheduled edition goes out without anyone looking at it first (Bart: the newsletter "really arrives each day"). Should there be a way to have it wait for a look?
- One conversation per project, or several?
- Feeds list only their latest items, and OpenAlex's allowance without a key is about a hundred searches a day for the whole site: a daily newsletter may come up short on some days.
- Should Reporter try for a paper's open full text before writing about a study it knows only by its abstract?

## What the screens say (Dec 21, 2026)

Bart: "do a full review of the user interface for the Reporter feature and make any further improvements needed to avoid confusing in the UI (the look and feel is fine)". Walked from the first message to the draft as a new person; what came out of it, so it stays:

- **One name.** The project takes the newsletter's name once it is agreed. The conversation's bar shows that name and where things stand: "Step 3 of 7: where the stories come from", then "Next edition: Tue, Dec 22, 7:00 AM" (`whereNow` in `lib/reporter/steps.mjs`).
- **"Sources" to people**, never searches or queries (the code still says search). A source is "Studies on PubMed" or "Feed from psypost.org"; its query or address opens under it.
- **The work in words**: "Searched the web 5 times, read 4 web pages", not "9 steps" (`lib/work-line.mjs`, shared by the site and the apps). What was said on the way folds in with it. A refused proposal has no line.
- **A question or something to approve, never both** in one answer.
- **While the test runs** the conversation says so and counts the sources; when it ends, one line ("Found 269 stories in 10 sources") links to the counts.
- **Draft, Sent, Final.** A draft for a day on the schedule says it goes out by itself, and has no Mark as final. Mark as final is for editions outside the schedule.
- **The picture at the top stays** through any design change, drawn again when the colour behind it changes; only `drop_art` (someone asked for no picture) takes it away, and the server refuses a design that lost it.
- **Dates** as "December 15 to 21" and "Tuesday, December 22".
- A feed is read once before it is proposed; one that cannot be read never reaches the list.
