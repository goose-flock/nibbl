// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The pure half of the generic food table build: USDA FoodData Central rows in, `generic.json` and the
 * patched starter file out. `scripts/build-generic.ts` reads the CSV files and writes the results; this file does no I/O,
 * so vitest runs it on a fixture of a few rows. Not part of the app bundle.
 *
 * Imports carry the .ts extension because the script runs this file directly under Node (type stripping). Only
 * erasable TypeScript here: no enums, no parameter properties.
 */
import type { FoodDraft, Nutrients, Portion } from '../../domain/types.ts'
import { checkPer100 } from '../../domain/nutrients.ts'
import type { GenericFile, GenericFood } from './index.ts'

// ----------------------------------------------------------------------------------------------- CSV

/** Parse CSV text (RFC 4180 quoting) and call `onRow` for every record, header included. The array is fresh per row. */
export function forEachCsvRow(text: string, onRow: (fields: string[]) => void): void {
  let field = ''
  let row: string[] = []
  let quoted = false
  const n = text.length
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i)
    if (quoted) {
      if (c === 34) {
        if (text.charCodeAt(i + 1) === 34) {
          field += '"'
          i++
        } else quoted = false
      } else field += text[i]
    } else if (c === 34) quoted = true
    else if (c === 44) {
      row.push(field)
      field = ''
    } else if (c === 10 || c === 13) {
      if (c === 13 && text.charCodeAt(i + 1) === 10) i++
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') onRow(row)
      row = []
    } else field += text[i]
  }
  if (field !== '' || row.length) {
    row.push(field)
    onRow(row)
  }
}

/** Parse a CSV file into one object per data row, keyed by the header. For small files only. */
export function parseCsv(text: string): Record<string, string>[] {
  const out: Record<string, string>[] = []
  let header: string[] | null = null
  forEachCsvRow(text, (f) => {
    if (!header) header = f.map((h) => h.trim())
    else {
      const o: Record<string, string> = {}
      header.forEach((h, i) => {
        o[h] = f[i] ?? ''
      })
      out.push(o)
    }
  })
  return out
}

// ----------------------------------------------------------------------------------------------- USDA tables

export type UsdaTable = 'usda-sr-legacy' | 'usda-foundation'

export interface UsdaPortion {
  amount: number
  unit: string
  description: string
  modifier: string
  gramWeight: number
  seq: number
}

/** One USDA food with the nutrients Nibbl reads (by USDA nutrient id, per 100 g) and its household portions. */
export interface UsdaFood {
  fdcId: number
  table: UsdaTable
  description: string
  category: string
  nutrients: Record<number, number>
  portions: UsdaPortion[]
}

/** The text of the five CSV files of one USDA download folder. */
export interface UsdaFiles {
  food: string
  food_nutrient: string
  food_portion: string
  food_category: string
  measure_unit: string
}

/** USDA nutrient ids Nibbl reads: energy 1008 (Foundation: 2047, then 2048), protein, fat, carbs, fibre, sugars (2000, else 1063), saturated fat, sodium. */
export const NUTRIENT_IDS = [1008, 2047, 2048, 1003, 1004, 1005, 1079, 2000, 1063, 1258, 1093] as const
const WANTED = new Set<number>(NUTRIENT_IDS)

const DATA_TYPES: Record<string, UsdaTable> = { sr_legacy_food: 'usda-sr-legacy', foundation_food: 'usda-foundation' }

/** Read one download folder. Only `sr_legacy_food` and `foundation_food` rows are kept; everything else in the file is ignored. */
export function readUsdaFolder(files: UsdaFiles): UsdaFood[] {
  const categories = new Map<string, string>()
  for (const r of parseCsv(files.food_category)) categories.set(r.id, r.description)
  const units = new Map<string, string>()
  for (const r of parseCsv(files.measure_unit)) units.set(r.id, r.name)

  const foods = new Map<number, UsdaFood>()
  forEachCsvRow(files.food, (f) => {
    // fdc_id, data_type, description, food_category_id, publication_date
    const table = DATA_TYPES[f[1]]
    if (!table) return
    const fdcId = Number(f[0])
    if (!Number.isFinite(fdcId)) return
    foods.set(fdcId, { fdcId, table, description: f[2] ?? '', category: categories.get(f[3]) ?? '', nutrients: {}, portions: [] })
  })

  let first = true
  forEachCsvRow(files.food_nutrient, (f) => {
    if (first) {
      first = false
      return
    }
    // id, fdc_id, nutrient_id, amount, ...
    const food = foods.get(Number(f[1]))
    if (!food) return
    const id = Number(f[2])
    if (!WANTED.has(id)) return
    const amount = Number(f[3])
    if (f[3] !== '' && Number.isFinite(amount)) food.nutrients[id] = amount
  })

  first = true
  forEachCsvRow(files.food_portion, (f) => {
    if (first) {
      first = false
      return
    }
    // id, fdc_id, seq_num, amount, measure_unit_id, portion_description, modifier, gram_weight, ...
    const food = foods.get(Number(f[1]))
    if (!food) return
    const gramWeight = Number(f[7])
    const amount = Number(f[3])
    if (!(gramWeight > 0) || !(amount > 0)) return
    food.portions.push({
      amount, unit: units.get(f[4]) ?? '', description: (f[5] ?? '').trim(), modifier: (f[6] ?? '').trim(), gramWeight, seq: Number(f[2]) || 0,
    })
  })
  for (const food of foods.values()) food.portions.sort((a, b) => a.seq - b.seq)
  return [...foods.values()]
}

