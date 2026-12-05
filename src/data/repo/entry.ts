// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import type { Nutrients, Portion, Slot } from '../../domain/types'
import { SLOTS } from '../../domain/types'
import { dayOf, isDateString } from '../../domain/date'
import { scaleNutrients, sumNutrients, type Totals } from '../../domain/nutrients'
import { rankUsual, slotDefaultMs, type UsageRow, type UsualFood } from '../../domain/usual'
import { UNNAMED_SUFFIX } from '../import/myfitnesspal'
import { bool, makeCtx, newId, softDelete, upsert, type Ctx, type RepoOptions } from './base'
import type { Food } from './food'
import { nutrientColumns, nutrientsFromRow } from './rows'

export type EntrySource = 'manual' | 'recent' | 'barcode' | 'search' | 'saved_meal' | 'copy' | 'import' | 'suggestion' | 'event'

export interface MealEntry {
  id: string
  date: string
  slot: Slot
  foodId: string | null
  name: string
  brand: string | null
  quantity: number
  unit: string
  portionLabel: string | null
  portionCount: number | null
  nutrients: Nutrients
  isSupplement: boolean
  loggedAt: number
  source: EntrySource
  externalId: string | null
  savedMealId: string | null
  note: string | null
}

export function entryFromRow(r: Row): MealEntry {
  return {
    id: r.id as string,
    date: r.date as string,
    slot: r.slot as Slot,
    foodId: (r.food_id as string | null) ?? null,
    name: r.name as string,
    brand: (r.brand as string | null) ?? null,
    quantity: Number(r.quantity),
    unit: r.unit as string,
    portionLabel: (r.portion_label as string | null) ?? null,
    portionCount: r.portion_count == null ? null : Number(r.portion_count),
    nutrients: nutrientsFromRow(r),
    isSupplement: bool(r.is_supplement),
    loggedAt: Number(r.logged_at),
    source: r.source as EntrySource,
    externalId: (r.external_id as string | null) ?? null,
    savedMealId: (r.saved_meal_id as string | null) ?? null,
    note: (r.note as string | null) ?? null,
  }
}

export class EntryError extends Error {}

/** The amount to prefill for a food nobody has logged yet: its first portion, else 100 g / 100 ml / 1 serving. */
export function defaultAmount(food: Pick<Food, 'portions' | 'baseUnit' | 'basisAmount'>): { quantity: number; portion: Portion | null } {
  const p = food.portions[0]
  if (p && p.amount > 0) return { quantity: p.amount, portion: p }
  return { quantity: food.baseUnit === 'serving' ? 1 : food.basisAmount, portion: null }
}

export interface LogInput {
  date: string
  slot: Slot
  food: Food
  /** Amount in the food's base unit. Omit to use the default portion. */
  quantity?: number
  /** Or: a portion of the food and how many of it. */
  portion?: Portion
  count?: number
  source?: EntrySource
  loggedAt?: number
  note?: string | null
  externalId?: string | null
  savedMealId?: string | null
}

