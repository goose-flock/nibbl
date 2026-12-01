// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { exportEntriesCsv, exportJson, exportWaterCsv, restoreJson, RestoreError } from '../export'
import { importAuto, importEntries, parseCronometer, parseMyFitnessPal, parseNibblCsv } from '../import'
import { parseAmount } from '../import/cronometer'
import { parseDay, slotFromGroup } from '../import/common'
import { drafts, fixture, setup } from './helpers'

describe('slotFromGroup / parseDay', () => {
  it('maps meal names', () => {
    expect(slotFromGroup('Breakfast')).toBe('breakfast')
    expect(slotFromGroup('Snacks')).toBe('snack')
    expect(slotFromGroup('Uncategorized')).toBe('snack')
    expect(slotFromGroup('Meal 2')).toBe('lunch')
    expect(slotFromGroup('Elevenses')).toBeNull()
    expect(slotFromGroup('')).toBeNull()
  })
  it('reads ISO, long and slash dates', () => {
    expect(parseDay('2024-03-05')).toMatchObject({ date: '2024-03-05', ambiguous: false })
    expect(parseDay('5 Mar 2024')?.date).toBe('2024-03-05')
    expect(parseDay('03/05/2024')).toMatchObject({ date: '2024-03-05', ambiguous: true })
    expect(parseDay('25/03/2024')).toMatchObject({ date: '2024-03-25', ambiguous: false })
    expect(parseDay('13/13/2024')).toBeNull()
    expect(parseDay('')).toBeNull()
    expect(parseDay('yesterday')).toBeNull()
  })
})

describe('MyFitnessPal', () => {
  const r = parseMyFitnessPal(fixture('myfitnesspal.csv'))
  it('reads each nutrition row as an entry in the right slot', () => {
    expect(r.format).toBe('myfitnesspal')
    expect(r.entries).toHaveLength(6)
    expect(r.entries[0]).toMatchObject({ date: '2024-03-04', slot: 'breakfast', unit: 'serving', quantity: 1 })
    expect(r.entries[0].nutrients).toMatchObject({ kcal: 420, protein_g: 18, carbs_g: 62, fat_g: 12, fiber_g: 8, sugar_g: 14, sat_fat_g: 3.5, sodium_mg: 380 })
    expect(r.entries.map((e) => e.slot)).toEqual(['breakfast', 'lunch', 'dinner', 'snack', 'breakfast', 'lunch'])
    expect(r.entries[1].note).toBe('Office canteen')
  })
  it('skips total rows and rows without calories, and explains what it did', () => {
    expect(r.skipped).toBe(2)
    expect(r.warnings.join(' ')).toMatch(/no food name/)
    expect(r.entries[0].name).toBe('Breakfast (MyFitnessPal)')
  })
  it('uses a food-name column when the export has one', () => {
    const csv = 'Date,Meal,Food Name,Calories,Fat (g),Carbohydrates (g),Protein (g)\n2024-03-04,Lunch,Chicken salad,350,12,10,40\n'
    const p = parseMyFitnessPal(csv)
    expect(p.entries[0].name).toBe('Chicken salad')
    expect(p.warnings.join(' ')).not.toMatch(/no food name/)
  })
  it('flags unknown meal names and ambiguous dates', () => {
    const csv = 'Date,Meal,Calories,Fat (g),Carbohydrates (g),Protein (g)\n03/05/2024,Elevenses,100,1,20,2\n'
    const p = parseMyFitnessPal(csv)
    expect(p.entries[0]).toMatchObject({ slot: 'snack', date: '2024-03-05' })
    expect(p.warnings.join(' ')).toMatch(/Elevenses/)
    expect(p.warnings.join(' ')).toMatch(/month-first/)
  })
  it('refuses other files and implausible rows without throwing', () => {
    expect(parseMyFitnessPal('a,b\n1,2\n').entries).toEqual([])
    expect(parseMyFitnessPal('a,b\n1,2\n').warnings[0]).toMatch(/MyFitnessPal/)
    const bad = parseMyFitnessPal('Date,Meal,Calories,Fat (g),Carbohydrates (g),Protein (g)\nnope,Lunch,100,1,1,1\n2024-01-01,Lunch,999999,1,1,1\n')
    expect(bad.entries).toEqual([])
    expect(bad.skipped).toBe(2)
  })
  it('keeps identical rows distinct but stable ids', () => {
    const csv = 'Date,Meal,Calories,Fat (g),Carbohydrates (g),Protein (g)\n2024-01-01,Lunch,100,1,1,1\n2024-01-01,Lunch,100,1,1,1\n'
    const ids = parseMyFitnessPal(csv).entries.map((e) => e.externalId)
    expect(new Set(ids).size).toBe(2)
    expect(parseMyFitnessPal(csv).entries.map((e) => e.externalId)).toEqual(ids)
  })
  it('handles BOM, semicolons and CRLF', () => {
    const csv = '﻿Date;Meal;Calories;Fat (g);Carbohydrates (g);Protein (g)\r\n2024-01-01;Lunch;100;1;1;1\r\n'
    expect(parseMyFitnessPal(csv).entries).toHaveLength(1)
  })
})

