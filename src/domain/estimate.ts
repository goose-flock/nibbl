// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { safeFloorKcal } from './floor'
import type { Target } from './types'

export type Sex = 'female' | 'male'
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active'
export type Goal = 'maintain' | 'fat_loss' | 'muscle_gain' | 'performance'
export type Strictness = 'gentle' | 'balanced' | 'precise'

export interface Profile {
  sex: Sex
  age: number
  heightCm: number
  weightKg: number
  activityLevel: ActivityLevel
}

const ACTIVITY: Record<ActivityLevel, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 }
const CAL_ADJ: Record<Goal, Record<Strictness, number>> = {
  maintain: { gentle: 0, balanced: 0, precise: 0 },
  fat_loss: { gentle: -0.1, balanced: -0.15, precise: -0.2 },
  muscle_gain: { gentle: 0.05, balanced: 0.1, precise: 0.12 },
  performance: { gentle: 0.03, balanced: 0.06, precise: 0.08 },
}
const PROTEIN_PER_KG: Record<Goal, Record<Strictness, number>> = {
  maintain: { gentle: 1.6, balanced: 1.8, precise: 2 },
  fat_loss: { gentle: 1.8, balanced: 2, precise: 2.2 },
  muscle_gain: { gentle: 1.8, balanced: 2, precise: 2.2 },
  performance: { gentle: 1.7, balanced: 1.9, precise: 2.1 },
}
const FAT_SHARE: Record<Goal, Record<Strictness, number>> = {
  maintain: { gentle: 0.28, balanced: 0.27, precise: 0.26 },
  fat_loss: { gentle: 0.27, balanced: 0.25, precise: 0.24 },
  muscle_gain: { gentle: 0.28, balanced: 0.27, precise: 0.26 },
  performance: { gentle: 0.25, balanced: 0.24, precise: 0.23 },
}

/** Protein is capped near 1.6 g per kg of body weight: more is rarely needed and at a low target it crowds out everything else. */
export const PROTEIN_CAP_PER_KG = 1.6

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
const roundTo = (v: number, step: number) => Math.round(v / step) * step

export function isUsableProfile(p: Partial<Profile> | null | undefined): p is Profile {
  return !!p && (p.sex === 'male' || p.sex === 'female') && !!p.activityLevel && p.activityLevel in ACTIVITY &&
    (p.age ?? 0) > 0 && (p.heightCm ?? 0) > 0 && (p.weightKg ?? 0) > 0
}

/** Mifflin-St Jeor x activity factor (kcal per day). Ported from Nibbl 1. */
export function maintenanceKcal(p: Profile): number {
  const bmr = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + (p.sex === 'male' ? 5 : -161)
  return bmr * ACTIVITY[p.activityLevel]
}

export function estimateWaterMl(p: Pick<Profile, 'weightKg'>): number {
  return roundTo(clamp(p.weightKg * 35, 1500, 4000), 100)
}

/**
 * At a low calorie target the per-kg protein and the minimum fat can add up to more than the target itself (1,000 kcal
 * with 165 g protein). Both are then scaled down together so they take at most 85 % of the energy and carbs keep the rest.
 */
export function fitProteinFat(kcal: number, protein: number, fat: number): { protein: number; fat: number } {
  const used = protein * 4 + fat * 9
  const room = kcal * 0.85
  if (used <= room || used <= 0) return { protein, fat }
  const f = room / used
  return { protein: roundTo(protein * f, 5), fat: roundTo(fat * f, 5) }
}

/** Starting targets from a body profile and a goal. Rounded to friendly numbers (50 kcal, 5 g). */
export function estimateTarget(p: Profile, goal: Goal = 'maintain', strictness: Strictness = 'balanced'): Target {
  // The estimate itself never goes below the safe minimum for the person's sex (src/domain/floor.ts).
  const kcal = roundTo(clamp(maintenanceKcal(p) * (1 + CAL_ADJ[goal][strictness]), safeFloorKcal(p.sex), 4500), 50)
  const wanted = roundTo(Math.min(p.weightKg * PROTEIN_PER_KG[goal][strictness], p.weightKg * PROTEIN_CAP_PER_KG), 5)
  const wantedFat = Math.max(roundTo(p.weightKg * 0.6, 5), roundTo((kcal * FAT_SHARE[goal][strictness]) / 9, 5))
  const { protein, fat } = fitProteinFat(kcal, wanted, wantedFat)
  const carbs = roundTo(Math.max(kcal - protein * 4 - fat * 9, 0) / 4, 5)
  return { kcal, protein_g: protein, carbs_g: carbs, fat_g: fat, water_ml: estimateWaterMl(p) }
}

/** The target a fresh install starts with before the user answers anything. */
export const FALLBACK_TARGET: Target = { kcal: 2000, protein_g: 100, carbs_g: 250, fat_g: 65, water_ml: 2000 }
