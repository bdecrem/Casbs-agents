// The fixed pictures of the Workshop's own templates (templates.mjs): files in public/reporter/, drawn by
// check/pictures.mjs, public because email programs fetch them. {{turn}} may stand in an address.
import { ORIGIN } from '../config.mjs'

const BASE = `${ORIGIN}/static/reporter/`
export const picture = name => `${BASE}${name}.png`
// the ones a template shows, as it writes them: what a changed design may go on showing (edition.mjs)
export const picturesIn = template => [...new Set([...String(template || '').matchAll(/\ssrc="([^"]+)"/g)].map(m => m[1]).filter(src => src.startsWith(BASE)))]
