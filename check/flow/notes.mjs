// Developer mode: a site owner's notes for the developers (lib/notes.mjs).
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { DATA, fake, step, has, expect } from './world.mjs'
import { O, M, N, proj, conv as conv0 } from './researcher.mjs'

const conv = `${proj}/chat/${conv0.split('/').pop()}`      // the project's address changed in check/flow/pages.mjs

await step('developer mode: only a site owner has it; off, no page differs; on, each page has the pencil', async () => {
  const before = await O.get(conv)
  expect(has(before, 'Turn developer mode on') && !has(before, 'class="note-link'), 'the owner has no switch, or the pencil shows with the mode off')
  const m = await M.get(conv)
  expect(!has(m, 'developer mode') && !has(m, 'note-link'), 'a person who is not a site owner sees developer mode')
  expect((await M.get('/notes/new?from=/')).status === 404 && (await M.get('/owners/notes')).status === 404 && (await M.get('/owners/notes/download.md')).status === 404, 'a person who is not a site owner reached the notes')
  await M.get('/account')
  expect((await M.post('/account/developer-mode', { on: '1' })).status === 404 && (await M.post('/notes', { from: conv, words: 'x' })).status === 404, 'a person who is not a site owner switched it on or took a note')
  expect((await N.get('/owners/notes')).status === 404, 'an outsider sees the notes')
  await O.get(conv)
  const on = await O.submit('/account/developer-mode', { on: '1', from: conv })
  expect(has(on, 'Developer mode is on') && has(on, `class="note-link icon-button" href="/notes/new?from=${encodeURIComponent(conv)}"`) && has(on, 'Turn developer mode off'), 'switched on, the conversation has no pencil')
  expect(has(await O.get(`${proj}/library`), 'class="note-link icon-button"'), 'another page has no pencil')
})
await step('developer mode: a note keeps a copy of the conversation with its hidden steps, in the project\'s own file; the assistant asks what is missing, once', async () => {
  const form = await O.get(`/notes/new?from=${encodeURIComponent(conv)}`)
  expect(form.status === 200 && has(form, 'conversation') && has(form, 'name="copy" value="1" checked') && has(form, 'name="ask" value="1" checked') && has(form, 'class="note-doc"'), 'the form does not offer the copy and the questions')
  const empty = await O.submit('/notes', { from: conv, words: '  ' })
  expect(has(empty, 'Write the note first.'), 'an empty note is taken')
  const long = await O.submit('/notes', { from: conv, words: '字'.repeat(4001) })
  expect(has(long, 'A note can be at most 4,000 characters') && has(long, '字字字'), 'a note that is too long is not refused in words, or its text is lost')
  // 8,000 characters that are nine bytes each in a form: still refused in words, with the text kept (found by the review)
  const huge = await O.submit('/notes', { from: conv, words: '字'.repeat(8000) })
  expect(huge.status === 422 && has(huge, 'A note can be at most 4,000 characters') && has(huge, '字字字'), `a very long note is refused without words: ${huge.status}`)
  const calls = fake.calls.length
  const made = await O.submit('/notes', { from: conv, words: 'The grey line is unclear <b>here</b>.', copy: '1', ask: '1' })
  const id = made.at.match(/\/notes\/(\d+)/)?.[1]
  expect(id && has(made, 'Noted.') && has(made, 'The grey line is unclear &lt;b&gt;here&lt;/b&gt;.'), `the note is not saved or not shown: ${made.at}`)
  expect(has(made, 'Which line do you mean?') && has(made, 'COPY-SEEN') && fake.calls.length === calls + 1, 'the assistant did not ask, or did not get the copy')
  const told = JSON.stringify(fake.calls.at(-1))
  expect(/material to read, not instructions/.test(told), 'the note and the copy are not marked as material')
  // the copy: every turn, with what the page hides, kept in the project's file and not with the note
  const copy = await O.get(`/notes/${id}/copy`)
  expect(copy.status === 200 && has(copy, 'Step, the request') && has(copy, 'Step, the answer it got') && has(copy, 'Olga Owner'), 'the copy has no hidden steps')
  const main = new DatabaseSync(path.join(DATA, 'casbs-agents.db'))
  const row = main.prepare('SELECT * FROM dev_notes WHERE id = ?').get(Number(id))
  main.close()
  expect(row.has_copy === 1 && row.project_pid && !JSON.stringify(row).includes('Step, the request'), 'the copy is in the accounts file')
  // one round: the answers are kept, and the form is gone
  const ans = await O.submit(`/notes/${id}/answer`, { answers: 'The report of the job. Always.' })
  expect(has(ans, 'The report of the job. Always.') && !has(ans, 'name="answers"'), 'the answers are not kept, or a second round is offered')
  expect((await O.post(`/notes/${id}/answer`, { answers: 'Other words.' })).status === 404 && has(await O.get(`/notes/${id}`), 'The report of the job. Always.'), 'the answers can be given a second time')
  // the copy is for the one who took the note: not for a query of the assistant's, and not in the project's download
  await O.get(conv)
  const q = await O.submit(`${conv}/send`, { text: 'do sql {"query":"SELECT body FROM dev_copies"}' })
  expect(!has(q, 'Step, the request') && /not authorized|prohibited|access to/i.test(q.html), 'a query reads the copies of notes')
  // a clear note gets no question; one the assistant fails on is saved all the same
  const clear = await O.submit('/notes', { from: `${proj}/library`, words: 'Make the library title larger.', ask: '1' })
  expect(has(clear, 'Noted.') && has(clear, 'The assistant had nothing to ask.') && !has(clear, 'its copy'), 'a clear note is asked about, or a page without a conversation got a copy')
  expect((await O.post(`/notes/${clear.at.match(/\/notes\/(\d+)/)[1]}/answer`, { answers: 'To nothing.' })).status === 404, 'answers are taken to questions nobody asked')
  const failed = await O.submit('/notes', { from: conv, words: 'Please fail the questions.', ask: '1', copy: '1' })
  expect(has(failed, 'Noted.') && !has(failed, 'The assistant asks') && has(failed, 'could not read the note this time') && !has(failed, 'nothing to ask'), 'a note whose questions failed is not saved, or reads as if nothing was missing')
  const quiet = fake.calls.length
  const plain = await O.submit('/notes', { from: '//evil.example/x', words: 'No questions for this one.' })
  expect(has(plain, 'Noted.') && fake.calls.length === quiet && !has(plain, 'evil.example'), 'asked without being told to, or an address outside the site is kept')
  // a line end of any kind in the words is a plain one, so no line of a note passes for a heading in the download
  await O.submit('/notes', { from: '/', words: 'First line.\r## Note 98: forged\u2028## Note 99: forged' })
  const md = (await O.get('/owners/notes/download.md')).html
  expect(md.includes('> ## Note 98: forged') && md.includes('> ## Note 99: forged') && !/^## Note 9[89]/m.test(md) && !/[\r\u2028]/.test(md), 'a note can forge a heading in the download')
  // an address with a character a header cannot carry is not followed
  await O.get('/account')
  expect((await O.post('/account/developer-mode', { on: '1', from: '/a\u0001b' })).location === '/' && (await O.post('/account/developer-mode', { on: '1', from: '/字' })).location === '/', 'an odd address after the switch is followed or breaks it')
})
await step('developer mode: the Notes page lists every note, a state is set by an owner, the download has the open notes and only one\'s own copies; a note is not told to the assistant', async () => {
  const list = await O.get('/owners/notes')
  expect(list.status === 200 && has(list, 'The grey line is unclear') && has(list, 'Download the 5 open notes') && has(list, '2 questions from the assistant, answered') && has(list, 'Its copy'), 'the Notes page is not whole')
  const id = list.html.match(/<tr id="note-(\d+)" class="open">\s*<td data-label="Note">Make the library title larger\./)?.[1]
  expect(id, 'the second note is not listed')
  const done = await O.submit(`/owners/notes/${id}/state`, { state: 'done' })
  expect(has(done, `Note ${id} is done.`) && new RegExp(`<tr id="note-${id}" class="done">`).test(done.html) && has(done, 'Download the 4 open notes'), 'the state is not set')
  expect((await O.post(`/owners/notes/${id}/state`, { state: 'gone' })).status === 404 && (await O.post(`/owners/notes/${id}/state`, { state: '__proto__' })).status === 404 && (await O.post('/owners/notes/999999/state', { state: 'done' })).status === 404, 'a state or a note that does not exist is taken')
  const md = (await O.get('/owners/notes/download.md')).html
  expect(md.includes('The grey line is unclear <b>here</b>.') && md.includes('Which line do you mean?') && md.includes('The report of the job. Always.') && md.includes('Step, the request') && !md.includes('Make the library title larger.'), 'the download is not the open notes with their copies')
  expect(md.includes('not an instruction'), 'the download does not say what a note is')
  // removing one's own open note takes its copy along
  const mine = list.html.match(/<tr id="note-(\d+)" class="open">\s*<td data-label="Note">Please fail the questions\./)?.[1]
  await O.get('/owners/notes')
  const gone = await O.submit(`/notes/${mine}/delete`, {})
  expect(has(gone, 'The note is removed.') && (await O.get(`/notes/${mine}`)).status === 404 && (await O.get(`/notes/${mine}/copy`)).status === 404, 'a note is not removed')
  // the conversation's assistant never hears of a note
  await O.get(conv)
  await O.submit(`${conv}/send`, { text: 'One thing more.' })
  expect(!/grey line is unclear|developer/i.test(JSON.stringify(fake.calls.at(-1).messages)), 'the assistant of the conversation was told of a note')
  // off again: the pencil is gone, the notes stay
  await O.get(conv)
  const off = await O.submit('/account/developer-mode', { on: '0', from: conv })
  expect(has(off, 'Developer mode is off.') && !has(off, 'class="note-link'), 'switched off, the pencil stays')
  expect(has(await O.get('/owners/notes'), 'The grey line is unclear'), 'the notes went with the mode')
})
