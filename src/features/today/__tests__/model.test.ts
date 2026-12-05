// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import type { MealEntry } from '../../../data/repo/entry'
import { combineTarget, type Adjustment } from '../../../domain/targets'
import type { Totals } from '../../../domain/nutrients'
import { emptyTotals } from '../../../domain/nutrients'
import { COMMON_BY_SLOT } from '../common'
import {
  blocksOf, compactOf, groupBySlot, heroOf, macrosOf, slabLabel, trainingOf, waterAddText, waterOf, waterText,
} from '../model'
import { starterFile } from '../../../data/__tests__/helpers'

const BASE = { kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75, water_ml: 2000 }
const adj = (o: Partial<Adjustment> & { kcal: number }): Adjustment => ({
  id: `a${o.kcal}`, date: '2025-06-10', source: 'runr', sourceRef: null, protein_g: 0, carbs_g: 0, fat_g: 0, water_ml: 0, reason: 'Training day: Easy run, 5.2 km (31 min). About 360 kcal burned, 50% added to the target.', context: { kind: 'run' }, ...o,
})
const eaten = (o: Partial<Totals> = {}): Totals => ({ ...emptyTotals(), ...o })
const entry = (id: string, loggedAt: number, o: Partial<MealEntry> = {}): MealEntry => ({
  id, date: '2025-06-10', slot: 'lunch', foodId: id, name: id, brand: null, quantity: 100, unit: 'g', portionLabel: null, portionCount: null,
  nutrients: { kcal: 100, protein_g: 1, carbs_g: 1, fat_g: 1, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null },
  isSupplement: false, loggedAt, source: 'search', externalId: null, savedMealId: null, note: null, ...o,
})

describe('hero', () => {
  it('no target: EATEN TODAY, the eaten kcal, "No target yet." and the button', () => {
    const h = heroOf(combineTarget(null, []), eaten({ kcal: 0 }))
    expect(h).toMatchObject({ label: 'Eaten today', value: 0, state: 'eaten', line: 'No target yet.', askTarget: true })
  })

  it('under target: LEFT TODAY and the line with the target', () => {
    const h = heroOf(combineTarget(BASE, []), eaten({ kcal: 1282 }))
    expect(h).toMatchObject({ label: 'Left today', value: 1068, state: 'left', line: '1,282 eaten · target 2,350', askTarget: false })
  })

  it('one adjustment: the target line carries its short name', () => {
    const h = heroOf(combineTarget(BASE, [adj({ kcal: 180 })]), eaten({ kcal: 1282 }))
    expect(h.value).toBe(1248)
    expect(h.line).toBe('1,282 eaten · target 2,350 + 180 run')
  })

  it('two adjustments: the total target; the training line explains', () => {
    const t = combineTarget(BASE, [adj({ kcal: 180 }), adj({ kcal: 250, id: 'b', source: 'repr', context: { kind: 'strength' } })])
    const h = heroOf(t, eaten({ kcal: 1904 }))
    expect(h.line).toBe('1,904 eaten · target 2,780')
    expect(h.value).toBe(876)
  })

  it('over target: OVER TODAY in plain numbers, never negative', () => {
    const h = heroOf(combineTarget(BASE, []), eaten({ kcal: 2564 }))
    expect(h).toMatchObject({ label: 'Over today', value: 214, state: 'over', line: '2,564 eaten · target 2,350' })
  })

  it('incomplete macros put "≥" on the eaten figure', () => {
    expect(heroOf(combineTarget(BASE, []), eaten({ kcal: 1282, incompleteMacros: 1 })).line).toBe('≥ 1,282 eaten · target 2,350')
  })

  it('today says "Left today"', () => {
    expect(heroOf(combineTarget(BASE, []), eaten({ kcal: 100 }), true).label).toBe('Left today')
  })

  it('another day reads "Ate 435 of 1,800", never "left"', () => {
    const h = heroOf(combineTarget({ ...BASE, kcal: 1800 }, []), eaten({ kcal: 435 }), false)
    expect(h).toMatchObject({ label: 'Ate', value: 435, state: 'eaten', line: 'of 1,800 kcal' })
    // A lower bound reads "Ate at least 435 of 1,800 kcal", not "at least of".
    const lb = heroOf(combineTarget({ ...BASE, kcal: 1800 }, []), eaten({ kcal: 435, incompleteMacros: 1 }), false)
    expect(lb).toMatchObject({ label: 'Ate at least', line: 'of 1,800 kcal' })
  })

  it('compact header: figure, unit and progress', () => {
    const t = combineTarget(BASE, [])
    expect(compactOf(heroOf(t, eaten({ kcal: 1282 })), t, eaten({ kcal: 1282 }))).toEqual({ value: '1,068', unit: 'KCAL LEFT', progress: 1282 / 2350 })
    const over = eaten({ kcal: 2564 })
    expect(compactOf(heroOf(t, over), t, over)).toMatchObject({ unit: 'KCAL OVER', progress: 1 })
  })
})

