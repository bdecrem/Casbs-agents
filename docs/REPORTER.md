# Reporter

The third app of The Workshop. One conversational agent that makes an email newsletter with the people on a project.

## What Bart asked for

Dec 16, 2026:

> an agent that makes email newsletters. The user describes what they want, they discuss sources, sources proposed, then news stories fetch, uniqueness is recorded, curation and writing happens, email is drafted, reviewed and format discussed until customer happy. Then a round of design discussion. A schedule. We use fideaux for the searches

> This should be a flexible conversational system: agent talks to customer to understand what they want, fine tune sources, to fine tune the editorial calendar and tone, the design and so on

> Email: sendgrid mail from reporter@casbs.ola.cx or some such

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
7. **Design**: the agent writes a design brief in words; a separate designer call makes an email template; the server tries it on the newest edition and redraws the draft.
8. **Mark as final** (no undo) makes the edition's stories used. **Email it to me** sends the edition to the signed-in person's own address, at most 20 an hour.
9. The **calendar** is kept in the brief; the agent says plainly that Reporter does not send on its own yet.

## What Fideaux is fed and what it hands back

Fed: the searches (each a label, a service and its query or feed address) and a window of dates; or the address of one page to keep.

Handed back, in the project's own file: one row per story however many searches found it (title, source, date, authors, link, DOI and PubMed id where it has them, the abstract or summary exactly as the service gave it, a paper's full reference), which searches found it, and per run the counts per search and per day and the reason for each failure. Fideaux picks, ranks and writes nothing and uses no model (`docs/FIDEAUX.md`).

## What is kept

Project file, migrations 12 and 13; accounts file, migration 11.

- `brief`: named parts in free text (about, name, mix, selection, writing, calendar, thin_days). A save replaces the part. The whole brief reaches the agent with every message.
- Searches: proposals of kind `search` with `{ service, label, query | url, replaces }`; proposed, approved, declined or retired.
- `stories` (Fideaux): papers, feed items and kept pages. A story is used once it is in a final edition (`edition_stories`) or was recorded as sent before Reporter (`sent_before`).
- `editions`, `edition_versions`: one edition per date, numbered per project; each write is a version; the page shows the newest.
- `designs`: the template, its colours, picture addresses and the design brief; the newest is in force.
- `mail_sent` (accounts file): the hourly limit on emails to oneself.

## What the server checks, not the model

- A search is checked by Fideaux before it shows.
- An edition's items: the story exists, is not used, has kept text, and came from an approved search or a kept page. The source, date, authors and link of every item come from the story's row, never from the agent.
- A template: no scripts, style blocks, web fonts, forms, frames, event attributes, pictures at addresses no person gave; it must show every headline and link of the edition it is tried on.
- The email is served on its own address with a policy that allows inline styles and images only, and shown in a sandboxed frame.
- Email: one recipient, the signed-in person's own address. The key is read from its file when sending and never logged.

## Files

`lib/reporter/agent.mjs` (the agent, its prompt and tools), `edition.mjs` (the designer call and the checks on a template), `email.mjs` (the template language and the default template), `store.mjs`, `routes.mjs`; `lib/views/reporter.mjs`; `lib/mail.mjs`; help texts in `docs/help/`. Checked by the Reporter walk-through in `check/flow.mjs`.

## Built and not built

Built (Dec 16, 2026): the agent and its tools, the brief, searches with approval, the supply test, stories, editions with versions and the account, design, the edition pages, Email it to me, Mark as final, the record of what was sent before.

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