// ----------------------------------------------------------------------------------------------- nutrients

const round1 = (n: number): number => Math.round(n * 10) / 10

/** Energy kcal: 1008, else Foundation's Atwater 2047, else 2048. */
export function energyOf(n: Record<number, number>): number | null {
  return n[1008] ?? n[2047] ?? n[2048] ?? null
}

/**
 * USDA nutrients to Nibbl's per-100 set. Energy and the three macros must all be present (otherwise null: the food is
 * left out); fibre, sugars, saturated fat and sodium stay null when USDA has no value. Missing is never zero.
 */
export function toNutrients(n: Record<number, number>): Nutrients | null {
  const kcal = energyOf(n)
  const protein = n[1003]
  const fat = n[1004]
  const carbs = n[1005]
  if (kcal == null || protein == null || fat == null || carbs == null) return null
  const opt = (v: number | undefined): number | null => (v == null ? null : round1(v))
  return {
    kcal: Math.round(kcal),
    protein_g: round1(protein),
    carbs_g: round1(carbs),
    fat_g: round1(fat),
    fiber_g: opt(n[1079]),
    sugar_g: opt(n[2000] ?? n[1063]),
    sat_fat_g: opt(n[1258]),
    sodium_mg: n[1093] == null ? null : Math.round(n[1093]),
  }
}

// ----------------------------------------------------------------------------------------------- names

const CATEGORY_GROUPS: Record<string, string> = {
  'dairy and egg products': 'dairy-egg', 'spices and herbs': 'spices', 'baby foods': 'baby', 'fats and oils': 'fats-oils',
  'poultry products': 'poultry', 'soups, sauces, and gravies': 'soups-sauces', 'sausages and luncheon meats': 'sausages',
  'breakfast cereals': 'breakfast-cereal', 'fruits and fruit juices': 'fruit', 'pork products': 'pork',
  'vegetables and vegetable products': 'vegetable', 'nut and seed products': 'nuts-seeds', 'beef products': 'beef',
  beverages: 'beverage', 'finfish and shellfish products': 'fish', 'legumes and legume products': 'legumes',
  'lamb, veal, and game products': 'lamb-game', 'baked products': 'baked', sweets: 'sweets', 'cereal grains and pasta': 'grains-pasta',
  'fast foods': 'fast-food', 'meals, entrees, and side dishes': 'meals', snacks: 'snacks', 'american indian/alaska native foods': 'native',
  'restaurant foods': 'restaurant', 'branded food products database': 'branded', 'quality control materials': 'quality-control',
  'alcoholic beverages': 'alcohol',
}

export function groupOf(category: string): string {
  const k = category.trim().toLowerCase()
  return CATEGORY_GROUPS[k] ?? (k.replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '') || 'other')
}

/** Categories that are left out: baby foods, fast foods, restaurant foods, American Indian/Alaska Native foods, branded. */
const EXCLUDED_GROUPS = new Set(['baby', 'fast-food', 'restaurant', 'native', 'branded', 'quality-control'])

