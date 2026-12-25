// Settings, read from the environment only. A missing or malformed required setting stops the server at start.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'node:fs'

function fail(msg) {
  console.error(`casbs-agents: ${msg}`)
  process.exit(1)
}

export const PORT = Number(process.env.PORT || 4810)
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail(`PORT "${process.env.PORT}" is not a port number`)

export const DATA = path.resolve(process.env.CASBS_AGENTS_DATA || './data')
fs.mkdirSync(DATA, { recursive: true })
export const DB_FILE = path.join(DATA, 'casbs-agents.db')

// The public addresses people type, comma-separated, e.g. https://casbs.ola.cx,https://casbs-agents.tunn3l.sh or
// http://localhost:4810. The first is the site's own: links the server writes (invitations, resets) use it. A POST must
// come from any of them. An https first address makes the session cookie Secure (all of them should be https then).
const rawOrigin = process.env.CASBS_AGENTS_ORIGIN
if (!rawOrigin) fail('CASBS_AGENTS_ORIGIN is not set. Locally: CASBS_AGENTS_ORIGIN=http://localhost:4810 node server.mjs')
export const ORIGINS = rawOrigin.split(',').map(s => s.trim()).filter(Boolean).map(raw => {
  let o
  try { o = new URL(raw) } catch { fail(`CASBS_AGENTS_ORIGIN has "${raw}", which is not a URL`) }
  if (!['http:', 'https:'].includes(o.protocol)) fail('CASBS_AGENTS_ORIGIN addresses must start with http:// or https://')
  if (o.pathname !== '/' || o.search || o.hash) fail(`CASBS_AGENTS_ORIGIN "${raw}" must be an origin only, without a path`)
  return o.origin
})
export const ORIGIN = ORIGINS[0]
export const SECURE = ORIGIN.startsWith('https:')

// Behind the tunnel the client's address comes from X-Forwarded-For; read it only when the proxy is trusted.
const trust = process.env.CASBS_AGENTS_TRUST_PROXY
if (trust && trust !== '1' && trust !== '0') fail('CASBS_AGENTS_TRUST_PROXY must be 1 or 0')
export const TRUST_PROXY = trust === '1'

// ---- Researcher
export const PROJECTS_DIR = path.join(DATA, 'projects')