describe('Cronometer', () => {
  const r = parseCronometer(fixture('cronometer.csv'))
  it('reads amounts as grams, ml or counted portions', () => {
    expect(r.entries).toHaveLength(8)
    expect(r.entries[0]).toMatchObject({ name: 'Oats, Rolled', quantity: 60, unit: 'g', slot: 'breakfast' })
    expect(r.entries[1]).toMatchObject({ quantity: 200, unit: 'ml' })
    expect(r.entries[2]).toMatchObject({ name: 'Banana', unit: 'serving', quantity: 1, portionLabel: 'medium', portionCount: 1 })
    expect(r.entries[3]).toMatchObject({ unit: 'serving', quantity: 2, portionLabel: 'slice', portionCount: 2 })
    expect(r.entries[7]).toMatchObject({ unit: 'serving', quantity: 1.5, portionCount: 1.5 })
  })
  it('reads nutrients, time of day and groups', () => {
    expect(r.entries[0].nutrients).toMatchObject({ kcal: 224.4, protein_g: 7.9, carbs_g: 40.1, fat_g: 4.1, fiber_g: 6.1, sugar_g: 0.7, sat_fat_g: 0.7, sodium_mg: 3 })
    expect(new Date(r.entries[0].loggedAt!).getHours()).toBe(7)
    expect(r.entries[6].loggedAt).toBeUndefined()
    expect(r.entries[6].slot).toBe('snack') // Uncategorized
    expect(r.entries[4].slot).toBe('dinner')
  })
  it('recognises the daily summary and points to servings.csv', () => {
    const p = parseCronometer('Date,Energy (kcal),Protein (g)\n2024-01-01,2000,100\n')
    expect(p.entries).toEqual([])
    expect(p.warnings[0]).toMatch(/servings\.csv/)
  })
  it('warns about unreadable amounts but still imports the line', () => {
    const csv = 'Day,Group,Food Name,Amount,Energy (kcal),Protein (g),Carbs (g),Fat (g)\n2024-01-01,Lunch,Mystery,some,100,1,1,1\n'
    const p = parseCronometer(csv)
    expect(p.entries[0]).toMatchObject({ unit: 'serving', quantity: 1 })
    expect(p.warnings.join(' ')).toMatch(/unreadable amount/)
  })
  it('parseAmount', () => {
    expect(parseAmount('150.00 g')).toEqual({ quantity: 150, unit: 'g' })
    expect(parseAmount('1,5 kg')).toEqual({ quantity: 1500, unit: 'g' })
    expect(parseAmount('2 oz')?.quantity).toBeCloseTo(56.7, 1)
    expect(parseAmount('1 serving')).toMatchObject({ unit: 'serving', quantity: 1, label: undefined })
    expect(parseAmount('0 g')).toBeUndefined()
    expect(parseAmount('')).toBeUndefined()
  })
})

describe('importAuto', () => {
  it('detects each flavour', () => {
    expect(importAuto(fixture('myfitnesspal.csv')).format).toBe('myfitnesspal')
    expect(importAuto(fixture('cronometer.csv')).format).toBe('cronometer')
    const u = importAuto('foo,bar\n1,2\n')
    expect(u.format).toBe('unknown')
    expect(u.warnings[0]).toMatch(/Unrecognised/)
    expect(importAuto('').entries).toEqual([])
  })
})

