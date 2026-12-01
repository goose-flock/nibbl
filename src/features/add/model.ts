// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Add's logic, pure: the opening list and its sections, result rows and their second line, the Open Food Facts block in
 * each of its states, the one-line messages for offline and rate limits, quick add validation, the "2 ADDED" counter.
 * The screen (src/features/add/AddScreen.tsx) loads data and draws this.
 */
import type { SearchResult } from '../../data/off/search'
import type { Food } from '../../data/repo/food'
import type { SavedMeal } from '../../data/repo/savedMeal'
import type { Nutrients } from '../../domain/types'
import { scaleNutrients } from '../../domain/nutrients'
import type { UsualFood } from '../../domain/usual'
import { shortDate, thousands } from '../common/format'
import { amountText, foodLike, portionLine, prefillAmount, type Amount, type FoodLike } from '../portion/amount'
import { missingOf } from '../common/source'

/** The most each section of the opening list holds. */
export const USUAL_MAX = 3
export const RECENT_MAX = 5
export const MEALS_MAX = 5
/** Debounce of the local search while typing (ms). */
export const SEARCH_DEBOUNCE_MS = 120

export interface AddRow {
  key: string
  name: string
  /** The second line (15, ink 2). */
  line2: string
  kcal: number | null
  atLeast: boolean
  /** The amount the "+" logs. */
  amount: Amount
}

/** kcal of the prefill amount, and whether it is a minimum (the food did not list its energy). */
export function kcalOf(food: FoodLike, amount: Amount): { kcal: number; atLeast: boolean } {
  return { kcal: scaleNutrients(food.nutrients, food.basisAmount, amount.quantity).kcal, atLeast: missingOf(food).includes('energy') }
}

/** The second line of a result row: "1 medium, 118 g", "1 bar · Open Food Facts, saved 12 Nov", "Typical home recipe". */
export function resultLine2(r: SearchResult, amount: Amount): string {
  const base = portionLine(foodLike(r.draft), amount)
  switch (r.origin) {
    case 'off-used':
    case 'off-cache':
    case 'off-online': {
      const when = r.food ? `, saved ${shortDate(r.food.updatedAt)}` : ''
      return `${base} · Open Food Facts${when}`
    }
    case 'generic':
      return r.draft.provenance?.table === 'dish' ? `${base} · Typical home recipe` : base
    default:
      return r.food?.source === 'generic' && r.food.provenance?.table === 'dish' ? `${base} · Typical home recipe` : base
  }
}

export function rowFromResult(r: SearchResult): AddRow {
  const food = foodLike(r.draft)
  const amount = prefillAmount(food, r.last)
  const { kcal, atLeast } = kcalOf(food, amount)
  return { key: r.key, name: r.draft.name, line2: resultLine2(r, amount), kcal, atLeast, amount }
}

/** A stored food as a row at its default portion (the opening list's COMMON FOODS). */
export function rowFromFood(f: Food, last: UsualFood | null = null): AddRow {
  const food = foodLike(f)
  const amount = prefillAmount(food, last)
  const { kcal, atLeast } = kcalOf(food, amount)
  return { key: `food:${f.id}`, name: f.name, line2: portionLine(food, amount), kcal, atLeast, amount }
}

/** A usual or recent food as a row: the amount eaten last time. */
export function rowFromUsual(u: UsualFood): AddRow {
  const amount: Amount = { quantity: u.quantity, portion: u.portionLabel ? { label: u.portionLabel, amount: u.portionCount ? u.quantity / u.portionCount : u.quantity } : null, count: u.portionCount ?? 1 }
  return { key: `usual:${u.key}`, name: u.name, line2: amountText(u), kcal: u.kcal, atLeast: false, amount }
}

export interface MealRow {
  id: string
  name: string
  line2: string
  kcal: number
  favorite: boolean
}

export function rowFromMeal(m: SavedMeal): MealRow {
  const names = m.items.slice(0, 3).map((i) => i.name)
  const more = m.items.length > 3 ? ` and ${m.items.length - 3} more` : ''
  return { id: m.id, name: m.name, line2: `${names.join(', ')}${more}`, kcal: m.totals.kcal, favorite: m.favorite }
}

export type SectionId = 'usual' | 'recent' | 'meals' | 'common'
export interface OpeningList {
  /** Sections in display order; empty ones are left out. */
  sections: { id: SectionId; title: string }[]
  usual: UsualFood[]
  recent: UsualFood[]
  meals: SavedMeal[]
}

/**
 * The opening list (empty query): USUAL NOW (up to 3), RECENT (up to 5 foods not already shown), MEALS (saved meals,
 * favourites first, up to 5; absent with none), COMMON FOODS (always: a fresh install shows the starter set).
 */
export function openingList(o: { usual: UsualFood[]; recent: UsualFood[]; meals: SavedMeal[] }): OpeningList {
  const usual = o.usual.slice(0, USUAL_MAX)
  const shown = new Set(usual.map((u) => u.key))
  const recent = o.recent.filter((u) => !shown.has(u.key)).slice(0, RECENT_MAX)
  const meals = [...o.meals].sort((a, b) => Number(b.favorite) - Number(a.favorite) || a.name.localeCompare(b.name)).slice(0, MEALS_MAX)
  const sections: OpeningList['sections'] = []
  if (usual.length) sections.push({ id: 'usual', title: 'Usual now' })
  if (recent.length) sections.push({ id: 'recent', title: 'Recent' })
  if (meals.length) sections.push({ id: 'meals', title: 'Meals' })
  sections.push({ id: 'common', title: 'Common foods' })
  return { sections, usual, recent, meals }
}