/** Brand names that slip through in SR Legacy outside the branded category. */
const BRAND = new RegExp(
  `\\b(?:${[
    'upc', 'pillsbury', 'kraft', "campbell'?s", 'general mills', "kellogg'?s?", 'nestle', 'quaker', 'pepperidge', "mcdonald'?s",
    'burger king', "wendy'?s", 'subway', 'taco bell', 'pizza hut', "domino'?s", 'kfc', 'hormel', 'oscar mayer', 'nabisco', 'keebler',
    'pringles', 'doritos', 'cheerios', 'oreo', 'snickers', "hershey'?s?", "reese'?s", 'kit kat', 'starbucks', 'gerber', 'heinz',
    "hunt'?s", 'jimmy dean', "ben & jerry'?s", 'haagen', 'healthy choice', 'lean cuisine', "stouffer'?s", 'banquet', 'swanson',
    'slim-?fast', 'ensure', 'similac', 'enfamil', 'worthington', 'morningstar', 'boca', 'gardenburger', 'tofutti', 'yoplait',
    'dannon', 'kashi', 'malt-o-meal', 'nutri-grain', 'special k', 'lucky charms', 'froot loops', "cap'n crunch", 'wheaties',
    'nesquik', 'ovaltine', 'gatorade', 'powerade', 'red bull', 'snapple', 'mountain dew', 'pepsi', 'coca-cola', 'sprite', 'fanta',
    'dr\\.? pepper', 'schweppes', 'sunny delight', 'kool-aid', 'crystal light', 'capri sun', 'minute maid', 'tropicana',
    'ocean spray', "welch'?s", "mott'?s", 'del monte', 'birds eye', 'green giant', "libby'?s", "bush'?s", 'goya', 'old el paso',
    'ragu', 'prego', "newman'?s", 'hidden valley', 'wish-bone', "hellmann'?s", "french'?s", 'tabasco', 'mccormick', "lawry'?s",
    'jell-o', 'cool whip', 'rice-a-roni', "uncle ben'?s", "zatarain'?s", 'knorr', 'bisquick', 'duncan hines', 'betty crocker',
    'aunt jemima', 'eggo', 'pop-tarts', 'hot pockets', "totino'?s", 'digiorno', 'tombstone', 'red baron', "marie callender'?s",
    'chef boyardee', 'hamburger helper', 'lunchables', 'weight watchers', 'jenny craig', 'atkins', 'power ?bar', 'balance bar',
    'nature valley', 'fruit roll-ups', "orville redenbacher'?s", 'cracker jack', 'goldfish', 'cheez-it', 'triscuit', 'wheat thins',
    'little debbie', 'hostess', "entenmann'?s", 'twinkies', 'sara lee', 'tostitos', 'sun-?maid', 'planters',
  ].join('|')})\\b`,
  'i',
)

/** A fully upper-case word (MARS, POST, V8) or a capitalised brand word names a brand; USDA, NFS and a few others do not. */
export function hasBrandToken(description: string): boolean {
  // "USDA's" is the agency, not a brand: the apostrophe ends the token.
  for (const m of description.matchAll(/\b[A-Z][A-Z0-9&-]{2,}\b/g)) if (!['USDA', 'NFS', 'UPC', 'BBQ', 'HFCS'].includes(m[0])) return true
  return /\bGlutino\b/.test(description)
}

/** Descriptions that name a restaurant, a school lunch or a baby food are not generic foods. */
const NOT_GENERIC = /\b(restaurant|fast food|school lunch|babyfood|baby food|infant formula|toddler)\b/i

