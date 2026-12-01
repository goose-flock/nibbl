// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Core domain types for Nibbl v2. Units are real units everywhere: kcal, grams,
 * milligrams, millilitres. Display units (oz, glasses) are a UI concern, see units.ts.
 */

export type Slot = 'breakfast' | 'lunch' | 'dinner' | 'snack'
export const SLOTS: readonly Slot[] = ['breakfast', 'lunch', 'dinner', 'snack']

/** What the quantity of a food is measured in. Liquids are 'ml', solids 'g', counted items 'serving'. */
export type BaseUnit = 'g' | 'ml' | 'serving'

/**
 * Nutrients for one `basisAmount` of a food (100 g, 100 ml or 1 serving).
 * kcal and the three macros are always numbers; the rest are null when unknown
 * (unknown is not zero, and totals say how much was unknown).
 */
export interface Nutrients {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  fiber_g: number | null
  sugar_g: number | null
  sat_fat_g: number | null
  sodium_mg: number | null
}

export const NUTRIENT_KEYS = [
  'kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg',
] as const satisfies readonly (keyof Nutrients)[]
export type NutrientKey = (typeof NUTRIENT_KEYS)[number]

export const ZERO_NUTRIENTS: Nutrients = {
  kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null,
}

/** A named amount, e.g. { label: "1 slice", amount: 30 } where amount is in the food's base unit. */
export interface Portion {
  label: string
  amount: number
}

export type FoodSource = 'custom' | 'starter' | 'off' | 'import' | 'generic'

/** A food before it has a database id: what search, OFF and importers hand to FoodRepo.adopt. */
export interface FoodDraft {
  source: FoodSource
  /** Id within the source: the barcode for OFF, the starter slug for starter foods. */
  sourceId?: string | null
  barcode?: string | null
  name: string
  brand?: string | null
  baseUnit: BaseUnit
  /** Amount of baseUnit that `nutrients` describe (100 for g/ml, 1 for serving). */
  basisAmount: number
  nutrients: Nutrients
  /** First entry is the default portion. */
  portions?: Portion[]
  isSupplement?: boolean
  /** True when kcal and all three macros were actually present in the source. */
  complete?: boolean
  provenance?: Record<string, unknown>
}

export interface Macros {
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
}

/** The daily target. water_ml is separate from food. */
export interface Target extends Macros {
  water_ml: number
}

export const EMPTY_TARGET: Target = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, water_ml: 0 }
