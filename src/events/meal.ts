// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { MealCookedEvent } from '@goose/flock-events'
import type { Repos } from '../data/repo'
import { addDays, dayOf } from '../domain/date'
import type { HandleResult } from './index'

/** Meals older than this many days are stale; a meal may be at most one day ahead (clock and time zone slack). */
export const MEAL_MAX_AGE_DAYS = 2

/**
 * `recpy.meal_cooked`: one diary entry per Recpy `sourceRef`. No estimate (`suggest.prefill` false) logs nothing: a wrong
 * number is worse than none, and the person logs it by hand. A re-send for the same `sourceRef` (servings changed) updates
 * that entry in place. The note always carries the range next to the number.
 */
export async function handleMealCooked(repos: Repos, ev: MealCookedEvent, input: unknown, now: number): Promise<HandleResult> {
  const { id, type } = ev
  const ignore = async (reason: 'no_estimate' | 'stale'): Promise<HandleResult> => {
    await repos.inbox.record({ id, type, payload: input, status: 'ignored', result: { reason } })
    return { status: 'ignored', reason }
  }
  if (!ev.suggest.prefill) return ignore('no_estimate')
  const date = dayOf(ev.eatenAt)
  const today = dayOf(now)
  if (date < addDays(today, -MEAL_MAX_AGE_DAYS) || date > addDays(today, 1)) return ignore('stale')

  const existing = await repos.entries.byExternal('event', ev.sourceRef)
  const p = ev.portion
  const note = `Estimate from Recpy: about ${Math.round(p.kcal)} kcal (${Math.round(ev.suggest.kcalLow)} to ${Math.round(ev.suggest.kcalHigh)})`
  // The entry id is derived from source and sourceRef, so logging again writes over the same row.
  const entry = await repos.entries.logRaw({
    date, slot: ev.meal, name: ev.title, quantity: ev.servingsEaten, unit: 'serving',
    nutrients: { kcal: p.kcal, protein_g: p.proteinG, carbs_g: p.carbG, fat_g: p.fatG, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null },
    source: 'event', externalId: ev.sourceRef, loggedAt: ev.eatenAt, note,
  })
  await repos.inbox.record({ id, type, payload: input, status: 'applied', result: { entryId: entry.id, kcal: p.kcal, date, updated: existing != null } })
  return { status: 'logged', entryId: entry.id, kcal: p.kcal, date, updated: existing != null }
}