// Owners (Bart and Luke): the emails, comma-separated. Owners see the owner pages, set the Claude model per project,
// change users' monthly limits and approve large jobs. Empty means nobody is an owner.
export const OWNERS = new Set(String(process.env.CASBS_AGENTS_OWNERS || '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean))
for (const e of OWNERS) if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(`CASBS_AGENTS_OWNERS has "${e}", which is not an email address`)

// Claude: the plan token is read from this file at every call (never printed). Unset: the chat says the assistant
// is not connected. CLAUDE_URL points the app at a stand-in for checks (check/fake-claude.mjs).
export const CLAUDE_TOKEN_FILE = process.env.CASBS_AGENTS_CLAUDE_TOKEN_FILE || ''
export const CLAUDE_URL = process.env.CASBS_AGENTS_CLAUDE_URL || 'https://api.anthropic.com/v1/messages'
try { new URL(CLAUDE_URL) } catch { fail(`CASBS_AGENTS_CLAUDE_URL "${CLAUDE_URL}" is not a URL`) }

// Inkling 2 Mini for "reading each source": its OpenAI-style address on the Studio and the file its key is read from
// (at each call, never printed). Unset key file: reading jobs on Inkling say Inkling is not connected.
export const INKLING_URL = process.env.CASBS_AGENTS_INKLING_URL || 'http://127.0.0.1:8080/v1/chat/completions'
try { new URL(INKLING_URL) } catch { fail(`CASBS_AGENTS_INKLING_URL "${INKLING_URL}" is not a URL`) }
export const INKLING_KEY_FILE = process.env.CASBS_AGENTS_INKLING_KEY_FILE || ''
export const INKLING_MODEL = process.env.CASBS_AGENTS_INKLING_MODEL || 'inkling'

// Collecting from the web. The delay between two requests to one site (at least 3 seconds in use; checks set it
// lower). COLLECT_ALLOW_HOSTS lets checks fetch from a local test site (host:port, comma-separated); never set it
// on a real server.
export const COLLECT_DELAY_MS = Number(process.env.CASBS_AGENTS_COLLECT_DELAY_MS || 3000)
export const COLLECT_ALLOW_HOSTS = new Set(String(process.env.CASBS_AGENTS_COLLECT_ALLOW_HOSTS || '').split(',').map(s => s.trim()).filter(Boolean))
export const COLLECT_FILE_MB = 50          // the largest file one collection downloads
export const COLLECT_TOTAL_MB = 500        // the most one collection downloads in all
export const COLLECT_MAX_FILES = 100       // the most files one collection brings in

// Finding papers (lib/research/papers.mjs): for the rows of a spreadsheet of studies, find each paper's DOI and an
// open copy, fetch it and check it against its title. Its own limits, larger than a collection's.
export const PAPERS_MAX_ROWS = 5000        // the most rows one paper search works through
export const PAPERS_FILE_MB = 50           // the largest file it downloads
export const PAPERS_TOTAL_MB = 5000        // the most it downloads in all
// Searching for stories (lib/research/stories.mjs, through lib/fideaux.mjs): PubMed, OpenAlex and news feeds over a
// window of dates. Searches are asked at each service's published rate. There is no most of searches: a run works through
// however many a newsletter has.
export const STORIES_PER_SEARCH = 200      // the most stories one search brings in (the newest first where the service sorts)
export const STORIES_FEED_MB = 5           // the largest feed downloaded
export const STORIES_MAX_DAYS = 366        // the longest window of dates
// Fetching from a list of addresses (lib/research/fetchlist.mjs, through lib/fideaux.mjs): each address on the list
// once, with the polite fetcher's rules, nothing else. A member approves the sites first.
export const FETCH_MAX_ADDRESSES = 2000    // the most addresses one list holds
export const FETCH_FILE_MB = Number(process.env.CASBS_AGENTS_FETCH_FILE_MB || 50)   // the largest file it downloads (checks set it lower)
export const FETCH_TOTAL_MB = 2000         // the most it downloads in all
export const FETCH_MAX_HOURS = 12          // after this long it stops, and what is left is listed as not fetched
// Refreshing the FDA study (lib/research/fdastudy.mjs, a Fideaux job): FDA's lists and documents, openFDA's drugs@FDA
// file and clinicaltrials.gov. It downloads only documents the project does not have; these cap one run, and a second
// run carries on where a cap stopped the first.
export const FDA_FILE_MB = 300             // the largest FDA document it downloads (review packages run to a few hundred MB)
export const FDA_MAX_FILES = FETCH_MAX_ADDRESSES   // the most documents one run downloads
export const FDA_TOTAL_MB = FETCH_TOTAL_MB         // the most it downloads in all
// Only for checks: one address that stands in for FDA's site, openFDA's downloads and clinicaltrials.gov's API, each
// under its own path (/fda, /openfda, /ctgov). Its host must also be in CASBS_AGENTS_COLLECT_ALLOW_HOSTS.
export const FDA_SOURCES_URL = String(process.env.CASBS_AGENTS_FDA_SOURCES_URL || '').replace(/\/+$/, '')
if (FDA_SOURCES_URL) { try { new URL(FDA_SOURCES_URL) } catch { fail(`CASBS_AGENTS_FDA_SOURCES_URL "${FDA_SOURCES_URL}" is not a URL`) } }
// Coding documents (lib/coding/): one call to Claude per row, the same question and the same fields for every row. A
// trial on the first rows runs first; the rest after a member approves the whole set.
export const CODING_MAX_ROWS = 5000        // the most rows one set codes
export const CODING_TRIAL_ROWS = 15        // the rows the trial codes
export const CODING_MAX_FIELDS = 12        // the most fields one answer has
// The server's contact address for the lookup services: sent to Crossref and OpenAlex as mailto (their polite pools),
// and required by Unpaywall, which is skipped while this is unset. The operator's address, set on the server only;
// never a real address in the repo.
export const CONTACT_EMAIL = String(process.env.CASBS_AGENTS_CONTACT_EMAIL || '').trim()
if (CONTACT_EMAIL && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(CONTACT_EMAIL)) fail(`CASBS_AGENTS_CONTACT_EMAIL "${CONTACT_EMAIL}" is not an email address`)
// OpenAlex's free API key (help.openalex.org/api/authentication): with it the server has $1 of OpenAlex a day instead
// of the $0.10 its network gets without one, and 30 requests a second instead of 10. The path of the file holding it;
// the file is read when a request is made (lib/research/openalex.mjs), never at start, never logged. Unset: OpenAlex
// is asked without a key.
export const OPENALEX_KEY_FILE = String(process.env.CASBS_AGENTS_OPENALEX_KEY_FILE || '').trim()
// Only for checks: one address that stands in for every lookup service (Crossref, OpenAlex, Semantic Scholar,
// Europe PMC, Unpaywall and doi.org), each under its own path (/crossref, /openalex, /s2, /epmc, /unpaywall, /doi);
// for the story search also PubMed's E-utilities (/pubmed/esearch.fcgi, /pubmed/efetch.fcgi).
export const PAPER_LOOKUP_URL = String(process.env.CASBS_AGENTS_PAPER_LOOKUP_URL || '').replace(/\/+$/, '')
if (PAPER_LOOKUP_URL) { try { new URL(PAPER_LOOKUP_URL) } catch { fail(`CASBS_AGENTS_PAPER_LOOKUP_URL "${PAPER_LOOKUP_URL}" is not a URL`) } }

// The institution's access (lib/research/browser.mjs): a paper with no open copy is fetched by a real browser on the
// server, which opens the article's page and its PDF from the university network. BROWSER is the path of a Chrome or
// Chromium binary; unset, this is off and a paper search fetches open copies only. The window is hidden unless
// BROWSER_VISIBLE is 1. LIBRARY_PROXY, when the university's access needs it: a prefix put before the article's
// address (https://login.proxy.example.edu/login?url=) or a proxy host the article's host is rewritten under
// (proxy.example.edu: link.springer.com becomes link-springer-com.proxy.example.edu). BROWSER_GAP_S is the least
// time between two articles on one site, at least 30 seconds; only checks set it lower.
export const BROWSER = String(process.env.CASBS_AGENTS_BROWSER || '').trim()
if (BROWSER && !fs.existsSync(BROWSER)) fail(`CASBS_AGENTS_BROWSER "${BROWSER}" does not exist`)
const visible = process.env.CASBS_AGENTS_BROWSER_VISIBLE
if (visible && visible !== '1' && visible !== '0') fail('CASBS_AGENTS_BROWSER_VISIBLE must be 1 or 0')
export const BROWSER_VISIBLE = visible === '1'
export const LIBRARY_PROXY = String(process.env.CASBS_AGENTS_LIBRARY_PROXY || '').trim()
if (LIBRARY_PROXY) {
  if (LIBRARY_PROXY.includes('://')) { try { new URL(LIBRARY_PROXY) } catch { fail('CASBS_AGENTS_LIBRARY_PROXY is not a URL prefix or a host name') } }
  else if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(LIBRARY_PROXY)) fail('CASBS_AGENTS_LIBRARY_PROXY is not a URL prefix or a host name')
}
export const BROWSER_GAP_S = Number(process.env.CASBS_AGENTS_BROWSER_GAP_S || 30)
if (!(BROWSER_GAP_S >= 0) || (BROWSER_GAP_S < 30 && !PAPER_LOOKUP_URL)) fail('CASBS_AGENTS_BROWSER_GAP_S must be at least 30')

// The most one upload may hold, in MB (files sent in parts by the page's script, put together on the server)
export const UPLOAD_MB = Number(process.env.CASBS_AGENTS_UPLOAD_MB || 200)
if (!(UPLOAD_MB > 0)) fail('CASBS_AGENTS_UPLOAD_MB must be a positive number')
// The most the plain upload form (a browser without JavaScript) may send in one request, in KB. The tunnel in front
// of the server refuses bodies over about 1 MB, so this stays under it.
export const FORM_UPLOAD_KB = Number(process.env.CASBS_AGENTS_FORM_UPLOAD_KB || 900)
if (!(FORM_UPLOAD_KB > 0)) fail('CASBS_AGENTS_FORM_UPLOAD_KB must be a positive number')

// how much of a conversation is sent to Claude, in characters (makeRoom in lib/research/store.mjs; checks set it lower).
// The models take 1 million tokens, a token is 2.1 to 2.8 characters of what is sent here (the live conversations, Dec
// 23), and an answer needs room for what it reads and writes itself.
export const ROOM_CHARS = Number(process.env.CASBS_AGENTS_ROOM_CHARS || 1_500_000)
if (!(ROOM_CHARS >= 1000)) fail('CASBS_AGENTS_ROOM_CHARS must be a number, 1000 or more')
export const DEFAULT_CLAUDE_LIMIT = 100_000_000      // tokens per user per month
export const APPROVAL_TOKENS = Number(process.env.CASBS_AGENTS_APPROVAL_TOKENS || 50_000_000)   // a job estimated above this waits for an owner

export const SESSION_DAYS = 30
export const INVITE_DAYS = 14
export const RESET_HOURS = 1
export const LOCK_TRIES = 10
export const LOCK_MINUTES = 10
export const MIN_PASSWORD = 10

// ---- Builder's sealed computers (lib/builder/box.mjs, docs/BUILDER.md component 1). BOX is how a Builder project's
// commands run: 'container' (Apple's container: a Linux computer per project with no network; the default) or
// 'stand-in' (checks only: nothing is run, files are kept in memory). CONTAINER_BIN is the container command.
export const BOX = String(process.env.CASBS_AGENTS_BOX || 'container')
if (!['container', 'stand-in'].includes(BOX)) fail('CASBS_AGENTS_BOX must be container or stand-in')
export const CONTAINER_BIN = String(process.env.CASBS_AGENTS_CONTAINER_BIN || '/usr/local/bin/container')
// The first word of every computer and disk name this server makes (workshop-<16 hex>). Only names with it are this
// server's: it counts, sleeps and removes only those. A second server on the same machine (a check, a trial) sets its
// own, so its computers are never taken for the live site's.
export const BOX_PREFIX = String(process.env.CASBS_AGENTS_BOX_PREFIX || 'workshop-')
if (!/^[a-z][a-z0-9]{1,15}-$/.test(BOX_PREFIX) || BOX_PREFIX === 'ola-') fail('CASBS_AGENTS_BOX_PREFIX must be a short lower-case word and a dash, not ola-')
// A Builder project with the network on (lib/builder/network.mjs): its sockets live in BOXES_DIR/<public id>/ (mode
// 700). NETWORK_TICK_MS is how often the server looks that every such project's computer and server are running.
// (a check whose data folder has a long path sets its own: a socket's path must stay under about 100 characters)
export const BOXES_DIR = path.resolve(process.env.CASBS_AGENTS_BOXES_DIR || path.join(DATA, 'boxes'))
// where the apps an owner may install into a project live (lib/builder/network.mjs): apps/ in this repo; a check adds
// its own test app with a folder of its own
export const APPS_DIR = path.resolve(process.env.CASBS_AGENTS_APPS_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'apps'))
export const NETWORK_TICK_MS = Number(process.env.CASBS_AGENTS_NETWORK_TICK_MS || 30_000)
if (!(NETWORK_TICK_MS >= 100)) fail('CASBS_AGENTS_NETWORK_TICK_MS must be a number of milliseconds, 100 or more')