export function createEntryRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  /**
   * When an entry was logged if the caller gave no time: now for today, the slot's default time (breakfast 08:00, lunch
   * 12:30, snack 15:30, dinner 19:00) for any other day, so a past day still groups into meals by time.
   */
  function loggedAtFor(date: string, slot: Slot): number {
    const now = ctx.now()
    return date === dayOf(now) ? now : slotDefaultMs(date, slot)
  }

  function check(date: string, slot: Slot) {
    if (!isDateString(date)) throw new EntryError(`Bad date: ${date}`)
    if (!SLOTS.includes(slot)) throw new EntryError(`Bad meal slot: ${slot}`)
  }

  async function get(id: string): Promise<MealEntry | null> {
    const r = await db.get('SELECT * FROM meal_entry WHERE id=? AND deleted=0', [id])
    return r ? entryFromRow(r) : null
  }

  async function logFood(i: LogInput): Promise<MealEntry> {
    check(i.date, i.slot)
    let quantity = i.quantity
    let label: string | null = null
    let count: number | null = null
    if (i.portion) {
      count = i.count ?? 1
      quantity = i.portion.amount * count
      label = i.portion.label
    }
    if (quantity == null) quantity = defaultAmount(i.food).quantity
    if (!(quantity > 0) || !Number.isFinite(quantity)) throw new EntryError('Amount must be above zero')
    const f = i.food
    const n = scaleNutrients(f.nutrients, f.basisAmount, quantity)
    const id = newId('e_')
    await upsert(ctx, 'meal_entry', {
      id,
      date: i.date,
      slot: i.slot,
      food_id: f.id,
      name: f.name,
      brand: f.brand,
      quantity,
      unit: f.baseUnit,
      portion_label: label,
      portion_count: count,
      ...nutrientColumns(n),
      is_supplement: f.isSupplement ? 1 : 0,
      logged_at: i.loggedAt ?? loggedAtFor(i.date, i.slot),
      source: i.source ?? 'manual',
      external_id: i.externalId ?? null,
      saved_meal_id: i.savedMealId ?? null,
      note: i.note ?? null,
    })
    return (await get(id)) as MealEntry
  }

  /** Log an entry that has no food row behind it (imports and quick "just calories" entries). */
  async function logRaw(i: {
    date: string; slot: Slot; name: string; brand?: string | null; quantity?: number; unit?: string; nutrients: Nutrients
    portionLabel?: string | null; portionCount?: number | null; source?: EntrySource; loggedAt?: number; externalId?: string | null
    foodId?: string | null; savedMealId?: string | null; note?: string | null; isSupplement?: boolean
  }): Promise<MealEntry> {
    check(i.date, i.slot)
    if (!i.name.trim()) throw new EntryError('An entry needs a name')
    // An entry with an external id (an import) gets a deterministic id: the same file imported on two devices, or
    // restored from a backup, is one row and cannot trip the (source, external_id) unique index.
    const source = i.source ?? 'manual'
    const id = i.externalId ? `e_${source}:${i.externalId}` : newId('e_')
    await upsert(ctx, 'meal_entry', {
      id,
      date: i.date,
      slot: i.slot,
      food_id: i.foodId ?? null,
      name: i.name.trim(),
      brand: i.brand ?? null,
      quantity: i.quantity ?? 1,
      unit: i.unit ?? 'serving',
      portion_label: i.portionLabel ?? null,
      portion_count: i.portionCount ?? null,
      ...nutrientColumns(i.nutrients),
      is_supplement: i.isSupplement ? 1 : 0,
      logged_at: i.loggedAt ?? loggedAtFor(i.date, i.slot),
      source,
      external_id: i.externalId ?? null,
      saved_meal_id: i.savedMealId ?? null,
      note: i.note ?? null,
    })
    return (await get(id)) as MealEntry
  }

  /** Change the amount, slot, date or note. Nutrients are rescaled from the entry itself, so this works after the food was edited or deleted. */
  async function update(id: string, patch: { quantity?: number; portion?: Portion; count?: number; slot?: Slot; date?: string; note?: string | null }): Promise<MealEntry> {
    const cur = await get(id)
    if (!cur) throw new EntryError('No such entry')
    const slot = patch.slot ?? cur.slot
    const date = patch.date ?? cur.date
    check(date, slot)
    let quantity = patch.quantity ?? cur.quantity
    let label = cur.portionLabel
    let count = cur.portionCount
    if (patch.portion) {
      count = patch.count ?? 1
      quantity = patch.portion.amount * count
      label = patch.portion.label
    } else if (patch.quantity != null || patch.count != null) {
      if (patch.count != null && patch.quantity == null && !(cur.portionLabel && cur.portionCount)) {
        throw new EntryError('This entry has no portion to count; change the amount instead')
      }
      if (patch.count != null && cur.portionLabel && cur.portionCount) {
        quantity = (cur.quantity / cur.portionCount) * patch.count
        count = patch.count
      } else if (patch.quantity != null) {
        label = null
        count = null
      }
    }
    if (!(quantity > 0)) throw new EntryError('Amount must be above zero')
    const n = scaleNutrients(cur.nutrients, cur.quantity, quantity)
    await upsert(ctx, 'meal_entry', {
      id, date, slot, food_id: cur.foodId, name: cur.name, brand: cur.brand, quantity, unit: cur.unit,
      portion_label: label, portion_count: count, ...nutrientColumns(n), is_supplement: cur.isSupplement ? 1 : 0,
      logged_at: cur.loggedAt, source: cur.source, external_id: cur.externalId, saved_meal_id: cur.savedMealId,
      note: patch.note === undefined ? cur.note : patch.note,
    })
    return (await get(id)) as MealEntry
  }

  /** The live entry with this source + external id, if any. */
  async function byExternal(source: string, externalId: string): Promise<MealEntry | null> {
    const r = await db.get('SELECT * FROM meal_entry WHERE source=? AND external_id=? AND deleted=0', [source, externalId])
    return r ? entryFromRow(r) : null
  }

  /** True when an entry with this source + external id already exists (import idempotency). */
  async function hasExternal(source: string, externalId: string): Promise<boolean> {
    return !!(await db.get('SELECT 1 x FROM meal_entry WHERE source=? AND external_id=? AND deleted=0', [source, externalId]))
  }

  /** Run fn in one transaction (many writes at once: imports, copying a day). */
  function inTransaction<T>(fn: () => Promise<T>): Promise<T> {
    return db.transaction(fn)
  }

  async function remove(id: string): Promise<boolean> {
    return (await softDelete(ctx, 'meal_entry', 'id=?', [id])) > 0
  }

  /** Undo a remove(). */
  async function restore(id: string): Promise<boolean> {
    const r = await db.run('UPDATE meal_entry SET deleted=0, updated_at=? WHERE id=? AND deleted=1', [ctx.now(), id])
    return r.changes > 0
  }

  async function listByDate(date: string): Promise<MealEntry[]> {
    const rows = await db.all('SELECT * FROM meal_entry WHERE date=? AND deleted=0 ORDER BY logged_at, id', [date])
    return rows.map(entryFromRow)
  }

  async function listRange(from: string, to: string): Promise<MealEntry[]> {
    const rows = await db.all('SELECT * FROM meal_entry WHERE date>=? AND date<=? AND deleted=0 ORDER BY date, logged_at, id', [from, to])
    return rows.map(entryFromRow)
  }

  /** Entries per (date, slot) whose food has incomplete macros (OFF products missing protein, carbs or fat). */
  async function incompleteCounts(from: string, to: string): Promise<Map<string, number>> {
    const rows = await db.all(
      'SELECT e.date d, e.slot s, COUNT(*) c FROM meal_entry e JOIN food f ON f.id=e.food_id WHERE e.deleted=0 AND f.complete=0 AND e.date>=? AND e.date<=? GROUP BY e.date, e.slot',
      [from, to],
    )
    return new Map(rows.map((r) => [`${r.d}|${r.s}`, Number(r.c)]))
  }

  async function totals(date: string): Promise<Totals> {
    const t = sumNutrients((await listByDate(date)).map((e) => e.nutrients))
    for (const c of (await incompleteCounts(date, date)).values()) t.incompleteMacros += c
    return t
  }

  async function totalsBySlot(date: string): Promise<Record<Slot, Totals>> {
    const entries = await listByDate(date)
    const out = {} as Record<Slot, Totals>
    const inc = await incompleteCounts(date, date)
    for (const s of SLOTS) {
      out[s] = sumNutrients(entries.filter((e) => e.slot === s).map((e) => e.nutrients))
      out[s].incompleteMacros = inc.get(`${date}|${s}`) ?? 0
    }
    return out
  }

  /** Per-day totals for a date range (only days that have entries). */
  async function dailyTotals(from: string, to: string): Promise<{ date: string; totals: Totals }[]> {
    const entries = await listRange(from, to)
    const byDate = new Map<string, Nutrients[]>()
    for (const e of entries) byDate.set(e.date, [...(byDate.get(e.date) ?? []), e.nutrients])
    const inc = await incompleteCounts(from, to)
    return [...byDate.entries()].map(([date, list]) => {
      const t = sumNutrients(list)
      for (const s of SLOTS) t.incompleteMacros += inc.get(`${date}|${s}`) ?? 0
      return { date, totals: t }
    })
  }

  async function usageRows(sinceMs: number): Promise<UsageRow[]> {
    const rows = await db.all(
      // Meal totals from exports without food names are not foods and never become suggestions; neither does an
      // unnamed quick add ("Quick add / 1 serving / 90"), which is a number, not a food to offer again.
      "SELECT * FROM meal_entry WHERE deleted=0 AND is_supplement=0 AND logged_at>=? AND NOT (source='import' AND food_id IS NULL AND name LIKE ?) AND NOT (source='manual' AND food_id IS NULL AND name='Quick add') ORDER BY logged_at DESC LIMIT 4000",
      [sinceMs, `%${UNNAMED_SUFFIX}`],
    )
    return rows.map((r) => {
      const e = entryFromRow(r)
      return {
        foodId: e.foodId, name: e.name, brand: e.brand, slot: e.slot, loggedAt: e.loggedAt, quantity: e.quantity,
        unit: e.unit, portionLabel: e.portionLabel, portionCount: e.portionCount, nutrients: e.nutrients,
      }
    })
  }

  /**
   * "Your usual": foods ranked by how often, how recently and (when a slot is given) in which slot they were eaten,
   * each carrying the amount eaten last time so logging is one tap. This is what the Add screen opens on, so a
   * returning user never starts from an empty search box. `near` (a time, epoch ms) makes a use within 90 minutes of
   * its clock time count double: "usual now" rather than "usual".
   */
  async function usual(o: { slot?: Slot; near?: number; limit?: number; days?: number } = {}): Promise<UsualFood[]> {
    const now = ctx.now()
    const rows = await usageRows(now - (o.days ?? 90) * 86_400_000)
    return rankUsual(rows, { now, slot: o.slot, near: o.near, limit: o.limit })
  }

  /** Most recently logged distinct foods, newest first. */
  async function recent(limit = 12): Promise<UsualFood[]> {
    const now = ctx.now()
    const rows = await usageRows(now - 365 * 86_400_000)
    return rankUsual(rows, { now, halfLifeDays: 0.0001, limit })
  }

  /** What was eaten last time for a food (for prefill): the newest entry, or null if never logged. */
  async function lastFor(foodId: string): Promise<MealEntry | null> {
    const r = await db.get('SELECT * FROM meal_entry WHERE food_id=? AND deleted=0 ORDER BY logged_at DESC LIMIT 1', [foodId])
    return r ? entryFromRow(r) : null
  }

  /** Copy one entry to another day/slot (same amounts). */
  async function copyEntry(id: string, to: { date: string; slot?: Slot }): Promise<MealEntry> {
    const e = await get(id)
    if (!e) throw new EntryError('No such entry')
    return logRaw({
      date: to.date, slot: to.slot ?? e.slot, name: e.name, brand: e.brand, quantity: e.quantity, unit: e.unit, nutrients: e.nutrients,
      portionLabel: e.portionLabel, portionCount: e.portionCount, foodId: e.foodId, source: 'copy', isSupplement: e.isSupplement,
    })
  }

  /**
   * Copy entries (amounts, nutrients and notes as they are) onto a date in one transaction, source 'copy'. The copies
   * take `slot` (else keep their own), and `loggedAt` (else the slot's default time on a past day, now on today), in
   * the original order. Returns the new rows; Undo removes them.
   */
  async function copyEntries(ids: string[], to: { date: string; slot?: Slot; loggedAt?: number }): Promise<MealEntry[]> {
    return db.transaction(async () => {
      const src: MealEntry[] = []
      for (const id of ids) {
        const e = await get(id)
        if (!e) throw new EntryError('No such entry')
        src.push(e)
      }
      src.sort((a, b) => a.loggedAt - b.loggedAt || (a.id < b.id ? -1 : 1))
      const out: MealEntry[] = []
      for (const e of src) {
        out.push(await logRaw({
          date: to.date, slot: to.slot ?? e.slot, name: e.name, brand: e.brand, quantity: e.quantity, unit: e.unit, nutrients: e.nutrients,
          portionLabel: e.portionLabel, portionCount: e.portionCount, foodId: e.foodId, source: 'copy', isSupplement: e.isSupplement,
          note: e.note, loggedAt: to.loggedAt,
        }))
      }
      return out
    })
  }

  /** Copy a whole day (or one slot of it) onto another date. Returns the new entries. */
  async function copyDay(from: string, to: string, slot?: Slot): Promise<MealEntry[]> {
    const src = (await listByDate(from)).filter((e) => !slot || e.slot === slot)
    return db.transaction(async () => {
      const out: MealEntry[] = []
      for (const e of src) out.push(await copyEntry(e.id, { date: to }))
      return out
    })
  }

  // ── Water ───────────────────────────────────────────────────────────────
  async function addWater(ml: number, date: string = dayOf(ctx.now()), loggedAt?: number): Promise<string> {
    if (!(ml > 0) || ml > 5000) throw new EntryError('Water amount must be between 1 and 5000 ml')
    if (!isDateString(date)) throw new EntryError(`Bad date: ${date}`)
    const id = newId('w_')
    await upsert(ctx, 'water_entry', { id, date, ml, logged_at: loggedAt ?? ctx.now() })
    return id
  }
  async function waterTotal(date: string): Promise<number> {
    const r = await db.get<{ s: number | null }>('SELECT SUM(ml) s FROM water_entry WHERE date=? AND deleted=0', [date])
    return Math.round(r?.s ?? 0)
  }
  async function listWater(date: string): Promise<{ id: string; ml: number; loggedAt: number }[]> {
    const rows = await db.all('SELECT id, ml, logged_at FROM water_entry WHERE date=? AND deleted=0 ORDER BY logged_at, id', [date])
    return rows.map((r) => ({ id: r.id as string, ml: Number(r.ml), loggedAt: Number(r.logged_at) }))
  }
  async function removeWater(id: string): Promise<boolean> {
    return (await softDelete(ctx, 'water_entry', 'id=?', [id])) > 0
  }
  /** Undo the last glass of the day. */
  async function undoWater(date: string): Promise<boolean> {
    const last = (await listWater(date)).at(-1)
    return last ? removeWater(last.id) : false
  }

  return {
    get, logFood, logRaw, update, hasExternal, byExternal, inTransaction, remove, restore, listByDate, listRange, totals, totalsBySlot, dailyTotals,
    usual, recent, lastFor, copyEntry, copyEntries, copyDay, addWater, waterTotal, listWater, removeWater, undoWater,
  }
}
export type EntryRepo = ReturnType<typeof createEntryRepo>