const NOISE_PHRASES: RegExp[] = [
  /\s*\(includes foods for usda'?s food distribution program\)/gi,
  /,?\s*usda commodity\b/gi,
  /,?\s*\bnfs\b/gi,
  /,?\s*\bupc:?\s*[^,]*/gi,
  /\s*\(?\bfor use on (?:sandwiches|tacos)\)?/gi,
]

/** Plural words that stay plural as a food name ("Beans, snap" is fine, "Bean, snap" is not). */
const KEEP_PLURAL = new Set([
  'beans', 'peas', 'oats', 'lentils', 'noodles', 'grits', 'greens', 'chickpeas', 'sprouts', 'nuts', 'seeds', 'spices', 'crackers',
  'cookies', 'cereals', 'candies', 'sweets', 'snacks', 'soups', 'sauces', 'beverages', 'fish', 'molasses', 'hummus', 'couscous',
  'oysters', 'clams', 'mussels', 'shrimp', 'scallops', 'crabs', 'prawns', 'fries', 'chips', 'pretzels', 'waffles', 'pancakes',
  'muffins', 'biscuits', 'rolls', 'sprinkles', 'syrups', 'pickles', 'olives', 'raisins', 'currants', 'prunes', 'dates', 'figs',
  'grapes', 'cherries', 'strawberries', 'blueberries', 'raspberries', 'blackberries', 'cranberries', 'gooseberries', 'berries',
  'sardines', 'anchovies', 'meatballs', 'nachos', 'tortillas', 'dumplings', 'gnocchi', 'macaroni', 'spaghetti', 'brussels',
])

/** "Bananas" to "Banana", "Tomatoes" to "Tomato"; plural-only foods stay as they are. */
export function singularFirst(word: string): string {
  const lower = word.toLowerCase()
  if (KEEP_PLURAL.has(lower) || lower.length < 4) return word
  if (/(ss|us|is|ous)$/.test(lower) || !lower.endsWith('s')) return word
  if (lower.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (/(oes)$/.test(lower)) return word.slice(0, -2)
  return word.slice(0, -1)
}

const toSentenceCase = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)

/**
 * The mechanical name clean-up: "Bananas, raw" becomes "Banana, raw"; "NFS", "UPC" and commodity
 * notes go; a name of more than five parts keeps its first three and the last two (the state: "cooked, roasted").
 */
export function cleanName(description: string): string {
  let s = description.replace(/\s+/g, ' ').trim()
  for (const re of NOISE_PHRASES) s = s.replace(re, '')
  s = s.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/^,\s*|,\s*$/g, '').trim()
  let parts = s.split(',').map((p) => p.trim()).filter(Boolean)
  if (parts.length > 5) parts = [...parts.slice(0, 3), ...parts.slice(-2)]
  if (parts.length === 0) return ''
  if (parts[0].split(' ').length === 1) parts[0] = singularFirst(parts[0])
  parts[0] = toSentenceCase(parts[0])
  let out = parts.join(', ')
  if (out.length > 64) out = `${out.slice(0, 63).replace(/[ ,]+\S*$/, '')}`
  return out
}

// ----------------------------------------------------------------------------------------------- portions

const FRACTIONS: [number, string][] = [[0.25, '¼'], [0.33, '⅓'], [0.5, '½'], [0.66, '⅔'], [0.67, '⅔'], [0.75, '¾']]

function amountText(a: number): string {
  const whole = Math.floor(a + 1e-9)
  const rest = a - whole
  if (rest < 0.02) return String(whole)
  const f = FRACTIONS.find(([v]) => Math.abs(v - rest) < 0.02)
  if (f) return whole > 0 ? `${whole}${f[1]}` : f[1]
  return String(Math.round(a * 100) / 100)
}

const UNIT_SHORT: Record<string, string> = { tablespoon: 'tbsp', teaspoon: 'tsp', 'fl oz': 'fl oz', ounce: 'oz', pound: 'lb', gram: 'g' }

/** "1 cup, chopped", "2 tbsp", "1 medium (2-3/4" dia)" from one USDA portion row. */
export function portionLabel(p: UsdaPortion): string {
  const unit = p.unit && p.unit !== 'undetermined' ? (UNIT_SHORT[p.unit] ?? p.unit) : ''
  const desc = p.description.replace(/\s+/g, ' ').trim()
  const mod = p.modifier.replace(/\s+/g, ' ').trim()
  const noun = unit || desc || mod
  const rest = unit ? [desc, mod] : desc ? [mod] : []
  const label = `${amountText(p.amount)} ${noun}${rest.filter(Boolean).length ? `, ${rest.filter(Boolean).join(', ')}` : ''}`
  return label.replace(/\s+/g, ' ').slice(0, 48).trim()
}

/** Up to three household portions (first = default), grams in the food's base unit; duplicates and silly weights left out. */
export function pickPortions(portions: UsdaPortion[], max = 3): Portion[] {
  const out: Portion[] = []
  const seen = new Set<string>()
  for (const p of portions) {
    if (out.length >= max) break
    if (p.gramWeight > 2000 || p.gramWeight < 1) continue
    const label = portionLabel(p)
    // "1" or "1 serving" without a description says nothing.
    if (!/[a-z]/i.test(label.replace(/^[\d½¼¾⅓⅔.]+\s*/, '').replace(/^serving$/i, '')) || seen.has(label.toLowerCase())) continue
    seen.add(label.toLowerCase())
    out.push({ label, amount: Math.round(p.gramWeight * 10) / 10 })
  }
  return out
}

// ----------------------------------------------------------------------------------------------- dishes

/** One typical home dish (scripts/dishes.tsv): per 100 g computed from the USDA ingredients, as cooked. */
export interface DishSpec {
  name: string
  slug: string
  portionLabel: string
  portionG: number
  ingredients: { fdcId: number; grams: number }[]
  /** Cooked weight over the ingredients' summed weight (water lost or taken up). */
  cookedFactor: number
}

