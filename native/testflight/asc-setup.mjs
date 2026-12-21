// The Workshop on App Store Connect, over the API; safe to run again (each step checks first). One app record,
// "CASBS Workshop" (made by hand, 2026-12-17), for the iPhone and the Mac app, both cx.ola.workshop:
//   1. profiles for this Mac's Apple Distribution certificate: "workshop ios <PROFILE_TAG>", "workshop mac <PROFILE_TAG>"
//   2. the internal group "Internal" (every build) with the Account Holder in it
//   3. the external group "Public beta" with its public link
//   4. what testers and Apple's beta review read; the review contact is copied from Takt's record and never printed.
//      WORKSHOP_REVIEW_EMAIL / WORKSHOP_REVIEW_PASSWORD, when set, are stored as the reviewer's sign-in.
//   node native/testflight/asc-setup.mjs
import { execSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'
// Apple's API is called by the helper Ola's apps use, in the hilma checkout beside this one (HILMA to point elsewhere)
import { fileURLToPath, pathToFileURL } from 'node:url'
const { api, TEAM } = await import(new URL('apps/activist-ai/apple/testflight/asc.mjs', pathToFileURL((process.env.HILMA || fileURLToPath(new URL('../../../hilma', import.meta.url))) + '/')))
const BUNDLE = 'cx.ola.workshop', TAG = process.env.PROFILE_TAG ?? 'm4'
const DESCRIPTION = 'The Workshop gives CASBS fellows assistants for scholarly work. The Researcher collects and reads sources, and answers with quotes and page numbers. The Reviewer checks whether the works a paper cites say what it says they do. The Reporter makes an email newsletter with you.'
const find = async (p, f) => (await api('GET', p)).data.find(f)
const bundle = await find(`/v1/bundleIds?filter[identifier]=${BUNDLE}`, b => b.attributes.identifier === BUNDLE)
const app = await find(`/v1/apps?filter[bundleId]=${BUNDLE}`, a => a.attributes.bundleId === BUNDLE)
if (!bundle || !app) { console.error('no bundle id or app record'); process.exit(1) }
console.log('app', app.attributes.name, app.id)

const norm = s => s.trim().toUpperCase().replace(/^0+/, '')
const serial = norm(execSync(`security find-certificate -c "Apple Distribution: Bart Decrem (${TEAM})" -p | openssl x509 -noout -serial`).toString().split('=')[1])
const cert = await find('/v1/certificates?limit=200', c => norm(c.attributes.serialNumber) === serial)
if (!cert) { console.error("this Mac's Apple Distribution certificate is not on the account"); process.exit(1) }
const dir = path.join(os.homedir(), 'Library/Developer/Xcode/UserData/Provisioning Profiles'); fs.mkdirSync(dir, { recursive: true })
for (const [k, profileType] of [['ios', 'IOS_APP_STORE'], ['mac', 'MAC_APP_STORE']]) {
  const name = `workshop ${k} ${TAG}`
  let p = await find(`/v1/profiles?filter[name]=${encodeURIComponent(name)}`, x => x.attributes.name === name && x.attributes.profileState === 'ACTIVE')
  if (!p) p = (await api('POST', '/v1/profiles', { data: { type: 'profiles', attributes: { name, profileType }, relationships: { bundleId: { data: { type: 'bundleIds', id: bundle.id } }, certificates: { data: [{ type: 'certificates', id: cert.id }] } } } })).data
  fs.writeFileSync(path.join(dir, `${p.attributes.uuid}.${k === 'mac' ? 'provisionprofile' : 'mobileprovision'}`), Buffer.from(p.attributes.profileContent, 'base64'))
  console.log('profile', name, 'expires', p.attributes.expirationDate.slice(0, 10))
}

const group = async (name, attributes) => await find(`/v1/apps/${app.id}/betaGroups?limit=50`, g => g.attributes.name === name)
  ?? (await api('POST', '/v1/betaGroups', { data: { type: 'betaGroups', attributes: { name, ...attributes }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })).data
const internal = await group('Internal', { isInternalGroup: true, hasAccessToAllBuilds: true })
const holder = (await api('GET', '/v1/users?filter[roles]=ACCOUNT_HOLDER&limit=5')).data[0].attributes
if (!(await api('GET', `/v1/betaGroups/${internal.id}/betaTesters?limit=200`)).data.some(t => (t.attributes.email ?? '').toLowerCase() === holder.username.toLowerCase()))
  await api('POST', '/v1/betaTesters', { data: { type: 'betaTesters', attributes: { email: holder.username, firstName: holder.firstName, lastName: holder.lastName }, relationships: { betaGroups: { data: [{ type: 'betaGroups', id: internal.id }] } } } })
console.log('group Internal, with the Account Holder')
const pub = await group('Public beta', { publicLinkEnabled: true, publicLinkLimitEnabled: false, feedbackEnabled: true })
console.log('group Public beta', pub.attributes.publicLink)

const takt = await find('/v1/apps?filter[bundleId]=com.bartdecrem.Takt', a => a.attributes.bundleId === 'com.bartdecrem.Takt')
const c = (await api('GET', `/v1/apps/${takt.id}/betaAppReviewDetail`)).data.attributes
const feedbackEmail = (await api('GET', `/v1/apps/${takt.id}/betaAppLocalizations`)).data[0]?.attributes.feedbackEmail ?? c.contactEmail
const { WORKSHOP_REVIEW_EMAIL: email, WORKSHOP_REVIEW_PASSWORD: password } = process.env
const d = (await api('GET', `/v1/apps/${app.id}/betaAppReviewDetail`)).data
await api('PATCH', `/v1/betaAppReviewDetails/${d.id}`, { data: { type: 'betaAppReviewDetails', id: d.id, attributes: {
  contactFirstName: c.contactFirstName, contactLastName: c.contactLastName, contactPhone: c.contactPhone, contactEmail: c.contactEmail,
  demoAccountRequired: true, ...(email && password ? { demoAccountName: email, demoAccountPassword: password } : {}) } } })
const texts = { description: DESCRIPTION, feedbackEmail, marketingUrl: 'https://casbs.ola.cx' }
const loc = (await api('GET', `/v1/apps/${app.id}/betaAppLocalizations`)).data.find(l => l.attributes.locale === 'en-US')
if (loc) await api('PATCH', `/v1/betaAppLocalizations/${loc.id}`, { data: { type: 'betaAppLocalizations', id: loc.id, attributes: texts } })
else await api('POST', '/v1/betaAppLocalizations', { data: { type: 'betaAppLocalizations', attributes: { locale: 'en-US', ...texts }, relationships: { app: { data: { type: 'apps', id: app.id } } } } })
console.log('review contact and test information set;', email && password ? 'reviewer sign-in stored' : 'no reviewer sign-in given')
