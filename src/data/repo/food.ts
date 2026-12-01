// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import type { BaseUnit, FoodDraft, FoodSource, Nutrients, Portion } from '../../domain/types'
import { normalizeName, textMatchScore, tokens, singular } from '../../domain/text'
import { checkPer100 } from '../../domain/nutrients'
import { bool, fromJson, makeCtx, newId, softDelete, toJson, upsert, type Ctx, type RepoOptions } from './base'
import { nutrientColumns, nutrientsFromRow } from './rows'

export interface Food {
  id: string
  source: FoodSource
  sourceId: string | null
  barcode: string | null
  name: string
  brand: string | null
  baseUnit: BaseUnit
  basisAmount: number
  nutrients: Nutrients
  portions: Portion[]
  isSupplement: boolean
  complete: boolean
  favorite: boolean
  provenance: Record<string, unknown>
  updatedAt: number
}

export function foodFromRow(r: Row): Food {
  return {
    id: r.id as string,
    source: r.source as FoodSource,
    sourceId: (r.source_id as string | null) ?? null,
    barcode: (r.barcode as string | null) ?? null,
    name: r.name as string,
    brand: (r.brand as string | null) ?? null,
    baseUnit: r.base_unit as BaseUnit,
    basisAmount: Number(r.basis_amount),
    nutrients: nutrientsFromRow(r),
    portions: fromJson<Portion[]>(r.portions, []),
    isSupplement: bool(r.is_supplement),
    complete: bool(r.complete),
    favorite: bool(r.favorite),
    provenance: fromJson<Record<string, unknown>>(r.provenance, {}),
    updatedAt: Number(r.updated_at),
  }
}

export class FoodError extends Error {}

/** Problems that make a draft unusable for any source. */
const HARD_ISSUES = new Set(['not_finite', 'negative', 'kcal_too_high', 'macros_exceed_mass'])

/**
 * Validate a draft before it is stored; throws FoodError with a message fit for a form.
 * Foods from databases and imports are held to "physically possible" only: a label that says 120 kcal with 30 g of
 * carbohydrate is wrong but it is what the label says, so it is kept (see draftWarnings) rather than blocking a log.
 */
export function validateDraft(d: FoodDraft): void {
  if (!d.name.trim()) throw new FoodError('A food needs a name')
  if (!(d.basisAmount > 0)) throw new FoodError('The amount the numbers describe must be above zero')
  if (!['g', 'ml', 'serving'].includes(d.baseUnit)) throw new FoodError('Unit must be g, ml or serving')
  const n = d.nutrients
  if (![n.kcal, n.protein_g, n.carbs_g, n.fat_g].every((v) => Number.isFinite(v) && v >= 0)) throw new FoodError('Calories and macros must be numbers of zero or more')
  // Per-100 sanity only makes sense for a 100 g/ml basis; per-serving foods may legitimately exceed 100 g of macros.
  if (d.baseUnit !== 'serving' && d.basisAmount === 100) {
    const hard = checkPer100(n, { complete: false }).filter((i) => HARD_ISSUES.has(i))
    if (hard.length) throw new FoodError(d.source === 'custom' ? 'That is more than 100 g of food per 100 g (or over 950 kcal); check the numbers' : `Implausible nutrition values: ${hard.join(', ')}`)
  }
}

/** Soft problems worth showing next to a food (energy that does not match the macros, sugar above carbs). */
export function draftWarnings(d: FoodDraft): string[] {
  if (d.baseUnit === 'serving' || d.basisAmount !== 100) return []
  return checkPer100(d.nutrients, { complete: d.complete }).filter((i) => !HARD_ISSUES.has(i))
}

