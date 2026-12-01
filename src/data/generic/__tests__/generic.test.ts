// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkPer100 } from '../../../domain/nutrients'
import type { Nutrients } from '../../../domain/types'
import { setup } from '../../__tests__/helpers'
import {
  buildGeneric, cleanName, computeDish, energyOf, forEachCsvRow, hasBrandToken, parseCsv, parseDishes, parseNames, parseStarterMap,
  joinStarterParts, patchStarter, pickPortions, portionLabel, readUsdaFolder, serializeGeneric, splitStarter, STARTER_OFF_META, STARTER_USDA_META, toNutrients, type StarterFileLike, type UsdaFiles,
} from '../build'
import { genericById, genericToDraft, loadGenericIndex, searchGeneric, type GenericFile } from '../index'

const root = join(import.meta.dirname, '..', '..', '..', '..')
const read = (p: string): string => readFileSync(join(root, p), 'utf8')

// A few USDA rows as the CSV files carry them (headers and quoting as in the real downloads).
const FILES: UsdaFiles = {
  food_category: '"id","code","description"\n"9","0900","Fruits and Fruit Juices"\n"3","0300","Baby Foods"\n"11","1100","Vegetables and Vegetable Products"\n"1","0100","Dairy and Egg Products"\n"14","1400","Beverages"\n',
  measure_unit: '"id","name"\n"1000","cup"\n"1001","tablespoon"\n"9999","undetermined"\n',
  food: [
    '"fdc_id","data_type","description","food_category_id","publication_date"',
    '"1","sr_legacy_food","Bananas, raw","9","2019-04-01"',
    '"2","sr_legacy_food","Babyfood, banana puree","3","2019-04-01"',
    '"3","foundation_food","Bananas, raw","9","2019-04-01"',
    '"4","branded_food","ACME BANANA CHIPS","9","2019-04-01"',
    '"5","sr_legacy_food","Potatoes, flesh and skin, raw","11","2019-04-01"',
    '"6","foundation_food","Spinach, baby, raw","11","2019-04-01"',
    '"7","sr_legacy_food","Kraft, cheese slices, American, NFS","1","2019-04-01"',
    '"8","sr_legacy_food","Milk, whole, 3.25% milkfat, with added vitamin D","14","2019-04-01"',
    '"9","sr_legacy_food","Mystery food with no macros","11","2019-04-01"',
    '"10","sr_legacy_food","Onions, raw","11","2019-04-01"',
    '"11","sr_legacy_food","Beef, ground, 85% lean meat / 15% fat, raw","11","2019-04-01"',
  ].join('\n'),
  food_nutrient: [
    '"id","fdc_id","nutrient_id","amount","data_points","derivation_id","min","max","median","footnote","min_year_acquired"',
    ...nuts(1, { 1008: 89, 1003: 1.09, 1004: 0.33, 1005: 22.8, 1079: 2.6, 2000: 12.2, 1258: 0.11, 1093: 1 }),
    ...nuts(2, { 1008: 50, 1003: 1, 1004: 0.1, 1005: 12 }),
    // Foundation: no 1008, energy from the Atwater factors (2047), sugars from 1063 (not 2000), no fibre, no sodium
    ...nuts(3, { 2047: 88, 1003: 1.1, 1004: 0.3, 1005: 22.5, 1063: 12 }),
    ...nuts(4, { 1008: 500, 1003: 1, 1004: 30, 1005: 60 }),
    ...nuts(5, { 1008: 77, 1003: 2, 1004: 0.1, 1005: 17.5, 1079: 2.1, 2000: 0.8, 1258: 0.03, 1093: 6 }),
    // Foundation, 2048 only
    ...nuts(6, { 2048: 23, 1003: 2.9, 1004: 0.4, 1005: 3.6, 1079: 2.2 }),
    ...nuts(7, { 1008: 300, 1003: 18, 1004: 20, 1005: 8 }),
    ...nuts(8, { 1008: 61, 1003: 3.2, 1004: 3.3, 1005: 4.8, 2000: 5.1, 1093: 43 }),
    // no carbohydrate: left out, never zero
    ...nuts(9, { 1008: 100, 1003: 5, 1004: 5 }),
    ...nuts(10, { 1008: 40, 1003: 1.1, 1004: 0.1, 1005: 9.3, 1079: 1.7, 2000: 4.2, 1258: 0.04, 1093: 4 }),
    ...nuts(11, { 1008: 215, 1003: 18.6, 1004: 15, 1005: 0, 1093: 66 }),
  ].join('\n'),
  food_portion: [
    '"id","fdc_id","seq_num","amount","measure_unit_id","portion_description","modifier","gram_weight","data_points","footnote","min_year_acquired"',
    '"1","1","1","1","9999","medium (7"" to 7-7/8"" long)","","118","","",""',
    '"2","1","2","1","1000","","sliced","150","","",""',
    '"3","1","3","1","9999","","","1","","",""',
    '"4","5","1","1","9999","medium (2-1/4"" to 3-1/4"" dia)","","173","","",""',
    '"5","8","1","1","1000","","","244","","",""',
    '"6","8","2","0.5","1000","","","122","","",""',
    '"7","8","3","1","1001","","","15.3","","",""',
    '"8","8","4","1","1000","","duplicate of the first","244","","",""',
    '"9","10","1","1","9999","medium (2-1/2" dia)","","110","","",""',
  ].join('\n'),
}
function nuts(fdc: number, v: Record<number, number>): string[] {
  return Object.entries(v).map(([id, a], i) => `"${fdc}${i}","${fdc}","${id}","${a}","1","","","","","",""`)
}