describe('macros', () => {
  it('hidden on an empty diary', () => {
    expect(macrosOf(combineTarget(BASE, []), eaten(), true)).toBeNull()
  })

  it('bars fill up to 100 % in green and go to ink past it', () => {
    const m = macrosOf(combineTarget(BASE, []), eaten({ protein_g: 91, carbs_g: 301, fat_g: 75 }), false)!
    expect(m.protein).toMatchObject({ grams: 91, target: 150, over: false })
    expect(m.protein.fill).toBeCloseTo(0.607, 2)
    expect(m.carbs).toMatchObject({ over: true, fill: 1 })
    expect(m.fat.over).toBe(false) // exactly 100 % is not over
  })

  it('no target: grams only, no bar; "≥" when entries lacked a macro', () => {
    const m = macrosOf(combineTarget(null, []), eaten({ protein_g: 20, incompleteMacros: 1 }), false)!
    expect(m.protein).toMatchObject({ target: null, fill: null, atLeast: true })
    expect(m.fat.atLeast).toBe(false) // nothing eaten of it: no "≥" on a zero
  })
})

describe('water', () => {
  it('an empty diary still shows the amount, without eggs, so water can be logged first', () => {
    expect(waterOf(0, combineTarget(BASE, []), 'ml', true)).toEqual({ amount: '0 ml', eggs: null })
  })

  it('eggs only with a water target: one per 250 ml, filled per 250 ml drunk, at most 12', () => {
    expect(waterOf(1250, combineTarget(BASE, []), 'ml', false)).toEqual({ amount: '1.25 L', eggs: { total: 8, filled: 5 } })
    expect(waterOf(1250, combineTarget({ ...BASE, water_ml: 0 }, []), 'ml', false)?.eggs).toBeNull()
    expect(waterOf(1250, combineTarget(null, []), 'ml', false)?.eggs).toBeNull()
    expect(waterOf(9000, combineTarget({ ...BASE, water_ml: 6000 }, []), 'ml', false)?.eggs).toEqual({ total: 12, filled: 12 })
  })

  it('writes the amount in the unit from You', () => {
    expect(waterText(250, 'ml')).toBe('250 ml')
    expect(waterText(2000, 'ml')).toBe('2 L')
    expect(waterText(500, 'glasses')).toBe('2 glasses')
    expect(waterText(250, 'glasses')).toBe('1 glass')
    expect(waterText(1000, 'oz')).toBe('33.8 oz')
    expect(waterAddText(250, 'ml')).toBe('+250 ml')
    expect(waterAddText(250, 'glasses')).toBe('+1 glass')
  })
})

describe('training line', () => {
  it('absent without adjustments', () => {
    expect(trainingOf(combineTarget(BASE, []))).toBeNull()
  })

  it('one adjustment: kcal and the run, source Runr', () => {
    const t = trainingOf(combineTarget(BASE, [adj({ kcal: 180 })]))!
    expect(t.head).toBe('+180 kcal · Easy run, 5.2 km')
    expect(t.detail).toBeNull()
    expect(t.sourceLabel).toBe('Runr')
    expect(t.eggApp).toBe('runr')
  })

  it('a title in the context wins', () => {
    const a = adj({ kcal: 180, context: { kind: 'run', title: 'Tempo, 8 km' } })
    expect(trainingOf(combineTarget(BASE, [a]))!.head).toBe('+180 kcal · Tempo, 8 km')
  })

  it('several: a sentence, a detail line with the target before, Repr · Runr and an orange egg', () => {
    const t = trainingOf(combineTarget(BASE, [adj({ kcal: 180 }), adj({ kcal: 250, id: 'b', source: 'repr', context: { kind: 'strength' } })]))!
    expect(t.head).toBe('+430 kcal · A run and a workout')
    expect(t.detail).toBe('Run +180, workout +250 · target was 2,350')
    expect(t.sourceLabel).toBe('Repr · Runr')
    expect(t.eggApp).toBeNull()
  })
})

