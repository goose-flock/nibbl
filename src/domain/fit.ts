// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Macros, Nutrients } from './types'

/**
 * "What can I still eat": scale candidate foods to the energy left in the day and rank them.
 * Ported from Nibbl 1. Pure.
 */
export interface FitCandidate {
  key: string
  name: string
  kind: 'usual' | 'saved_meal' | 'food'
  /** Nutrients for the standard amount (one usual portion). */
  nutrients: Nutrients
  isSupplement?: boolean
  favorite?: boolean
}

export interface Fit {
  key: string
  name: string
  kind: FitCandidate['kind']
  /** Multiplier on the standard amount, 0.35..1 in steps of 0.05. */
  scale: number
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  score: number
}

export type FitGoal = 'default' | 'fat_loss' | 'muscle_gain'

const MIN_SCALE = 0.35
const STEP = 0.05
const OVER_DROP = 1.25

export function scaleToFit(standardKcal: number, remainingKcal: number): number {
  if (standardKcal <= 0 || standardKcal <= remainingKcal) return 1
  const stepped = Math.round(remainingKcal / standardKcal / STEP) * STEP
  return Math.min(1, Math.max(MIN_SCALE, Math.round(stepped * 100) / 100))
}

export function suggestFits(candidates: FitCandidate[], remaining: Macros, o: { goal?: FitGoal; limit?: number } = {}): Fit[] {
  if (remaining.kcal <= 0) return []
  const goal = o.goal ?? 'default'
  const out: Fit[] = []
  for (const c of candidates) {
    if (c.isSupplement || !(c.nutrients.kcal > 0)) continue
    const scale = scaleToFit(c.nutrients.kcal, remaining.kcal)
    const kcal = Math.round(c.nutrients.kcal * scale)
    if (kcal > remaining.kcal * OVER_DROP) continue
    const protein = Math.round(c.nutrients.protein_g * scale)
    const carbs = Math.round(c.nutrients.carbs_g * scale)
    const fat = Math.round(c.nutrients.fat_g * scale)
    const ideal = goal === 'fat_loss' ? 0.5 : 1
    const used = kcal / remaining.kcal
    let score = kcal <= remaining.kcal ? 100 - Math.abs(used - ideal) * 100 : 100 - (used - ideal) * 200
    const density = kcal > 0 ? (protein / kcal) * 100 : 0
    if (goal === 'muscle_gain') score += density >= 6 ? 30 : density >= 4 ? 15 : 0
    else if (remaining.protein_g > 0 && protein >= remaining.protein_g * 0.25) score += 15 // closes a real protein gap
    if (goal === 'fat_loss' && kcal <= remaining.kcal * 0.4 && density >= 5) score += 25
    if (kcal > remaining.kcal) score -= 10
    if (c.favorite) score += 10
    if (c.kind === 'usual') score += 5 // eaten before: the one you will actually eat
    out.push({ key: c.key, name: c.name, kind: c.kind, scale, kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, score: Math.round(score * 10) / 10 })
  }
  out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  return out.slice(0, o.limit ?? 5)
}