/** `name | portion label | portion grams | fdcId:grams;fdcId:grams | cooked weight factor`, one dish per line, `#` comments. */
export function parseDishes(tsv: string): DishSpec[] {
  const out: DishSpec[] = []
  for (const line of tsv.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const [name, label, grams, ingredients, factor] = line.split('|').map((s) => s.trim())
    if (!name || !label || !ingredients) throw new Error(`dishes.tsv: bad line: ${line}`)
    const list = ingredients.split(';').map((x) => {
      const [id, g] = x.split(':')
      const fdcId = Number(id)
      const gr = Number(g)
      if (!(fdcId > 0) || !(gr > 0)) throw new Error(`dishes.tsv: bad ingredient "${x}" in ${name}`)
      return { fdcId, grams: gr }
    })
    const slug = name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    out.push({ name, slug, portionLabel: label, portionG: Number(grams), ingredients: list, cookedFactor: Number(factor) || 1 })
  }
  return out
}

/**
 * Nutrients per 100 g of the cooked dish. An optional nutrient that any ingredient lacks stays null for the dish;
 * energy and the three macros must exist for every ingredient.
 */
export function computeDish(spec: DishSpec, byFdc: Map<number, UsdaFood>): { nutrients: Nutrients; ingredients: { fdcId: number; name: string; grams: number }[] } {
  const total = spec.ingredients.reduce((s, i) => s + i.grams, 0)
  const cooked = total * spec.cookedFactor
  const sums: Record<string, number | null> = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, sugar_g: 0, sat_fat_g: 0, sodium_mg: 0 }
  const names: { fdcId: number; name: string; grams: number }[] = []
  for (const ing of spec.ingredients) {
    const food = byFdc.get(ing.fdcId)
    if (!food) throw new Error(`dish "${spec.name}": ingredient ${ing.fdcId} is not in the USDA data`)
    const n = toNutrients(food.nutrients)
    if (!n) throw new Error(`dish "${spec.name}": ingredient ${ing.fdcId} (${food.description}) has no energy or macros`)
    names.push({ fdcId: ing.fdcId, name: cleanName(food.description), grams: ing.grams })
    const k = ing.grams / 100
    for (const key of Object.keys(sums) as (keyof Nutrients)[]) {
      const v = n[key]
      sums[key] = sums[key] == null || v == null ? null : (sums[key] as number) + v * k
    }
  }
  const per100 = (v: number | null): number | null => (v == null ? null : (v / cooked) * 100)
  const o = (v: number | null): number | null => (v == null ? null : round1(per100(v) as number))
  return {
    nutrients: {
      kcal: Math.round(per100(sums.kcal as number) as number),
      protein_g: o(sums.protein_g) as number,
      carbs_g: o(sums.carbs_g) as number,
      fat_g: o(sums.fat_g) as number,
      fiber_g: o(sums.fiber_g),
      sugar_g: o(sums.sugar_g),
      sat_fat_g: o(sums.sat_fat_g),
      sodium_mg: sums.sodium_mg == null ? null : Math.round(per100(sums.sodium_mg) as number),
    },
    ingredients: names,
  }
}

// ----------------------------------------------------------------------------------------------- selection

const CATEGORY_WEIGHT: Record<string, number> = {
  fruit: 12, vegetable: 12, 'dairy-egg': 10, legumes: 9, 'grains-pasta': 9, baked: 8, meals: 8, poultry: 7, fish: 7, beverage: 7,
  'nuts-seeds': 6, 'fats-oils': 6, 'soups-sauces': 6, 'breakfast-cereal': 6, beef: 5, pork: 5, sweets: 5, sausages: 4, snacks: 4,
  alcohol: 4, 'lamb-game': 1, spices: 0,
}

