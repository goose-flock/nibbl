// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { rankUsual, slotForTime, usageKey, type UsageRow } from '../usual'
import type { Nutrients } from '../types'

const DAY = 86_400_000
const now = new Date(2025, 5, 10, 12).getTime()
const nut = (kcal: number): Nutrients => ({ kcal, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null })
const row = (o: Partial<UsageRow> & { name: string }): UsageRow => ({
  foodId: null, brand: null, slot: 'breakfast', loggedAt: now - DAY, quantity: 100, unit: 'g', portionLabel: null, portionCount: null, nutrients: nut(100), ...o,
})

describe('slotForTime', () => {
  const at = (h: number) => new Date(2025, 5, 10, h).getTime()
  it('maps the clock to a slot', () => {
    expect(slotForTime(at(8))).toBe('breakfast')
    expect(slotForTime(at(12))).toBe('lunch')
    expect(slotForTime(at(16))).toBe('snack')
    expect(slotForTime(at(19))).toBe('dinner')
    expect(slotForTime(at(23))).toBe('snack')
    expect(slotForTime(at(3))).toBe('snack')
  })
})

describe('rankUsual', () => {
  it('ranks frequent and recent foods first', () => {
    const rows = [
      row({ name: 'Oats', foodId: 'a', loggedAt: now - 1 * DAY }),
      row({ name: 'Oats', foodId: 'a', loggedAt: now - 2 * DAY }),
      row({ name: 'Oats', foodId: 'a', loggedAt: now - 3 * DAY }),
      row({ name: 'Cake', foodId: 'b', loggedAt: now - 1 * DAY }),
      row({ name: 'Old favourite', foodId: 'c', loggedAt: now - 80 * DAY }),
    ]
    expect(rankUsual(rows, { now }).map((r) => r.name)).toEqual(['Oats', 'Cake', 'Old favourite'])
  })
  it('prefers foods eaten in the same slot', () => {
    const rows = [row({ name: 'Porridge', foodId: 'p', slot: 'breakfast' }), row({ name: 'Pasta', foodId: 'q', slot: 'dinner', loggedAt: now - 0.5 * DAY })]
    expect(rankUsual(rows, { now, slot: 'dinner' })[0].name).toBe('Pasta')
    expect(rankUsual(rows, { now, slot: 'breakfast' })[0].name).toBe('Porridge')
  })
  it('prefills with what was eaten last time', () => {
    const rows = [
      row({ name: 'Rice', foodId: 'r', quantity: 150, loggedAt: now - 5 * DAY, nutrients: nut(195) }),
      row({ name: 'Rice', foodId: 'r', quantity: 220, loggedAt: now - 1 * DAY, nutrients: nut(286), portionLabel: '1 bowl', portionCount: 1 }),
    ]
    const [r] = rankUsual(rows, { now })
    expect(r).toMatchObject({ uses: 2, quantity: 220, kcal: 286, portionLabel: '1 bowl' })
  })
  it('groups entries without a food row by name and brand', () => {
    const rows = [row({ name: 'Granola', brand: 'X' }), row({ name: 'granola', brand: 'x' }), row({ name: 'Granola', brand: 'Y' })]
    expect(rankUsual(rows, { now })).toHaveLength(2)
    expect(usageKey(rows[0])).toBe(usageKey(rows[1]))
  })
  it('honours the limit and handles no rows', () => {
    expect(rankUsual([], { now })).toEqual([])
    const many = Array.from({ length: 30 }, (_, i) => row({ name: `F${i}`, foodId: `${i}` }))
    expect(rankUsual(many, { now, limit: 5 })).toHaveLength(5)
  })
})
