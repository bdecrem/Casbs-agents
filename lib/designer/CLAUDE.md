# The Designer: rules for the next agent

Read with the root `CLAUDE.md`, which holds the rules for the whole repo.

Bart, Dec 18: "we should have a designer skill that's available in all types of projects", with "specific information for designers about how to deslopify it" as part of it. `lib/designer/` is its one door, in the shape of `lib/fideaux.mjs`:

- Every call that makes a design goes through it: `askDesigner` (on `DESIGN_MODEL`, metered as `design`), with `DESIGN_GUIDE` in its system prompt. Never write a second copy of the rules or of a tool.
- `DESIGN_GUIDE` (`guide.mjs`) is the Workshop's copy of hilma's `docs/no-ai-slop-design.md`: the motivated move, the eight smells and their fixes, the checklist. When that document changes, change the guide with it. It holds craft rules only and bans or favours no palette, typeface or mood for its own sake (Bart: "general stuff that will work with a variety of styles"): the person's brief and the chosen template win. Reporter's `CHARACTER` is the newsletter's own look and stays in `edition.mjs`.
- The tools: `change_design` (`CHANGE_DESIGN`, Reporter's agent hands it on as the same object) and `show_templates` (the five templates of `lib/reporter/templates.mjs` on the made-up `SAMPLE_EDITION`). `run`, `stepLine`, `ERROR_LINE` go with them. In Reporter a change redraws the newest draft; elsewhere it is shown in the conversation as a round of one design, marked as the design in force (`lib/views/designs.mjs` draws it for both pages).
- Designer on its own is a part (`designer` in `TYPES`, `DESIGNER` in `lib/parts.mjs`): the door's two tools and the Library's. Its designs answer at `/designs/...` like Reporter's (`ONLY` in `lib/access.mjs`).
- To give another type the Designer: spread the door's `TOOLS` (or the one tool) into its agent, send those calls to `run`, take its lines from `stepLine`/`ERROR_LINE`, put `GUIDE` in its prompt, add the type to `designs` in `ONLY` and to `drawsDesigns` in `lib/api.mjs`, and pass `designsIn()` to its conversation page. A type that only makes things a person looks at (Builder) puts `DESIGN_GUIDE` in its prompt under one plain sentence.
