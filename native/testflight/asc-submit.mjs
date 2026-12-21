// After an upload: wait until App Store Connect has processed the build, add it to "Public beta" and submit it for
// Apple's beta review ("Internal" gets every build by itself).   node asc-submit.mjs <build> IOS|MAC_OS
// Apple's API is called by the helper Ola's apps use, in the hilma checkout beside this one (HILMA to point elsewhere)
import { fileURLToPath, pathToFileURL } from 'node:url'
const { api, sleep } = await import(new URL('apps/activist-ai/apple/testflight/asc.mjs', pathToFileURL((process.env.HILMA || fileURLToPath(new URL('../../../hilma', import.meta.url))) + '/')))
const [, , VER, PLAT = 'IOS'] = process.argv
const app = (await api('GET', '/v1/apps?filter[bundleId]=cx.ola.workshop')).data.find(a => a.attributes.bundleId === 'cx.ola.workshop')
let build
for (let i = 0; i < 90; i++) {
  build = (await api('GET', `/v1/builds?filter[app]=${app.id}&filter[version]=${VER}&filter[preReleaseVersion.platform]=${PLAT}`)).data[0]
  const st = build?.attributes.processingState
  if (st === 'VALID') break
  if (st === 'FAILED' || st === 'INVALID') { console.error('Apple refused the build:', st); process.exit(1) }
  await sleep(30000)
}
if (build?.attributes.processingState !== 'VALID') { console.error('not processed after 45 minutes; run this again'); process.exit(1) }
const pub = (await api('GET', `/v1/apps/${app.id}/betaGroups`)).data.find(g => g.attributes.name === 'Public beta')
// a build reads VALID up to half an hour before TestFlight knows it: until then this answers 404
for (let i = 0; ; i++) {
  try { await api('POST', `/v1/betaGroups/${pub.id}/relationships/builds`, { data: [{ type: 'builds', id: build.id }] }); break }
  catch (e) { if (e.status !== 404 || i >= 120) throw e; await sleep(30000) }
}
try {
  await api('POST', '/v1/betaAppReviewSubmissions', { data: { type: 'betaAppReviewSubmissions', relationships: { build: { data: { type: 'builds', id: build.id } } } } })
  console.log(`${PLAT} ${VER}: in Public beta, submitted for beta review`)
} catch (e) { console.error(`${PLAT} ${VER}: in Public beta; review: ${e.message}`); process.exitCode = 1 }
