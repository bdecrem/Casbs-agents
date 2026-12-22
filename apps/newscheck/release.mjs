// Puts a new download of the Chrome extension on the website: { version, file, zip } (the zip in base64) on its input.
// Runs in the project's computer; hilma's scripts/calm-filter/release.mjs builds the zip and sends it here.
import * as F from './store.mjs'

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const r = JSON.parse(Buffer.concat(chunks).toString('utf8'))
if (!/^[\d.]{1,20}$/.test(r.version) || !/^[\w.-]{1,80}\.zip$/.test(r.file) || !r.zip) throw new Error('send { version, file, zip }')
await F.setUp()
await F.setRelease(r)
console.log(`the download is version ${(await F.release()).version}`)
