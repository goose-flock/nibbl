// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { TargetError } from '../repo/target'
import { SavedMealError } from '../repo/savedMeal'
import { applyRemote, changedSince, SYNC_TABLES } from '../repo/base'
import { drafts, setup } from './helpers'
import type { FoodDraft, Target } from '../../domain/types'

const t1: Target = { kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }

describe('TargetRepo', () => {
  it('holds a base target from its date on and keeps history', async () => {
    const { repos } = await setup()
    expect(await repos.targets.baseFor('2025-06-10')).toBeNull()
    await repos.targets.setBase(t1, '2025-06-01')
    await repos.targets.setBase({ ...t1, kcal: 2000 }, '2025-06-08')
    expect((await repos.targets.baseFor('2025-06-05'))?.kcal).toBe(2200)
    expect((await repos.targets.baseFor('2025-06-08'))?.kcal).toBe(2000)
    expect((await repos.targets.baseFor('2025-07-01'))?.kcal).toBe(2000)
    expect(await repos.targets.baseFor('2025-05-31')).toBeNull()
  })

  it('a second set for the same date replaces the first', async () => {
    const { repos } = await setup()
    await repos.targets.setBase(t1, '2025-06-01')
    await repos.targets.setBase({ ...t1, kcal: 2100 }, '2025-06-01')
    expect(await repos.targets.listBases()).toHaveLength(1)
    expect((await repos.targets.baseFor('2025-06-02'))?.kcal).toBe(2100)
  })

  it('validates', async () => {
    const { repos } = await setup()
    await expect(repos.targets.setBase({ ...t1, kcal: 0 }, '2025-06-01')).rejects.toBeInstanceOf(TargetError)
    await expect(repos.targets.setBase({ ...t1, protein_g: -1 }, '2025-06-01')).rejects.toBeInstanceOf(TargetError)
    await expect(repos.targets.setBase(t1, 'soon')).rejects.toBeInstanceOf(TargetError)
  })

  it('adjustments are per day and idempotent per (source, ref)', async () => {
    const { repos } = await setup()
    await repos.targets.setBase(t1, '2025-06-01')
    await repos.targets.adjust({ date: '2025-06-10', source: 'repr', sourceRef: 's1', kcal: 200, reason: 'Training' })
    await repos.targets.adjust({ date: '2025-06-10', source: 'repr', sourceRef: 's1', kcal: 250, reason: 'Training (edited)' })
    await repos.targets.adjust({ date: '2025-06-10', source: 'manual', kcal: 100, reason: 'Party' })
    const e = await repos.targets.effective('2025-06-10')
    expect(e.adjustments).toHaveLength(2)
    expect(e.total?.kcal).toBe(2200 + 250 + 100)
    expect((await repos.targets.effective('2025-06-11')).total?.kcal).toBe(2200)
  })

  it('removing an adjustment restores the base', async () => {
    const { repos } = await setup()
    await repos.targets.setBase(t1, '2025-06-01')
    const a = await repos.targets.adjust({ date: '2025-06-10', source: 'manual', kcal: 300, reason: 'x' })
    expect(await repos.targets.removeAdjustment(a.id)).toBe(true)
    expect((await repos.targets.effective('2025-06-10')).total?.kcal).toBe(2200)
  })

  it('effective has no total before a base exists but still lists adjustments', async () => {
    const { repos } = await setup()
    await repos.targets.adjust({ date: '2025-06-10', source: 'manual', kcal: 300, reason: 'x' })
    const e = await repos.targets.effective('2025-06-10')
    expect(e.total).toBeNull()
    expect(e.adjustedBy.kcal).toBe(300)
  })
})

