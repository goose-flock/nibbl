// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Name folding shared by search, import matching and the starter build. No imports on purpose (the starter script runs this file directly under Node). */

/** Lowercase, strip accents, collapse non-alphanumerics to single spaces. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * "Oat Meal With Raisins" and "OAT MEAL" read as sentence case ("Oat meal with raisins"). Only names written in Title
 * Case or all capitals change; a name that already mixes cases ("iPhone cake", "Chicken tikka") stays as written, and a short
 * capital word inside a Title Case name ("BBQ Sauce") stays an acronym.
 */
export function sentenceCase(name: string): string {
  const s = name.trim().replace(/\s+/g, ' ')
  const words = s.split(' ').filter((w) => /[A-Za-z]/.test(w))
  if (words.length === 0) return s
  const letters = s.replace(/[^A-Za-z]/g, '')
  const allCaps = letters.length > 3 && letters === letters.toUpperCase()
  const titleCase = words.length >= 2 && words.every((w) => /^[^A-Za-z]*[A-Z]/.test(w) || /^(and|or|of|with|in|the|a|de|la|le|du|&)$/i.test(w)) && words.some((w) => /^[^A-Za-z]*[a-z]/.test(w) || /[a-z]/.test(w))
  if (!allCaps && !titleCase) return s
  // In a Title Case name a short all-capital word is an acronym ("BBQ Sauce", "UHT Milk"): it stays. In an all-capitals name it cannot be told apart.
  const out = s.split(' ').map((w) => (!allCaps && /^[A-Z]{2,4}$/.test(w) ? w : w.toLowerCase())).join(' ')
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/** Naive singular for matching: "apples" -> "apple", "berries" -> "berry", "tomatoes" -> "tomato". */
export function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 4 && /(oes|ses|xes|ches|shes)$/.test(word)) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

export function tokens(s: string): string[] {
  return normalizeName(s).split(' ').filter(Boolean)
}

/** Dice coefficient over character bigrams; 1 = identical, 0 = nothing shared. */
export function bigramSimilarity(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const grams = (v: string) => {
    const g = new Set<string>()
    for (let i = 0; i < v.length - 1; i++) g.add(v.slice(i, i + 2))
    return g
  }
  const ga = grams(a)
  const gb = grams(b)
  let overlap = 0
  for (const g of ga) if (gb.has(g)) overlap++
  return (2 * overlap) / (ga.size + gb.size)
}

/** The query is the last word of the name's first comma part ("White rice, cooked" is a rice; "Rice cakes" is not), so plain foods outrank the "Rice ..." products. */
function isHeadNoun(name: string, q: string): boolean {
  const head = normalizeName(name.split(',')[0])
  const parts = head.split(' ')
  if (parts.length < 2) return false
  const last = parts[parts.length - 1]
  if (/^(with|and|in|of|on|or|without|n)$/.test(parts[parts.length - 2])) return false // "chicken curry with rice" is a curry
  return normalizeName(q).split(' ').length === 1 && (last === q || singular(last) === singular(q))
}

const FUZZY_THRESHOLD = 0.6

/** Words people type differently from how the table spells them: the query is also tried as these. */
const ALIASES: Record<string, string[]> = {
  oatmeal: ['oats'], porridge: ['oats'], yoghurt: ['yogurt'], yogurt: ['yoghurt'], donut: ['doughnut'], doughnut: ['donut'],
  aubergine: ['eggplant'], eggplant: ['aubergine'], courgette: ['zucchini'], zucchini: ['courgette'], coriander: ['cilantro'], cilantro: ['coriander'],
}

/** The query as typed, joined into one word ("oat meal" -> "oatmeal"), and the table's spelling of it ("oats"). Normalised, de-duplicated, the typed one first. */
export function queryVariants(query: string): string[] {
  const q = normalizeName(query)
  if (!q) return []
  const out = [q]
  const joined = q.replace(/ /g, '')
  if (joined !== q) out.push(joined)
  for (const v of [...out]) for (const alt of ALIASES[v] ?? []) out.push(alt)
  return [...new Set(out)]
}

/** Does a query word match a name word: the same word (either number), or the start of it? */
function wordHit(word: string, qw: string): 'whole' | 'prefix' | null {
  if (word === qw || singular(word) === singular(qw)) return 'whole'
  return word.startsWith(qw) ? 'prefix' : null
}

function scoreOne(name: string, q: string): number {
  const n = normalizeName(name)
  if (n === q) return 100
  if (!n.startsWith(q) && isHeadNoun(name, q)) return /\bcooked\b/.test(n) ? 86 : 85
  if (n.startsWith(q)) return 80
  const nw = n.split(' ')
  if (nw.some((w) => w.startsWith(q))) return 70
  // Several typed words: every one has to be in the name, in any order ("oat meal" is not "Meatballs").
  const qw = q.split(' ')
  if (qw.length > 1) {
    const hits = qw.map((t) => (nw.map((w) => wordHit(w, t)).find((h) => h === 'whole') ?? nw.map((w) => wordHit(w, t)).find(Boolean)) ?? null)
    if (hits.every(Boolean)) return hits.every((h) => h === 'whole') ? 76 : 66
  }
  if (n.includes(q)) return 50
  // Typos: a long enough query, the same first letter, close to the whole name or to one of its words.
  if (q.length < 5) return -1
  const sim = Math.max(bigramSimilarity(n, q), ...nw.filter((w) => w[0] === q[0] && Math.abs(w.length - q.length) <= 1).map((w) => bigramSimilarity(w, q)))
  return sim >= FUZZY_THRESHOLD ? 40 * sim : -1
}

/**
 * Match quality of `name` against `query` (both raw): 100 exact, 85 head noun ("White rice, cooked" for "rice": the
 * thing itself, before its qualifiers), 80 prefix, 76 every typed word a whole word of the name, 70 word prefix, 50
 * substring, up to 40 for fuzzy matches (typos), -1 for no match, 0 for an empty query. The query is also tried joined
 * ("oat meal" -> "oatmeal") and as the table's spelling ("oats"); those variants rank a little lower than the typed words.
 * Ported from Nibbl 1.
 */
export function textMatchScore(name: string, query: string): number {
  const variants = queryVariants(query)
  if (!variants.length) return 0
  let best = -1
  variants.forEach((v, i) => {
    const s = scoreOne(name, v)
    if (s > 0) best = Math.max(best, i === 0 ? s : s - 1)
  })
  return best
}