/** Higher is more worth a place in the 2,500: generic, plain, everyday foods first. Pure and deterministic. */
export function priorityOf(f: UsdaFood, hand: boolean): number {
  const d = f.description
  const commas = (d.match(/,/g) ?? []).length
  let s = CATEGORY_WEIGHT[groupOf(f.category)] ?? 2
  if (hand) s += 1000
  if (f.table === 'usda-foundation') s += 6
  s -= commas * 5
  if (d.length > 40) s -= (d.length - 40) / 4
  if (/\b(raw|cooked|boiled|baked|roasted|grilled|fried|steamed|canned|dried|frozen|toasted)\b/i.test(d)) s += 3
  if (/\b(imitation|substitute|commodity|school lunch|institutional|dehydrated|unprepared|not reconstituted|from restaurant|prepared from recipe|mature seeds|low sodium|reduced sodium|fat[- ]free|reduced fat|light|diet|sugar[- ]free|low[- ]calorie|enriched|fortified|with added|vitamin|calcium|infant|toddler|formula|whey, acid|protein isolate|bologna|headcheese|variety meats|by-products|organ|\bparts\b|\bnuggets?\b.*breaded)/i.test(d)) s -= 12
  if (/\b(emu|ostrich|pheasant|quail|squab|guinea hen|grouse|goose|dove|frog|moose|elk|bison|deer|antelope|caribou|rabbit|bear|beaver|boar|buffalo|horse|opossum|raccoon|squirrel|turtle|whale|seal|walrus|game meat|giblets|gizzard|skin only|\bfeet\b|\bcapons?\b|stewing|roasting)\b/i.test(d)) s -= 20
  if (/\b(trimmed to|separable|retail cuts?|bone-in|bone-?less, all grades)\b/i.test(d)) s -= 8
  return s
}

export interface BuildOptions {
  /** fdcId to hand-chosen name (scripts/generic-names.tsv). */
  names: Map<number, string>
  /** fdcIds that became starter foods; not emitted again. */
  skip: Set<number>
  dishes: DishSpec[]
  maxFoods?: number
  maxBytes?: number
  generatedAt: string | null
  version: number
  sources: GenericFile['sources']
}

export interface BuildReport {
  candidates: number
  excluded: number
  incomplete: number
  implausible: number
  duplicateNames: number
  emitted: number
  dishes: number
  bytes: number
  cutForSize: number
}

/** The compact JSON shape of one food (no null keys: `loadGenericIndex` fills them in). */
function compactFood(f: GenericFood): unknown {
  const nutrients: Record<string, number> = {}
  for (const [k, v] of Object.entries(f.nutrients)) if (v != null) nutrients[k] = v
  return { ...f, nutrients }
}

export function serializeGeneric(file: GenericFile): string {
  return JSON.stringify({ ...file, foods: file.foods.map(compactFood) })
}

/**
 * USDA foods to the table. Order of the result: hand-named foods, the dishes, then the rest by priority; ties by name. Excludes baby, fast, restaurant,
 * American Indian/Alaska Native and branded foods and brand names, drops foods without energy and macros or with implausible values, de-duplicates
 * by cleaned name (Foundation wins, then priority), and cuts from the tail to fit `maxFoods` and `maxBytes`.
 */
