// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Macros, Target } from './types'
import type { Totals } from './nutrients'

/** A per-day change to the base target (a training day received from Repr, or a manual tweak). */
export interface Adjustment {
  id: string
  date: string
  source: 'repr' | 'runr' | 'manual'
  sourceRef: string | null
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  water_ml: number
  reason: string
  context: Record<string, unknown>
}

export interface EffectiveTarget {
  /** The base target in force on the date, or null when the user has not set one yet. */
  base: Target | null
  adjustments: Adjustment[]
  /** Sum of all adjustments for the day. */
  adjustedBy: Target
  /** base + adjustments (never below zero), or null when there is no base. */
  total: Target | null
}

const sum = (list: Adjustment[], k: keyof Target): number => list.reduce((s, a) => s + a[k], 0)

export function combineTarget(base: Target | null, adjustments: Adjustment[]): EffectiveTarget {
  const adjustedBy: Target = {
    kcal: sum(adjustments, 'kcal'), protein_g: sum(adjustments, 'protein_g'), carbs_g: sum(adjustments, 'carbs_g'),
    fat_g: sum(adjustments, 'fat_g'), water_ml: sum(adjustments, 'water_ml'),
  }
  const add = (b: number, d: number): number => Math.max(0, Math.round(b + d))
  return {
    base,
    adjustments,
    adjustedBy,
    total: base
      ? {
          kcal: add(base.kcal, adjustedBy.kcal), protein_g: add(base.protein_g, adjustedBy.protein_g),
          carbs_g: add(base.carbs_g, adjustedBy.carbs_g), fat_g: add(base.fat_g, adjustedBy.fat_g),
          water_ml: add(base.water_ml, adjustedBy.water_ml),
        }
      : null,
  }
}

/** What is left of the day. Negative numbers mean over; `over` is true when energy is over target. */
export interface Remaining extends Macros {
  water_ml: number
  over: boolean
  /** Share of the energy target used so far, 0..n. */
  used: number
}

export function remaining(target: Target, eaten: Pick<Totals, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>, waterMl = 0): Remaining {
  return {
    kcal: Math.round(target.kcal - eaten.kcal),
    protein_g: Math.round(target.protein_g - eaten.protein_g),
    carbs_g: Math.round(target.carbs_g - eaten.carbs_g),
    fat_g: Math.round(target.fat_g - eaten.fat_g),
    water_ml: Math.round(target.water_ml - waterMl),
    over: eaten.kcal > target.kcal,
    used: target.kcal > 0 ? Math.round((eaten.kcal / target.kcal) * 100) / 100 : 0,
  }
}
