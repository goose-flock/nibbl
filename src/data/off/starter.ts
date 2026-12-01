// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The bundled starter set: ~300 common foods in two files by data licence. assets/foods/starter-off.json holds the foods
 * whose numbers are medians of Open Food Facts products (a derived database under the ODbL); assets/foods/starter-usda.json
 * holds the foods taken from USDA FoodData Central (public domain, published as CC0-1.0). `loadStarter` joins them again, so
 * the rest of the app sees one set.
 * Loading is pure; seeding writes the foods into the `food` table once so that search on the main path
 * queries a real, populated database from the first launch (the Nibbl 1 failure was an empty library).
 */
import type { FoodDraft } from '../../domain/types'
import type { FoodRepo } from '../repo/food'
import type { SettingRepo } from '../repo/setting'

export interface StarterFile {
  name: string
  version: number
  generatedAt: string
  source: string
  licence: string
  method: string
  count: number
  foods: StarterFood[]
}

export interface StarterFood {
  id: string
  /** Sort key in the joined set (a line of scripts/starter-list.txt). Both files keep it so `loadStarter` restores the one order the app always had. */
  order?: number
  name: string
  group: string
  unit: 'g' | 'ml'
  per100: {
    kcal: number
    protein_g: number
    carbs_g: number
    fat_g: number
    fiber_g: number | null
    sugar_g: number | null
    sat_fat_g: number | null
    sodium_mg: number | null
  }
  portion: { label: string; amount: number }
  provenance: StarterProvenance
}

/** Where a starter food's numbers come from: the median of Open Food Facts products, or (rewritten by scripts/build-generic.ts) a USDA FoodData Central row. */
export type StarterProvenance =
  | { method: string; n: number; barcodes: string[]; handChecked?: boolean }
  | { table: 'usda-sr-legacy' | 'usda-foundation'; fdcId: number }

const isUsda = (p: StarterProvenance): p is Extract<StarterProvenance, { table: string }> => 'table' in p && typeof p.table === 'string' && p.table.startsWith('usda')

export function starterToDraft(f: StarterFood, file: Pick<StarterFile, 'version' | 'licence'>): FoodDraft {
  return {
    source: 'starter',
    sourceId: f.id,
    name: f.name,
    baseUnit: f.unit,
    basisAmount: 100,
    nutrients: { ...f.per100 },
    portions: [f.portion, ...(f.unit === 'g' && f.portion.amount !== 100 ? [{ label: '100 g', amount: 100 }] : f.unit === 'ml' && f.portion.amount !== 100 ? [{ label: '100 ml', amount: 100 }] : [])],
    complete: true,
    // Powders and creatine are supplements: kept out of "your usual" and "what fits".
    isSupplement: f.group === 'supplement' && f.id !== 'protein-shake-ready-to-drink' ? true : undefined,
    provenance: { ...f.provenance, group: f.group, starterVersion: file.version, licence: isUsda(f.provenance) ? 'public domain (USDA FoodData Central)' : 'ODbL' },
  }
}

