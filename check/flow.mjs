// Walks through the app with plain HTTP against a fresh server on a temporary data folder and a free port.
//   node check/flow.mjs          one line per step; exit code 0 only when every step passed
// The steps are in check/flow/, one file per part of the site. They run in this order, on one server, and build on each
// other: a later part uses the people and projects an earlier one made (it imports them from that part's file). A new
// step goes in the file of its part; a new part goes in the list where the things it needs exist. The server, its settings
// and the helpers (step, has, expect, browser) are in check/flow/world.mjs, the made-up web sites in check/flow/web.mjs.
import fs from 'node:fs'
import { DATA, fake, inkling, BOXES, mailbox, sites, server, serverLog, failed } from './flow/world.mjs'
import { site, guard } from './flow/web.mjs'

const PARTS = [
  'accounts', 'researcher', 'collecting', 'outputs', 'notebook', 'pages', 'notes',
  'papers', 'keys', 'reviewer', 'reporter', 'reporter-design', 'reporter-steps',
  'reporter-schedule', 'apps', 'coding', 'builder', 'parts', 'fda-import',
  'network', 'spreadsheets', 'fda-refresh',
]
for (const part of PARTS) await import(`./flow/${part}.mjs`)

server.kill()
fake.close()
site.close()
guard.close()
inkling.close()
mailbox.close()
sites.close()
fs.rmSync(DATA, { recursive: true, force: true })
fs.rmSync(BOXES, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} failed. Server log:\n${serverLog}`); process.exit(1) }
console.log('\nall steps passed')
