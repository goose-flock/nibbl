// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import type { Nutrients, Slot } from '../../domain/types'
import { scaleNutrients, sumNutrients, type Totals } from '../../domain/nutrients'
import { bool, makeCtx, newId, softDelete, upsert, type Ctx, type RepoOptions } from './base'
import type { EntryRepo, MealEntry } from './entry'
import type { Food } from './food'
import { nutrientColumns, nutrientsFromRow } from './rows'

export interface SavedMealItem {
  id: string
  position: number
  foodId: string | null
  name: string
  brand: string | null
  quantity: number
  unit: string
  portionLabel: string | null
  portionCount: number | null
  nutrients: Nutrients
  isSupplement: boolean
}

export interface SavedMeal {
  id: string
  name: string
  defaultSlot: Slot | null
  favorite: boolean
  items: SavedMealItem[]
  totals: Totals
}

export class SavedMealError extends Error {}

const itemFromRow = (r: Row): SavedMealItem => ({
  id: r.id as string,
  position: Number(r.position),
  foodId: (r.food_id as string | null) ?? null,
  name: r.name as string,
  brand: (r.brand as string | null) ?? null,
  quantity: Number(r.quantity),
  unit: r.unit as string,
  portionLabel: (r.portion_label as string | null) ?? null,
  portionCount: r.portion_count == null ? null : Number(r.portion_count),
  nutrients: nutrientsFromRow(r),
  isSupplement: bool(r.is_supplement),
})

export function createSavedMealRepo(db: Db, entries: EntryRepo, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  async function load(r: Row): Promise<SavedMeal> {
    const items = (await db.all('SELECT * FROM saved_meal_item WHERE saved_meal_id=? AND deleted=0 ORDER BY position', [r.id as string])).map(itemFromRow)
    return {
      id: r.id as string, name: r.name as string, defaultSlot: (r.default_slot as Slot | null) ?? null,
      favorite: bool(r.favorite), items, totals: sumNutrients(items.map((i) => i.nutrients)),
    }
  }

  async function get(id: string): Promise<SavedMeal | null> {
    const r = await db.get('SELECT * FROM saved_meal WHERE id=? AND deleted=0', [id])
    return r ? load(r) : null
  }

  async function list(): Promise<SavedMeal[]> {
    const rows = await db.all('SELECT * FROM saved_meal WHERE deleted=0 ORDER BY favorite DESC, name')
    return Promise.all(rows.map(load))
  }

  async function writeItems(mealId: string, items: Omit<SavedMealItem, 'id' | 'position'>[]) {
    await db.run('UPDATE saved_meal_item SET deleted=1, updated_at=? WHERE saved_meal_id=? AND deleted=0', [ctx.now(), mealId])
    let pos = 0
    for (const it of items) {
      await upsert(ctx, 'saved_meal_item', {
        id: newId('si_'), saved_meal_id: mealId, position: pos++, food_id: it.foodId, name: it.name, brand: it.brand,
        quantity: it.quantity, unit: it.unit, portion_label: it.portionLabel, portion_count: it.portionCount,
        ...nutrientColumns(it.nutrients), is_supplement: it.isSupplement ? 1 : 0,
      })
    }
  }

  /** Save a set of diary entries as a reusable meal ("my usual breakfast"). */
  async function createFromEntries(name: string, from: MealEntry[], o: { defaultSlot?: Slot | null } = {}): Promise<SavedMeal> {
    if (!name.trim()) throw new SavedMealError('A saved meal needs a name')
    if (!from.length) throw new SavedMealError('Pick at least one item')
    return db.transaction(async () => {
      const id = newId('sm_')
      await upsert(ctx, 'saved_meal', { id, name: name.trim(), default_slot: o.defaultSlot ?? from[0].slot, favorite: 0 })
      await writeItems(id, from.map((e) => ({
        foodId: e.foodId, name: e.name, brand: e.brand, quantity: e.quantity, unit: e.unit, portionLabel: e.portionLabel,
        portionCount: e.portionCount, nutrients: e.nutrients, isSupplement: e.isSupplement,
      })))
      return (await get(id)) as SavedMeal
    })
  }

  /** Save foods with amounts directly (the saved meal editor). */
  async function create(name: string, foods: { food: Food; quantity: number }[], o: { defaultSlot?: Slot | null } = {}): Promise<SavedMeal> {
    if (!name.trim()) throw new SavedMealError('A saved meal needs a name')
    if (!foods.length) throw new SavedMealError('Pick at least one item')
    return db.transaction(async () => {
      const id = newId('sm_')
      await upsert(ctx, 'saved_meal', { id, name: name.trim(), default_slot: o.defaultSlot ?? null, favorite: 0 })
      await writeItems(id, foods.map(({ food, quantity }) => ({
        foodId: food.id, name: food.name, brand: food.brand, quantity, unit: food.baseUnit, portionLabel: null, portionCount: null,
        nutrients: scaleNutrients(food.nutrients, food.basisAmount, quantity), isSupplement: food.isSupplement,
      })))
      return (await get(id)) as SavedMeal
    })
  }

  async function rename(id: string, name: string): Promise<void> {
    if (!name.trim()) throw new SavedMealError('A saved meal needs a name')
    await db.run('UPDATE saved_meal SET name=?, updated_at=? WHERE id=? AND deleted=0', [name.trim(), ctx.now(), id])
  }

  async function setFavorite(id: string, favorite: boolean): Promise<void> {
    await db.run('UPDATE saved_meal SET favorite=?, updated_at=? WHERE id=? AND deleted=0', [favorite ? 1 : 0, ctx.now(), id])
  }

  async function remove(id: string): Promise<boolean> {
    return db.transaction(async () => {
      await db.run('UPDATE saved_meal_item SET deleted=1, updated_at=? WHERE saved_meal_id=? AND deleted=0', [ctx.now(), id])
      return (await softDelete(ctx, 'saved_meal', 'id=?', [id])) > 0
    })
  }

  /** Log every item of a saved meal onto a day. `scale` multiplies all amounts (half a portion = 0.5). */
  async function log(id: string, to: { date: string; slot?: Slot; scale?: number }): Promise<MealEntry[]> {
    const meal = await get(id)
    if (!meal) throw new SavedMealError('No such saved meal')
    const slot = to.slot ?? meal.defaultSlot ?? 'snack'
    const k = to.scale && to.scale > 0 ? to.scale : 1
    return db.transaction(async () => {
      const out: MealEntry[] = []
      for (const it of meal.items) {
        const e = await entries.logRaw({
          date: to.date, slot, name: it.name, brand: it.brand, quantity: it.quantity * k, unit: it.unit,
          nutrients: k === 1 ? it.nutrients : scaleNutrients(it.nutrients, it.quantity, it.quantity * k),
          portionLabel: it.portionLabel, portionCount: it.portionCount == null ? null : it.portionCount * k,
          foodId: it.foodId, savedMealId: id, source: 'saved_meal', isSupplement: it.isSupplement,
        })
        out.push(e)
      }
      return out
    })
  }

  return { get, list, create, createFromEntries, rename, setFavorite, remove, log }
}
export type SavedMealRepo = ReturnType<typeof createSavedMealRepo>
