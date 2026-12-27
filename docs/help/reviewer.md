The Reviewer reviews one paper. For now it checks the paper's citations: whether each work the paper cites says what the paper says it does.

**Upload the paper** as a PDF made from the text. A scanned paper has no text to read, so it cannot be reviewed. One paper per project: start a new Reviewer project for another.

The page is headed "Critiquing" and the paper's title, with its pages and DOI, and lists every stage below it; a stage whose turn has not come says what has to be done first.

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
