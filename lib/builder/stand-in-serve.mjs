// With CASBS_AGENTS_BOX=stand-in (checks only): runs a project's app as a process of this machine and ends it when the
// Workshop that started it ends, however it ended (its standard input closes). box.mjs starts it.
import { pathToFileURL } from 'node:url'
process.stdin.on('end', () => process.exit(0))
process.stdin.on('error', () => process.exit(0))
process.stdin.resume()
await import(pathToFileURL(process.argv[2]).href)