describe('SavedMealRepo', () => {
  async function seeded() {
    const c = await setup()
    const oats = await c.repos.foods.create(drafts.oats as FoodDraft)
    const milk = await c.repos.foods.create(drafts.milk as FoodDraft)
    const e1 = await c.repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    const e2 = await c.repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: milk, quantity: 200 })
    return { ...c, oats, milk, e1, e2 }
  }

  it('saves diary entries as a meal and logs it again, scaled', async () => {
    const { repos, e1, e2 } = await seeded()
    const m = await repos.savedMeals.createFromEntries('My breakfast', [e1, e2])
    expect(m.items).toHaveLength(2)
    expect(m.defaultSlot).toBe('breakfast')
    expect(m.totals.kcal).toBe(188 + 94)
    const logged = await repos.savedMeals.log(m.id, { date: '2025-06-11' })
    expect(logged.map((e) => e.slot)).toEqual(['breakfast', 'breakfast'])
    expect((await repos.entries.totals('2025-06-11')).kcal).toBe(282)
    const half = await repos.savedMeals.log(m.id, { date: '2025-06-12', slot: 'snack', scale: 0.5 })
    expect(half[0].quantity).toBe(25)
    expect((await repos.entries.totals('2025-06-12')).kcal).toBe(141)
    expect(half[0].source).toBe('saved_meal')
  })

  it('creates from foods, renames, favourites and deletes', async () => {
    const { repos, oats, milk } = await seeded()
    const m = await repos.savedMeals.create('Bowl', [{ food: oats, quantity: 40 }, { food: milk, quantity: 150 }])
    expect(m.totals.kcal).toBe(150 + 71)
    await repos.savedMeals.rename(m.id, 'Bowl 2')
    await repos.savedMeals.setFavorite(m.id, true)
    const list = await repos.savedMeals.list()
    expect(list[0]).toMatchObject({ name: 'Bowl 2', favorite: true })
    expect(await repos.savedMeals.remove(m.id)).toBe(true)
    expect(await repos.savedMeals.list()).toEqual([])
    await expect(repos.savedMeals.log(m.id, { date: '2025-06-11' })).rejects.toBeInstanceOf(SavedMealError)
  })

  it('rejects empty names and empty meals', async () => {
    const { repos, e1 } = await seeded()
    await expect(repos.savedMeals.createFromEntries(' ', [e1])).rejects.toBeInstanceOf(SavedMealError)
    await expect(repos.savedMeals.createFromEntries('x', [])).rejects.toBeInstanceOf(SavedMealError)
  })
})

describe('ScanRepo', () => {
  it('records scans and lists unresolved barcodes until a food exists', async () => {
    const { repos } = await setup()
    await repos.scans.record({ kind: 'barcode', barcode: '4006381333931', status: 'not_found' })
    await repos.scans.record({ kind: 'barcode', barcode: '4006381333931', status: 'not_found' })
    await repos.scans.record({ kind: 'barcode', barcode: '5449000000996', status: 'offline' })
    const u = await repos.scans.unresolved()
    expect(u.map((x) => [x.barcode, x.attempts]).sort()).toEqual([['4006381333931', 2], ['5449000000996', 1]])
    await repos.foods.create({ ...drafts.bar, barcode: '4006381333931' } as FoodDraft)
    expect((await repos.scans.unresolved()).map((x) => x.barcode)).toEqual(['5449000000996'])
    expect((await repos.scans.forBarcode('4006381333931')).length).toBe(2)
    expect((await repos.scans.recent(1)).length).toBe(1)
  })
})

describe('InboxRepo and SettingRepo', () => {
  it('remembers events by id', async () => {
    const { repos } = await setup()
    expect(await repos.inbox.get('e1')).toBeNull()
    await repos.inbox.record({ id: 'e1', type: 'x', payload: { a: 1 }, status: 'applied', result: { ok: true } })
    expect(await repos.inbox.get('e1')).toMatchObject({ id: 'e1', status: 'applied', payload: { a: 1 }, result: { ok: true } })
    expect(await repos.inbox.list()).toHaveLength(1)
  })
  it('stores typed JSON settings', async () => {
    const { repos } = await setup()
    expect(await repos.settings.get('waterUnit')).toBeNull()
    await repos.settings.set('waterUnit', 'glasses')
    await repos.settings.set('trainingAdjust', { enabled: false, eatBackPct: 0.3 })
    await repos.settings.set('custom.key', { a: [1, 2] })
    expect(await repos.settings.get('waterUnit')).toBe('glasses')
    expect(await repos.settings.get('trainingAdjust')).toEqual({ enabled: false, eatBackPct: 0.3 })
    expect(await repos.settings.get('custom.key')).toEqual({ a: [1, 2] })
  })
})

describe('sync helpers on the Nibbl schema', () => {
  it('changedSince lists changed rows and applyRemote is last-writer-wins', async () => {
    const a = await setup()
    const b = await setup()
    const f = await a.repos.foods.create(drafts.oats as FoodDraft)
    await a.repos.entries.logFood({ date: '2025-06-10', slot: 'lunch', food: f, quantity: 50 })
    await a.repos.entries.addWater(250, '2025-06-10')
    const delta = await changedSince({ db: a.db, now: a.now }, 0)
    expect(Object.keys(delta).sort()).toEqual(['food', 'meal_entry', 'water_entry'])
    for (const t of SYNC_TABLES) if (delta[t]) await applyRemote({ db: b.db, now: b.now }, t, delta[t] as never)
    expect((await b.repos.entries.totals('2025-06-10')).kcal).toBe(188)
    // an older copy does not overwrite a newer local row
    const again = await applyRemote({ db: b.db, now: b.now }, 'food', delta.food as never)
    expect(again).toBe(0)
    expect(await changedSince({ db: a.db, now: a.now }, Date.now() + 1e9)).toEqual({})
  })
})
