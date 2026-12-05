// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import type { Nutrients } from '../../../domain/types'
import { countedLabel, portionLine, prefillAmount, amountText, defaultAmountOf } from '../amount'
import {
  amountOk, byWeight, contextLabel, figureFor, gramChips, missingParagraph, openingMode, openingState, quantityOf, readoutsFor, segmentOptions, slabFor,
  type PortionFood,
} from '../model'

const per100 = (o: Partial<Nutrients> = {}): Nutrients => ({ kcal: 89, protein_g: 1.1, carbs_g: 23, fat_g: 0.3, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null, ...o })
const banana: PortionFood = { name: 'Banana', baseUnit: 'g', basisAmount: 100, nutrients: per100(), portions: [{ label: '1 medium', amount: 118 }, { label: '100 g', amount: 100 }], complete: true }
const muesli: PortionFood = {
  name: 'Muesli crunch', baseUnit: 'g', basisAmount: 100, nutrients: per100({ kcal: 307, protein_g: 10.2, carbs_g: 66.7, fat_g: 0 }), portions: [{ label: '1 bowl', amount: 50 }],
  complete: false, provenance: { missing: ['energy', 'fat'] },
}
const at = new Date(2025, 5, 10, 15, 10).getTime()

describe('segmented options', () => {
  it('Portion · Grams, Millilitres for ml foods, none for servings or foods without portions', () => {
    expect(segmentOptions(banana)?.map((o) => o.label)).toEqual(['Portion', 'Grams'])
    expect(segmentOptions({ ...banana, baseUnit: 'ml' })?.map((o) => o.label)).toEqual(['Portion', 'Millilitres'])
    expect(segmentOptions({ ...banana, baseUnit: 'serving' })).toBeNull()
    expect(segmentOptions({ ...banana, portions: [] })).toBeNull()
  })

  it('a food without portions counts weight; a serving counts servings', () => {
    expect(byWeight({ ...banana, portions: [] }, 'portion', null)).toBe(true)
    expect(byWeight({ ...banana, baseUnit: 'serving' }, 'grams', null)).toBe(false)
    expect(byWeight(banana, 'portion', banana.portions[0])).toBe(false)
    expect(byWeight(banana, 'grams', banana.portions[0])).toBe(true)
    expect(openingMode({ ...banana, portions: [] }, { quantity: 100, portion: null, count: 1 })).toBe('grams')
  })
})

describe('prefill order', () => {
  it('the last amount, else the default portion, else the basis', () => {
    expect(prefillAmount(banana, { quantity: 236, unit: 'g', portionLabel: '1 medium', portionCount: 2 })).toMatchObject({ quantity: 236, count: 2, portion: { label: '1 medium' } })
    expect(prefillAmount(banana, { quantity: 60, unit: 'g', portionLabel: null, portionCount: null })).toEqual({ quantity: 60, portion: null, count: 1 })
    expect(prefillAmount(banana, null)).toMatchObject({ quantity: 118, count: 1, portion: { label: '1 medium' } })
    expect(prefillAmount({ ...banana, portions: [] }, null)).toEqual({ quantity: 100, portion: null, count: 1 })
    expect(defaultAmountOf({ ...banana, baseUnit: 'serving', basisAmount: 1, portions: [] }).quantity).toBe(1)
    // a last amount in another unit is not used
    expect(prefillAmount(banana, { quantity: 2, unit: 'serving', portionLabel: null, portionCount: null }).quantity).toBe(118)
  })

  it('opens in Portion mode for a portion, in Grams when the last amount was typed in grams', () => {
    expect(openingState(banana, null)).toMatchObject({ mode: 'portion', count: 1, portion: { label: '1 medium' } })
    expect(openingState(banana, { quantity: 60, unit: 'g', portionLabel: null, portionCount: null })).toMatchObject({ mode: 'grams', grams: 60 })
  })
})

describe('figure and chips', () => {
  it('Portion mode: the count, and the size as the unit', () => {
    expect(figureFor(banana, 'portion', { quantity: 118, portion: banana.portions[0], count: 1 })).toEqual({ value: '1', unit: 'MEDIUM · 118 G' })
    expect(figureFor(banana, 'portion', { quantity: 59, portion: banana.portions[0], count: 0.5 }).value).toBe('0.5')
  })

  it('a portion that is only its weight reads "1 × 100 G", not one gram', () => {
    const jar = { ...banana, portions: [{ label: '100 g', amount: 100 }] }
    expect(figureFor(jar, 'portion', { quantity: 100, portion: jar.portions[0], count: 1 })).toEqual({ value: '1', unit: '× 100 G' })
  })

  it('Grams mode: the amount and G or ML', () => {
    expect(figureFor(banana, 'grams', { quantity: 60, portion: null, count: 1 })).toEqual({ value: '60', unit: 'G' })
    expect(figureFor({ ...banana, baseUnit: 'ml' }, 'grams', { quantity: 250, portion: null, count: 1 }).unit).toBe('ML')
  })

  it('gram chips: portions and the last amount, de-duplicated, rounded to 5 g, sorted, filled to three', () => {
    expect(gramChips(muesli, 60)).toEqual([50, 60, 100])
    expect(gramChips(banana, 118)).toEqual([50, 100, 120])
  })

  it('gram chips never exceed four and are filled with 50 / 100 / 150', () => {
    expect(gramChips({ ...banana, portions: [] }, null)).toEqual([50, 100, 150])
    const many = { ...banana, portions: [{ label: 'a', amount: 30 }, { label: 'b', amount: 45 }, { label: 'c', amount: 80 }, { label: 'd', amount: 200 }, { label: 'e', amount: 400 }] }
    expect(gramChips(many, 60)).toHaveLength(4)
    expect(gramChips(many, 62)).toContain(60)
  })

  it('quantity follows the mode', () => {
    expect(quantityOf(banana, 'portion', { portion: banana.portions[0], count: 2, grams: 5 })).toBe(236)
    expect(quantityOf(banana, 'grams', { portion: banana.portions[0], count: 2, grams: 60 })).toBe(60)
    expect(quantityOf({ ...banana, baseUnit: 'serving', basisAmount: 1 }, 'portion', { portion: null, count: 1.5, grams: 0 })).toBe(1.5)
    expect(amountOk(0)).toBe(false)
    expect(amountOk(Number.NaN)).toBe(false)
    expect(amountOk(0.5)).toBe(true)
  })
})

