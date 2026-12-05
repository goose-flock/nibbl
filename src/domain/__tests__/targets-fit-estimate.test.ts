// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { estimateTarget, estimateWaterMl, isUsableProfile, maintenanceKcal, type Profile } from '../estimate'
import { scaleToFit, suggestFits, type FitCandidate } from '../fit'
import { combineTarget, remaining, type Adjustment } from '../targets'
import type { Nutrients, Target } from '../types'

const base: Target = { kcal: 2400, protein_g: 140, carbs_g: 280, fat_g: 70, water_ml: 2500 }
const adj = (o: Partial<Adjustment>): Adjustment => ({
  id: 'a', date: '2025-06-10', source: 'repr', sourceRef: 's', kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, water_ml: 0, reason: '', context: {}, ...o,
})

describe('combineTarget', () => {
  it('is null without a base', () => expect(combineTarget(null, [adj({ kcal: 200 })]).total).toBeNull())
  it('adds adjustments to the base', () => {
    const e = combineTarget(base, [adj({ kcal: 200, protein_g: 10, water_ml: 500 }), adj({ id: 'b', kcal: 100 })])
    expect(e.total).toEqual({ kcal: 2700, protein_g: 150, carbs_g: 280, fat_g: 70, water_ml: 3000 })
    expect(e.adjustedBy.kcal).toBe(300)
  })
  it('never goes below zero', () => expect(combineTarget(base, [adj({ kcal: -9999 })]).total?.kcal).toBe(0))
})

describe('remaining', () => {
  it('subtracts what was eaten', () => {
    const r = remaining(base, { kcal: 1500, protein_g: 90, carbs_g: 150, fat_g: 40 }, 1000)
    expect(r).toMatchObject({ kcal: 900, protein_g: 50, carbs_g: 130, fat_g: 30, water_ml: 1500, over: false, used: 0.63 })
  })
  it('goes negative and flags over', () => {
    const r = remaining(base, { kcal: 2600, protein_g: 0, carbs_g: 0, fat_g: 0 })
    expect(r.kcal).toBe(-200)
    expect(r.over).toBe(true)
  })
  it('handles a zero target', () => expect(remaining({ ...base, kcal: 0 }, { kcal: 100, protein_g: 0, carbs_g: 0, fat_g: 0 }).used).toBe(0))
})

const n = (kcal: number, protein_g: number, carbs_g = 0, fat_g = 0): Nutrients => ({ kcal, protein_g, carbs_g, fat_g, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null })
const cand = (key: string, nutrients: Nutrients, extra: Partial<FitCandidate> = {}): FitCandidate => ({ key, name: key, kind: 'food', nutrients, ...extra })

describe('suggestFits', () => {
  it('scales a big portion down to what is left, within limits', () => {
    expect(scaleToFit(800, 400)).toBe(0.5)
    expect(scaleToFit(800, 100)).toBe(0.35)
    expect(scaleToFit(300, 400)).toBe(1)
    expect(scaleToFit(0, 400)).toBe(1)
  })
  it('suggests nothing when the day is spent', () => expect(suggestFits([cand('a', n(200, 10))], { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 })).toEqual([]))
  it('prefers foods that close a protein gap and usual foods', () => {
    const list = suggestFits(
      [cand('cake', n(300, 3, 40, 12)), cand('yogurt', n(280, 28, 20, 8)), cand('toast', n(300, 3, 40, 12), { kind: 'usual' })],
      { kcal: 400, protein_g: 40, carbs_g: 50, fat_g: 20 },
    )
    expect(list[0].key).toBe('yogurt')
    expect(list.map((x) => x.key)).toContain('toast')
    expect(list.findIndex((x) => x.key === 'toast')).toBeLessThan(list.findIndex((x) => x.key === 'cake'))
  })
  it('drops supplements, zero-energy items and things far over budget', () => {
    const list = suggestFits(
      [cand('pill', n(5, 0), { isSupplement: true }), cand('water', n(0, 0)), cand('feast', n(2000, 80))],
      { kcal: 300, protein_g: 20, carbs_g: 20, fat_g: 10 },
    )
    // feast scales to 0.35 of 2000 = 700 > 1.25 x 300, so it is dropped as well
    expect(list).toEqual([])
  })
  it('fat loss prefers light high-protein choices', () => {
    const list = suggestFits([cand('skyr', n(100, 17)), cand('pasta', n(400, 12, 80, 2))], { kcal: 500, protein_g: 40, carbs_g: 50, fat_g: 20 }, { goal: 'fat_loss' })
    expect(list[0].key).toBe('skyr')
  })
  it('respects the limit', () => {
    const many = Array.from({ length: 10 }, (_, i) => cand(`f${i}`, n(100 + i, 5)))
    expect(suggestFits(many, { kcal: 600, protein_g: 40, carbs_g: 0, fat_g: 0 }, { limit: 3 })).toHaveLength(3)
  })
})

describe('estimateTarget', () => {
  const p: Profile = { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 'moderate' }
  it('computes maintenance with Mifflin-St Jeor', () => expect(Math.round(maintenanceKcal(p))).toBe(Math.round((10 * 80 + 6.25 * 180 - 5 * 30 + 5) * 1.55)))
  it('maintain keeps energy, fat loss lowers it, muscle gain raises it', () => {
    const m = estimateTarget(p, 'maintain')
    expect(estimateTarget(p, 'fat_loss', 'balanced').kcal).toBeLessThan(m.kcal)
    expect(estimateTarget(p, 'muscle_gain', 'balanced').kcal).toBeGreaterThan(m.kcal)
  })
  it('macros add back up to the energy target (within rounding)', () => {
    const t = estimateTarget(p, 'maintain')
    expect(Math.abs(4 * t.protein_g + 4 * t.carbs_g + 9 * t.fat_g - t.kcal)).toBeLessThan(40)
    expect(t.kcal % 50).toBe(0)
  })
  it('clamps to sane bounds', () => {
    expect(estimateTarget({ ...p, sex: 'female', age: 90, heightCm: 140, weightKg: 35, activityLevel: 'sedentary' }, 'fat_loss', 'precise').kcal).toBe(1200)
  })
  it('estimates water by weight and validates profiles', () => {
    expect(estimateWaterMl({ weightKg: 80 })).toBe(2800)
    expect(estimateWaterMl({ weightKg: 30 })).toBe(1500)
    expect(isUsableProfile(p)).toBe(true)
    expect(isUsableProfile({ ...p, age: 0 })).toBe(false)
    expect(isUsableProfile(null)).toBe(false)
  })
})

describe('macros at a low calorie target', () => {
  it('protein and fat are scaled down so they never exceed the energy', async () => {
    const { fitProteinFat, estimateTarget } = await import('../estimate')
    const f = fitProteinFat(1000, 165, 50)
    expect(f.protein * 4 + f.fat * 9).toBeLessThanOrEqual(1000 * 0.85 + 20)
    expect(fitProteinFat(2000, 100, 60)).toEqual({ protein: 100, fat: 60 })
    const t = estimateTarget({ sex: 'female', age: 40, heightCm: 150, weightKg: 82, activityLevel: 'sedentary' }, 'fat_loss')
    expect(t.protein_g * 4 + t.fat_g * 9).toBeLessThanOrEqual(t.kcal)
  })
})
