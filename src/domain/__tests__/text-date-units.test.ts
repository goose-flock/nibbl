// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { addDays, dateRange, dateToString, dayOf, isDateString, startOfDay } from '../date'
import { bigramSimilarity, normalizeName, sentenceCase, singular, textMatchScore, tokens } from '../text'
import { mlToUnit, toBase, unitToMl } from '../units'

describe('text', () => {
  it('normalizes accents, case and punctuation', () => {
    expect(normalizeName('  Crème Brûlée, 100%  ')).toBe('creme brulee 100')
  })
  it('singularises simple plurals', () => {
    expect(singular('apples')).toBe('apple')
    expect(singular('berries')).toBe('berry')
    expect(singular('tomatoes')).toBe('tomato')
    expect(singular('glass')).toBe('glass')
    expect(singular('rice')).toBe('rice')
  })
  it('tokenises', () => expect(tokens('Greek  Yoghurt!')).toEqual(['greek', 'yoghurt']))
  it('scores match quality in order', () => {
    const q = 'ban'
    expect(textMatchScore('Banana', 'banana')).toBe(100)
    expect(textMatchScore('Banana', q)).toBe(80)
    expect(textMatchScore('Dried banana', q)).toBe(70)
    expect(textMatchScore('Plantain bananas', 'tain')).toBe(50)
    expect(textMatchScore('Banana', 'bananna')).toBeGreaterThan(0)
    expect(textMatchScore('Banana', 'bananna')).toBeLessThan(40.001)
    expect(textMatchScore('Cheddar', 'zzz')).toBe(-1)
    expect(textMatchScore('x', '')).toBe(0)
  })
  it('ranks the plain food above "Rice ..." products for its head noun', () => {
    const white = textMatchScore('White rice, cooked', 'rice')
    expect(white).toBeGreaterThan(textMatchScore('Rice cakes', 'rice'))
    expect(white).toBeGreaterThan(textMatchScore('Rice pudding', 'rice'))
    expect(textMatchScore('White rice, cooked', 'rice')).toBeGreaterThan(textMatchScore('White rice, dry', 'rice'))
    // a dish "with rice" is a dish, not a rice; "Banana, raw" keeps the plain prefix score
    expect(textMatchScore('Chicken curry with rice', 'rice')).toBe(70)
    expect(textMatchScore('Banana, raw', 'bana')).toBe(80)
    expect(textMatchScore('Brown rice, dry', 'rices')).toBeGreaterThan(80)
  })
  it('bigram similarity is symmetric and bounded', () => {
    expect(bigramSimilarity('night', 'nacht')).toBeCloseTo(bigramSimilarity('nacht', 'night'))
    expect(bigramSimilarity('a', 'b')).toBe(0)
    expect(bigramSimilarity('same', 'same')).toBe(1)
  })
})

describe('date', () => {
  it('validates real calendar days only', () => {
    expect(isDateString('2024-02-29')).toBe(true)
    expect(isDateString('2023-02-29')).toBe(false)
    expect(isDateString('2024-13-01')).toBe(false)
    expect(isDateString('24-1-1')).toBe(false)
    expect(isDateString(20240101)).toBe(false)
  })
  it('adds days across months and DST', () => {
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01')
    expect(addDays('2024-03-31', 1)).toBe('2024-04-01')
    expect(addDays('2024-01-01', -1)).toBe('2023-12-31')
    expect(addDays('2024-10-27', 1)).toBe('2024-10-28')
  })
  it('ranges are inclusive', () => expect(dateRange('2024-01-30', '2024-02-02')).toEqual(['2024-01-30', '2024-01-31', '2024-02-01', '2024-02-02']))
  it('uses the local day', () => {
    const d = new Date(2024, 4, 5, 23, 59)
    expect(dateToString(d)).toBe('2024-05-05')
    expect(dayOf(d.getTime())).toBe('2024-05-05')
    expect(startOfDay('2024-05-05')).toBe(new Date(2024, 4, 5).getTime())
  })
})

describe('units', () => {
  it('converts water units both ways', () => {
    expect(mlToUnit(500, 'glasses')).toBe(2)
    expect(mlToUnit(500, 'ml')).toBe(500)
    expect(mlToUnit(296, 'oz')).toBeCloseTo(10, 0)
    expect(unitToMl(2, 'glasses')).toBe(500)
    expect(unitToMl(10, 'oz')).toBe(296)
  })
  it('converts plain masses and volumes, refuses counts', () => {
    expect(toBase(2, 'kg')).toEqual({ amount: 2000, unit: 'g' })
    expect(toBase(1, 'lb')?.amount).toBeCloseTo(453.592)
    expect(toBase(33, 'cl')).toEqual({ amount: 330, unit: 'ml' })
    expect(toBase(1, 'l')).toEqual({ amount: 1000, unit: 'ml' })
    expect(toBase(2, 'slice')).toBeUndefined()
    expect(toBase(-1, 'g')).toBeUndefined()
  })
})

describe('search ranking words', () => {
  it('"oat meal" finds oats and oatmeal, not meatballs', () => {
    expect(textMatchScore('Oats, rolled', 'oat meal')).toBeGreaterThan(70)
    expect(textMatchScore('Oat meal with raisins', 'oat meal')).toBeGreaterThan(70)
    expect(textMatchScore('Meatballs', 'meal')).toBeLessThan(0)
    expect(textMatchScore('Oat milk', 'oat meal')).toBeLessThan(0)
  })
  it('whole words beat word starts', () => {
    expect(textMatchScore('Brown rice flour', 'rice flour')).toBeGreaterThan(textMatchScore('Brown ricefield flour', 'rice flour'))
  })
})

describe('sentenceCase', () => {
  it('Title Case and CAPITAL names become sentence case; mixed names stay', () => {
    expect(sentenceCase('Oat Meal With Raisins')).toBe('Oat meal with raisins')
    expect(sentenceCase('GREEK YOGURT')).toBe('Greek yogurt')
    expect(sentenceCase('Oats')).toBe('Oats')
    expect(sentenceCase('Chicken tikka')).toBe('Chicken tikka')
    expect(sentenceCase('iPhone cake')).toBe('iPhone cake')
    expect(sentenceCase('BBQ Chicken Wings')).toBe('BBQ chicken wings')
    expect(sentenceCase('UHT Whole Milk')).toBe('UHT whole milk')
  })
})
