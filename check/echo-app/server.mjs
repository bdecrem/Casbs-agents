// A project's own server for check/flow.mjs (installed as the app "echo" from a folder of the check's own): it says
// what reached it, so the check sees what the Workshop's forward lets through. /js answers as JavaScript and sets a
// cookie; /away sends the browser elsewhere; /big is 9 MB; anything else is the request as it came.
import http from 'node:http'
import fs from 'node:fs'
const server = http.createServer((req, res) => {
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', () => {
    if (req.url === '/js') { res.writeHead(200, { 'Content-Type': 'text/javascript', 'Set-Cookie': 'box=1; Path=/', 'X-Secret': 'from-the-box' }); return res.end('alert(1)') }
    if (req.url === '/away') { res.writeHead(303, { Location: 'https://elsewhere.example/' }); return res.end() }
    if (req.url === '/home') { res.writeHead(303, { Location: `${req.headers['x-workshop-base']}/there` }); return res.end() }
    if (req.url === '/big') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(Buffer.alloc(9 * 1024 ** 2, 97)) }
    const body = Buffer.from(JSON.stringify({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') }))
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(body)
  })
})
const where = process.env.WORKSHOP_LISTEN
try { fs.unlinkSync(where) } catch {}
server.listen(/^\d+$/.test(where) ? Number(where) : where)
