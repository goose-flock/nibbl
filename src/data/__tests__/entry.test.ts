// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { defaultAmount, EntryError } from '../repo/entry'
import { DAY, drafts, setup } from './helpers'
import type { FoodDraft } from '../../domain/types'

async function withFoods() {
  const c = await setup()
  const oats = await c.repos.foods.create(drafts.oats as FoodDraft)
  const milk = await c.repos.foods.create(drafts.milk as FoodDraft)
  const bar = await c.repos.foods.create(drafts.bar as FoodDraft)
  return { ...c, oats, milk, bar }
}

describe('EntryRepo.logFood', () => {
  it('computes macros from the food and the quantity and snapshots the name', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 80 })
    expect(e.nutrients.kcal).toBe(300)
    expect(e.nutrients.protein_g).toBe(10.4)
    expect(e.unit).toBe('g')
    expect(e.name).toBe('Oats')
    await repos.foods.update(oats.id, { name: 'Renamed' })
    expect((await repos.entries.get(e.id))?.name).toBe('Oats')
  })

  it('logs by portion and count', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, portion: oats.portions[0], count: 2 })
    expect(e.quantity).toBe(80)
    expect(e.portionLabel).toBe('1 bowl')
    expect(e.portionCount).toBe(2)
    expect(e.nutrients.kcal).toBe(300)
  })

  it('defaults to the first portion, else 100 g, else one serving', async () => {
    const { oats, milk, bar } = await withFoods()
    expect(defaultAmount(oats).quantity).toBe(40)
    expect(defaultAmount({ ...oats, portions: [] }).quantity).toBe(100)
    expect(defaultAmount(bar).quantity).toBe(1)
    expect(defaultAmount(milk).portion?.label).toBe('1 glass')
  })

  it('logs a serving-based food', async () => {
    const { repos, bar } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: bar, quantity: 2 })
    expect(e.nutrients.kcal).toBe(400)
    expect(e.unit).toBe('serving')
  })

  it('rejects bad input', async () => {
    const { repos, oats } = await withFoods()
    await expect(repos.entries.logFood({ date: '2025-02-30', slot: 'lunch', food: oats, quantity: 1 })).rejects.toBeInstanceOf(EntryError)
    await expect(repos.entries.logFood({ date: '2025-06-10', slot: 'brunch' as never, food: oats, quantity: 1 })).rejects.toBeInstanceOf(EntryError)
    await expect(repos.entries.logFood({ date: '2025-06-10', slot: 'lunch', food: oats, quantity: 0 })).rejects.toBeInstanceOf(EntryError)
    await expect(repos.entries.logFood({ date: '2025-06-10', slot: 'lunch', food: oats, quantity: Number.NaN })).rejects.toBeInstanceOf(EntryError)
  })
})

describe('EntryRepo.update / remove / restore', () => {
  it('rescales nutrients from the entry itself, even after the food is deleted', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 40 })
    await repos.foods.remove(oats.id)
    const u = await repos.entries.update(e.id, { quantity: 100 })
    expect(u.nutrients.kcal).toBe(375)
    expect(u.quantity).toBe(100)
  })

  it('changing the portion count rescales and keeps the label', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, portion: oats.portions[0], count: 1 })
    const u = await repos.entries.update(e.id, { count: 3 })
    expect(u.quantity).toBe(120)
    expect(u.portionLabel).toBe('1 bowl')
    expect(u.nutrients.kcal).toBe(450)
  })

  it('moves an entry to another slot/day', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats })
    const u = await repos.entries.update(e.id, { slot: 'snack', date: '2025-06-11' })
    expect([u.slot, u.date]).toEqual(['snack', '2025-06-11'])
    expect(await repos.entries.listByDate('2025-06-10')).toHaveLength(0)
  })

  it('removes and restores (undo)', async () => {
    const { repos, oats } = await withFoods()
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats })
    expect(await repos.entries.remove(e.id)).toBe(true)
    expect(await repos.entries.listByDate('2025-06-10')).toHaveLength(0)
    expect(await repos.entries.restore(e.id)).toBe(true)
    expect(await repos.entries.listByDate('2025-06-10')).toHaveLength(1)
    expect(await repos.entries.restore(e.id)).toBe(false)
  })
})

describe('EntryRepo totals', () => {
  it('sums a day, by slot and over a range', async () => {
    const { repos, oats, milk } = await withFoods()
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 40 })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: milk, quantity: 200 })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'dinner', food: oats, quantity: 100 })
    await repos.entries.logFood({ date: '2025-06-11', slot: 'dinner', food: oats, quantity: 100 })
    const t = await repos.entries.totals('2025-06-10')
    expect(t.kcal).toBe(150 + 94 + 375)
    expect(t.unknown.fiber_g).toBe(1) // milk has no fibre value
    const bySlot = await repos.entries.totalsBySlot('2025-06-10')
    expect(bySlot.breakfast.kcal).toBe(244)
    expect(bySlot.lunch.kcal).toBe(0)
    const range = await repos.entries.dailyTotals('2025-06-10', '2025-06-12')
    expect(range.map((r) => [r.date, r.totals.kcal])).toEqual([['2025-06-10', 619], ['2025-06-11', 375]])
  })
})