export function buildGeneric(usda: UsdaFood[], opts: BuildOptions): { file: GenericFile; report: BuildReport } {
  const maxFoods = opts.maxFoods ?? 2500
  const maxBytes = opts.maxBytes ?? 800_000
  const report: BuildReport = { candidates: usda.length, excluded: 0, incomplete: 0, implausible: 0, duplicateNames: 0, emitted: 0, dishes: 0, bytes: 0, cutForSize: 0 }

  // One fdcId can be in two source folders; SR Legacy first, so Foundation (read later) replaces it.
  const byFdc = new Map<number, UsdaFood>()
  for (const f of usda) byFdc.set(f.fdcId, f)

  type Cand = { food: GenericFood; foundation: boolean; priority: number }
  const byName = new Map<string, Cand>()
  for (const f of byFdc.values()) {
    if (opts.skip.has(f.fdcId)) continue
    const group = groupOf(f.category)
    const hand = opts.names.has(f.fdcId)
    if (!hand && (EXCLUDED_GROUPS.has(group) || BRAND.test(f.description) || NOT_GENERIC.test(f.description) || hasBrandToken(f.description))) {
      report.excluded++
      continue
    }
    if (hand && EXCLUDED_GROUPS.has(group)) {
      report.excluded++
      continue
    }
    const nutrients = toNutrients(f.nutrients)
    if (!nutrients) {
      report.incomplete++
      continue
    }
    if (checkPer100(nutrients, { complete: true }).some((i) => i !== 'kcal_macro_mismatch')) {
      report.implausible++
      continue
    }
    const name = opts.names.get(f.fdcId) ?? cleanName(f.description)
    if (!name) continue
    const unit: 'g' | 'ml' = group === 'beverage' || group === 'alcohol' ? 'ml' : 'g'
    const food: GenericFood = {
      id: `usda:${f.fdcId}`, name, group, basis: 100, unit, nutrients,
      portions: pickPortions(f.portions), provenance: { table: f.table, fdcId: f.fdcId },
    }
    const cand: Cand = { food, foundation: f.table === 'usda-foundation', priority: priorityOf(f, hand) }
    const key = name.toLowerCase()
    const have = byName.get(key)
    if (have) {
      report.duplicateNames++
      // Foundation wins; a hand name wins over a mechanical one; otherwise the higher priority.
      const better = cand.foundation !== have.foundation ? cand.foundation : cand.priority > have.priority
      if (!better) continue
    }
    byName.set(key, cand)
  }

  const dishFoods: GenericFood[] = opts.dishes.map((d) => {
    const { nutrients, ingredients } = computeDish(d, byFdc)
    return {
      id: `dish:${d.slug}`, name: d.name, group: 'dish', basis: 100 as const, unit: 'g' as const, nutrients,
      portions: [{ label: d.portionLabel, amount: d.portionG }], provenance: { table: 'dish', cookedFactor: d.cookedFactor, ingredients },
    }
  })
  report.dishes = dishFoods.length

  const ranked = [...byName.values()].sort((a, b) => b.priority - a.priority || a.food.name.localeCompare(b.food.name))
  // Hand-named foods first, then the dishes, then the rest by priority: a search for "pota" meets potato before a gratin.
  const order = new Map([...opts.names.keys()].map((id, i) => [id, i]))
  const handOf = (c: { food: GenericFood }): number | undefined => order.get(Number(c.food.id.slice(5)))
  // In the order of scripts/generic-names.tsv, which is written most-searched first (potato before its cousins).
  const hand = ranked.filter((c) => handOf(c) != null).sort((a, b) => (handOf(a) as number) - (handOf(b) as number)).map((c) => c.food)
  const rest = ranked.filter((c) => handOf(c) == null).map((c) => c.food)
  const keep = hand.length + dishFoods.length
  let foods = [...hand, ...dishFoods, ...rest].slice(0, maxFoods)
  const make = (list: GenericFood[]): GenericFile => ({ version: opts.version, generatedAt: opts.generatedAt, sources: opts.sources, foods: list })
  let json = serializeGeneric(make(foods))
  while (json.length > maxBytes && foods.length > keep) {
    const cut = Math.max(1, Math.ceil((json.length - maxBytes) / 300))
    foods = foods.slice(0, Math.max(keep, foods.length - cut))
    report.cutForSize += cut
    json = serializeGeneric(make(foods))
  }
  report.emitted = foods.length
  report.bytes = json.length
  return { file: make(foods), report }
}

// ----------------------------------------------------------------------------------------------- starter patch

export interface StarterFoodLike {
  id: string
  name: string
  unit: 'g' | 'ml'
  per100: Record<string, number | null>
  provenance: Record<string, unknown>
  [k: string]: unknown
}
export interface StarterFileLike {
  version: number
  count: number
  foods: StarterFoodLike[]
  [k: string]: unknown
}

/** `slug<TAB>fdcId`, `#` comments, an optional third column with a note. */
export function parseStarterMap(tsv: string): Map<string, number> {
  const out = new Map<string, number>()
  for (const line of tsv.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const [slug, id] = line.split('\t').map((s) => s.trim())
    const n = Number(id)
    if (!slug || !(n > 0)) throw new Error(`starter-usda.tsv: bad line: ${line}`)
    if (out.has(slug)) throw new Error(`starter-usda.tsv: duplicate slug ${slug}`)
    out.set(slug, n)
  }
  return out
}

/** `fdcId<TAB>name`, `#` comments. */
export function parseNames(tsv: string): Map<number, string> {
  const out = new Map<number, string>()
  for (const line of tsv.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const [id, name] = line.split('\t').map((s) => s.trim())
    const n = Number(id)
    if (!(n > 0) || !name) throw new Error(`generic-names.tsv: bad line: ${line}`)
    out.set(n, name)
  }
  return out
}

/**
 * Rewrite the nutrients and provenance of the mapped starter foods from USDA and bump `version`. Keeps slug, name,
 * unit, portion and the count; unmapped foods keep their Open Food Facts median. Returns a new object.
 */