describe('importEntries', () => {
  it('writes entries and foods, is idempotent, and feeds search and usual foods', async () => {
    const { repos } = await setup(new Date(2024, 2, 10).getTime())
    const parsed = importAuto(fixture('cronometer.csv'))
    const first = await importEntries(repos, parsed)
    expect(first).toMatchObject({ created: 8, duplicates: 0, failed: 0 })
    expect(first.foodsCreated).toBe(8)
    const again = await importEntries(repos, parsed)
    expect(again).toMatchObject({ created: 0, duplicates: 8 })
    expect(await repos.foods.count('import')).toBe(8)

    const day = await repos.entries.totals('2024-03-04')
    expect(day.kcal).toBe(1131) // 224.4 + 94 + 105 + 200 + 247.5 + 260
    const oats = (await repos.foods.candidates('oats'))[0]
    expect(oats).toMatchObject({ source: 'import', baseUnit: 'g', basisAmount: 100 })
    expect(oats.nutrients.kcal).toBe(374) // 224 kcal for 60 g -> per 100 g
    expect(oats.portions[0]).toEqual({ label: '60 g', amount: 60 })
    const banana = (await repos.foods.candidates('banana'))[0]
    expect(banana).toMatchObject({ baseUnit: 'serving', basisAmount: 1 })
    expect((await repos.entries.usual()).map((u) => u.name)).toContain('Oats, Rolled')
  })

  it('imports MyFitnessPal rows as serving entries without bloating the foods', async () => {
    const { repos } = await setup()
    const s = await importEntries(repos, importAuto(fixture('myfitnesspal.csv')))
    expect(s.created).toBe(6)
    expect((await repos.entries.listByDate('2024-03-04')).map((e) => e.nutrients.kcal)).toEqual([420, 650, 210, 780]) // by slot default time: breakfast 08:00, lunch 12:30, snack 15:30, dinner 19:00
    expect(s.foodsCreated).toBeLessThanOrEqual(5) // Breakfast/Lunch/Dinner/Snack/Meal 2 names
  })

  it('imports a line whose food would be implausible as a plain entry', async () => {
    const { repos } = await setup()
    const csv = 'Day,Group,Food Name,Amount,Energy (kcal),Protein (g),Carbs (g),Fat (g)\n2024-01-01,Lunch,Weird,5 g,900,90,90,90\n'
    const s = await importEntries(repos, importAuto(csv))
    expect(s.created).toBe(1)
    expect(s.foodsCreated).toBe(0)
    expect(s.warnings.join(' ')).toMatch(/implausible/)
    expect((await repos.entries.listByDate('2024-01-01'))[0].foodId).toBeNull()
  })
})

