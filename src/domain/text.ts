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

const FUZZY_THRESHOLD = 0.5

/**
 * Match quality of `name` against `query` (both raw): 100 exact, 85 head noun ("White rice, cooked" for "rice": the
 * thing itself, before its qualifiers), 80 prefix, 70 word prefix, 50 substring, up to 40 for fuzzy bigram matches
 * (typos), -1 for no match, 0 for an empty query.
 * Ported from Nibbl 1.
 */
export function textMatchScore(name: string, query: string): number {
  const n = normalizeName(name)
  const q = normalizeName(query)
  if (!q) return 0
  if (n === q) return 100
  if (!n.startsWith(q) && isHeadNoun(name, q)) return /\bcooked\b/.test(n) ? 86 : 85
  if (n.startsWith(q)) return 80
  if (n.split(' ').some((w) => w.startsWith(q))) return 70
  if (n.includes(q)) return 50
  const sim = bigramSimilarity(n, q)
  return sim >= FUZZY_THRESHOLD ? 40 * sim : -1
}
