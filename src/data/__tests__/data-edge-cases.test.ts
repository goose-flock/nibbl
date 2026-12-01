// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { applyRemote, changedSince, makeCtx, SYNC_TABLES, type SyncTable } from '../repo/base'
import { EntryError } from '../repo/entry'
import { importEntries } from '../import/toRepo'
import { importAuto } from '../import'
import { restoreJson, exportJson } from '../export'
import { searchLocal, searchFoods } from '../off/search'
import { normalizeOffProduct } from '../off/normalize'
import type { SessionFinishedEvent } from '@goose/flock-events'
import { handleFlockEvent } from '../../events'
import { seedStarterFoods } from '../off/starter'
import { drafts, fixture, setup, starterFile, type Ctx } from './helpers'

const NOW = new Date(2025, 5, 10, 18, 30).getTime()

/** Pull everything `from` changed into `to`, the way the blob sync does. */
async function sync(from: Ctx, to: Ctx): Promise<void> {
  const rows = await changedSince(makeCtx(from.db), 0)
  for (const t of SYNC_TABLES) if (rows[t]) await to.db.transaction(() => applyRemote(makeCtx(to.db), t as SyncTable, rows[t]))
}

const reprEv = (id: string, p: Partial<SessionFinishedEvent> = {}): SessionFinishedEvent => ({
  v: 1, type: 'repr.session.finished', id, source: 'repr', issuedAt: NOW,
  sessionId: 's1', date: '2025-06-10', startedAt: NOW - 3_600_000, completedAt: NOW, durationMin: 60, kind: 'strength', avgRpe: 7.5, ...p,
})

describe('two devices', () => {
  it('the same Repr session handled on a phone and a tablet syncs without a unique violation', async () => {
    const phone = await setup(NOW)
    const tablet = await setup(NOW + 5000)
    for (const d of [phone, tablet]) await d.repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
    await handleFlockEvent(phone.repos, reprEv('e1'), { now: NOW })
    await handleFlockEvent(tablet.repos, reprEv('e1'), { now: NOW })
    await sync(tablet, phone)
    await sync(phone, tablet)
    for (const d of [phone, tablet]) expect(await d.repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
  })

  it('the same MyFitnessPal file imported on two devices syncs and restores cleanly', async () => {
    const a = await setup(NOW)
    const b = await setup(NOW + 5000)
    const parsed = importAuto(fixture('myfitnesspal.csv'))
    await importEntries(a.repos, parsed)
    await importEntries(b.repos, parsed)
    await sync(b, a)
    await sync(a, b)
    expect((await a.repos.entries.listRange('2024-01-01', '2024-12-31')).length).toBe(6)
    const c = await setup()
    await restoreJson(c.db, await exportJson(a.db))
    await importEntries(c.repos, parsed) // import after restore adds nothing
    expect((await c.repos.entries.listRange('2024-01-01', '2024-12-31')).length).toBe(6)
  })
})

describe('MyFitnessPal import', () => {
  it('makes no food rows for unnamed meal totals and keeps them out of usual and recent', async () => {
    const { repos } = await setup(new Date(2024, 2, 10).getTime())
    const s = await importEntries(repos, importAuto(fixture('myfitnesspal.csv')))
    expect(s.foodsCreated).toBe(0)
    expect(await repos.foods.count('import')).toBe(0)
    expect((await repos.entries.listByDate('2024-03-04')).every((e) => e.foodId === null)).toBe(true)
    expect(await repos.entries.usual()).toEqual([])
    expect(await repos.entries.recent()).toEqual([])
    expect((await searchFoods({ repos }, '')).results).toEqual([])
  })

  it('a re-export with an edited meal replaces that entry instead of adding a second', async () => {
    const { repos } = await setup(new Date(2024, 2, 10).getTime())
    await importEntries(repos, importAuto(fixture('myfitnesspal.csv')))
    const edited = fixture('myfitnesspal.csv').replace('2024-03-04,Breakfast,420,', '2024-03-04,Breakfast,500,')
    const s = await importEntries(repos, importAuto(edited))
    expect(s).toMatchObject({ created: 0, updated: 1 })
    expect((await repos.entries.listByDate('2024-03-04')).map((e) => e.nutrients.kcal)).toEqual([500, 650, 210, 780]) // slot default times, not file order
  })
})

describe('Repr handler, moved sessions', () => {
  async function ready() {
    const c = await setup(NOW)
    await c.repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
    return c
  }
  it('an edit that moves the session to another day moves the adjustment', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, reprEv('e1'), { now: NOW })
    await handleFlockEvent(repos, reprEv('e2', { date: '2025-06-09' }), { now: NOW })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(0)
    expect(await repos.targets.adjustmentsFor('2025-06-09')).toHaveLength(1)
  })
  it('an edit that moves it to a day that no longer qualifies removes the old adjustment, wherever it was', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, reprEv('e1'), { now: NOW })
    await handleFlockEvent(repos, reprEv('e2', { date: '2025-06-09', feel: 'pain' }), { now: NOW })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(0)
  })
  it('a stale re-delivery leaves the valid adjustment alone', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, reprEv('e1'), { now: NOW })
    const r = await handleFlockEvent(repos, reprEv('e2', { date: '2025-05-01' }), { now: NOW })
    expect(r).toMatchObject({ status: 'ignored', reason: 'stale' })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
  })
})

