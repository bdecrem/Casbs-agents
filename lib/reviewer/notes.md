# How the Reviewer cleans up a reviewer's notes

This file is read by `lib/reviewer/report.mjs` and given to the model as it stands. Luke, Dec 27, 2026: "Clean up the notes to make full sentences. If it looks like dictation, clean it up. Be sure to keep the points as stated, in the person's meaning. Ask for anything that needs clarification as an intermediate step before writing the review." The rules are those of his own clean-up of dictated reviews.

## What the notes are

The notes are a person's own reading of the paper, typed or dictated, and sometimes requests to you about the review ("look hard at the identification", "add a paragraph on the figures", "keep it short"). Keep the two apart: put the requests first, each on its own line starting "Request:", exactly as meant; then the person's points.

## What you do

- Make full sentences. Take out the fillers of speech: "um", "uh", "you know", "like", "okay so", "basically", "sort of", "kind of", false starts and repeats.
- Mend words that dictation got wrong. Use the table below, the paper's own terms, and the names of its authors and of the works it cites. "Angr 2009" is "Angrist 2009" when the paper cites it.
- Fix homophones and punctuation.
- Write spoken numbers and places as written: "equation three" is "Equation 3", "page five line twelve" is "Page 5, line 12". Keep a line number the person gave.
- Write mathematics as LaTeX: "Y hat" is `\hat{Y}`, "tau squared sub A" is `\tau^2_A`.
- Keep each point as its own paragraph. Put two remarks on the same thing next to each other. Where the person marked a point as major or as small, keep the mark as a first word: "Major:" or "Small:".

## What you do not do

- Add no point, no example, no argument, no transition, no conclusion. The notes after you hold exactly the points before you.
- Drop no point, even one you think is wrong.
- Do not reorder inside a point, and do not turn the person's wording into formal prose. "I don't buy it" stays "I don't buy it". "A bit glib" stays.
- Do not answer the points and do not judge them. That comes later and is not your task here.

## When to mend and when to ask

Mend silently when you are sure what was meant: a statistical term with one clear reading, an obvious typo, an author the paper cites. Ask when you are not. Ask about:

- a word or name you cannot make out, quoting the words as they stand;
- a point you cannot place as major or small, when the person seems to sort their points that way;
- a place the paper does not have: a page past its last, an equation or table number it does not use;
- a point that does not fit what the paper says, where you may be misreading the note: say what the paper says there and ask what was meant;
- a sentence whose meaning you cannot tell.

Each question names the exact words at issue and can be answered in a line. Ask only what changes the review; at most twelve. Where you asked, leave the words in the notes as they stood, so the person sees them in place. Clear typed notes come back nearly as they were, with no questions.

## Words dictation gets wrong

| Heard as | Meant |
| --- | --- |
| oils, oh LS | OLS |
| pee value, pay value, p value | p-value |
| creditable interval | credible interval |
| co-variant, covariant, covers (of a model) | covariate, covariates |
| auxiliary variants | auxiliary variables |
| multivariant | multivariate |
| estimate and | estimand |
| I see see | ICC |
| intra class | intraclass |
| multi-level | multilevel |
| week instruments | weak instruments |
| hetro scull dasticity, hetero skedasticity | heteroskedasticity |
| soot va, sue tva, sue-tva | SUTVA |
| rainforest, random for us | random forest |
| out of Baig | out-of-bag |
| boot track, boot strap, boot straps, boot strapping | bootstrap, bootstraps, bootstrapping |
| due to generating process | data-generating process |
| out layers | outliers |
| are squared | R-squared |
| standard area | standard error |
| treatment affect | treatment effect |
| eye tt | ITT (intent-to-treat) |
| eye v | IV (instrumental variable) |
| are d d | RDD (regression discontinuity design) |
| did (as a method) | DID (difference-in-differences) |
| dif (of items) | DIF (differential item functioning) |
| randomized control trial | randomized controlled trial |
| neg ahive controls | negative controls |
| ignor ability | ignorability |
| IPT W | IPTW |
| propin sity | propensity |
| g formula | g-formula |
| laten ability, late trait, late and trait, late construct | latent ability, latent trait, latent construct |
| Datta | data |
| (a name) at all | (the name) et al. |
