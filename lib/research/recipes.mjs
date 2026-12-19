// Saved spreadsheet definitions ("recipes"): a spreadsheet the Workshop knows how to make again from a project's own
// sheets, after they change, without anyone writing its queries again. A recipe holds no data: build(store) finds the
// project's sheets by name and returns a spreadsheet spec (lib/research/outputs.mjs, kind 'workbook') with the queries
// on those sheets. The agent offers a recipe only in a project whose library holds what it needs (fits(store)).
// The FDA study's reports (Bart, Dec 18: "the FDA reports ... can be made inside the project") are the first.
import { FDA_RECIPES } from './recipes/fda.mjs'

export const RECIPES = { ...FDA_RECIPES }

// the recipes this project's library can make, for the agent's tool text
export function recipesFor(store) {
  return Object.entries(RECIPES).filter(([, r]) => { try { return r.fits(store) } catch { return false } }).map(([name, r]) => ({ name, title: r.title, what: r.what }))
}

// the spreadsheet spec a recipe makes in this project now; throws with a reason a person can act on
export async function recipeSpec(store, name) {
  const r = RECIPES[name]
  if (!r) throw new Error(`there is no recipe called ${name}${Object.keys(RECIPES).length ? ` (there are: ${Object.keys(RECIPES).join(', ')})` : ''}`)
  return { ...(await r.build(store)), recipe: name }
}
