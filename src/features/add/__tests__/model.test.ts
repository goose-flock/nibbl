// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import type { SearchResult } from '../../../data/off/search'
import type { SavedMeal } from '../../../data/repo/savedMeal'
import type { FoodDraft } from '../../../domain/types'
import type { UsualFood } from '../../../domain/usual'
import { OFFLINE_TEXT, addedCounter, offBlockOf, openingList, quickAddOf, rateLimitText, resultLine2, rowFromResult } from '../model'

const n = { kcal: 89, protein_g: 1.1, carbs_g: 23, fat_g: 0.3, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }
const usual = (key: string): UsualFood => ({
  key, foodId: key, name: key, brand: null, uses: 3, lastLoggedAt: 1, lastSlot: 'snack', quantity: 100, unit: 'g', portionLabel: null, portionCount: null, kcal: 100, nutrients: n, score: 1,
})
const meal = (id: string, favorite: boolean): SavedMeal => ({ id, name: id, defaultSlot: null, favorite, items: [{ id: 'i', position: 0, foodId: null, name: 'Oats', brand: null, quantity: 1, unit: 'serving', portionLabel: null, portionCount: null, nutrients: n, isSupplement: false }], totals: { kcal: 300 } as never })
const result = (o: Partial<SearchResult> & { draft: FoodDraft }): SearchResult => ({ key: 'k', origin: 'starter', food: null, score: 80, uses: 0, last: null, ...o })
const banana: FoodDraft = { source: 'starter', sourceId: 'banana', name: 'Banana', baseUnit: 'g', basisAmount: 100, nutrients: n, portions: [{ label: '1 medium', amount: 118 }, { label: '100 g', amount: 100 }], complete: true }

