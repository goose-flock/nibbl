// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { atwaterKcal, checkPer100, scaleNutrients, sumNutrients } from '../nutrients'
import type { Nutrients } from '../types'

const oats: Nutrients = { kcal: 375, protein_g: 13, carbs_g: 60, fat_g: 7, fiber_g: 10, sugar_g: 1, sat_fat_g: 1.2, sodium_mg: 5 }

describe('scaleNutrients', () => {
  it('scales per-100 values to a quantity', () => {
    const n = scaleNutrients(oats, 100, 40)
    expect(n.kcal).toBe(150)
    expect(n.protein_g).toBe(5.2)
    expect(n.fiber_g).toBe(4)
    expect(n.sodium_mg).toBe(2)
  })
  it('keeps unknown optional values unknown, not zero', () => {
    const n = scaleNutrients({ ...oats, fiber_g: null, sodium_mg: null }, 100, 50)
    expect(n.fiber_g).toBeNull()
    expect(n.sodium_mg).toBeNull()
  })
  it('scales per-serving foods', () => expect(scaleNutrients({ ...oats, kcal: 200 }, 1, 1.5).kcal).toBe(300))
  it('returns zeros for a zero or negative quantity', () => {
    expect(scaleNutrients(oats, 100, 0).kcal).toBe(0)
    expect(scaleNutrients(oats, 100, -5).kcal).toBe(0)
  })
})

describe('sumNutrients', () => {
  it('adds up and tallies unknown optional values', () => {
    const t = sumNutrients([oats, { ...oats, fiber_g: null }, { ...oats, kcal: 100, protein_g: 0.5 }])
    expect(t.kcal).toBe(850)
    expect(t.protein_g).toBe(26.5)
    expect(t.fiber_g).toBe(20)
    expect(t.unknown.fiber_g).toBe(1)
    expect(t.unknown.sugar_g).toBe(0)
    expect(t.count).toBe(3)
  })
  it('is all zeros for nothing', () => {
    const t = sumNutrients([])
    expect(t.kcal).toBe(0)
    expect(t.count).toBe(0)
  })
  it('does not accumulate float noise', () => {
    const t = sumNutrients(Array.from({ length: 10 }, () => ({ ...oats, protein_g: 0.1 })))
    expect(t.protein_g).toBe(1)
  })
})

describe('checkPer100', () => {
  it('accepts plausible foods', () => {
    expect(checkPer100(oats)).toEqual([])
    expect(checkPer100({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null })).toEqual([])
  })
  it('accepts alcohol-heavy drinks via the wide Atwater band only when macros are tiny', () => {
    expect(checkPer100({ kcal: 230, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null })).toEqual([])
  })
  it('flags impossible values', () => {
    expect(checkPer100({ ...oats, kcal: 1200 })).toContain('kcal_too_high')
    expect(checkPer100({ ...oats, protein_g: 60, carbs_g: 60 })).toContain('macros_exceed_mass')
    expect(checkPer100({ ...oats, sugar_g: 70 })).toContain('sugar_exceeds_carbs')
    expect(checkPer100({ ...oats, fat_g: -1 })).toContain('negative')
    expect(checkPer100({ ...oats, kcal: Number.NaN })).toEqual(['not_finite'])
    expect(checkPer100({ ...oats, kcal: 40 })).toContain('kcal_macro_mismatch')
  })
  it('atwater', () => expect(atwaterKcal(oats)).toBe(4 * 13 + 4 * 60 + 9 * 7))
})
