// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { FitCandidate, Fit, FitGoal } from '../../domain/fit'
import { suggestFits } from '../../domain/fit'
import type { Totals } from '../../domain/nutrients'
import { remaining, type EffectiveTarget, type Remaining } from '../../domain/targets'
import type { Slot } from '../../domain/types'
import type { EntryRepo } from './entry'
import type { SavedMealRepo } from './savedMeal'
import type { TargetRepo } from './target'

export interface DayView {
  date: string
  target: EffectiveTarget
  eaten: Totals
  waterMl: number
  /** Null until the user has set a base target. */
  remaining: Remaining | null
  /** Foods and saved meals that fit what is left, scaled down when needed. Empty when over or no target. */
  fits: Fit[]
}

/**
 * The headline question, "what can I still eat?": today's effective target (base + Repr adjustments), what was eaten,
 * water, and candidates from usual foods and saved meals scaled to the energy left. One call, one answer.
 */
export function createDayRepo(entries: EntryRepo, targets: TargetRepo, savedMeals: SavedMealRepo) {
  async function whatCanIStillEat(date: string, o: { slot?: Slot; goal?: FitGoal; limit?: number } = {}): Promise<DayView> {
    const [target, eaten, waterMl] = await Promise.all([targets.effective(date), entries.totals(date), entries.waterTotal(date)])
    if (!target.total) return { date, target, eaten, waterMl, remaining: null, fits: [] }
    const left = remaining(target.total, eaten, waterMl)

    const candidates: FitCandidate[] = []
    for (const u of await entries.usual({ slot: o.slot, limit: 40 })) {
      candidates.push({ key: `usual:${u.key}`, name: u.name, kind: 'usual', nutrients: u.nutrients })
    }
    for (const m of await savedMeals.list()) {
      candidates.push({ key: `meal:${m.id}`, name: m.name, kind: 'saved_meal', nutrients: m.totals, favorite: m.favorite })
    }
    const fits = suggestFits(candidates, left, { goal: o.goal, limit: o.limit })
    return { date, target, eaten, waterMl, remaining: left, fits }
  }
  return { whatCanIStillEat }
}
export type DayRepo = ReturnType<typeof createDayRepo>
