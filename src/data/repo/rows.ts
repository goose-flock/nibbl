// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Row } from '../db'
import type { Nutrients } from '../../domain/types'
import { NUTRIENT_KEYS } from '../../domain/types'

/** Read the eight nutrient columns of a row into a Nutrients object. */
export function nutrientsFromRow(r: Row): Nutrients {
  const num = (k: string): number => Number(r[k] ?? 0)
  const opt = (k: string): number | null => (r[k] == null ? null : Number(r[k]))
  return {
    kcal: num('kcal'),
    protein_g: num('protein_g'),
    carbs_g: num('carbs_g'),
    fat_g: num('fat_g'),
    fiber_g: opt('fiber_g'),
    sugar_g: opt('sugar_g'),
    sat_fat_g: opt('sat_fat_g'),
    sodium_mg: opt('sodium_mg'),
  }
}

/** Nutrient columns for an INSERT, in the column names the schema uses. */
export function nutrientColumns(n: Nutrients): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  for (const k of NUTRIENT_KEYS) out[k] = n[k]
  return out
}