export function createFoodRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  async function get(id: string): Promise<Food | null> {
    const r = await db.get('SELECT * FROM food WHERE id=? AND deleted=0', [id])
    return r ? foodFromRow(r) : null
  }

  async function bySource(source: FoodSource, sourceId: string): Promise<Food | null> {
    const r = await db.get('SELECT * FROM food WHERE source=? AND source_id=? AND deleted=0', [source, sourceId])
    return r ? foodFromRow(r) : null
  }

  /** A barcode lookup that prefers the user's own food over starter/OFF rows. */
  async function byBarcode(code: string): Promise<Food | null> {
    const r = await db.get(
      `SELECT * FROM food WHERE barcode=? AND deleted=0
       ORDER BY CASE source WHEN 'custom' THEN 0 WHEN 'import' THEN 1 WHEN 'off' THEN 2 ELSE 3 END, updated_at DESC LIMIT 1`,
      [code],
    )
    return r ? foodFromRow(r) : null
  }

  function toRow(d: FoodDraft, id: string, extra: Record<string, string | number | null> = {}) {
    return {
      id,
      source: d.source,
      source_id: d.sourceId ?? null,
      barcode: d.barcode ?? null,
      name: d.name.trim(),
      normalized_name: normalizeName(`${d.name} ${d.brand ?? ''}`),
      brand: d.brand?.trim() || null,
      base_unit: d.baseUnit,
      basis_amount: d.basisAmount,
      ...nutrientColumns(d.nutrients),
      portions: toJson(d.portions ?? []),
      is_supplement: d.isSupplement ? 1 : 0,
      complete: d.complete === false ? 0 : 1,
      provenance: toJson(d.provenance ?? {}),
      ...extra,
    }
  }

  /**
   * Create a food unconditionally (custom foods, imports). Foods that come from a source with its own ids (starter,
   * OFF, imports) get the deterministic id `<source>:<sourceId>`, so the same product has the same id on every
   * device and a restore or sync merges instead of duplicating.
   */
  async function create(d: FoodDraft): Promise<Food> {
    validateDraft(d)
    const id = d.source !== 'custom' && d.sourceId ? `${d.source}:${d.sourceId}` : newId('f_')
    const warnings = draftWarnings(d)
    await upsert(ctx, 'food', toRow(warnings.length ? { ...d, provenance: { ...d.provenance, warnings } } : d, id, { favorite: 0 }))
    return (await get(id)) as Food
  }

  /**
   * Make sure a draft exists as a food and return the row. An existing food with the same (source, sourceId),
   * or, for drafts with a barcode, any existing food with that barcode, wins (the user's own data is never overwritten).
   * `refresh` re-writes the numbers of a matching row of the same source (used when the starter set is re-seeded).
   */
  async function adopt(d: FoodDraft, o: { refresh?: boolean } = {}): Promise<Food> {
    if (d.sourceId) {
      const same = await bySource(d.source, d.sourceId)
      if (same) {
        if (!o.refresh) return same
        validateDraft(d)
        await upsert(ctx, 'food', toRow(d, same.id, { favorite: same.favorite ? 1 : 0 }))
        return (await get(same.id)) as Food
      }
    }
    if (d.barcode) {
      const hit = await byBarcode(d.barcode)
      if (hit) return hit
    }
    return create(d)
  }

  /** adopt() for many drafts in one transaction (the starter seed, imports). */
  async function adoptMany(drafts: FoodDraft[], o: { refresh?: boolean } = {}): Promise<Food[]> {
    return db.transaction(async () => {
      const out: Food[] = []
      for (const d of drafts) out.push(await adopt(d, o))
      return out
    })
  }

  async function update(id: string, patch: Partial<Pick<FoodDraft, 'name' | 'brand' | 'nutrients' | 'portions' | 'baseUnit' | 'basisAmount' | 'barcode' | 'isSupplement'>>): Promise<Food> {
    const cur = await get(id)
    if (!cur) throw new FoodError('No such food')
    const next: FoodDraft = {
      source: cur.source,
      sourceId: cur.sourceId,
      barcode: patch.barcode === undefined ? cur.barcode : patch.barcode,
      name: patch.name ?? cur.name,
      brand: patch.brand === undefined ? cur.brand : patch.brand,
      baseUnit: patch.baseUnit ?? cur.baseUnit,
      basisAmount: patch.basisAmount ?? cur.basisAmount,
      nutrients: patch.nutrients ?? cur.nutrients,
      portions: patch.portions ?? cur.portions,
      isSupplement: patch.isSupplement ?? cur.isSupplement,
      complete: cur.complete,
      provenance: { ...cur.provenance, edited: true },
    }
    validateDraft(next)
    await upsert(ctx, 'food', toRow(next, id, { favorite: cur.favorite ? 1 : 0 }))
    return (await get(id)) as Food
  }

  async function setFavorite(id: string, favorite: boolean): Promise<void> {
    await db.run('UPDATE food SET favorite=?, updated_at=? WHERE id=? AND deleted=0', [favorite ? 1 : 0, ctx.now(), id])
  }

  async function remove(id: string): Promise<boolean> {
    return (await softDelete(ctx, 'food', 'id=?', [id])) > 0
  }

  async function list(o: { source?: FoodSource; favoritesOnly?: boolean; limit?: number } = {}): Promise<Food[]> {
    const where = ['deleted=0']
    const params: (string | number)[] = []
    if (o.source) { where.push('source=?'); params.push(o.source) }
    if (o.favoritesOnly) where.push('favorite=1')
    const rows = await db.all(`SELECT * FROM food WHERE ${where.join(' AND ')} ORDER BY name LIMIT ?`, [...params, o.limit ?? 1000])
    return rows.map(foodFromRow)
  }

  async function count(source?: FoodSource): Promise<number> {
    const r = source
      ? await db.get<{ c: number }>('SELECT COUNT(*) c FROM food WHERE deleted=0 AND source=?', [source])
      : await db.get<{ c: number }>('SELECT COUNT(*) c FROM food WHERE deleted=0')
    return r?.c ?? 0
  }

  /**
   * Candidate rows for a text query: every food whose name contains all query tokens (SQL), plus, when that is thin,
   * a typo-tolerant scan over all names. Ranking is the caller's job (see off/search.ts); this only narrows.
   */
  async function candidates(query: string, limit = 60): Promise<Food[]> {
    const toks = tokens(query)
    if (!toks.length) return []
    const where = toks.map(() => `normalized_name LIKE ?`).join(' AND ')
    const params = toks.map((t) => `%${singular(t)}%`)
    const rows = await db.all(`SELECT * FROM food WHERE deleted=0 AND ${where} LIMIT ?`, [...params, limit * 3])
    let foods = rows.map(foodFromRow)
    if (foods.length < Math.min(limit, 8)) {
      const seen = new Set(foods.map((f) => f.id))
      const all = await db.all('SELECT * FROM food WHERE deleted=0 ORDER BY updated_at DESC LIMIT 5000')
      for (const r of all) {
        if (seen.has(r.id as string)) continue
        const s = textMatchScore(String(r.name), query)
        if (s >= 20) foods.push(foodFromRow(r))
      }
    }
    foods = foods.slice(0, limit * 3)
    return foods
  }

  return { get, bySource, byBarcode, create, adopt, adoptMany, update, setFavorite, remove, list, count, candidates }
}
export type FoodRepo = ReturnType<typeof createFoodRepo>