/** Basic structural validation of one parsed starter file; returns problems (empty = fine). */
export function validateStarter(file: unknown): string[] {
  const problems: string[] = []
  const f = file as Partial<StarterFile> | null
  if (!f || !Array.isArray(f.foods)) return ['foods is missing']
  if (!f.licence) problems.push('licence note is missing')
  const ids = new Set<string>()
  let off = 0
  let usda = 0
  for (const x of f.foods) {
    if (!x.id || ids.has(x.id)) problems.push(`duplicate or missing id: ${x.id}`)
    ids.add(x.id)
    const p = x.per100
    if (!p || !(p.kcal >= 0 && p.kcal <= 950) || !(p.protein_g >= 0) || !(p.carbs_g >= 0) || !(p.fat_g >= 0)) problems.push(`bad nutrients: ${x.name}`)
    if (!x.portion || !(x.portion.amount > 0)) problems.push(`bad portion: ${x.name}`)
    const pv = x.provenance
    const fromOff = !!pv && 'n' in pv && pv.n >= 2 && !!pv.barcodes?.length
    const fromUsda = !!pv && isUsda(pv) && Number.isFinite(pv.fdcId)
    if (!fromOff && !fromUsda) problems.push(`no provenance: ${x.name}`)
    if (fromOff) off++
    if (fromUsda) usda++
  }
  // One licence per file: the ODbL share-alike must stay on the Open Food Facts file and never reach the USDA one.
  if (off > 0 && usda > 0) problems.push('mixes Open Food Facts and USDA foods: split by licence')
  if (off > 0 && !/ODbL/.test(f.licence ?? '')) problems.push('licence note (ODbL) is missing')
  if (off > 0 && !/Contains information from Open Food Facts, made available under the ODbL/.test(f.licence ?? '')) problems.push('Open Food Facts credit line is missing')
  if (off > 0 && !f.licence?.includes('https://opendatacommons.org/licenses/odbl/1-0/')) problems.push('ODbL licence URI is missing')
  if (off > 0 && !f.licence?.includes('https://opendatacommons.org/licenses/dbcl/1-0/')) problems.push('DbCL licence URI is missing')
  if (usda > 0 && !/public domain/i.test(f.licence ?? '')) problems.push('licence note (public domain) is missing')
  if (typeof f.count === 'number' && f.count !== f.foods.length) problems.push(`count ${f.count} does not match ${f.foods.length} foods`)
  return problems
}

/**
 * Join the two licence files into the one starter set the app seeds. Foods are put back in their `order`; the version is
 * the higher of the two (both files carry the same number, see scripts/build-generic.ts). A food id found twice keeps
 * its first copy: the Open Food Facts file is read first, and validateStarterSet reports it.
 */
export function loadStarter(off: StarterFile, usda: StarterFile): StarterFile {
  const seen = new Set<string>()
  const foods = [...off.foods, ...usda.foods].filter((f) => !seen.has(f.id) && !!seen.add(f.id))
  const at = (f: StarterFood) => f.order ?? Number.MAX_SAFE_INTEGER
  foods.sort((a, b) => at(a) - at(b))
  return {
    name: 'Nibbl starter foods',
    version: Math.max(off.version, usda.version),
    generatedAt: off.generatedAt > usda.generatedAt ? off.generatedAt : usda.generatedAt,
    source: `${off.source}; ${usda.source}`,
    licence: `${off.licence} ${usda.licence}`,
    method: `${off.method} ${usda.method}`,
    count: foods.length,
    foods,
  }
}

/** Checks the pair as a set: each file valid on its own, the right kind of food in each, same version, no id twice. */
export function validateStarterSet(off: StarterFile, usda: StarterFile): string[] {
  const problems = [...validateStarter(off).map((p) => `starter-off: ${p}`), ...validateStarter(usda).map((p) => `starter-usda: ${p}`)]
  if (off.foods?.some((f) => isUsda(f.provenance))) problems.push('starter-off holds a USDA food')
  if (usda.foods?.some((f) => !isUsda(f.provenance))) problems.push('starter-usda holds a non-USDA food')
  if (off.version !== usda.version) problems.push(`versions differ: ${off.version} and ${usda.version}`)
  const ids = new Set(off.foods?.map((f) => f.id))
  for (const f of usda.foods ?? []) if (ids.has(f.id)) problems.push(`in both files: ${f.id}`)
  return problems
}

/**
 * Put the starter foods into the database. Idempotent: skips when this version is already installed,
 * otherwise upserts every food by its slug (a newer version refreshes the numbers of starter rows only;
 * custom foods and OFF foods the user adopted are never touched). Returns how many rows were written.
 */
export async function seedStarterFoods(foods: FoodRepo, settings: SettingRepo, file: StarterFile): Promise<number> {
  const installed = (await settings.get('starterVersion')) ?? 0
  // The version marker alone is not trusted: a restored backup or a wiped table must still be topped up.
  if (installed >= file.version && (await foods.count('starter')) >= file.foods.length) return 0
  const rows = await foods.adoptMany(file.foods.map((f) => starterToDraft(f, file)), { refresh: true })
  await settings.set('starterVersion', file.version)
  return rows.length
}