export function patchStarter(file: StarterFileLike, map: Map<string, number>, byFdc: Map<number, UsdaFood>): { file: StarterFileLike; patched: string[] } {
  const patched: string[] = []
  const foods = file.foods.map((f) => {
    const fdcId = map.get(f.id)
    if (fdcId == null) return f
    const usda = byFdc.get(fdcId)
    if (!usda) throw new Error(`starter-usda.tsv: ${f.id} maps to ${fdcId}, which is not in the USDA data`)
    const n = toNutrients(usda.nutrients)
    if (!n) throw new Error(`starter-usda.tsv: ${f.id} maps to ${fdcId} (${usda.description}), which has no energy or macros`)
    patched.push(f.id)
    return { ...f, per100: { ...n }, provenance: { table: usda.table, fdcId } }
  })
  for (const slug of map.keys()) if (!file.foods.some((f) => f.id === slug)) throw new Error(`starter-usda.tsv: no starter food "${slug}"`)
  // Running the script twice must not bump the version twice: only a real change counts.
  const changed = JSON.stringify(foods) !== JSON.stringify(file.foods)
  return { file: { ...file, version: file.version + (changed ? 1 : 0), foods }, patched }
}

/** The notices each licence file carries. The Open Food Facts file keeps the ODbL share-alike; the USDA file is public domain. */
export const STARTER_OFF_META = {
  name: 'Nibbl starter foods (Open Food Facts)',
  source: 'Open Food Facts (https://world.openfoodfacts.org), search-a-licious API',
  licence:
    'Open Database Licence (ODbL) 1.0 (https://opendatacommons.org/licenses/odbl/1-0/) for the database; individual contents under the Database Contents Licence (DbCL) 1.0 (https://opendatacommons.org/licenses/dbcl/1-0/). Attribution: "Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/)." Values are medians over several products, so this file is a derived database: keep this notice and share-alike applies to this file.',
  userAgent: 'Nibbl/2 (gooseapps.eu)',
  method:
    'Per food, the OFF search was queried once; products with complete energy and macros, name containing every query word, internally consistent values and kcal within +-35 % of a guard value were kept (up to the 15 most scanned) and the median of each nutrient stored. Portion labels and gram weights are hand-curated typical household measures and are NOT from OFF. Units are per 100 g (or per 100 ml for liquids).',
}
export const STARTER_USDA_META = {
  name: 'Nibbl starter foods (USDA FoodData Central)',
  source: 'USDA FoodData Central, SR Legacy and Foundation Foods (https://fdc.nal.usda.gov)',
  licence:
    'Public domain (USDA FoodData Central data is a US government work); published as CC0-1.0. No attribution is required. Portion labels and gram weights are hand-curated typical household measures.',
  method:
    'Foods where USDA has the same food take the USDA values (scripts/starter-usda.tsv maps each starter slug to an fdcId; per-food provenance says which row). Units are per 100 g (or per 100 ml for liquids).',
}

const isUsdaFood = (f: StarterFoodLike): boolean => typeof f.provenance.table === 'string' && f.provenance.table.startsWith('usda')

/**
 * Join the two licence files into the one list the build works on (patchStarter needs every slug). Foods go back in
 * `order`; a slug in both files keeps the Open Food Facts row, which patchStarter then rewrites if the map still names it.
 */
export function joinStarterParts(off: StarterFileLike, usda: StarterFileLike): StarterFileLike {
  const seen = new Set<string>()
  const foods = [...off.foods, ...usda.foods].filter((f) => !seen.has(f.id) && !!seen.add(f.id))
  const at = (f: StarterFoodLike) => (typeof f.order === 'number' ? f.order : Number.MAX_SAFE_INTEGER)
  foods.sort((a, b) => at(a) - at(b))
  return { ...off, version: Math.max(off.version, usda.version), count: foods.length, foods }
}

/**
 * Split the joined list by data licence into the two files that are committed. Every food keeps its `order` (its line in
 * scripts/starter-list.txt; a food without one gets its position in the joined list) so the app can join them again in
 * the same order. Both files carry the same `version`: the starter set is versioned as one, and the app seeds the joined set.
 */
export function splitStarter(file: StarterFileLike, generatedAt: string): { off: StarterFileLike; usda: StarterFileLike } {
  const numbered = file.foods.map((f, i) => ({ ...f, order: typeof f.order === 'number' ? f.order : i }))
  const offFoods = numbered.filter((f) => !isUsdaFood(f))
  const usdaFoods = numbered.filter(isUsdaFood)
  const head = { version: file.version, generatedAt }
  return {
    off: { ...head, ...STARTER_OFF_META, count: offFoods.length, foods: offFoods },
    usda: { ...head, ...STARTER_USDA_META, count: usdaFoods.length, foods: usdaFoods },
  }
}

/** A generic food as a draft, for tests that exercise the search path on the real table. */
export type { FoodDraft }