describe('csv', () => {
  it('reads quotes, commas inside quotes, doubled quotes and CRLF', () => {
    const rows = parseCsv('"a","b c"\r\n"1","x, ""y"""\r\n"2",\r\n')
    expect(rows).toEqual([{ a: '1', 'b c': 'x, "y"' }, { a: '2', 'b c': '' }])
    const seen: string[][] = []
    forEachCsvRow('1,2\n3,4', (f) => seen.push(f))
    expect(seen).toEqual([['1', '2'], ['3', '4']])
  })
})

describe('USDA rows to Nibbl foods', () => {
  const usda = readUsdaFolder(FILES)
  const byId = new Map(usda.map((f) => [f.fdcId, f]))

  it('keeps only SR Legacy and Foundation foods and reads their nutrients and portions', () => {
    expect(usda.map((f) => f.fdcId).sort((a, b) => a - b)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10, 11])
    expect(byId.get(1)).toMatchObject({ table: 'usda-sr-legacy', category: 'Fruits and Fruit Juices' })
    expect(byId.get(3)?.table).toBe('usda-foundation')
    expect(byId.get(1)?.nutrients[1003]).toBe(1.09)
    expect(byId.get(1)?.portions).toHaveLength(3)
  })

  it('maps nutrients: kcal 1008, then Foundation 2047, then 2048; sugars 2000 else 1063; missing stays null, never zero', () => {
    expect(energyOf({ 1008: 10, 2047: 20, 2048: 30 })).toBe(10)
    expect(energyOf({ 2047: 20, 2048: 30 })).toBe(20)
    expect(energyOf({ 2048: 30 })).toBe(30)
    expect(energyOf({})).toBeNull()
    expect(toNutrients(byId.get(1)!.nutrients)).toEqual({ kcal: 89, protein_g: 1.1, carbs_g: 22.8, fat_g: 0.3, fiber_g: 2.6, sugar_g: 12.2, sat_fat_g: 0.1, sodium_mg: 1 })
    const f3 = toNutrients(byId.get(3)!.nutrients)
    expect(f3).toEqual({ kcal: 88, protein_g: 1.1, carbs_g: 22.5, fat_g: 0.3, fiber_g: null, sugar_g: 12, sat_fat_g: null, sodium_mg: null })
    expect(toNutrients(byId.get(6)!.nutrients)?.kcal).toBe(23)
    // a food without carbohydrate is not a food with 0 g carbohydrate
    expect(toNutrients(byId.get(9)!.nutrients)).toBeNull()
  })

  it('cleans names mechanically: singular first word, NFS and UPC out, long names shortened to the first three and last two parts', () => {
    expect(cleanName('Bananas, raw')).toBe('Banana, raw')
    expect(cleanName('Tomatoes, red, ripe, raw, year round average')).toBe('Tomato, red, ripe, raw, year round average')
    expect(cleanName('Potatoes, flesh and skin, raw')).toBe('Potato, flesh and skin, raw')
    expect(cleanName('Beans, snap, green, raw')).toBe('Beans, snap, green, raw') // plural-only foods stay
    expect(cleanName('Cheese, american, NFS')).toBe('Cheese, american')
    expect(cleanName('Crackers, cheese, UPC: 12345, sandwich-type')).toBe('Crackers, cheese, sandwich-type')
    expect(cleanName('Apples, raw, with skin (Includes foods for USDA\'s Food Distribution Program)')).toBe('Apple, raw, with skin')
    expect(cleanName('Chicken, broilers or fryers, breast, meat only, cooked, roasted, extra')).toBe('Chicken, broilers or fryers, breast, roasted, extra')
    expect(cleanName('Molasses')).toBe('Molasses')
  })

  it('reads household portions: labels with fractions and units, no duplicates, "100 g" is not repeated', () => {
    expect(portionLabel({ amount: 0.5, unit: 'cup', description: '', modifier: 'chopped', gramWeight: 75, seq: 1 })).toBe('½ cup, chopped')
    expect(portionLabel({ amount: 1, unit: 'tablespoon', description: '', modifier: '', gramWeight: 15, seq: 1 })).toBe('1 tbsp')
    expect(portionLabel({ amount: 2, unit: 'undetermined', description: 'slice', modifier: '', gramWeight: 60, seq: 1 })).toBe('2 slice')
    const banana = pickPortions(byId.get(1)!.portions)
    expect(banana).toEqual([{ label: '1 medium (7" to 7-7/8" long)', amount: 118 }, { label: '1 cup, sliced', amount: 150 }])
    const milk = pickPortions(byId.get(8)!.portions)
    expect(milk.map((p) => p.label)).toEqual(['1 cup', '½ cup', '1 tbsp'])
    expect(pickPortions(byId.get(8)!.portions, 2)).toHaveLength(2)
  })

  const dishes = parseDishes('Test stew | 1 bowl | 300 | 5:500;10:200 | 0.8 | potato, onion\n# a comment\n')
  const opts = (more: Partial<Parameters<typeof buildGeneric>[1]> = {}) => ({
    names: new Map<number, string>(), skip: new Set<number>(), dishes: [], generatedAt: '2026-11-20', version: 1, sources: [], ...more,
  })

  it('builds the table: excludes baby foods, brands and incomplete foods, keeps the Foundation row of a duplicate name', () => {
    const { file, report } = buildGeneric(usda, opts())
    const names = file.foods.map((f) => f.name)
    expect(names).not.toContain('Babyfood, banana puree')
    expect(names.some((n) => /kraft/i.test(n))).toBe(false)
    expect(names).not.toContain('Mystery food with no macros')
    const bananas = file.foods.filter((f) => f.name === 'Banana, raw')
    expect(bananas).toHaveLength(1)
    expect(bananas[0]).toMatchObject({ id: 'usda:3', provenance: { table: 'usda-foundation', fdcId: 3 }, group: 'fruit' })
    expect(bananas[0].nutrients.sodium_mg).toBeNull()
    expect(report).toMatchObject({ excluded: 2, incomplete: 1, duplicateNames: 1 })
    // beverages are per 100 ml
    expect(file.foods.find((f) => f.name === 'Milk, whole, 3.25% milkfat, with added vitamin D')).toMatchObject({ unit: 'ml', basis: 100, group: 'beverage' })
    expect(file.foods.find((f) => f.id === 'usda:5')).toMatchObject({ unit: 'g', group: 'vegetable' })
  })

  it('hand names win, mapped starter foods are not emitted again, and the size cap cuts from the tail', () => {
    const named = buildGeneric(usda, opts({ names: new Map([[5, 'Potato, raw']]), skip: new Set([1, 3]) })).file
    expect(named.foods.find((f) => f.id === 'usda:5')?.name).toBe('Potato, raw')
    expect(named.foods.some((f) => f.name.startsWith('Banana'))).toBe(false)
    const tiny = buildGeneric(usda, opts({ maxBytes: 700 }))
    expect(tiny.report.bytes).toBeLessThanOrEqual(700)
    expect(tiny.report.cutForSize).toBeGreaterThan(0)
    expect(buildGeneric(usda, opts({ maxFoods: 2 })).file.foods).toHaveLength(2)
  })

  it('serialises without null nutrients, and the loader puts them back', () => {
    const { file } = buildGeneric(usda, opts({ skip: new Set([1]) }))
    const json = serializeGeneric(file)
    expect(json).not.toContain('null')
    const ix = loadGenericIndex(JSON.parse(json) as GenericFile)
    const banana = ix.byId.get('usda:3')!
    expect(banana.nutrients).toMatchObject({ kcal: 88, fiber_g: null, sodium_mg: null })
    const draft = genericToDraft(banana)
    expect(draft).toMatchObject({ source: 'generic', sourceId: 'usda:3', baseUnit: 'g', basisAmount: 100 })
    // "100 g" is always available, after the household portions
    expect(draft.portions?.at(-1)).toEqual({ label: '100 g', amount: 100 })
    expect(genericById(ix, 'usda:6')?.nutrients.kcal).toBe(23)
    expect(genericById(ix, 'usda:999')).toBeNull()
  })

  it('computes a dish from its USDA ingredients: per 100 g of the cooked dish, with the weight factor', () => {
    const d = dishes[0]
    expect(d).toMatchObject({ name: 'Test stew', slug: 'test-stew', portionG: 300, cookedFactor: 0.8 })
    const { nutrients, ingredients } = computeDish(d, byId)
    // 500 g potato (77 kcal) + 200 g onion (40 kcal) = 465 kcal over 700 g x 0.8 = 560 g cooked
    expect(nutrients.kcal).toBe(Math.round((465 / 560) * 100))
    expect(nutrients.carbs_g).toBeCloseTo(((17.5 * 5 + 9.3 * 2) / 560) * 100, 1)
    expect(ingredients).toEqual([{ fdcId: 5, name: 'Potato, flesh and skin, raw', grams: 500 }, { fdcId: 10, name: 'Onion, raw', grams: 200 }])
    // sodium is known for both ingredients; a nutrient one of them lacks stays null for the dish
    expect(nutrients.sodium_mg).not.toBeNull()
    const withGap = computeDish({ ...d, ingredients: [...d.ingredients, { fdcId: 8, grams: 50 }] }, byId)
    expect(withGap.nutrients.fiber_g).toBeNull()
    expect(() => computeDish({ ...d, ingredients: [{ fdcId: 404, grams: 1 }] }, byId)).toThrow(/not in the USDA data/)
    expect(() => computeDish({ ...d, ingredients: [{ fdcId: 9, grams: 1 }] }, byId)).toThrow(/no energy or macros/)
    const built = buildGeneric(usda, opts({ dishes })).file
    expect(built.foods[0]).toMatchObject({ id: 'dish:test-stew', group: 'dish', provenance: { table: 'dish' } })
  })

  it('knows brand names', () => {
    expect(hasBrandToken('Candies, MARS SNACKFOOD US, MILKY WAY Bar')).toBe(true)
    expect(hasBrandToken("Apples, raw, with skin (Includes foods for USDA's Food Distribution Program)")).toBe(false)
    expect(hasBrandToken('Cheese, american, NFS')).toBe(false)
  })
})