describe('opening list', () => {
  it('sections in order: usual (3), recent (5, not already shown), meals (favourites first), common', () => {
    const u = ['a', 'b', 'c', 'd'].map(usual)
    const r = ['c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map(usual)
    const l = openingList({ usual: u, recent: r, meals: [meal('Zed', false), meal('Mid', true), meal('Abe', false)] })
    expect(l.sections.map((s) => s.id)).toEqual(['usual', 'recent', 'meals', 'common'])
    expect(l.usual.map((x) => x.key)).toEqual(['a', 'b', 'c'])
    expect(l.recent.map((x) => x.key)).toEqual(['d', 'e', 'f', 'g', 'h']) // c is already shown; d belongs to recent
    expect(l.meals.map((m) => m.name)).toEqual(['Mid', 'Abe', 'Zed'])
  })

  it('never empty: a fresh install shows the common foods; meals are absent when there are none', () => {
    const l = openingList({ usual: [], recent: [], meals: [] })
    expect(l.sections.map((s) => s.id)).toEqual(['common'])
  })
})

describe('result rows', () => {
  it('a starter food: prefill is 1 medium · 118 g, 105 kcal', () => {
    const row = rowFromResult(result({ draft: banana }))
    expect(row).toMatchObject({ name: 'Banana', line2: '1 medium, 118 g', kcal: 105, atLeast: false })
  })

  it('the last amount is the prefill', () => {
    const row = rowFromResult(result({ draft: banana, last: { quantity: 236, unit: 'g', portionLabel: '1 medium', portionCount: 2 } }))
    expect(row.kcal).toBe(210)
    expect(row.line2).toBe('2 medium, 236 g')
  })

  it('OFF rows say so; saved ones carry the date; dishes say "Typical home recipe"; unknown energy is a minimum', () => {
    const off: FoodDraft = { ...banana, source: 'off', name: 'Banana and oat bar', portions: [{ label: '1 bar', amount: 40 }], provenance: { missing: ['energy'] } }
    const r = result({ draft: off, origin: 'off-cache' })
    expect(resultLine2(r, rowFromResult(r).amount)).toBe('1 bar, 40 g · Open Food Facts')
    expect(rowFromResult(r).atLeast).toBe(true)
    const dish: FoodDraft = { ...banana, source: 'generic', name: 'Goulash', portions: [{ label: '1 bowl', amount: 350 }], provenance: { table: 'dish' } }
    expect(rowFromResult(result({ draft: dish, origin: 'generic' })).line2).toBe('1 bowl, 350 g · Typical home recipe')
  })
})

describe('the Open Food Facts block', () => {
  const base = { query: 'bana', lookupsOn: true, needsOnline: true, status: 'idle' as const, error: null, hasLocal: true }

  it('asks first, naming the word it would send', () => {
    expect(offBlockOf(base)).toEqual({ kind: 'ask', title: 'Search Open Food Facts', note: 'Sends the word “bana” to their server. Nothing else.', action: 'Search' })
  })

  it('only when the local answer is thin and lookups are on', () => {
    expect(offBlockOf({ ...base, needsOnline: false })).toEqual({ kind: 'none' })
    expect(offBlockOf({ ...base, query: '  ' })).toEqual({ kind: 'none' })
    expect(offBlockOf({ ...base, lookupsOn: false })).toEqual({ kind: 'none' })
  })

  it('lookups off and nothing local: a quiet line', () => {
    expect(offBlockOf({ ...base, lookupsOn: false, hasLocal: false })).toEqual({ kind: 'off-quiet', text: 'Online lookups are off (You)' })
  })

  it('while it runs, and when it answered', () => {
    expect(offBlockOf({ ...base, status: 'searching' })).toEqual({ kind: 'searching', text: 'Searching Open Food Facts…' })
    expect(offBlockOf({ ...base, status: 'used' })).toEqual({ kind: 'none' })
  })

  it('offline: network and timeout errors give the OFFLINE block', () => {
    for (const kind of ['network', 'timeout']) {
      expect(offBlockOf({ ...base, status: 'failed', error: { kind } })).toEqual({ kind: 'offline', title: 'Offline', text: OFFLINE_TEXT })
    }
    expect(OFFLINE_TEXT).toContain('New barcodes need a connection.')
  })

  it('rate limit: the seconds come from retryAfterMs', () => {
    expect(offBlockOf({ ...base, status: 'failed', error: { kind: 'rate_limited', retryAfterMs: 39_200 } })).toEqual({ kind: 'rate', text: 'Open Food Facts asks apps to slow down. Try again in 40 s.' })
    expect(rateLimitText(1)).toContain('1 s')
  })
})

describe('quick add', () => {
  it('needs calories above zero; macros are optional', () => {
    expect(quickAddOf({ kcal: null, protein: null, carbs: null, fat: null, name: '' })).toMatchObject({ ok: false, slab: 'Enter calories' })
    expect(quickAddOf({ kcal: 0, protein: null, carbs: null, fat: null, name: '' }).ok).toBe(false)
    const r = quickAddOf({ kcal: 300, protein: 10, carbs: null, fat: null, name: '  ' })
    expect(r).toMatchObject({ ok: true, name: 'Quick add', slab: 'Log 300 kcal' })
    if (r.ok) expect(r.nutrients).toMatchObject({ kcal: 300, protein_g: 10, carbs_g: 0, fat_g: 0 })
  })

  it('refuses a number that is surely a typo and negative grams', () => {
    expect(quickAddOf({ kcal: 50_000, protein: null, carbs: null, fat: null, name: '' }).ok).toBe(false)
    expect(quickAddOf({ kcal: 300, protein: -1, carbs: null, fat: null, name: '' }).ok).toBe(false)
    expect(quickAddOf({ kcal: 1500, protein: null, carbs: null, fat: null, name: 'Dinner out' })).toMatchObject({ slab: 'Log 1,500 kcal', name: 'Dinner out' })
  })
})

describe('added counter', () => {
  it('2 ADDED · 315 KCAL after "+", nothing before', () => {
    expect(addedCounter(0, 0)).toBeNull()
    expect(addedCounter(2, 315)).toBe('2 added · 315 kcal')
  })
})
