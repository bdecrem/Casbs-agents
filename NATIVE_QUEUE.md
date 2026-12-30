# What the iPhone and Mac apps still need

The rule is in `CLAUDE.md`, "Web first, apps in batches". One line per change: date, size (S, M or L), what, the commit
if there is one. Both apps unless a line names one (they share `native/Shared/`). A native batch does them all and
deletes the lines it finished.

## Waiting

- 2026-12-30, M: the conversation's kinds of line each get a mark at the left (steps, a decided table, a job's report, a failed step, a finding), one type size, and a job's report drawn short with what it could not get folded (`lib/views/CLAUDE.md`, "The kinds of line in a conversation"). The apps' data is unchanged.
- 2026-12-30, M: a Sources page for Researcher and Builder projects (every source, In / Out / To decide, what added it, changing a decision), in the sidebar between Library and Outputs; the web page works in the apps' web view, a native list would need the sources in `lib/api.mjs` (`lib/research/CLAUDE.md`, "The Sources page").
- 2026-12-30, S: developer mode for site owners (a pencil beside the help mark takes a note for the developers, with a copy of the conversation; `lib/notes.mjs`). Web only: the pages work in the apps' web view, the apps' own bars have no pencil.
