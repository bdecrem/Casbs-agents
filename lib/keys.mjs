// Keys a project's members entered for a service. Kept in the accounts database (members can download the project's
// own file, so never there), never sent to a model, never logged, and shown as their last four characters only.
// The agent may ask for a key for any service (ask_for_key); the app uses a key only for a service it implements
// (SERVICES below), in a paper search.
import { db, now } from './db.mjs'

// the services a key is used for, with the steps to get one that the person is shown
export const SERVICES = {
  elsevier: {
    name: 'Elsevier',
    use: 'The paper search fetches Elsevier papers (ScienceDirect) with it, from the university network.',
    steps: [
      'Go to dev.elsevier.com and sign in with your university email (or create a free Elsevier account with it).',
      'Choose "I want an API key", name it (for example, the project\'s name) and accept the terms. The key is shown at once.',
      'Write to Elsevier\'s API support (from the same page) and ask them to enable full-text retrieval for this key from your university. Without that, Elsevier sends only the first page of each paper.',
      'Paste the key here.',
    ],
  },
  // Built 2026-12-15 from what Wiley's own pages state in search results (its page could not be read that day)
  wiley: {
    name: 'Wiley',
    use: 'The paper search fetches Wiley papers with it, through Wiley\'s text-and-data-mining service, for content the university subscribes to.',
    link: 'https://onlinelibrary.wiley.com/library-info/resources/text-and-datamining',
    steps: [
      'Ask your library first: the university\'s agreement with Wiley may have its own terms for text and data mining.',
      'Sign in to Wiley Online Library and accept Wiley\'s click-through text-and-data-mining licence. Wiley then gives you a token (Wiley\'s page on it is linked below).',
      'Paste the token here.',
    ],
  },
}
// a service named by the agent ("Elsevier", "ScienceDirect", "Elsevier's Article Retrieval API") to its key name
export function serviceOf(name) {
  const s = String(name ?? '').toLowerCase()
  if (/elsevier|sciencedirect|scopus/.test(s)) return 'elsevier'
  if (/wiley/.test(s)) return 'wiley'
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || null
}

export const keyProblem = k => !k ? 'Paste the key.' : /\s/.test(k) ? 'A key has no spaces in it.' : k.length < 8 || k.length > 300 ? 'That does not look like a key.' : null

export function setKey(projectId, service, name, secret, userId) {
  db.prepare(`INSERT INTO project_keys (project_id, service, name, secret, added_by, added_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT (project_id, service) DO UPDATE SET name = excluded.name, secret = excluded.secret, added_by = excluded.added_by, added_at = excluded.added_at`)
    .run(projectId, service, name, secret, userId, now())
}
export const removeKey = (projectId, service) => db.prepare('DELETE FROM project_keys WHERE project_id = ? AND service = ?').run(projectId, String(service)).changes > 0
// for the job only: the key itself
export const keyFor = (projectId, service) => db.prepare('SELECT secret FROM project_keys WHERE project_id = ? AND service = ?').get(projectId, service)?.secret || null
// for pages and the agent: never the key, only its last four characters (pages) or that there is one (the agent)
export const keysOf = projectId => db.prepare(`SELECT k.service, k.name, substr(k.secret, -4) AS last4, k.added_at, u.name AS added_by
  FROM project_keys k LEFT JOIN users u ON u.id = k.added_by WHERE k.project_id = ? ORDER BY k.name`).all(projectId)
export const hasKey = (projectId, service) => !!db.prepare('SELECT 1 FROM project_keys WHERE project_id = ? AND service = ?').get(projectId, service)