// ---- a Builder project's page on the public web (lib/builder/publish.mjs): the host Ola publishes to. SITES_FILE is Ola's own
// settings file for it (OLA_SITES_GIT_REMOTE and the rest), read when a page is published, never changed or logged; unset,
// the assistant says publishing is not set up. SITES_ORIGIN is the host's address (checks use a stand-in for both).
export const SITES_FILE = process.env.CASBS_AGENTS_SITES_FILE || ''
export const SITES_ORIGIN = String(process.env.CASBS_AGENTS_SITES_ORIGIN || 'https://sites.ola.cx').replace(/\/+$/, '')
try { new URL(SITES_ORIGIN) } catch { fail(`CASBS_AGENTS_SITES_ORIGIN "${SITES_ORIGIN}" is not a URL`) }
// how often the server looks for a page that is to go off the web (checks set it shorter)
export const SITES_TICK_MS = Number(process.env.CASBS_AGENTS_SITES_TICK_MS || 60_000)
if (!(SITES_TICK_MS >= 100)) fail('CASBS_AGENTS_SITES_TICK_MS must be at least 100')

// ---- email (Reporter's "Email it to me", lib/mail.mjs). The SendGrid key is read from its file at send time, never
// logged or shown; without the file the button says email is not set up here, and the rest of Reporter works.
// MAIL_URL points the app at a stand-in for checks (check/flow.mjs), the way CLAUDE_URL does.
export const SENDGRID_KEY_FILE = process.env.CASBS_AGENTS_SENDGRID_KEY_FILE || ''
// reporter@ola.cx: the mail service refuses reporter@casbs.ola.cx, because only ola.cx is verified with it
export const MAIL_FROM = String(process.env.CASBS_AGENTS_MAIL_FROM || 'reporter@ola.cx').trim()
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(MAIL_FROM)) fail(`CASBS_AGENTS_MAIL_FROM "${MAIL_FROM}" is not an email address`)
export const MAIL_URL = process.env.CASBS_AGENTS_MAIL_URL || 'https://api.sendgrid.com/v3/mail/send'
try { new URL(MAIL_URL) } catch { fail(`CASBS_AGENTS_MAIL_URL "${MAIL_URL}" is not a URL`) }
export const MAIL_PER_HOUR = 20               // emails one person may send themselves in an hour
export const INVITES_PER_DAY = 10             // people one person may invite to their projects by email in a day

// ---- Reporter's schedule (lib/reporter/schedule.mjs). Each scheduled edition is paid model work: at most one per
// project per day (the database refuses a second), counted against the allowance of the person it goes to. No number for
// the whole server: it would leave somebody's newsletter out for what other people's cost.
// how often the server looks for an edition that is due (checks set it shorter)
export const SCHEDULE_TICK_MS = Number(process.env.CASBS_AGENTS_SCHEDULE_TICK_MS || 60_000)
if (!(SCHEDULE_TICK_MS >= 100)) fail('CASBS_AGENTS_SCHEDULE_TICK_MS must be at least 100')
// a file holding the time the schedule takes as now (an ISO time), for checks only (lib/clock.mjs); never set it on a
// server people use
export const CLOCK_FILE = process.env.CASBS_AGENTS_CLOCK_FILE || ''
// where macOS shows the disks that are plugged in, for the backup drives on Site admin (lib/backups.mjs; checks use a folder)
export const VOLUMES = process.env.CASBS_AGENTS_VOLUMES || '/Volumes'
