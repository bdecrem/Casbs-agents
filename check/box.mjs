// Tries to break out of Builder's sealed computer (lib/builder/box.mjs), for real, on the server. Two made-up projects
// get a computer each; from inside one, as the code a model writes would, it tries to read the server's files, reach
// the network and the server, write outside its folder, gain privileges, use up memory, fill its disk, outlive the
// time limit and see the other project's disk. Every attempt must fail. One line each; never prints what a file holds.
// Removes both computers and their disks at the end.
//   node --no-warnings check/box.mjs         (on the server, with the Workshop's settings; about four minutes)
import os from 'node:os'
import { execFileSync } from 'node:child_process'
import * as box from '../lib/builder/box.mjs'
import { CONTAINER_BIN } from '../lib/config.mjs'

const stamp = Date.now().toString(36)
const A = `boxcheck-a-${stamp}`, B = `boxcheck-b-${stamp}`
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
} catch (e) {
  failed++
  console.log(`FAIL  the check could not run: ${e.message}`)
} finally {
  for (const p of [A, B]) { try { await box.destroy(p) } catch (e) { console.log(`could not remove ${box.boxName(p)}: ${e.message}`) } }
  const left = execFileSync(CONTAINER_BIN, ['list', '--all', '--format', 'json'], { encoding: 'utf8' })
  const vols = execFileSync(CONTAINER_BIN, ['volume', 'ls', '--format', 'json'], { encoding: 'utf8' })
  const ours = [box.boxName(A), box.boxName(B)].filter(n => left.includes(n) || vols.includes(n))
  console.log(ours.length ? `left behind: ${ours.join(', ')}` : 'both computers and disks removed')
}
console.log(failed ? `\n${failed} failed` : '\nall attempts failed, as they must')
process.exit(failed ? 1 : 0)