describe('EntryRepo recents, usual and prefill', () => {
  it('returns usual foods ranked, each carrying the last amount', async () => {
    const { repos, oats, milk, bar, t0 } = await withFoods()
    for (let i = 0; i < 4; i++) await repos.entries.logFood({ date: '2025-06-0' + (i + 1), slot: 'breakfast', food: oats, quantity: 50 + i, loggedAt: t0 - (10 - i) * DAY })
    await repos.entries.logFood({ date: '2025-06-09', slot: 'snack', food: bar, quantity: 1, loggedAt: t0 - DAY })
    await repos.entries.logFood({ date: '2025-06-09', slot: 'breakfast', food: milk, quantity: 250, loggedAt: t0 - DAY })
    const usual = await repos.entries.usual({ slot: 'breakfast' })
    expect(usual.map((u) => u.name)).toEqual(['Oats', 'Milk', 'Protein bar'])
    expect(usual[0]).toMatchObject({ uses: 4, quantity: 53, unit: 'g' })
  })

  it('recent lists distinct foods newest first', async () => {
    const { repos, oats, milk, t0 } = await withFoods()
    await repos.entries.logFood({ date: '2025-06-01', slot: 'lunch', food: oats, loggedAt: t0 - 5 * DAY })
    await repos.entries.logFood({ date: '2025-06-02', slot: 'lunch', food: milk, loggedAt: t0 - 3 * DAY })
    await repos.entries.logFood({ date: '2025-06-03', slot: 'lunch', food: oats, loggedAt: t0 - 1 * DAY })
    expect((await repos.entries.recent()).map((r) => r.name)).toEqual(['Oats', 'Milk'])
  })

  it('ignores supplements and finds nothing on a fresh install', async () => {
    const { repos } = await setup()
    expect(await repos.entries.usual()).toEqual([])
    const f = await repos.foods.create({ ...drafts.bar, name: 'Creatine', isSupplement: true } as FoodDraft)
    await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: f })
    expect(await repos.entries.usual()).toEqual([])
  })

  it('lastFor returns the newest entry of a food', async () => {
    const { repos, oats, t0 } = await withFoods()
    await repos.entries.logFood({ date: '2025-06-01', slot: 'lunch', food: oats, quantity: 30, loggedAt: t0 - 5 * DAY })
    await repos.entries.logFood({ date: '2025-06-03', slot: 'lunch', food: oats, quantity: 70, loggedAt: t0 - 1 * DAY })
    expect((await repos.entries.lastFor(oats.id))?.quantity).toBe(70)
    expect(await repos.entries.lastFor('nope')).toBeNull()
  })
})

describe('EntryRepo copy', () => {
  it('copies one entry and a whole day (or a slot)', async () => {
    const { repos, oats, milk } = await withFoods()
    const a = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'dinner', food: milk, quantity: 200 })
    const one = await repos.entries.copyEntry(a.id, { date: '2025-06-11', slot: 'snack' })
    expect([one.slot, one.source, one.nutrients.kcal]).toEqual(['snack', 'copy', 188])
    expect(await repos.entries.copyDay('2025-06-10', '2025-06-12')).toHaveLength(2)
    expect(await repos.entries.copyDay('2025-06-10', '2025-06-13', 'dinner')).toHaveLength(1)
    expect(await repos.entries.copyDay('2025-01-01', '2025-06-14')).toEqual([])
  })
})

describe('water', () => {
  it('adds, totals, lists, undoes', async () => {
    const { repos } = await setup()
    await repos.entries.addWater(250, '2025-06-10')
    await repos.entries.addWater(500, '2025-06-10')
    await repos.entries.addWater(330, '2025-06-11')
    expect(await repos.entries.waterTotal('2025-06-10')).toBe(750)
    expect((await repos.entries.listWater('2025-06-10')).map((w) => w.ml)).toEqual([250, 500])
    expect(await repos.entries.undoWater('2025-06-10')).toBe(true)
    expect(await repos.entries.waterTotal('2025-06-10')).toBe(250)
    expect(await repos.entries.undoWater('2025-01-01')).toBe(false)
  })
  it('rejects silly amounts', async () => {
    const { repos } = await setup()
    await expect(repos.entries.addWater(0)).rejects.toBeInstanceOf(EntryError)
    await expect(repos.entries.addWater(6000)).rejects.toBeInstanceOf(EntryError)
    await expect(repos.entries.addWater(250, 'yesterday')).rejects.toBeInstanceOf(EntryError)
  })
})

describe('an unnamed quick add is not a usual food', () => {
  it('stays out of usual and recent; a named one stays in', async () => {
    const { repos } = await setup()
    const n = { kcal: 90, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }
    await repos.entries.logRaw({ date: '2025-06-10', slot: 'lunch', name: 'Quick add', nutrients: n, source: 'manual' })
    await repos.entries.logRaw({ date: '2025-06-10', slot: 'lunch', name: 'Pub lunch', nutrients: n, source: 'manual' })
    expect((await repos.entries.usual({ limit: 10 })).map((u) => u.name)).toEqual(['Pub lunch'])
    expect((await repos.entries.recent(10)).map((u) => u.name)).toEqual(['Pub lunch'])
  })
})
