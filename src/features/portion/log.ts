// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Logging: the one place that turns "this food, this amount" into a `meal_entry`. Today's "+", Add's "+" and Portion's
 * slab all come through here, so a log is the same row whichever way it was made.
 */
import { adoptResult, type SearchResult } from '../../data/off/search'
import type { Repos } from '../../data/repo'
import type { EntrySource, MealEntry } from '../../data/repo/entry'
import type { Food } from '../../data/repo/food'
import type { Nutrients, Slot } from '../../domain/types'
import type { UsualFood } from '../../domain/usual'
import type { Amount } from './amount'

export interface LogTarget {
  date: string
  slot: Slot
}

/** Log an amount of a stored food: its portion and count when the amount has a portion, else the quantity in the base unit. */
export function logAmount(repos: Repos, food: Food, amount: Amount, to: LogTarget, source: Extract<EntrySource, 'search' | 'barcode' | 'recent'>): Promise<MealEntry> {
  return repos.entries.logFood({
    date: to.date, slot: to.slot, food, source,
    ...(amount.portion ? { portion: amount.portion, count: amount.count } : { quantity: amount.quantity }),
  })
}

/** Log a search result at an amount: adopt it first when it is not a stored food yet (an OFF product, a generic food). */
export async function logResult(repos: Repos, r: Pick<SearchResult, 'draft' | 'food'>, amount: Amount, to: LogTarget, source: Extract<EntrySource, 'search' | 'barcode' | 'recent'>): Promise<MealEntry> {
  const food = await adoptResult(repos, { ...r } as SearchResult)
  return logAmount(repos, food, amount, to, source)
}

/**
 * Log a usual food again at the amount last eaten. With a food row that is `logFood` (so the entry keeps its link to the
 * food); without one (a quick add) it is `logRaw` with the same nutrients.
 */
export async function logUsual(repos: Repos, u: UsualFood, food: Food | null, to: LogTarget): Promise<MealEntry> {
  if (food) {
    const portion = u.portionLabel ? food.portions.find((p) => p.label === u.portionLabel) : undefined
    if (portion && u.portionCount && u.unit === food.baseUnit) return logAmount(repos, food, { quantity: portion.amount * u.portionCount, portion, count: u.portionCount }, to, 'recent')
    if (u.unit === food.baseUnit) return logAmount(repos, food, { quantity: u.quantity, portion: null, count: 1 }, to, 'recent')
  }
  return repos.entries.logRaw({
    date: to.date, slot: to.slot, name: u.name, brand: u.brand, quantity: u.quantity, unit: u.unit, nutrients: u.nutrients as Nutrients,
    portionLabel: u.portionLabel, portionCount: u.portionCount, foodId: food?.id ?? u.foodId, source: 'recent',
  })
}
