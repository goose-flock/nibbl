// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { loadStarter, seedStarterFoods, starterToDraft, validateStarter, validateStarterSet } from '../off/starter'
import { checkPer100 } from '../../domain/nutrients'
import { setup, starterFile, starterOffFile, starterUsdaFile } from './helpers'

describe('starter set', () => {
  const file = starterFile()

  it('has at least 300 foods with a licence note, provenance and no structural problems', () => {
    expect(file.foods.length).toBeGreaterThanOrEqual(300)
    expect(file.count).toBe(file.foods.length)
    expect(file.licence).toMatch(/ODbL/)
    expect(file.source).toMatch(/Open Food Facts/)
    expect(validateStarter(starterOffFile())).toEqual([])
    expect(validateStarter(starterUsdaFile())).toEqual([])
    expect(validateStarterSet(starterOffFile(), starterUsdaFile())).toEqual([])
  })

  it('is split by data licence: the ODbL file holds only Open Food Facts foods, the public domain file only USDA foods', () => {
    const off = starterOffFile()
    const usda = starterUsdaFile()
    expect(off.count).toBe(137)
    expect(usda.count).toBe(171)
    expect(off.foods).toHaveLength(137)
    expect(usda.foods).toHaveLength(171)
    expect(off.licence).toMatch(/ODbL/)
    expect(off.licence).toMatch(/Database Contents Licence/)
    expect(off.licence).toContain('Contains information from Open Food Facts, made available under the ODbL')
    expect(off.licence).toContain('https://opendatacommons.org/licenses/odbl/1-0/')
    expect(off.licence).toContain('https://opendatacommons.org/licenses/dbcl/1-0/')
    expect(usda.licence).toMatch(/public domain/i)
    expect(usda.licence).toMatch(/CC0-1\.0/)
    expect(usda.licence + usda.source + usda.method).not.toMatch(/ODbL|Open Food Facts/)
    expect(off.foods.every((f) => 'method' in f.provenance && 'barcodes' in f.provenance)).toBe(true)
    expect(usda.foods.every((f) => 'table' in f.provenance && String(f.provenance.table).startsWith('usda'))).toBe(true)
    expect(off.version).toBe(usda.version)
    expect(JSON.stringify(usda)).not.toMatch(/ODbL|Open Food Facts|barcodes/)
  })

  it('loadStarter gives the app one set: same count, unique ids, one stable order, highest version', () => {
    const off = starterOffFile()
    const usda = starterUsdaFile()
    const joined = loadStarter(off, usda)
    expect(joined.count).toBe(308)
    expect(joined.foods).toHaveLength(308)
    expect(new Set(joined.foods.map((f) => f.id)).size).toBe(308)
    expect(joined.version).toBe(Math.max(off.version, usda.version))
    const orders = joined.foods.map((f) => f.order as number)
    expect(orders.every((n) => Number.isInteger(n))).toBe(true)
    expect(orders).toEqual([...orders].sort((a, b) => a - b))
    expect(joined.foods.find((f) => f.id === 'banana')).toMatchObject({ name: 'Banana', portion: { label: '1 medium', amount: 118 } })
    // the argument order does not matter for the result
    expect(loadStarter(usda, off).foods.map((f) => f.id)).toEqual(joined.foods.map((f) => f.id))
  })

  it('validateStarterSet catches a food in the wrong file, an id in both files and a version mismatch', () => {
    const off = starterOffFile()
    const usda = starterUsdaFile()
    const problems = validateStarterSet(
      { ...off, version: off.version + 1, foods: [...off.foods, usda.foods[0]], count: off.foods.length + 1 },
      { ...usda, foods: [...usda.foods, off.foods[0]], count: usda.foods.length + 1 },
    )
    expect(problems.some((p) => /holds a USDA food/.test(p))).toBe(true)
    expect(problems.some((p) => /holds a non-USDA food/.test(p))).toBe(true)
    expect(problems.some((p) => /versions differ/.test(p))).toBe(true)
    expect(problems.some((p) => /in both files/.test(p))).toBe(true)
    expect(problems.some((p) => /mixes Open Food Facts and USDA/.test(p))).toBe(true)
  })

  it('every food passes the per-100 plausibility checks', () => {
    for (const f of file.foods) {
      const issues = checkPer100({ ...f.per100 }, { complete: true }).filter((i) => i !== 'kcal_macro_mismatch')
      expect(issues, f.name).toEqual([])
    }
  })

  it('covers the foods a person logs every day', () => {
    const names = file.foods.map((f) => f.name.toLowerCase())
    for (const must of ['banana', 'apple', 'egg, whole', 'white rice, cooked', 'chicken breast', 'oats, rolled', 'whole milk', 'olive oil', 'butter', 'greek yogurt', 'white bread', 'peanut butter']) {
      expect(names, must).toContain(must)
    }
  })

  it('liquids are per 100 ml, solids per 100 g, and each food has a household portion', () => {
    const milk = file.foods.find((f) => f.name === 'Whole milk')!
    expect(milk.unit).toBe('ml')
    expect(file.foods.find((f) => f.name === 'Banana')!.unit).toBe('g')
    expect(file.foods.every((f) => f.portion.label && f.portion.amount > 0)).toBe(true)
  })

  it('validateStarter catches duplicates, a missing licence and missing provenance', () => {
    const bad = { ...file, licence: '', foods: [file.foods[0], file.foods[0], { ...file.foods[1], provenance: { method: '', n: 0, barcodes: [] } }] }
    const problems = validateStarter(bad)
    expect(problems.some((p) => /licence/.test(p))).toBe(true)
    expect(problems.some((p) => /duplicate/.test(p))).toBe(true)
    expect(problems.some((p) => /provenance/.test(p))).toBe(true)
    expect(validateStarter(null)).toEqual(['foods is missing'])
  })

  it('validateStarter wants the ODbL credit line on an Open Food Facts file', () => {
    const off = starterOffFile()
    expect(validateStarter({ ...off, licence: 'Open Database Licence (ODbL) 1.0' }).some((p) => /credit line/.test(p))).toBe(true)
    const noUri = 'Open Database Licence (ODbL) 1.0. Contains information from Open Food Facts, made available under the ODbL.'
    const uriProblems = validateStarter({ ...off, licence: noUri })
    expect(uriProblems.some((p) => /ODbL licence URI/.test(p))).toBe(true)
    expect(uriProblems.some((p) => /DbCL licence URI/.test(p))).toBe(true)
    expect(validateStarter({ ...off, licence: 'something else' }).some((p) => /ODbL/.test(p))).toBe(true)
  })
})

