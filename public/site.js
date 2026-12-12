// The little the pages need from JavaScript; every form also works without it.
// - a form with data-confirm asks before it is sent
// - a button with data-copy="<input id>" copies that input's text
document.addEventListener('submit', e => {
  const msg = e.target.getAttribute && e.target.getAttribute('data-confirm')
  if (msg && !window.confirm(msg)) e.preventDefault()
})
document.addEventListener('DOMContentLoaded', () => {
  for (const b of document.querySelectorAll('[data-copy]')) {
    const input = document.getElementById(b.getAttribute('data-copy'))
    if (!input || !navigator.clipboard) continue
    b.hidden = false
    const label = b.textContent
    b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(input.value); b.textContent = 'Copied' }
      catch { input.select(); b.textContent = 'Press Cmd+C or Ctrl+C' }
      setTimeout(() => { b.textContent = label }, 2500)
    })
    input.addEventListener('focus', () => input.select())
  }
})
