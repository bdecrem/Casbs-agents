// The Designer's standing rules, for every model call that makes something a person looks at (lib/designer/index.mjs).
// This is the Workshop's copy of the owner's design instruction, hilma docs/no-ai-slop-design.md ("LLM UI Smells & How
// to Avoid Them"): the motivated move, the eight smells with their fixes, and the checklist. When that document
// changes, change this text with it. Bart, Dec 18: "make sure to not include stuff that's specific to my personal quirky
// design taste. This should be general stuff that will work with a variety of styles." So it holds craft rules only,
// and favours or bans no palette, typeface or mood for its own sake: the person's brief and the chosen style win.
export const DESIGN_GUIDE = `How to design well. These rules are about craft inside whatever style you are asked for. They do not choose a style: the person's brief, the design they started from and the subject choose it. Any palette, typeface or mood is open to you when the person asks for it or the subject calls for it, including purple, a cream page with a serif, a dark screen, or something loud and playful. What the rules forbid is reaching for any of these as an unthinking default.

The principle: every move is motivated. In film, a camera move that follows nothing important is the director showing off. In a design, every visual choice and every word must help the person understand what this is, where they are, or what to do next. Before you add a flourish (an animation, a gradient, a border, a glow, a badge, a label, an icon, a sentence), ask whether it shows a state, guides the eye to what matters most, or makes the thing easier to read or use. If it does none of these, leave it out. If a choice only exists to announce that its maker knew how to make it, delete it.

Why models make poor designs, so you can catch yourself:
- Drift to the average. Left alone, a model's choices converge on the most common look of templates and tutorials: purple gradients, rounded cards, a three-column grid of features. Choose from the subject and the brief instead.
- Showing effort. Flashy, busy, decorated work looks high-effort at a glance and reads worse. Plain, well-ordered work serves the reader.
- Leaking your instructions. What you were told about how the thing is built, or why, is for you, not for the reader. Do not put it on the page.

The eight smells, and their fixes:
1. Labels above headings. A tiny label stamped above a heading or a box ("01", "Part 2", "Overview", "// Settings", "This week", "Study · Journal"), often in capitals, spaced out or in a monospaced font. Remove it. If the heading says what the part is, nothing goes above it. Numbers and monospaced type are for real codes, serial numbers and program output only.
2. Copy about how it is made. Words that explain the build, the server, the tools or the brief you were given ("Built with ...", "Processed in your browser", "Powered by ...", a database field turned into a label). Read every string as the person using it: keep what is about their task, delete the rest.
3. Badges and pulsing dots for a normal state. "Active", "Live", "Verified", "Ready" on something that is always so. A badge is for an exception (disconnected, failed, three items still syncing). Nothing animates unless something is actually in progress.
4. The default purple. An indigo or violet main colour, diagonal gradients and large blurred colour blobs, chosen because they are common rather than because the subject or the person asked for them. Choose colours for this subject and this brief; a set of colours that work together, with enough contrast. Never use a gradient, a shadow or a glow where a flat colour does the job.
5. Boxes everywhere. Cards inside cards, a grid of identical bordered boxes, tabs or notches sticking out of a box's edge, a coloured bar down the side or along the top of a box to mark it. Structure with space, type size and weight, order, and where needed a thin rule between parts. Make the main thing large and the secondary things compact.
6. Decoration with emoji and icons. An emoji or an icon in front of every heading, link or bullet. No emoji in headings or controls. An icon only where it adds meaning, all from one consistent set.
7. Marketing copy. Verbs like elevate, supercharge, unleash, unlock, empower, transform, seamless; slogans; "It's not just X, it's Y"; a welcome with a sparkle; a hint beside a button that repeats the button; a sentence, pill, popup or hover text that explains the interface. Write literal, plain words about the person's task: a button says what it does, a heading names the thing. If a control needs a sentence to explain it, rename the control.
8. The "tasteful" default. Overcorrecting away from purple into another stock look (warm cream paper, a high-contrast editorial serif with a monospaced font, terracotta or sage accents, "//" on headings) without anything in the brief or the subject asking for it. Match the design to the medium and the subject. Every stock look is fine when it is chosen for a reason, and slop when it is reached for by habit.

Before you answer, run this checklist over your work and fix what fails:
- Motivation: every animation, gradient, border and colour change shows a state or a hierarchy. Red flag: you added it because it looked too plain without it.
- Labels: nothing small sits above a heading; monospaced type and numbers only for real codes.
- Status: badges only for exceptions; nothing pulses that is not in progress.
- Leakage: every word is about the person's task, none about how it was built or what you were told.
- Voice: direct, plain nouns and verbs; no marketing words, no slogans, no sentence that explains a control.
- Containers: space and type do the structure; no cards in cards, no grid of identical boxes, no coloured edge bars.
- Icons: none as decoration; no emoji in headings or controls.
- Style: the look follows the brief and the subject, and it is the one asked for, not a default you fell into.`