describe('the starter split by data licence', () => {
  const food = (id: string, provenance: Record<string, unknown>, order?: number) => ({
    id, name: id, unit: 'g' as const, per100: { kcal: 50 }, portion: { label: '1', amount: 100 }, provenance, ...(order == null ? {} : { order }),
  })
  const off = { method: 'median of Open Food Facts products', n: 5, barcodes: ['1'] }
  const usda = { table: 'usda-sr-legacy', fdcId: 7 }
  const joined: StarterFileLike = { version: 3, count: 4, foods: [food('a', off), food('b', usda), food('c', off), food('d', usda)] }

  it('puts Open Food Facts foods in the ODbL file and USDA foods in the public domain file, with one version', () => {
    const { off: o, usda: u } = splitStarter(joined, '2026-11-30')
    expect(o.foods.map((f) => f.id)).toEqual(['a', 'c'])
    expect(u.foods.map((f) => f.id)).toEqual(['b', 'd'])
    expect([o.count, u.count]).toEqual([2, 2])
    expect([o.version, u.version]).toEqual([3, 3])
    expect(o.licence).toMatch(/ODbL/)
    expect(o.licence).toContain('Contains information from Open Food Facts, made available under the ODbL')
    expect(o.licence).toMatch(/Database Contents Licence/)
    expect(o.licence).toContain('https://opendatacommons.org/licenses/odbl/1-0/')
    expect(o.licence).toContain('https://opendatacommons.org/licenses/dbcl/1-0/')
    expect(u.licence).toMatch(/public domain/i)
    expect(u.licence).toMatch(/CC0-1\.0/)
    expect(JSON.stringify(STARTER_USDA_META)).not.toMatch(/ODbL|Open Food Facts/)
    expect(STARTER_OFF_META.licence).toMatch(/share-alike/)
  })

  it('joins back to the same list in the same order, and a second split changes nothing', () => {
    const { off: o, usda: u } = splitStarter(joined, '2026-11-30')
    const back = joinStarterParts(o, u)
    expect(back.foods.map((f) => f.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(back.count).toBe(4)
    expect(back.version).toBe(3)
    expect(splitStarter(back, '2026-11-30')).toEqual({ off: o, usda: u })
  })

  it('keeps an existing order, and a slug in both files keeps the Open Food Facts row', () => {
    const a = { version: 2, count: 2, foods: [food('x', off, 10), food('y', off, 4)] }
    const b = { version: 2, count: 1, foods: [food('x', usda, 10)] }
    const back = joinStarterParts(a, b)
    expect(back.foods.map((f) => f.id)).toEqual(['y', 'x'])
    expect(back.foods[1].provenance).toEqual(off)
  })
})

describe('the starter patch', () => {
  const starter: StarterFileLike = {
    version: 1, count: 2,
    foods: [
      { id: 'banana', name: 'Banana', unit: 'g', per100: { kcal: 90, protein_g: 1, carbs_g: 20, fat_g: 0.3, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }, portion: { label: '1 medium', amount: 118 }, provenance: { method: 'median of Open Food Facts products', n: 12, barcodes: ['1'] } },
      { id: 'skyr', name: 'Skyr', unit: 'g', per100: { kcal: 65, protein_g: 11, carbs_g: 4, fat_g: 0.2, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null }, portion: { label: '1 pot', amount: 150 }, provenance: { method: 'median of Open Food Facts products', n: 9, barcodes: ['2'] } },
    ],
  }
  const byId = new Map(readUsdaFolder(FILES).map((f) => [f.fdcId, f]))

  it('rewrites the mapped foods from USDA, keeps the rest, the count and the portions, and bumps the version once', () => {
    const map = parseStarterMap('# comment\nbanana\t1\n')
    const { file, patched } = patchStarter(starter, map, byId)
    expect(patched).toEqual(['banana'])
    expect(file.version).toBe(2)
    expect(file.count).toBe(2)
    expect(file.foods.map((f) => f.id)).toEqual(['banana', 'skyr'])
    expect(file.foods[0]).toMatchObject({ name: 'Banana', portion: { label: '1 medium', amount: 118 }, per100: { kcal: 89, carbs_g: 22.8, sodium_mg: 1 }, provenance: { table: 'usda-sr-legacy', fdcId: 1 } })
    expect(file.foods[1]).toEqual(starter.foods[1])
    // a second run changes nothing
    expect(patchStarter(file, map, byId).file.version).toBe(2)
  })

  it('refuses a map that points at nothing', () => {
    expect(() => patchStarter(starter, new Map([['banana', 404]]), byId)).toThrow(/not in the USDA data/)
    expect(() => patchStarter(starter, new Map([['kiwi', 1]]), byId)).toThrow(/no starter food/)
    expect(() => parseStarterMap('banana\t1\nbanana\t2')).toThrow(/duplicate/)
    expect(() => parseNames('x\ty')).toThrow(/bad line/)
  })
})

describe('the committed generic.json', () => {
  const raw = read('assets/foods/generic.json')
  const file = JSON.parse(raw) as GenericFile
  const ix = loadGenericIndex(file)
  const top = (q: string): string[] => searchGeneric(ix, q, 5).map((d) => d.name)

  it('stays inside the budget: at most 2,500 foods and 800 KB', () => {
    expect(file.foods.length).toBeGreaterThan(2000)
    expect(file.foods.length).toBeLessThanOrEqual(2500)
    expect(Buffer.byteLength(raw)).toBeLessThanOrEqual(800_000)
    expect(file.version).toBeGreaterThanOrEqual(1)
    expect(file.sources.length).toBeGreaterThanOrEqual(2)
    for (const s of file.sources) expect(s.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('finds potato, goulash, lasagne and kebab by their first letters, offline', () => {
    expect(top('pota')[0]).toMatch(/^Potato/)
    expect(top('gou')[0]).toBe('Goulash')
    expect(top('lasa')[0]).toBe('Lasagne')
    expect(top('keba').some((n) => /kebab/i.test(n))).toBe(true)
    expect(top('doner')[0]).toBe('Doner kebab')
    expect(top('moussaka')[0]).toBe('Moussaka')
    expect(top('shakshuka')[0]).toBe('Shakshuka')
  })

  it('has at least 40 dishes, each computed from USDA ingredients with a portion and sane values', () => {
    const dishes = file.foods.filter((f) => f.group === 'dish')
    expect(dishes.length).toBeGreaterThanOrEqual(40)
    const names = dishes.map((d) => d.name.toLowerCase())
    for (const must of ['goulash', 'lasagne', 'doner kebab', 'chili con carne', 'spaghetti bolognese', 'moussaka', 'paella', "shepherd's pie", 'pork schnitzel', 'ratatouille', 'pierogi', 'shakshuka', 'dal']) {
      expect(names.some((n) => n.startsWith(must) || n.includes(must)), must).toBe(true)
    }
    for (const d of dishes) {
      expect(d.id).toBe(`dish:${d.name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`)
      expect(d.portions.length, d.name).toBe(1)
      expect(d.provenance.table).toBe('dish')
      expect((d.provenance.ingredients as unknown[]).length).toBeGreaterThanOrEqual(3)
      expect(d.nutrients.kcal, d.name).toBeGreaterThan(20)
      expect(d.nutrients.kcal, d.name).toBeLessThan(450)
    }
    expect(genericToDraft(ix.byId.get('dish:goulash')!).provenance).toMatchObject({ table: 'dish', generic: true })
  })

  it('has unique ids and names, valid values, and household portions in the base unit', () => {
    const ids = new Set<string>()
    const names = new Set<string>()
    for (const f of ix.foods) {
      expect(ids.has(f.id), f.id).toBe(false)
      ids.add(f.id)
      expect(names.has(f.name.toLowerCase()), f.name).toBe(false)
      names.add(f.name.toLowerCase())
      expect(f.name.length).toBeGreaterThan(1)
      expect(f.name.length).toBeLessThanOrEqual(64)
      expect(checkPer100(f.nutrients, { complete: true }).filter((i) => i !== 'kcal_macro_mismatch'), f.name).toEqual([])
      expect(['g', 'ml']).toContain(f.unit)
      for (const p of f.portions) {
        expect(p.amount).toBeGreaterThan(0)
        expect(p.label.length).toBeGreaterThan(1)
      }
    }
  })

  it('is public-domain USDA data only: no brand names, no excluded categories', () => {
    const bad = ix.foods.filter((f) => hasBrandToken(f.name) && f.group !== 'dish')
    expect(bad.map((f) => f.name)).toEqual([])
    expect(ix.foods.some((f) => ['baby', 'fast-food', 'restaurant', 'native', 'branded'].includes(f.group))).toBe(false)
  })

  it('drafts adopt as source generic with the id generic:<sourceId>', async () => {
    const { repos } = await setup()
    const food = await repos.foods.adopt(genericById(ix, 'dish:goulash')!)
    expect(food).toMatchObject({ source: 'generic', sourceId: 'dish:goulash', id: 'generic:dish:goulash' })
    expect(food.portions[0]).toEqual({ label: '1 bowl', amount: 350 })
    expect(food.portions.at(-1)).toEqual({ label: '100 g', amount: 100 })
    const potato = await repos.foods.adopt(searchGeneric(ix, 'potato, raw', 1)[0])
    expect(potato.id.startsWith('generic:usda:')).toBe(true)
  })
})

describe('the committed starter files after the USDA patch', () => {
  const starterOff = JSON.parse(read('assets/foods/starter-off.json')) as StarterFileLike
  const starterUsda = JSON.parse(read('assets/foods/starter-usda.json')) as StarterFileLike
  // the app sees them as one set
  const starter = joinStarterParts(starterOff, starterUsda)
  const generic = loadGenericIndex(JSON.parse(read('assets/foods/generic.json')) as GenericFile)

  it('keeps its 308 foods across the two files, and the version is at least 2', () => {
    expect(starter.count).toBe(308)
    expect(starter.foods).toHaveLength(308)
    expect(starter.version).toBeGreaterThanOrEqual(2)
    expect(new Set(starter.foods.map((f) => f.id)).size).toBe(308)
  })

  it('USDA-sourced starter foods carry the USDA provenance and are not emitted twice in generic.json', () => {
    const usda = starter.foods.filter((f) => String(f.provenance.table ?? '').startsWith('usda'))
    expect(usda.length).toBeGreaterThan(100)
    for (const f of usda) {
      expect(f.provenance.fdcId, f.id).toBeGreaterThan(0)
      expect(generic.byId.has(`usda:${f.provenance.fdcId}`), f.id).toBe(false)
      expect(checkPer100(f.per100 as unknown as Nutrients, { complete: true }).filter((i) => i !== 'kcal_macro_mismatch'), f.id).toEqual([])
    }
    // the unmapped ones keep their Open Food Facts median
    expect(starter.foods.filter((f) => f.provenance.method === 'median of Open Food Facts products').length).toBe(308 - usda.length)
    expect(starter.foods.find((f) => f.id === 'banana')).toMatchObject({ per100: { kcal: 89 }, portion: { label: '1 medium', amount: 118 } })
  })

  it('whole orange, lemon and omelette are measured in grams, with USDA values and not the juice or ready-meal medians', () => {
    const byId = new Map(starter.foods.map((f) => [f.id, f]))
    expect(byId.get('orange')).toMatchObject({ unit: 'g', per100: { kcal: 47, carbs_g: 11.8 }, provenance: { fdcId: 169097 } })
    expect(byId.get('lemon')).toMatchObject({ unit: 'g', per100: { kcal: 29, carbs_g: 9.3 }, provenance: { fdcId: 167746 } })
    expect(byId.get('omelette')).toMatchObject({ unit: 'g', per100: { kcal: 154, protein_g: 10.6, carbs_g: 0.6 }, provenance: { fdcId: 172185 } })
    expect(byId.get('beer')).toMatchObject({ unit: 'ml', per100: { kcal: 43 }, provenance: { fdcId: 168746 } })
    expect(byId.get('white-wine')).toMatchObject({ unit: 'ml', per100: { kcal: 84 }, provenance: { fdcId: 174110 } })
  })
})