describe('groupBySlot', () => {
  const at = (h: number, m: number) => new Date(2025, 5, 10, h, m).getTime()

  it('groups by meal in the order breakfast, lunch, dinner, snacks, and only meals that have entries', () => {
    const g = groupBySlot([
      entry('s', at(16, 0), { slot: 'snack' }), entry('d', at(19, 0), { slot: 'dinner' }),
      entry('b2', at(8, 30), { slot: 'breakfast' }), entry('b1', at(8, 5), { slot: 'breakfast' }),
    ])
    expect(g.map((x) => x.label)).toEqual(['Breakfast', 'Dinner', 'Snacks'])
    expect(g[0].entries.map((e) => e.id)).toEqual(['b1', 'b2'])
    expect(g[0].time).toBe('08:05')
    expect(g[0].kcal).toBe(200)
  })

  it('a meal the person picked stays where they put it, whatever the clock said', () => {
    const g = groupBySlot([entry('late', at(23, 10), { slot: 'breakfast' }), entry('noon', at(12, 0), { slot: 'lunch' })])
    expect(g.map((x) => [x.slot, x.entries[0].id])).toEqual([['breakfast', 'late'], ['lunch', 'noon']])
  })

  it('no entries, no groups', () => {
    expect(groupBySlot([])).toEqual([])
  })
})

describe('which blocks show', () => {
  it('empty diary today: common foods, no macros, no water, no usual', () => {
    expect(blocksOf({ entries: 0, hasTraining: false, usualCount: 0, isToday: true })).toEqual({ macros: false, water: true, training: false, usual: false, common: true, dayList: false, emptyDay: false })
  })

  it('with entries: macros, water, usual, the day list; training only when present', () => {
    expect(blocksOf({ entries: 3, hasTraining: true, usualCount: 2, isToday: true })).toEqual({ macros: true, water: true, training: true, usual: true, common: false, dayList: true, emptyDay: false })
    expect(blocksOf({ entries: 3, hasTraining: false, usualCount: 0, isToday: true }).usual).toBe(false)
  })

  it('an empty past day says so and offers nothing else', () => {
    expect(blocksOf({ entries: 0, hasTraining: false, usualCount: 0, isToday: false })).toMatchObject({ common: false, emptyDay: true, dayList: false })
  })
})

describe('slab label', () => {
  const now = new Date(2025, 5, 10, 15, 10).getTime()
  it('today: slot and clock time', () => {
    expect(slabLabel({ date: '2025-06-10', today: '2025-06-10', now, slot: 'snack', entries: [] }).label).toBe('Snack · 15:10')
  })
  it('another day: the date and the slot of its last entry, else dinner', () => {
    expect(slabLabel({ date: '2025-06-08', today: '2025-06-10', now, slot: 'snack', entries: [] })).toEqual({ label: 'Sun 8 Jun · Dinner', slot: 'dinner' })
    const e = entry('a', new Date(2025, 5, 8, 12, 30).getTime(), { slot: 'lunch' })
    expect(slabLabel({ date: '2025-06-08', today: '2025-06-10', now, slot: 'snack', entries: [e] }).label).toBe('Sun 8 Jun · Lunch')
  })
})

describe('common foods', () => {
  it('four per slot, every slug exists in the starter set', () => {
    const slugs = new Set(starterFile().foods.map((f) => f.id))
    for (const [slot, list] of Object.entries(COMMON_BY_SLOT)) {
      expect(list, slot).toHaveLength(4)
      expect(new Set(list).size).toBe(4)
      for (const s of list) expect(slugs.has(s), `${slot}: ${s}`).toBe(true)
    }
  })
})
