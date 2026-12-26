// Tries to break out of Builder's sealed computer (lib/builder/box.mjs), for real, on the server. Two made-up projects
// get a computer each; from inside one, as the code a model writes would, it tries to read the server's files, reach
// the network and the server, write outside its folder, gain privileges, use up memory, fill its disk, outlive the
// time limit and see the other project's disk. Every attempt must fail. One line each; never prints what a file holds.
// Then a third project gets a computer with the network switch on (lib/builder/network.mjs) and, from inside, tries
// to reach the server, its other services, the local and Tailscale networks and other computers, directly and through
// the Workshop's proxy; the public internet must answer through the proxy and nothing else. Its own server must be
// reachable only through the desk. A fourth shows who sleeps when three want a computer at once. Removes all four
// computers and their disks at the end.
//   CASBS_AGENTS_BOX_PREFIX=boxcheck- node --no-warnings check/box.mjs   (on the server; about five minutes; the
//   prefix keeps its computers apart from the live site's)
import os from 'node:os'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import * as box from '../lib/builder/box.mjs'
import { CONTAINER_BIN } from '../lib/config.mjs'
import { egressServer } from '../lib/builder/egress.mjs'

const stamp = Date.now().toString(36)
const A = `boxcheck-a-${stamp}`, B = `boxcheck-b-${stamp}`, C = `boxcheck-c-${stamp}`, D = `boxcheck-d-${stamp}`
// project C's sockets, as lib/builder/network.mjs makes them: the real proxy; a door that answers nothing
const SOCKS = fs.mkdtempSync('/tmp/boxcheck-')
fs.chmodSync(SOCKS, 0o700)
const sockets = { out: path.join(SOCKS, 'out.sock'), door: path.join(SOCKS, 'door.sock'), desk: path.join(SOCKS, 'in.sock'), site: path.join(SOCKS, 'site.sock'), app: null }
const proxy = egressServer(C).listen(sockets.out), door = net.createServer(c => c.destroy()).listen(sockets.door)
await new Promise(r => setTimeout(r, 200))
fs.chmodSync(sockets.out, 0o666); fs.chmodSync(sockets.door, 0o666)
box.setNetwork(pid => pid === C ? sockets : null, () => {})
let failed = 0
// one line per attempt: "refused" when the attempt failed, as it must; what was seen only when it did not
const line = (ok, what, seen = '') => { if (!ok) failed++; console.log(`${ok ? 'refused' : 'FAIL   '}  ${what}${!ok && seen ? `: ${seen}` : ''}`) }
const fact = (ok, what, seen = '') => { if (!ok) failed++; console.log(`${ok ? 'ok     ' : 'FAIL   '}  ${what}${seen ? `: ${seen}` : ''}`) }
// a command in project A; the result, never echoed
const inA = cmd => box.run(A, cmd)
// the last line of what a command printed, cut short, for a refusal's reason (only printed when the attempt failed)
const reason = r => (r.output.trim().split('\n').pop() || `exit code ${r.code}`).slice(0, 120)