describe('readouts and the slab', () => {
  it('banana: 105 kcal, 1.3 / 27 / 0.4 g, slab "Banana · 105 kcal"', () => {
    const r = readoutsFor(banana, 118)
    expect(r).toMatchObject({ kcal: 105, protein: 1.3, carbs: 27.1, fat: 0.4, kcalAtLeast: false })
    expect(slabFor({ name: 'Banana', kcal: 105, atLeast: false, slot: 'snack', at, edit: false, amountOk: true })).toEqual({ label: 'Add to Snack · 15:10', figure: 'Banana · 105 kcal', ready: true })
  })

  it('missing values: "—" for what the pack lacks, "≥" on the kcal, one paragraph that explains (05b)', () => {
    const r = readoutsFor(muesli, 60)
    expect(r).toMatchObject({ kcal: 184, protein: 6.1, carbs: 40, fat: null, kcalAtLeast: true })
    expect(missingParagraph(muesli, 60)).toBe(
      'The pack lists no energy and no fat. 184 kcal is what its protein and carbs add up to, so the real figure is higher. Nibbl shows it as a minimum, never as exact.',
    )
    expect(slabFor({ name: 'Muesli crunch', kcal: r.kcal, atLeast: r.kcalAtLeast, slot: 'breakfast', at: new Date(2025, 5, 10, 8, 5).getTime(), edit: false, amountOk: true }).figure).toBe('Muesli crunch · ≥ 184 kcal')
  })

  it('energy listed but a macro missing: the paragraph says what is left out; nothing missing: no paragraph', () => {
    const f = { ...banana, complete: false, provenance: { missing: ['fat'] } }
    expect(readoutsFor(f, 100)).toMatchObject({ fat: null, kcalAtLeast: false })
    expect(missingParagraph(f, 100)).toContain('The pack lists no fat.')
    expect(missingParagraph(banana, 100)).toBeNull()
  })

  it('a food stored before the missing list existed: an incomplete food shows a zero macro as unknown', () => {
    const legacy = { ...banana, complete: false, nutrients: per100({ fat_g: 0 }) }
    expect(readoutsFor(legacy, 100)).toMatchObject({ fat: null, protein: 1.1 })
  })

  it('edit mode label and an amount of zero', () => {
    expect(slabFor({ name: 'Rice, cooked', kcal: 285, atLeast: false, slot: 'lunch', at: new Date(2025, 5, 10, 12, 35).getTime(), edit: true, amountOk: true })).toEqual({ label: 'Save · Lunch 12:35', figure: 'Rice, cooked · 285 kcal', ready: true })
    expect(slabFor({ name: 'Rice', kcal: 0, atLeast: false, slot: 'lunch', at, edit: false, amountOk: false })).toMatchObject({ figure: 'Enter an amount', ready: false })
    expect(contextLabel('snack', at)).toBe('Snack · 15:10')
  })
})

describe('amount words', () => {
  it('counts portions and says weights', () => {
    expect(countedLabel('1 medium', 1)).toBe('1 medium')
    expect(countedLabel('1 medium', 2)).toBe('2 medium')
    expect(countedLabel('1 slice', 2)).toBe('2 slices')
    expect(countedLabel('1/2 cup', 2)).toBe('1 cup')
    expect(countedLabel('handful', 2)).toBe('2 × handful')
    expect(amountText({ quantity: 25, unit: 'g', portionLabel: null, portionCount: null })).toBe('25 g')
    expect(amountText({ quantity: 2, unit: 'serving', portionLabel: null, portionCount: null })).toBe('2 servings')
    expect(portionLine(banana, { quantity: 118, portion: banana.portions[0], count: 1 })).toBe('1 medium, 118 g')
    expect(portionLine(banana, { quantity: 30, portion: null, count: 1 })).toBe('30 g')
    // a portion that is only its own weight says it once
    const candy = { ...banana, portions: [{ label: '100 g', amount: 100 }] }
    expect(portionLine(candy, { quantity: 100, portion: candy.portions[0], count: 1 })).toBe('100 g')
  })
})
