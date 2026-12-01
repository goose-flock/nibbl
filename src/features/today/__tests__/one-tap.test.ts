// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** The one-tap path: a fresh seeded database offers four common foods, one tap logs one, then it is "usual now". */
import { describe, expect, it } from 'vitest'
import { seedStarterFoods } from '../../../data/off/starter'
import { setup, starterFile } from '../../../data/__tests__/helpers'
import { COMMON_BY_SLOT } from '../common'
import { loadToday, logRow, todayCount } from '../load'

async function fresh() {
  const c = await setup(new Date(2025, 5, 10, 8, 5).getTime())
  await seedStarterFoods(c.repos.foods, c.repos.settings, starterFile())
  return c
}

describe('Today on a fresh install', () => {
  it('at 08:05 an empty diary lists the four common foods for breakfast, all from the starter set', async () => {
    const { repos } = await fresh()
    const now = new Date(2025, 5, 10, 8, 5).getTime()
    const v = await loadToday(repos, { now })
    expect(v.clockSlot).toBe('breakfast')
    expect(v.blocks).toMatchObject({ common: true, usual: false, macros: false, water: true })
    expect(v.water?.eggs).toBeNull()
    expect(v.common).toHaveLength(4)
    expect(v.common.map((r) => r.food?.sourceId)).toEqual([...COMMON_BY_SLOT.breakfast])
    expect(v.hero).toMatchObject({ label: 'Eaten today', value: 0, askTarget: true })
    expect(v.slab.label).toBe('Breakfast · 08:05')
    expect(v.common.every((r) => r.kcal !== null && r.line2)).toBe(true)
  })

  it('one tap logs a common food at its default amount; then it is the usual one, and a second tap says ×2 today', async () => {
    const { repos } = await fresh()
    const now = new Date(2025, 5, 10, 8, 5).getTime()
    const v0 = await loadToday(repos, { now })
    const banana = v0.common.find((r) => r.food?.sourceId === 'banana')!
    expect(banana.kcal).toBe(105)
    expect(banana.line2).toBe('1 medium')
    const e = await logRow(repos, banana, { date: v0.date, slot: v0.clockSlot })
    expect(e.nutrients.kcal).toBe(105)
    expect(e.source).toBe('search')

    const v1 = await loadToday(repos, { now })
    expect(v1.hero.value).toBe(105) // no target: eaten
    expect(v1.blocks).toMatchObject({ common: false, usual: true, macros: true, water: true, dayList: true })
    const usual = v1.usual.find((r) => r.food?.sourceId === 'banana')!
    expect(usual).toBeTruthy()
    expect(usual.line2).toBe('1 medium')
    expect(todayCount(v1, usual)).toBe(1)
    expect(v1.groups).toHaveLength(1)

    await logRow(repos, usual, { date: v1.date, slot: v1.clockSlot })
    const v2 = await loadToday(repos, { now })
    const again = v2.usual.find((r) => r.food?.sourceId === 'banana')!
    expect(todayCount(v2, again)).toBe(2)
    expect(v2.eaten.kcal).toBe(210)
    expect(v2.entries.at(-1)?.source).toBe('recent')
  })

  it('a target turns the hero into calories left, and the training line shows with an adjustment', async () => {
    const { repos } = await fresh()
    const now = new Date(2025, 5, 10, 15, 10).getTime()
    await repos.targets.setBase({ kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75, water_ml: 2000 }, '2025-06-01')
    await repos.targets.adjust({ date: '2025-06-10', source: 'runr', sourceRef: 'run1', kcal: 180, reason: 'Training day: Easy run, 5.2 km (31 min). About 360 kcal burned, 50% added to the target.', context: { kind: 'run' } })
    const banana = (await loadToday(repos, { now })).common[0]
    await logRow(repos, banana, { date: '2025-06-10', slot: 'snack' })
    const v = await loadToday(repos, { now })
    expect(v.hero.state).toBe('left')
    expect(v.hero.line).toContain('target 2,350 + 180 run')
    expect(v.training?.head).toBe('+180 kcal · Easy run, 5.2 km')
    expect(v.water?.eggs?.total).toBe(8)
  })

  it('another day: an empty past day offers nothing but "Nothing logged yet"', async () => {
    const { repos } = await fresh()
    const v = await loadToday(repos, { date: '2025-06-08', now: new Date(2025, 5, 10, 8, 5).getTime() })
    expect(v.isToday).toBe(false)
    expect(v.blocks).toMatchObject({ emptyDay: true, common: false, usual: false })
    expect(v.common).toEqual([])
  })
})
