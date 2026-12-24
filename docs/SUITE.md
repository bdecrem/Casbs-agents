# CASBS Agents: the suite

Moved here from `docs/RESEARCHER.md` on 2026-12-13 (added there by Luke the same day).

**CASBS Agents** is the suite: one account, with a profile, and several agent apps inside (see `README.md`). Decisions made while building the first app, Researcher (who pays for tokens, who may see what, how people reach the server), are made for the suite and carried over to the other apps.

The suite's shared part, the landing page, accounts, projects with their members, and the server, is what the repo holds today. The proposed list of apps:

| App | What it does | Status |
|---|---|---|
| **Researcher** | A research assistant over a fellow's own sources: a searchable library, a chat that answers with exact quotes and pages, and coding runs over many sources. | Scoped in `docs/RESEARCHER.md` |
| **Fact Checker** | Named by Bart as the second app, on the same accounts. Built next (Bart, 2026-12-16); already a type of project one can start. | Not scoped yet |
| **News Check** | Rates claims in news and social posts against the web: a conversation that checks a pasted claim, post or link; Stories with reviews and an owner's rating that stands over the AI's; briefs on news stories (asked for, or ten every morning from what trends on X); a keyed address for the Calm Filter Chrome extension. Calm Filter's check server, moved into the Workshop. Not Fact Checker, which will check a writer's own draft against their sources. A one-off project, not a type one picks (Bart, Dec 18). | Live, Dec 18 (`docs/NEWS-CHECK.md`) |
| **Reporter** | A newsletter agent (Bart, 2026-12-16): one conversation that agrees a brief, proposes and tests searches through Fideaux, writes editions from kept text only, and changes their design; a person reads each edition on the site and can email it to themselves. | Built to a designed edition, Dec 17 (`docs/REPORTER.md`); recipients, list sending and the schedule not yet |
| **Paper Spider** | Proposed by Luke. Given a corpus of academic papers, it fetches every work those papers cite and checks each citation against it. | Proposed in `docs/PAPER-SPIDER.md` |
| **Builder** (first called Coder) | Proposed by Bart, Dec 17: the agent writes and runs its own code in a sealed computer of the project's own, with all the suite's research tools, and everything it makes lands in the Library, Outputs and Lab Notebook. Its components (coding documents, validation, fetching from a list of sites) are described one by one. Named Builder by Bart, Dec 17. | In `docs/BUILDER.md`; coding documents, validation and fetching from a list are live in Researcher; the type and its sealed computer are next |

Decisions that every app shares belong to the suite, not to Researcher. The open questions about the suite are listed under "The suite" in `docs/RESEARCHER.md`, "Open questions".
