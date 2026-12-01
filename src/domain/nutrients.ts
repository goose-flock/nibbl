// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

// Imports carry the .ts extension so scripts/build-starter.ts can run this file directly under Node.
import type { Macros, Nutrients, NutrientKey } from './types.ts'
import { NUTRIENT_KEYS } from './types.ts'

const round = (n: number, p: number): number => Math.round(n * 10 ** p) / 10 ** p

/** Scale nutrients described per `basisAmount` to `quantity` (same unit). Rounds kcal/sodium to whole numbers, grams to 0.1. */
export function scaleNutrients(per: Nutrients, basisAmount: number, quantity: number): Nutrients {
  const k = basisAmount > 0 && quantity > 0 ? quantity / basisAmount : 0
  const g = (v: number | null): number | null => (v == null ? null : round(v * k, 1))
  return {
    kcal: Math.round(per.kcal * k),
    protein_g: round(per.protein_g * k, 1),
    carbs_g: round(per.carbs_g * k, 1),
    fat_g: round(per.fat_g * k, 1),
    fiber_g: g(per.fiber_g),
    sugar_g: g(per.sugar_g),
    sat_fat_g: g(per.sat_fat_g),
    sodium_mg: per.sodium_mg == null ? null : Math.round(per.sodium_mg * k),
  }
}

export interface Totals extends Macros {
  fiber_g: number
  sugar_g: number
  sat_fat_g: number
  sodium_mg: number
  /** Number of entries that had no value for each optional nutrient (so the UI can say "at least"). */
  unknown: Record<'fiber_g' | 'sugar_g' | 'sat_fat_g' | 'sodium_mg', number>
  /** Entries whose food had incomplete macros (stored as 0): protein, carbs and fat are "at least" when above 0. */
  incompleteMacros: number
  count: number
}

export const emptyTotals = (): Totals => ({
  kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sat_fat_g: 0, sodium_mg: 0,
  unknown: { fiber_g: 0, sugar_g: 0, sat_fat_g: 0, sodium_mg: 0 }, incompleteMacros: 0, count: 0,
})

/** Sum nutrient sets. Unknown optional values count as 0 and are tallied in `unknown`. */
export function sumNutrients(list: Nutrients[]): Totals {
  const t = emptyTotals()
  for (const n of list) {
    t.count++
    t.kcal += n.kcal
    t.protein_g += n.protein_g
    t.carbs_g += n.carbs_g
    t.fat_g += n.fat_g
    for (const k of ['fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg'] as const) {
      const v = n[k]
      if (v == null) t.unknown[k]++
      else t[k] += v
    }
  }
  t.kcal = Math.round(t.kcal)
  t.sodium_mg = Math.round(t.sodium_mg)
  for (const k of ['protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g'] as const) t[k] = round(t[k], 1)
  return t
}

/** Energy implied by the macros (Atwater 4/4/9). */
export const atwaterKcal = (n: Pick<Nutrients, 'protein_g' | 'carbs_g' | 'fat_g'>): number =>
  4 * n.protein_g + 4 * n.carbs_g + 9 * n.fat_g

export type NutrientIssue =
  | 'negative'
  | 'kcal_too_high'
  | 'macros_exceed_mass'
  | 'kcal_macro_mismatch'
  | 'sugar_exceeds_carbs'
  | 'not_finite'

/**
 * Sanity checks for per-100 g/ml values from a database. Returns the problems found (empty = fine).
 * `kcal_macro_mismatch` only fires when macros are complete and the ratio of stated to Atwater energy
 * is outside 0.6..1.5 (alcohol, fibre and polyols legitimately move it, so the band is wide).
 */
export function checkPer100(n: Nutrients, opts: { complete?: boolean } = {}): NutrientIssue[] {
  const issues: NutrientIssue[] = []
  const all = NUTRIENT_KEYS.map((k) => n[k]).filter((v): v is number => v != null)
  if (all.some((v) => !Number.isFinite(v))) return ['not_finite']
  if (all.some((v) => v < 0)) issues.push('negative')
  if (n.kcal > 950) issues.push('kcal_too_high')
  if (n.protein_g + n.carbs_g + n.fat_g > 105) issues.push('macros_exceed_mass')
  if (n.sugar_g != null && n.sugar_g > n.carbs_g + 0.5) issues.push('sugar_exceeds_carbs')
  if (opts.complete !== false) {
    const implied = atwaterKcal(n)
    if (n.kcal >= 30 && implied >= 30) {
      const ratio = n.kcal / implied
      if (ratio < 0.6 || ratio > 1.5) issues.push('kcal_macro_mismatch')
    }
  }
  return issues
}

export const hasNutrient = (n: Nutrients, k: NutrientKey): boolean => n[k] != null

export function roundTo(n: number, places = 1): number {
  return round(n, places)
}