describe('what can I still eat', () => {
  it('composes the effective target (with a Repr adjustment), eaten, water and candidates in one call', async () => {
    const { repos } = await setup(NOW)
    await repos.targets.setBase({ kcal: 2000, protein_g: 120, carbs_g: 220, fat_g: 65, water_ml: 2500 }, '2025-06-01')
    const oats = await repos.foods.create(drafts.oats)
    const milk = await repos.foods.create(drafts.milk)
    await repos.entries.logFood({ date: '2025-06-09', slot: 'dinner', food: oats, quantity: 100 })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 100 })
    await repos.entries.addWater(500, '2025-06-10')
    await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: milk, quantity: 250 })
    await repos.savedMeals.createFromEntries('Shake', await repos.entries.listByDate('2025-06-10'))
    const before = await repos.day.whatCanIStillEat('2025-06-10')
    await handleFlockEvent(repos, reprEv('e1'), { now: NOW })
    const after = await repos.day.whatCanIStillEat('2025-06-10')
    expect(after.target.total?.kcal).toBe(2000 + after.target.adjustedBy.kcal)
    expect(after.target.adjustedBy.kcal).toBeGreaterThan(0)
    expect(after.remaining!.kcal).toBe(before.remaining!.kcal + after.target.adjustedBy.kcal)
    expect(after.waterMl).toBe(500)
    expect(after.remaining!.water_ml).toBe(2500 + after.target.adjustedBy.water_ml - 500)
    expect(after.fits.length).toBeGreaterThan(0)
    expect(after.fits.map((f) => f.kind)).toContain('usual')
    expect(after.fits.every((f) => f.kcal <= after.remaining!.kcal * 1.25)).toBe(true)
  })
  it('has no suggestions without a target', async () => {
    const { repos } = await setup(NOW)
    expect(await repos.day.whatCanIStillEat('2025-06-10')).toMatchObject({ remaining: null, fits: [] })
  })
})

describe('smaller fixes', () => {
  it('entries logged from a saved meal keep the link', async () => {
    const { repos } = await setup(NOW)
    const oats = await repos.foods.create(drafts.oats)
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    const meal = await repos.savedMeals.createFromEntries('Porridge', [e])
    const out = await repos.savedMeals.log(meal.id, { date: '2025-06-11' })
    expect(out[0].savedMealId).toBe(meal.id)
  })
  it('a count on an entry with no portion is refused', async () => {
    const { repos } = await setup(NOW)
    const oats = await repos.foods.create(drafts.oats)
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    await expect(repos.entries.update(e.id, { count: 2 })).rejects.toThrow(EntryError)
  })
  it('liquid products without a serving label get ml, not g', () => {
    const p = normalizeOffProduct({ code: '1234567890123', product_name: 'Juice', quantity: '1 l', serving_quantity: 250, serving_size: 'x'.repeat(50), nutriments: { 'energy-kcal_100g': 40, proteins_100g: 0.5, carbohydrates_100g: 9, fat_100g: 0.1 } })!
    expect(p.unit).toBe('ml')
    expect(p.servingLabel).toBe('250 ml')
  })
  it('creatine and whey powder are supplements; they stay out of usual', async () => {
    const { repos } = await setup(NOW)
    await seedStarterFoods(repos.foods, repos.settings, starterFile())
    const creatine = (await repos.foods.candidates('creatine'))[0]
    expect(creatine.isSupplement).toBe(true)
    await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: creatine })
    expect(await repos.entries.usual()).toEqual([])
  })
  it('days with foods missing macros say so in the totals', async () => {
    const { repos } = await setup(NOW)
    const f = await repos.foods.create({ ...drafts.bar, name: 'Mystery bar', complete: false })
    await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: f })
    expect((await repos.entries.totals('2025-06-10')).incompleteMacros).toBe(1)
    expect((await repos.entries.totalsBySlot('2025-06-10')).snack.incompleteMacros).toBe(1)
    expect((await repos.entries.dailyTotals('2025-06-10', '2025-06-10'))[0].totals.incompleteMacros).toBe(1)
    expect((await repos.entries.totals('2025-06-11')).incompleteMacros).toBe(0)
  })
  it('searchLocal answers without calling OFF; topUp does the network part', async () => {
    const { repos } = await setup(NOW)
    let calls = 0
    const client = { search: async () => { calls++; return { products: [], count: 0, page: 1, skipped: 0, via: 'search' } } } as never
    const local = await searchLocal({ repos, client }, 'zzzzqq')
    expect(calls).toBe(0)
    expect(local.needsOnline).toBe(true)
    expect((await local.topUp()).online).toBe('used')
    expect(calls).toBe(1)
  })
})