describe('exporters', () => {
  async function seeded() {
    const c = await setup()
    const oats = await c.repos.foods.create(drafts.oats)
    const milk = await c.repos.foods.create(drafts.milk)
    await c.repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, portion: oats.portions[0], count: 2, note: '=HYPERLINK("http://x")' })
    await c.repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: milk, quantity: 200 })
    await c.repos.entries.addWater(250, '2025-06-10')
    await c.repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
    await c.repos.targets.adjust({ date: '2025-06-10', source: 'repr', sourceRef: 's1', kcal: 200, reason: 'Training' })
    const saved = await c.repos.entries.listByDate('2025-06-10')
    await c.repos.savedMeals.createFromEntries('Breakfast', saved)
    return { ...c, oats, milk }
  }

  it('exports entries as CSV with a header, units and formula-injection guard', async () => {
    const { repos } = await seeded()
    const csv = exportEntriesCsv(await repos.entries.listByDate('2025-06-10'))
    const [header, first, second] = csv.split('\n')
    expect(header.startsWith('date,slot,name,brand,quantity,unit')).toBe(true)
    expect(first).toContain('2025-06-10,breakfast,Oats,,80,g,1 bowl,2,300,10.4,48,5.6,8,0.8,1,4')
    expect(first).toContain("'=HYPERLINK")
    expect(second).toContain('Milk')
    expect(csv).not.toContain(',=HYPERLINK')
  })

  it('round-trips entries through CSV and back (idempotent by id)', async () => {
    const a = await seeded()
    const csv = exportEntriesCsv(await a.repos.entries.listByDate('2025-06-10'))
    const parsed = parseNibblCsv(csv)
    expect(parsed.entries).toHaveLength(2)
    expect(parsed.warnings).toEqual([])
    expect(importAuto(csv).format).toBe('nibbl')
    const b = await setup()
    expect(await importEntries(b.repos, parsed)).toMatchObject({ created: 2 })
    expect((await b.repos.entries.totals('2025-06-10')).kcal).toBe(300 + 94)
    const e = (await b.repos.entries.listByDate('2025-06-10'))[0]
    expect(e).toMatchObject({ quantity: 80, unit: 'g', portionLabel: '1 bowl', portionCount: 2 })
    expect(await importEntries(b.repos, parsed)).toMatchObject({ created: 0, duplicates: 2 })
  })

  it('exports water as CSV', async () => {
    const { repos } = await seeded()
    const csv = exportWaterCsv(await repos.entries.listWater('2025-06-10').then((l) => l.map((w) => ({ ...w, date: '2025-06-10' }))))
    expect(csv.split('\n')[0]).toBe('date,ml,logged_at,id')
    expect(csv.split('\n')[1].startsWith('2025-06-10,250,')).toBe(true)
  })

  it('JSON backup restores everything into an empty database, without starter foods', async () => {
    const a = await seeded()
    await a.repos.foods.create({ ...drafts.oats, source: 'starter', sourceId: 'oats', name: 'Starter oats' })
    const text = await exportJson(a.db)
    const o = JSON.parse(text)
    expect(o).toMatchObject({ format: 'nibbl-export', version: 1 })
    expect(Object.keys(o.tables).sort()).toEqual(['food', 'meal_entry', 'saved_meal', 'saved_meal_item', 'target', 'target_adjustment', 'water_entry'])
    expect(o.tables.food.some((f: { source: string }) => f.source === 'starter')).toBe(false)

    const b = await setup()
    const n = await restoreJson(b.db, text)
    expect(n.meal_entry).toBe(2)
    expect((await b.repos.entries.totals('2025-06-10')).kcal).toBe(394)
    expect(await b.repos.entries.waterTotal('2025-06-10')).toBe(250)
    expect((await b.repos.targets.effective('2025-06-10')).total?.kcal).toBe(2400)
    expect((await b.repos.savedMeals.list())[0].items).toHaveLength(2)
    expect((await b.repos.foods.list()).map((f) => f.name).sort()).toEqual(['Milk', 'Oats'])
    // restoring twice changes nothing
    expect(Object.values(await restoreJson(b.db, text)).every((v) => v === 0)).toBe(true)
  })

  it('refuses files that are not Nibbl exports or are from a newer schema', async () => {
    const { db } = await setup()
    await expect(restoreJson(db, 'not json')).rejects.toBeInstanceOf(RestoreError)
    await expect(restoreJson(db, '{"format":"other"}')).rejects.toBeInstanceOf(RestoreError)
    await expect(restoreJson(db, JSON.stringify({ format: 'nibbl-export', version: 1, schema: 99, tables: {} }))).rejects.toThrow(/newer/)
    await expect(restoreJson(db, JSON.stringify({ format: 'nibbl-export', version: 1, schema: 1, tables: { food: 'x' } }))).rejects.toBeInstanceOf(RestoreError)
  })
})

describe('backup and re-import edge cases', () => {
  it('a backup of diary lines that point at starter foods restores into an empty database, and seeding afterwards does not duplicate', async () => {
    const { seedStarterFoods } = await import('../off/starter')
    const { starterFile } = await import('./helpers')
    const a = await setup()
    await seedStarterFoods(a.repos.foods, a.repos.settings, starterFile())
    const banana = (await a.repos.foods.bySource('starter', 'banana'))!
    await a.repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: banana })
    const text = await exportJson(a.db)
    expect(JSON.parse(text).tables.food.map((f: { source_id: string }) => f.source_id)).toEqual(['banana'])

    const b = await setup()
    await restoreJson(b.db, text)
    expect((await b.repos.entries.totals('2025-06-10')).kcal).toBeGreaterThan(0)
    await seedStarterFoods(b.repos.foods, b.repos.settings, starterFile())
    expect(await b.repos.foods.count('starter')).toBe(starterFile().foods.length)
    expect((await b.repos.foods.bySource('starter', 'banana'))?.id).toBe(banana.id)
  })

  it("re-importing Nibbl's own CSV into the same database adds nothing", async () => {
    const c = await setup()
    const oats = await c.repos.foods.create(drafts.oats)
    await c.repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: oats, quantity: 50 })
    const csv = exportEntriesCsv(await c.repos.entries.listByDate('2025-06-10'))
    expect(await importEntries(c.repos, parseNibblCsv(csv))).toMatchObject({ created: 0, duplicates: 1 })
    expect(await c.repos.entries.listByDate('2025-06-10')).toHaveLength(1)
  })
})
