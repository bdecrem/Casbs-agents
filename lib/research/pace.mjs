// How fast each service and each site is asked, kept once for the whole server: whoever asks next (a paper search, the
// Reviewer, a story search, two editions' searches side by side) takes the next turn. A turn is reserved before the wait,
// so two callers never ask at the same moment.
const next = new Map()            // a service's name or a site's origin -> when it may be asked again, in ms

/** Waits for the turn of `who`; the one after it comes `gap` ms later. */
export async function turn(who, gap) {
  const at = Math.max(Date.now(), next.get(who) || 0)
  next.set(who, at + gap)
  if (at > Date.now()) await new Promise(r => setTimeout(r, at - Date.now()))
}
/** Nobody asks `who` for this long: it said it was busy. */
export const holdOff = (who, ms) => { next.set(who, Math.max(next.get(who) || 0, Date.now() + ms)) }