// ── The Open Food Facts block ───────────────────────────────────────────────────────────────────────────────────

export type OnlineStatus = 'idle' | 'searching' | 'used' | 'failed'

export type OffBlock =
  | { kind: 'none' }
  /** `NOT HERE?` + "Search Open Food Facts" + what is sent + `SEARCH ›`. */
  | { kind: 'ask'; title: string; note: string; action: string }
  | { kind: 'searching'; text: string }
  | { kind: 'offline'; title: string; text: string }
  | { kind: 'rate'; text: string }
  /** Lookups are off in You and nothing matched locally. */
  | { kind: 'off-quiet'; text: string }

export const OFFLINE_TEXT = "Open Food Facts can't be reached. Foods on this phone, your recents and barcodes you scanned before still work. New barcodes need a connection."

/** "Open Food Facts asks apps to slow down. Try again in 40 s." (seconds from `retryAfterMs`). */
export function rateLimitText(retryAfterMs?: number): string {
  const s = Math.max(1, Math.ceil((retryAfterMs ?? 60_000) / 1000))
  return `Open Food Facts asks apps to slow down. Try again in ${s} s.`
}

/** The word a search sends: the typed query, trimmed. */
export const sentWord = (q: string): string => q.trim()

/**
 * What the OFF block shows. No search-as-you-type against Open Food Facts: the block asks first; only its button or
 * the keyboard's submit calls topUp. `error` is an OffError kind after a failed top-up in this Add session.
 */
export function offBlockOf(o: {
  query: string
  lookupsOn: boolean
  needsOnline: boolean
  status: OnlineStatus
  error?: { kind: string; retryAfterMs?: number } | null
  hasLocal: boolean
}): OffBlock {
  const q = sentWord(o.query)
  if (!q) return { kind: 'none' }
  if (!o.lookupsOn) return o.hasLocal ? { kind: 'none' } : { kind: 'off-quiet', text: 'Online lookups are off (You)' }
  if (o.status === 'searching') return { kind: 'searching', text: 'Searching Open Food Facts…' }
  if (o.status === 'failed' && o.error) {
    if (o.error.kind === 'rate_limited') return { kind: 'rate', text: rateLimitText(o.error.retryAfterMs) }
    if (o.error.kind === 'network' || o.error.kind === 'timeout') return { kind: 'offline', title: 'Offline', text: OFFLINE_TEXT }
    return { kind: 'offline', title: 'Not available', text: "Open Food Facts didn't answer. Foods on this phone still work." }
  }
  if (o.status === 'used') return { kind: 'none' }
  if (!o.needsOnline) return { kind: 'none' }
  return { kind: 'ask', title: 'Search Open Food Facts', note: `Sends the word “${q}” to their server. Nothing else.`, action: 'Search' }
}

/** The line shown when nothing on the phone matched. */
export const NO_MATCH = 'No match on this phone.'

// ── Quick add ───────────────────────────────────────────────────────────────────────────────────────────────────

export interface QuickAddInput {
  kcal: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  name: string
}

export type QuickAddResult =
  | { ok: true; name: string; nutrients: Nutrients; slab: string }
  | { ok: false; error: string; slab: string }

export const QUICK_ADD_MAX_KCAL = 5000

/** Validate the quick-add sheet: calories above zero and at most 5,000; the macros optional and not negative. Slab: "Log 300 kcal". */
export function quickAddOf(i: QuickAddInput): QuickAddResult {
  const kcal = i.kcal
  if (kcal === null || !Number.isFinite(kcal) || kcal <= 0) return { ok: false, error: 'Enter the calories', slab: 'Enter calories' }
  if (kcal > QUICK_ADD_MAX_KCAL) return { ok: false, error: 'That is more than 5,000 kcal in one go. Check the number.', slab: 'Check the calories' }
  for (const v of [i.protein, i.carbs, i.fat]) {
    if (v !== null && (!Number.isFinite(v) || v < 0)) return { ok: false, error: 'Grams cannot be negative', slab: 'Check the grams' }
  }
  const nutrients: Nutrients = {
    kcal: Math.round(kcal), protein_g: i.protein ?? 0, carbs_g: i.carbs ?? 0, fat_g: i.fat ?? 0,
    fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null,
  }
  return { ok: true, name: i.name.trim() || 'Quick add', nutrients, slab: `Log ${thousands(kcal)} kcal` }
}

/** The quiet counter under the field after "+" logs: `2 ADDED · 315 KCAL`; null before the first. */
export function addedCounter(count: number, kcal: number): string | null {
  return count > 0 ? `${count} added · ${thousands(kcal)} kcal` : null
}

/** "Create “skyr”" row label. */
export const createLabel = (q: string): string => `Create “${q.trim()}”`
