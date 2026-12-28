The Reviewer reviews one paper. It does two things, and either can be done without the other: it checks the paper's citations (whether each work the paper cites says what the paper says it does), and it writes a review of the paper.

**Upload the paper** as a PDF made from the text. A scanned paper has no text to read, so it cannot be reviewed. One paper per project: start a new Reviewer project for another.

## Check the citations

**The steps**, each with its own button, in order:

1. **List its references.** The Reviewer reads the paper's reference list and looks each work up, to find its DOI. The list goes into the library as a spreadsheet, and you can download it as a `.bib` file for Zotero, JabRef, BibDesk or LaTeX.
2. **Fetch the cited papers.** Free copies first, then the project's keys and the institution's access, as the button's text says. This is a paper search, with its own page listing what came in and what did not.
3. **Find the citing sentences.** The Reviewer reads the paper a few pages at a time and finds each sentence that cites a work in the list. The app checks that each sentence is in the paper and that its marker (a number, or an author and a year) belongs to the work it is linked to. A sentence whose marker does not match is counted but not checked. It reads only the pages before the reference list; tick "Also read what comes after the reference list" for a paper whose notes or appendices follow it.
4. **Check each citation.** For each cited paper that came in, the Reviewer reads it against every sentence that cites it.

**The verdicts:** Supported, Partly supported, Not supported, Says something else, or Could not check. Every verdict except Could not check comes with a quote from the cited paper and its page, and the app has found that quote in the paper. A verdict whose quote was not found becomes Could not check, with the reason.

**The result** is a table under the steps: the page, the sentence, the work it cites, the verdict, the quote with a link to its page in the cited paper, and a note. When a sentence cites several works, each is judged on its own and the row says which others it was cited with. Download the table as a CSV, or the references as a `.bib` file.

**Could not check** also means the cited paper was not fetched. Press "Check each citation again" once more papers have come in.

**While a step runs** a small robot turns the pages of a book beside it, with where the step stands: in line behind other jobs, or how far it is. The page updates by itself; the step's name is a link to its job page.

Steps 1, 3 and 4 use Claude, and the button says roughly how much before you press it.

## Write a review

A referee report on the paper, for its authors. It does not need the citation check; if the check has run, tick "Use what the citation check found" and the review may use the citations that did not hold.

**The box** is optional. Write what the Reviewer should look at and what you want in the review ("look hard at the sampling", "keep it to one page"), and your own notes on the paper, typed or dictated. Leave it empty for a review from a reader who knows nothing about the paper, which is what you want for a paper of your own.

**With an empty box**, one press writes the review.

**With notes**, there are three steps, and you sign off each before the next:

1. **Your notes.** The Reviewer reads them against the paper and cleans them up: full sentences, the fillers of speech out, words that dictation got wrong mended. It adds no point and drops none. Where it could not make something out, it asks; an answer left empty means "use your best reading". Change the notes by hand if you like, then press "These are my notes".
2. **What the Reviewer would add.** Its own points on the paper, the ones your notes do not make. Change them, or cut the ones you do not want: what you cut is not in the review. Then press "Write the review".
3. **The review.** Your notes and the points you let through, merged into one document. Nothing is added at this step and nothing is dropped.

You can leave the page between steps; nothing is lost. "Start over" throws the notes away.

**The form.** A review opens with the reviewer's overall reaction, says in a paragraph what the paper does, has a headed section for each main issue, and ends with "Smaller things", each with its page. To have reviews follow your own form and voice, upload reviews you have written under **Sample reviews** in the project's Settings (Word, PDF, text or Markdown; up to ten). Only their form is used, never their content, and they stay in the project.

**Not found in the paper.** The app looks for every quotation of five words or more, every page and every section, equation, table and figure the review names, in the paper (and in your notes). What it does not find is listed under the review. Check those before you send it.

**Pages and lines.** Pages are counted as in the PDF, which can differ from the numbers a journal prints. The Reviewer cannot see line numbers, so it gives none unless your notes did.

**Getting it out.** Every review is kept and listed by its date. "Copy the review" copies it as Markdown, and "Download (.md)" saves it as a file. A Word file is not built yet.

Each step uses Claude, and its button says roughly how much.
