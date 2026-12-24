# What the iPhone and Mac apps still need

The rule is in `CLAUDE.md`, "Web first, apps in batches". One line per change: date, size (S, M or L), what, the commit
if there is one. Both apps unless a line names one (they share `native/Shared/`). A native batch does them all and
deletes the lines it finished.

## Waiting

- 2026-12-22, S: a Builder project with its switch on has a Website link in its sidebar (`/site/<id>`, opens in the browser); `pagesOf` in `lib/api.mjs` does not list it yet.
- 2026-12-23, S: Teams are gone from the site. Take "Teams" out of the menu behind the person's name (`Screens.swift`; until then `/teams` leads to the person's projects).
- 2026-12-23, M: a project's Settings has Members (add by email with a role, pending invitations, make an editor, remove, leave), Transfer ownership with "Stay a member", and in a newsletter "Email me a copy". They come with the Settings page; look at them on each app, that the app follows the project to its new address after a transfer, and that an invitation's link (`/join/...`) works for someone who has the app.
- 2026-12-22, S: a Builder project has two more pages, Versions and Downloads. They come through `pagesOf` and open like Files and Runs; look at both on each app, and that a download's link saves the file.
