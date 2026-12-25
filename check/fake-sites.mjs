// A stand-in for the host a Builder project's page is published to (lib/builder/publish.mjs): the git repository the
// Workshop pushes to, on this disk, and a web server that shows what is in it, as sites.ola.cx does. It starts with a page
// of somebody else's in it (ola-page). move(): somebody else publishes; meanwhile(): somebody
// else publishes in the middle of the next push.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'

export async function startFakeSites(dir) {
  fs.mkdirSync(dir, { recursive: true })
  const repo = path.join(dir, 'sites.git'), work = path.join(dir, 'other'), file = path.join(dir, 'sites.env')
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
  const git = (...a) => execFileSync('git', a, { env, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 ** 2 })
  git('init', '-q', '--bare', '-b', 'main', repo)
  const as = ['-C', work, '-c', 'user.name=Another machine', '-c', 'user.email=other@example.org']
  // somebody else publishing: the whole site as it is, with one folder of theirs
  const move = (name, text, to = 'main') => {
    fs.rmSync(work, { recursive: true, force: true })
    git('clone', '-q', repo, work)
    fs.mkdirSync(path.join(work, name), { recursive: true })
    fs.writeFileSync(path.join(work, name, 'index.html'), text)
    if (!fs.existsSync(path.join(work, 'vercel.json'))) fs.writeFileSync(path.join(work, 'vercel.json'), '{}')
    git('-C', work, 'add', '-A'); git(...as, 'commit', '-q', '-m', name); git('-C', work, 'push', '-q', '-f', 'origin', `HEAD:${to}`)
  }
  // the push finds the site changed under it, once: a hook puts the other machine's commit there first
  const meanwhile = (name, text) => {
    move(name, text, 'meanwhile')
    fs.writeFileSync(path.join(repo, 'hooks', 'pre-receive'), '#!/bin/sh\nrm "$0"\nunset GIT_QUARANTINE_PATH GIT_OBJECT_DIRECTORY GIT_ALTERNATE_OBJECT_DIRECTORIES\ngit update-ref refs/heads/main refs/heads/meanwhile\n', { mode: 0o755 })
  }
  move('ola-page', '<title>A page of Ola\'s</title>')
  const show = p => { try { return git('--git-dir', repo, 'show', `main:${p}`) } catch { return null } }
  const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' }
  const server = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.slice(1).replace(/\?.*/, '')).replace(/\/$/, '/index.html'), data = p && show(p)
    r.writeHead(data ? 200 : 404, { 'content-type': TYPES[p.split('.').pop()] || 'text/plain' }); r.end(data || 'nothing here')
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const host = `127.0.0.1:${server.address().port}`
  fs.writeFileSync(file, `OLA_SITES_GIT_REMOTE=${repo}\nOLA_SITES_GIT_BRANCH=main\nOLA_SITES_GIT_AUTHOR=The owner\nOLA_SITES_GIT_EMAIL=owner@example.org\n`, { mode: 0o600 })
  return { host, origin: `http://${host}`, file, repo, move, meanwhile, show: p => show(p)?.toString('utf8') ?? null,
    names: () => git('--git-dir', repo, 'ls-tree', '--name-only', 'main').toString().trim().split('\n'),
    commit: () => git('--git-dir', repo, 'log', '-1', '--format=%P|%ae|%s', 'main').toString().trim(),
    close: () => server.close() }
}