describe('seedStarterFoods', () => {
  it('fills an empty database once, so the first search has real data', async () => {
    const { repos } = await setup()
    const file = starterFile()
    expect(await repos.foods.count()).toBe(0)
    expect(await seedStarterFoods(repos.foods, repos.settings, file)).toBe(file.foods.length)
    expect(await repos.foods.count('starter')).toBe(file.foods.length)
    expect(await repos.settings.get('starterVersion')).toBe(file.version)
    expect(await seedStarterFoods(repos.foods, repos.settings, file)).toBe(0)
    expect(await repos.foods.count('starter')).toBe(file.foods.length)
  })

  it('a newer version refreshes starter rows but leaves custom foods and logged history alone', async () => {
    const { repos } = await setup()
    const file = starterFile()
    await seedStarterFoods(repos.foods, repos.settings, file)
    const banana = (await repos.foods.bySource('starter', 'banana'))!
    const entry = await repos.entries.logFood({ date: '2025-06-10', slot: 'snack', food: banana })
    const mine = await repos.foods.create({ source: 'custom', name: 'Banana (mine)', baseUnit: 'g', basisAmount: 100, nutrients: { ...banana.nutrients, kcal: 100 } })
    const v2 = { ...file, version: file.version + 1, foods: file.foods.map((f) => (f.id === 'banana' ? { ...f, per100: { ...f.per100, kcal: 91 } } : f)) }
    expect(await seedStarterFoods(repos.foods, repos.settings, v2)).toBe(file.foods.length)
    expect((await repos.foods.bySource('starter', 'banana'))?.nutrients.kcal).toBe(91)
    expect((await repos.foods.bySource('starter', 'banana'))?.id).toBe(banana.id)
    expect((await repos.foods.get(mine.id))?.nutrients.kcal).toBe(100)
    expect((await repos.entries.get(entry.id))?.nutrients.kcal).toBe(entry.nutrients.kcal)
  })

  it('a device that already seeded the same version from the single file gets nothing written again, and no duplicates', async () => {
    const { repos } = await setup()
    const file = starterFile()
    // what version 2 of the single starter file left behind: 308 starter rows and the marker
    await seedStarterFoods(repos.foods, repos.settings, { ...file, foods: file.foods.map(({ order: _order, ...f }) => f) })
    const before = await repos.foods.count('starter')
    expect(before).toBe(308)
    // the joined two-file set has the same version, ids and count: the boot seed is a no-op
    expect(await seedStarterFoods(repos.foods, repos.settings, loadStarter(starterOffFile(), starterUsdaFile()))).toBe(0)
    expect(await repos.foods.count('starter')).toBe(308)
    expect(await repos.foods.count()).toBe(308)
  })

  it('maps a starter food to a draft with a 100 g/ml portion appended', () => {
    const file = starterFile()
    const d = starterToDraft(file.foods.find((f) => f.name === 'Whole milk')!, file)
    expect(d).toMatchObject({ source: 'starter', baseUnit: 'ml', basisAmount: 100 })
    expect(d.portions!.at(-1)).toEqual({ label: '100 ml', amount: 100 })
    expect(d.provenance).toMatchObject({ licence: 'ODbL' })
    const banana = starterToDraft(file.foods.find((f) => f.name === 'Banana')!, file)
    expect(banana.provenance).toMatchObject({ licence: 'public domain (USDA FoodData Central)' })
  })
})
