# What the iPhone and Mac apps still need

The rule is in `CLAUDE.md`, "Web first, apps in batches". One line per change: date, size (S, M or L), what, the commit
if there is one. Both apps unless a line names one (they share `native/Shared/`). A native batch does them all and
deletes the lines it finished.

## Waiting

- 2026-12-22, S: a Builder project with its switch on has a Website link in its sidebar (`/site/<id>`, opens in the browser); `pagesOf` in `lib/api.mjs` does not list it yet.
- 2026-12-22, S: a Builder project has two more pages, Versions and Downloads. They come through `pagesOf` and open like Files and Runs; look at both on each app, and that a download's link saves the file.
