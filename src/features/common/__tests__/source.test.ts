// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import type { FoodDraft } from '../../../domain/types'
import { entrySourceWords, sourceWords } from '../source'

const n = { kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }
const draft = (o: Partial<FoodDraft>): FoodDraft => ({ source: 'custom', name: 'x', baseUnit: 'g', basisAmount: 100, nutrients: n, ...o })
const at = new Date(2025, 10, 12, 10, 0).getTime()

describe('sourceWords', () => {
  it('says where each kind of food comes from', () => {
    expect(sourceWords(draft({ source: 'starter', provenance: { table: 'usda-sr-legacy', fdcId: 1 } }))).toBe('USDA')
    expect(sourceWords(draft({ source: 'starter', provenance: { n: 15 } }))).toBe('Typical of 15 Open Food Facts products')
    expect(sourceWords(draft({ source: 'generic', provenance: { table: 'usda-foundation' } }))).toBe('USDA')
    expect(sourceWords(draft({ source: 'generic', provenance: { table: 'dish' } }))).toBe('Typical home recipe, from USDA ingredients')
    expect(sourceWords(draft({ source: 'custom' }))).toBe('Made by you')
    expect(sourceWords(draft({ source: 'import', provenance: { importedFrom: 'myfitnesspal' } }))).toBe('Imported from MyFitnessPal')
  })

  it('Open Food Facts carries the date it was scanned or saved', () => {
    expect(sourceWords(draft({ source: 'off', provenance: { via: 'barcode', fetchedAt: at } }))).toBe('Open Food Facts · scanned 12 Nov')
    expect(sourceWords(draft({ source: 'off', provenance: { via: 'typed', fetchedAt: at } }))).toBe('Open Food Facts · typed 12 Nov')
    expect(sourceWords(draft({ source: 'off', provenance: { fetchedAt: at } }))).toBe('Open Food Facts · saved 12 Nov')
    expect(sourceWords(draft({ source: 'off' }))).toBe('Open Food Facts')
  })

  it('names the values that are missing, and says when the user edited a copy', () => {
    expect(sourceWords(draft({ source: 'off', complete: false, provenance: { via: 'barcode', fetchedAt: at, missing: ['energy', 'fat'] } }))).toBe('Open Food Facts · scanned 12 Nov · no energy or fat listed')
    expect(sourceWords(draft({ source: 'off', complete: false, provenance: { missing: ['energy', 'protein', 'fat'] } }))).toBe('Open Food Facts · no energy, protein or fat listed')
    expect(sourceWords(draft({ source: 'off', complete: false }))).toBe('Open Food Facts · some values not listed')
    expect(sourceWords(draft({ source: 'custom', provenance: { from: 'generic:usda:170000' } }))).toBe('USDA · edited by you')
  })
})

describe('entrySourceWords', () => {
  it('says an entry came from Recpy, as an estimate', () => {
    expect(entrySourceWords({ source: 'event' }, null)).toBe('From Recpy, an estimate')
  })

  it('keeps "Entered by you" for entries with no food behind them', () => {
    expect(entrySourceWords({ source: 'manual' }, null)).toBe('Entered by you')
  })
})
