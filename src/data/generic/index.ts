// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The bundled generic food table (USDA FoodData Central, public domain, plus about 40 typical home dishes computed
 * from USDA ingredients) It is searched in memory and a food is written to the database
 * only when it is first logged (adopted as source 'generic', id `generic:<sourceId>`). No schema migration.
 *
 * Pure TypeScript with no React Native and no repository imports, so it could become a shared package later. The only
 * Nibbl import is the pure name matching in domain/.
 */
import type { FoodDraft, Nutrients, Portion } from '../../domain/types'
import { textMatchScore } from '../../domain/text'

export interface GenericFood {
  /** Id within the table: `usda:<fdcId>` for a USDA food, `dish:<slug>` for a home dish. */
  id: string
  name: string
  /** USDA food category, or `dish`. */
  group: string
  basis: 100
  unit: 'g' | 'ml'
  /** Per 100 g (or 100 ml). Missing stays null, never zero. */
  nutrients: Nutrients
  /** First entry is the default portion. "100 g" is always available (genericToDraft adds it). */
  portions: Portion[]
  /** `{ table: 'usda-sr-legacy' | 'usda-foundation', fdcId }` or `{ table: 'dish', ingredients: [...] }`. */
  provenance: Record<string, unknown>
}

/** assets/foods/generic.json. Until the build script has run: `{ version: 0, generatedAt: null, sources: [], foods: [] }`. */
export interface GenericFile {
  version: number
  generatedAt: string | null
  sources: { name: string; release: string; file: string; sha256: string }[]
  foods: GenericFood[]
}

export interface GenericIndex {
  readonly version: number
  readonly size: number
  readonly foods: readonly GenericFood[]
  readonly byId: ReadonlyMap<string, GenericFood>
}

/**
 * generic.json leaves unknown nutrients out (a missing value, never a zero) and the loader puts them back as null, so
 * every GenericFood has all eight keys. A file in the full shape loads unchanged.
 */
function fillFood(f: GenericFood): GenericFood {
  const n = (f.nutrients ?? {}) as Partial<Nutrients>
  const nutrients: Nutrients = {
    kcal: n.kcal ?? 0, protein_g: n.protein_g ?? 0, carbs_g: n.carbs_g ?? 0, fat_g: n.fat_g ?? 0,
    fiber_g: n.fiber_g ?? null, sugar_g: n.sugar_g ?? null, sat_fat_g: n.sat_fat_g ?? null, sodium_mg: n.sodium_mg ?? null,
  }
  return { ...f, basis: 100, unit: f.unit === 'ml' ? 'ml' : 'g', nutrients, portions: f.portions ?? [], provenance: f.provenance ?? {} }
}

export function loadGenericIndex(file: GenericFile): GenericIndex {
  const foods = Array.isArray(file?.foods) ? file.foods.map(fillFood) : []
  return { version: file?.version ?? 0, size: foods.length, foods, byId: new Map(foods.map((f) => [f.id, f])) }
}

/** A generic food as a draft for FoodRepo.adopt: source 'generic'; adopting gives the id `generic:<sourceId>`. */
export function genericToDraft(f: GenericFood): FoodDraft {
  return {
    source: 'generic',
    sourceId: f.id,
    name: f.name,
    baseUnit: f.unit,
    basisAmount: f.basis,
    nutrients: { ...f.nutrients },
    // "100 g" is always available: the table keeps only the household portions.
    portions: [...f.portions.map((p) => ({ ...p })), ...(f.portions.some((p) => p.amount === 100) ? [] : [{ label: `100 ${f.unit}`, amount: 100 }])],
    complete: true,
    provenance: { ...f.provenance, group: f.group, generic: true },
  }
}

/** One generic food by its table id (`usda:170000`, `dish:goulash`), or null. */
export function genericById(ix: GenericIndex, id: string): FoodDraft | null {
  const f = ix.byId.get(id)
  return f ? genericToDraft(f) : null
}

/**
 * Local search over the table: best matches first (exact, prefix, word prefix, substring, then typos), ties in the
 * table's own order (everyday foods first). Empty query returns nothing (the opening list uses the starter set).
 */
export function searchGeneric(ix: GenericIndex, query: string, limit = 20): FoodDraft[] {
  const q = query.trim()
  if (!q || ix.size === 0) return []
  const hits: { f: GenericFood; score: number; at: number }[] = []
  ix.foods.forEach((f, at) => {
    const score = textMatchScore(f.name, q)
    if (score > 0) hits.push({ f, score, at })
  })
  // The table is written most-everyday first (dishes, hand-named foods, then the rest by priority), so among equal
  // matches its own order decides: "pota" gives potato before potato flour.
  hits.sort((a, b) => b.score - a.score || a.at - b.at)
  return hits.slice(0, limit).map((h) => genericToDraft(h.f))
}
