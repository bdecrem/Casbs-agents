// Runs backup.sh. The nightly job starts Node, not bash, because on the Studio it is Node that macOS
// has allowed to write to the removable backup drive; a job started as bash is refused there.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const r = spawnSync('/bin/bash', [fileURLToPath(new URL('./backup.sh', import.meta.url))], { stdio: 'inherit' })
process.exit(r.status ?? 1)