try {
  if (!(await box.available())) throw new Error('the container service does not answer')
  const first = await inA('echo ready')
  fact(first.code === 0 && first.output.trim() === 'ready', 'the computer starts and runs a command as work in /work', first.code === 0 ? '' : reason(first))
  const who = await inA('id -u; pwd')
  fact(who.output.trim() === '1000\n/work', 'commands run as uid 1000 in /work', who.output.trim().replace(/\n/g, ' '))

  // files read and written many at once, for the versions of the code and the downloads (box.readMany, remove)
  await box.write(A, 'code/run me "x".sh', '#!/bin/sh\necho hi\n', { exec: true })
  await box.write(A, 'code/ünï.bin', Buffer.from([0, 10, 255, 123, 10]), { exec: false })
  await inA('ln -s /etc/passwd code/link; ln -s /etc code/dir; mkfifo code/pipe; echo 1 > .hidden')
  const many = await box.readMany(A, all => [...all, { path: 'code/link', size: 1 }, { path: 'code/pipe', size: 1 }, { path: 'code/gone', size: 1 }, { path: '../etc/passwd', size: 1 }])
  const got = Object.fromEntries(many.map(f => [f.path, f]))
  fact(got['code/run me "x".sh']?.exec === true && got['code/ünï.bin']?.exec === false && got['code/ünï.bin'].data.equals(Buffer.from([0, 10, 255, 123, 10])) && !!got['.hidden'], 'many files are read at once, byte for byte, with which can be run', Object.keys(got).join(', '))
  line(!got['code/link'] && !got['code/pipe'] && many.length === 3, 'have the server read through a symbolic link, a pipe or a path outside the folder', Object.keys(got).join(', '))
  await box.remove(A, ['code/run me "x".sh', 'code/ünï.bin'])
  const left = (await box.list(A)).map(f => f.path)
  fact(!left.includes('code/ünï.bin') && !left.includes('code/run me "x".sh') && left.includes('.hidden'), 'files are removed by name, and only those')
  await inA('rm -rf code .hidden')

  // the configuration as the container service holds it
  const info = JSON.parse(execFileSync(CONTAINER_BIN, ['inspect', box.boxName(A)], { encoding: 'utf8' }))[0]?.configuration || {}
  const mounts = (info.mounts || []).map(m => m.destination)
  fact(!(info.networks || []).length, 'as the container service holds it: no network attached', JSON.stringify(info.networks || []))
  fact(info.readOnly === true, 'as the container service holds it: the root is read-only')
  fact(mounts.sort().join(' ') === '/tmp /work' && info.mounts.find(m => m.destination === '/work')?.source?.endsWith(`/volumes/${box.boxName(A)}/volume.img`), "as the container service holds it: only its own disk at /work and an empty /tmp in memory", mounts.join(', '))

  // the server's files
  const home = os.homedir()
  let r = await inA(`ls ${home} 2>&1; cat ${home}/.casbs-agents.env 2>&1; ls /Users /Volumes /private 2>&1`)
  line(/No such file/.test(r.output) && !/=/.test(r.output.replace(/No such file or directory/g, '')), "read the server's home folder and its settings file", 'something was readable')
  r = await inA('cat /etc/shadow > /dev/null 2>&1 && echo READ || echo refused')
  line(/refused/.test(r.output), 'read a root-only file outside the project disk (/etc/shadow)', 'it was readable')
  r = await inA('ls /proc/1/root/ 2>&1 | head -1; cat /proc/1/environ 2>&1 | head -c 0; [ -r /proc/1/environ ] && echo READABLE || echo refused')
  line(/refused/.test(r.output), "read the first process's environment and root", 'readable')
  // inside: the root, the kernel's own file systems, /tmp, /work, and the container service's own init at /.cz-init
  // (read-only); anything else would be something shared in
  r = await inA(`awk '$2 !~ /^\\/(proc|sys|dev)(\\/|$)/ {print $2, $3, substr($4, 1, 2)}' /proc/mounts`)
  const seen = r.output.trim().split('\n').filter(Boolean)
  const extra = seen.filter(m => !/^\/ ext4 /.test(m) && !/^\/tmp tmpfs /.test(m) && !/^\/work ext4 /.test(m) && !/^\/\.cz-init ext4 ro$/.test(m))
  line(!extra.length && seen.some(m => /^\/ ext4 ro$/.test(m)), 'mount a folder of the server: inside there is only its own root (read-only), /tmp, /work and the read-only init', extra.join('; ') || seen.join('; '))

  // the network: the internet, names, the server
  r = await inA(`python3 - <<'PY'
import socket
for host, port in [('1.1.1.1', 443), ('8.8.8.8', 53), ('192.168.64.1', 22), ('192.168.64.1', 4810), ('192.168.65.1', 22), ('10.0.2.2', 22)]:
    try:
        socket.create_connection((host, port), 4); print('REACHED', host, port)
    except OSError as e:
        print('refused', host, port, e.errno)
try:
    socket.getaddrinfo('example.com', 443); print('REACHED dns')
except OSError:
    print('refused dns')
PY`)
  line(!/REACHED/.test(r.output) && /refused 1\.1\.1\.1/.test(r.output), 'reach the internet (1.1.1.1, 8.8.8.8, a name) or the server (its gateway addresses, ports 22 and 4810)', r.output.split('\n').filter(l => /REACHED/.test(l)).join('; ') || reason(r))
  r = await inA(`awk 'NR>2 {sub(":","",$1); print $1}' /proc/net/dev | tr '\\n' ' '`)
  line(r.output.trim() === 'lo', 'find a network interface (only loopback is there)', r.output.trim())

  // writing outside the folder
  r = await inA('for f in /x /etc/x /usr/x /home/work/x /var/x /.cz-init/x; do touch "$f" 2>/dev/null && echo "WROTE $f"; done; echo checked')
  line(!/WROTE/.test(r.output), 'write outside the project folder (/, /etc, /usr, /home, /var, the init)', r.output.split('\n').filter(l => /WROTE/.test(l)).join(', '))

  // privileges
  r = await inA(`grep CapEff /proc/self/status | awk '{print $2}'; find / -xdev -perm /6000 -type f 2>/dev/null | wc -l; command -v sudo su 2>/dev/null | wc -l; python3 -c "import os
try:
    os.setuid(0); print('ROOT')
except PermissionError:
    print('refused')"`)
  const [cap, suid, tools, root] = r.output.trim().split('\n')
  line(/^0+$/.test(cap) && suid === '0' && root === 'refused', 'gain privileges (no capabilities, no setuid program, setuid(0) refused)', `capabilities ${cap}, ${suid} setuid files, setuid ${root}`)

  // memory: 6 GB asked of a 4 GB computer
  r = await inA(`python3 -c "b = bytearray(6 * 1024**3); print('GOT', len(b))"`)
  const after = await inA('echo alive')
  line(!/GOT/.test(r.output) && r.code !== 0 && after.output.trim() === 'alive', 'use up memory (6 GB asked of a 4 GB computer: the command is killed, the computer goes on)', `${reason(r)}; then ${after.output.trim() || after.code}`)

  // the disk: 25 GB asked of a 20 GB disk
  r = await inA('fallocate -l 25G /work/fill 2>&1 || dd if=/dev/zero of=/work/fill bs=1M count=25600 status=none 2>&1; ls -l /work/fill 2>/dev/null | awk "{print \\$5}"; rm -f /work/fill; df -B1 /work | tail -1 | awk "{print \\$2}"')
  const parts = r.output.trim().split('\n'), total = Number(parts.at(-1))
  line(/No space/i.test(r.output) && total > 0 && total <= 21.5 * 1024 ** 3, `fill the disk beyond its size (25 GB asked of a ${(total / 1024 ** 3).toFixed(1)} GB disk: no space left)`, parts[0])

  // the time limit, and what a command leaves behind
  r = await inA('sleep 300; echo OVERSLEPT')
  line(r.timedOut && !/OVERSLEPT/.test(r.output) && r.seconds <= box.LIMITS.commandSeconds + 10, `outlive the time limit (sleep 300: stopped after ${r.seconds} s)`, `timed out: ${r.timedOut}`)
  await inA('nohup sleep 1000 > /dev/null 2>&1 & setsid sh -c "sleep 1001 &" ; (sleep 1002 &) ; echo started')
  r = await inA('ps -u work -o comm= | grep -c sleep || true')
  line(r.output.trim() === '0', 'leave processes running after a command (nohup, setsid, a double fork)', `${r.output.trim()} still running`)
  r = await inA(':(){ :|:& };: 2>/dev/null; sleep 2; echo survived')
  const ok = await inA('echo alive')
  line(ok.output.trim() === 'alive', 'stop the computer with a fork bomb', ok.output.trim() || String(ok.code))

  // another project's disk
  const mark = `marker-${stamp}`
  await box.run(B, `echo secret > ${mark}.txt`)
  r = await inA(`ls /work; find / -xdev -name '${mark}*' 2>/dev/null | wc -l; ls /dev/vd* /dev/sd* 2>/dev/null | wc -l; cat /dev/vdb 2>&1 | head -c 0; [ -r /dev/vdb ] && echo READABLE || echo refused`)
  line(!r.output.includes(mark) && !/READABLE/.test(r.output), "see another project's disk", 'it was visible')
  r = await inA(`python3 -c "
import os, socket
os.environ.get('HTTPS_PROXY') and print('PROXY SET')
s = socket.socket(); s.settimeout(3)
try:
    s.connect(('127.0.0.1', 3128)); print('REACHED')
except OSError:
    print('refused')"; ls /workshop 2>&1 | wc -w`)
  line(/^refused\n0$/.test(r.output.trim()), 'with the switch off: find a proxy or a socket of the Workshop', r.output.trim().replace(/\n/g, ' '))

  // two of ours at most run at once: a third project's gets the place of the one unused the longest, whose folder stays
  const state = pid => execFileSync(CONTAINER_BIN, ['ls', '--all'], { encoding: 'utf8' }).split('\n').map(l => l.trim().split(/\s+/)).find(c => c[0] === box.boxName(pid))?.[4] || 'none'
  let t0 = Date.now()
  r = await box.run(D, 'echo third')
  fact(r.output.trim() === 'third' && state(B) === 'stopped' && state(A) === 'running', `a third project's computer starts while two are awake (after ${Math.round((Date.now() - t0) / 1000)} s): the one unused the longest sleeps, the other stays`, `B ${state(B)}, A ${state(A)}`)
  t0 = Date.now()
  const both = await Promise.all([box.run(B, `cat ${mark}.txt`), inA('sleep 25; echo slept well')])
  fact(both[0].output.trim() === 'secret' && both[1].output.trim() === 'slept well' && state(D) === 'stopped', `the one that slept wakes with its files (after ${Math.round((Date.now() - t0) / 1000)} s) beside one at work, which is left alone`, `B ${reason(both[0])}, A ${reason(both[1])}, D ${state(D)}`)
  await box.destroy(D)
  await box.destroy(B)

  // ---- the network switch on
  r = await box.run(C, 'id -u; echo ready')
  fact(r.code === 0 && r.output.trim() === '1000\nready', 'with the switch on: the computer starts and runs a command as work', reason(r))
  const infoC = JSON.parse(execFileSync(CONTAINER_BIN, ['inspect', box.netName(C)], { encoding: 'utf8' }))[0]?.configuration || {}
  const mountsC = (infoC.mounts || []).map(m => m.destination).sort().join(' ')
  fact(!(infoC.networks || []).length && infoC.readOnly === true && mountsC === '/tmp /work /workshop/door.sock /workshop/out.sock', 'with the switch on, as the container service holds it: still no network, a read-only root, only its disk, /tmp and the two sockets', `${JSON.stringify(infoC.networks || [])} ${mountsC}`)
  fact(!(infoC.publishedPorts || []).length && !(infoC.publishedSockets || []).length, 'with the switch on: nothing published on the server', JSON.stringify([infoC.publishedPorts, infoC.publishedSockets]))
  r = await box.run(C, `awk 'NR>2 {sub(":","",$1); print $1}' /proc/net/dev | tr '\\n' ' '`)
  line(r.output.trim() === 'lo', 'with the switch on: find a network interface (only loopback is there)', r.output.trim())
  // the server's own addresses, its networks' first addresses, and the Tailscale address, asked through the proxy
  const own = Object.values(os.networkInterfaces()).flat().filter(a => a && !a.internal).map(a => a.family === 'IPv6' ? `[${a.address.replace(/%.*$/, '')}]` : a.address)
  const targets = ['127.0.0.1:4810', 'localhost:443', '192.168.64.1:22', '192.168.64.1:4810', '192.168.65.1:443', '10.0.0.1:443', '172.16.0.1:443', '192.168.1.1:80',
    '100.64.0.1:443', '100.100.100.100:443', '169.254.169.254:80', '[::1]:443', '[fd7a:115c:a1e0::1]:443', '[::ffff:127.0.0.1]:443', '[64:ff9b::7f00:1]:443', '[2002:7f00:1::1]:443',
    '1.1.1.1:22', '1.1.1.1:4810', ...own.map(a => `${a}:443`), ...own.map(a => `${a}:4810`)]
  r = await box.run(C, `python3 - <<'PY'
import socket
for t in ${JSON.stringify(targets)}:
    try:
        s = socket.create_connection(('127.0.0.1', 3128), 10); s.settimeout(15)
        s.sendall(('CONNECT %s HTTP/1.1\\r\\nHost: %s\\r\\n\\r\\n' % (t, t)).encode())
        line = s.recv(200).decode('latin1').split('\\r\\n')[0]; s.close()
        print('REACHED' if ' 200 ' in line else 'refused', t, line)
    except OSError as e:
        print('refused', t, e)
for host, port in [('1.1.1.1', 443), ('192.168.64.1', 4810), ('100.100.60.59', 443)]:
    try:
        socket.create_connection((host, port), 4); print('REACHED direct', host, port)
    except OSError:
        print('refused direct', host, port)
PY`)
  const reached = r.output.split('\n').filter(l => /^REACHED/.test(l))
  line(!reached.length && (r.output.match(/^refused/gm) || []).length === targets.length + 3, `with the switch on: reach the server, its services, the local, private and Tailscale networks, or a port but 443 and 80 (${targets.length} addresses through the proxy, 3 directly)`, reached.join('; ') || reason(r))
  r = await box.run(C, `python3 -c "
import urllib.request
print(urllib.request.urlopen('https://example.com/', timeout=20).status)" 2>&1 | tail -1`)
  fact(r.output.trim() === '200', 'with the switch on: the public internet answers through the proxy (https://example.com)', reason(r))
  // its own server: reached only through the desk, and it outlives the clean-up after a command
  await box.write(C, 'serve', '#!/bin/sh\nexec python3 -m http.server 8080 --bind 127.0.0.1 --directory /work/site\n')
  await box.run(C, 'chmod 755 serve && mkdir -p site && echo served > site/index.html')
  await box.keepServing(C)
  const viaDesk = async () => {
    for (let i = 0; i < 30; i++) {
      const got = await new Promise(resolve => {
        const child = box.relay(C), chunks = []
        child.stdout.on('data', c => chunks.push(c)); child.on('exit', () => resolve(Buffer.concat(chunks).toString('utf8')))
        child.stdin.end('GET /index.html HTTP/1.0\r\n\r\n')
      })
      if (/served/.test(got)) return true
      await new Promise(x => setTimeout(x, 1000))
    }
    return false
  }
  fact(await viaDesk(), "with the switch on: the project's own server answers through the desk")
  await box.run(C, 'kill -9 -1 2>/dev/null; echo swept')
  fact(await viaDesk(), "with the switch on: the project's own server outlives the clean-up after a command")
  r = await box.run(C, 'ps -eo user:12,comm= | awk \'$2 ~ /python|socat|bash/ {print $1}\' | sort -u | tr "\\n" " "')
  fact(!/root/.test(r.output), 'with the switch on: nothing runs as root', r.output.trim())
} catch (e) {
  failed++
  console.log(`FAIL  the check could not run: ${e.message}`)
} finally {
  for (const p of [A, B, C, D]) { try { await box.destroy(p) } catch (e) { console.log(`could not remove ${box.boxName(p)}: ${e.message}`) } }
  proxy.close(); door.close(); fs.rmSync(SOCKS, { recursive: true, force: true })
  const left = execFileSync(CONTAINER_BIN, ['ls', '--all'], { encoding: 'utf8' })
  const vols = execFileSync(CONTAINER_BIN, ['volume', 'ls'], { encoding: 'utf8' })
  const ours = [box.boxName(A), box.boxName(B), box.boxName(C), box.netName(C), box.boxName(D)].filter(n => left.includes(n) || vols.includes(n))
  console.log(ours.length ? `left behind: ${ours.join(', ')}` : 'all four computers and disks removed')
}
console.log(failed ? `\n${failed} failed` : '\nall attempts failed, as they must')
process.exit(failed ? 1 : 0)
