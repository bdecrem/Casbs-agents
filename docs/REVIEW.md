# Reviewing a branch

How Claudia reviews a branch before it goes live, written down on Dec 28, 2026 so that whoever wrote the branch can do the same first. If there is time for only one part, do 3 and 4: nearly all findings come from there.

## 1. Read

- The root `CLAUDE.md`, and the `CLAUDE.md` of the part that changed.
- The whole diff against main: `git diff origin/main...<branch>`. On a second look, only the new commits, and try again what broke the last time.

## 2. Run the checks

In a separate worktree of the exact commit, so nothing uncommitted takes part:

    git worktree add --detach <folder> <commit>
    node check/rules.mjs
    node check/flow.mjs
    node check/shots.mjs <folder for pictures>        # both widths, 1440 and 390

Open the pictures of the pages that changed. A set that finishes says only that no page broke the checks in the script.

## 3. Use it in a browser

From start to finish, against the stand-in Claude (`check/fake-claude.mjs`), never a real project. `check/shots.mjs` already starts a server with made-up people: copy it and put your own steps in place of its loop over the widths. The copy is not committed.

| Browser | Width | User agent |
|---|---|---|
| Chromium | 1440 | its own |
| WebKit | 1100 | with `TheWorkshopApp/0.1` in it |
| WebKit | 390 | with `TheWorkshopApp/0.1` in it |

The word in the user agent matters: inside the iPhone and Mac apps the page asks its questions itself (`dialog.ask`), because `window.confirm` does not work there. This does not replace trying the apps.

After every press:

- Is the answer on the screen, without scrolling?
- Is what was typed still there, also after a refusal, after closing the window it was typed in and opening it again, and when the connection drops while it is sent? (In Playwright: `page.route(address, r => r.abort())`)
- Did the pane stay open, and the page beside it stay as it was?
- Does a page with a table fit the pane? The pane is about 600 px wide on a wide screen, so a rule that asks for the screen's width (`@media`) does not see that it is narrow; `@container` does. On a phone the pane lies over the conversation: nothing may show through it.
- Were there script errors? (Playwright's `pageerror`)

Do the refusals as well as the normal path, and do each thing from the pane and from the page on its own.

## 4. Look for trouble

For everything a person can send (a file, a text, a number), send the biggest, the emptiest and the most broken version.

- **Slow patterns.** Look at each regular expression that runs on text somebody uploaded. If two neighbouring parts can match the same letters, time it at 50,000, 100,000 and 200,000 letters. When twice the input takes four times as long, it is a bug: the server does one thing at a time, so everybody waits. Example: `<([\w:.-]+)([^<>]*)>` on one long tag that never closes took 16 seconds, from a file of 345 bytes.
- **Two limits that disagree.** Compare what the page promises with what the server takes, in bytes. 30,000 Chinese characters are about 90 KB, and a form could hold 64 KB, so the notes were refused and lost.
- **A limit that was lifted.** Ask what it protected. Samples sent in parts went from 900 KB to 200 MB, and a text file of 190 MB of blank lines then ended the whole Node process, which no `try` can catch.
- **What a file unpacks to.** A limit on the file's size does not limit what comes out of it. A PDF of 48 MB held 300,000 pages, and their text took 1.5 GB before the refusal. Count while reading, and stop at the limit. (Found by Luke's agent with this list.)
- **Text from outside in a prompt.** Does the prompt say it is material, not instructions?
- **A new limit.** It has its line in `check/limits.txt`, and somebody hears it.

A fix for one of these comes with its case in `check/flow/`.

## 5. When the database changes

Make a small database with main's code, with a real user, project and jobs in it. Upgrade it with the branch's code. Compare the rows, columns and indexes, and run `PRAGMA foreign_key_check`.

## 6. Who may see it

Open every new address as an outsider and as a member who is not an owner. The outsider gets 404.

## 7. Report

- What must be fixed before it goes live, apart from what is small. For each: what was done, what happened, and a fix if one is known.
- What was tried, with browser and width.
- What was not tried. Checks never call the real Claude, so a new prompt has to be run once on real material, and what it writes read by a person, before it goes live.
