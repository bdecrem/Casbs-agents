# Addresses

Decided by Bart on Dec 14, 2026 (point 12 of "Decided by Bart, Dec 14" in `docs/RESEARCHER.md`), as written there.

Bart: "i just liked the elegance of 'it's all one system, casbs
is just a different door into it'" and, on a separate casbs name space, "then frances has to think 'is this
an ola project or a casbs-ola project'". Decided: addresses have the shape `/<person>/<project>`; the site
runs at `casbs.ola.cx` for now and moves to `ola.cx` itself once the other pages there have moved off it
(hilma's OLA-108). The site's address is a setting, so the move changes no path. The full scheme:

| Address | What it is |
|---|---|
| `/` | landing page; signed in, goes to your own page |
| `/signin`, `/signup`, `/reset/<token>`, `/join/<token>` | getting in |
| `/account` | your profile, password, your Claude use this month and your limit |
| `/teams`, `/teams/<id>` | your teams |
| `/<person>` | that person's projects, as far as you may see them |
| `/<person>/<project>` | the project: opens on its latest conversation |
| `/<person>/<project>/chat/<n>` | one conversation |
| `/<person>/<project>/library` | its documents, with search |
| `/<person>/<project>/library/<n>` | one document in the reader (`?page=7` opens at a page) |
| `/<person>/<project>/outputs`, `/outputs/<n>` | tables, charts, pages and documents the agent made |
| `/<person>/<project>/decisions` | the decision log, newest first: what people decided about the data, the schema or the method, and every change to the plan with the text before it (added Dec 15, 2026, Luke's request) |
| `/<person>/<project>/settings` | models, members, download the database, rename, delete |
| `/owners`, `/owners/projects`, `/owners/approvals` | Bart and Luke: people and limits, model and effort per project, jobs waiting |

A person's name in addresses is chosen at sign-up (lowercase letters, digits and hyphens); a project's comes
from its title. Neither may be a word the site uses itself (`signin`, `account`, `teams`, `owners`, file
names, and, for the later move, every page name in use on ola.cx). After a rename the old address redirects.
An address you may not see answers 404.
