// "What is this?": one short Markdown page per kind of page, in docs/help/<key>.md (Luke, 2026-12-16).
// Every page a person works on carries the link by its title (helpLink in lib/views.mjs); in a conversation the help
// opens in the pane beside it (?open=help:<key>). A new kind of page gets an entry here and a file there.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'help')

export const HELP = {
  projects: 'Projects',
  new: 'Starting a project',
  conversation: 'The conversation',
  library: 'The library',
  sources: 'Sources',
  document: 'Reading a source',
  outputs: 'Outputs',
  output: 'An output',
  notebook: 'The lab notebook',
  reviewer: 'The Reviewer',
  settings: 'Project settings',
  job: 'Jobs',
  account: 'Your account',
  'developer-notes': 'Notes for the developers',
  newsletter: 'The conversation',
  editions: 'Editions',
  edition: 'An edition',
  stories: 'Stories',
  brief: 'The brief',
  design: 'A design',
  runs: 'Runs',
  files: 'Files',
  versions: 'Versions',
  downloads: 'Downloads',
}

// the page's Markdown, or null for a key that is not in HELP
export function helpText(key) {
  if (!Object.hasOwn(HELP, key)) return null
  return fs.readFileSync(path.join(DIR, `${key}.md`), 'utf8')
}
