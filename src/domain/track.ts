// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Is a day "on track" toward the person's goal? Pure, no React.
 *
 * The one rule above all others: a day whose eaten energy is below the safe minimum (src/domain/floor.ts) is never
 * on track, whatever the goal, and earns no credit anywhere. It gets the neutral verdict `below_floor`, which the
 * screens show as one quiet, non-judgemental line. Eating less is never praised below the floor.
 *
 * Above the floor, by goal (the target is the day's effective target, adjustments included):
 *  - Lose: at or under the target.
 *  - Keep: within 10 % of the target either way.
 *  - Gain (and the stored `performance` goal): from 10 % under to 20 % over the target.
 */
import type { Goal } from './estimate'
import { isBelowFloor } from './floor'

export type DayVerdict = 'on_track' | 'below_floor' | 'neutral'

/**
 * How finished the day is. `open`: today before the evening; "on track so far" may show, below the floor does not.
 * `late`: today after LATE_HOUR (or a clearly low afternoon): both may show. `closed`: a past day, both may show.
 */
export type DayPhase = 'open' | 'late' | 'closed'

/** From this local hour on, today's below-the-floor note may show (a morning with one coffee logged is not a verdict). */
export const LATE_HOUR = 20

/** From this hour, a day that is under half the safe minimum is clearly low, not just early (a coffee at nine is still "early"). */
export const CLEARLY_LOW_HOUR = 15

/**
 * `belowHalf`: the day's energy so far is under half the safe minimum. Today then counts as late from 15:00, so the
 * safe-minimum line shows in the afternoon of a clearly low day rather than only after 20:00.
 */
export function phaseOf(date: string, today: string, now: number, belowHalf = false): DayPhase {
  if (date < today) return 'closed'
  if (date > today) return 'open'
  const h = new Date(now).getHours()
  return h >= LATE_HOUR || (belowHalf && h >= CLEARLY_LOW_HOUR) ? 'late' : 'open'
}

export interface DayFacts {
  goal: Goal | null
  /** Energy eaten, or null when nothing was logged. */
  kcal: number | null
  /** Some entry lacked values: the figure is "at least"; nothing is judged on a lower bound. */
  atLeast: boolean
  /** The day's effective target, or null without one. */
  target: number | null
  floor: number
  phase: DayPhase
}

const BAND: Record<'lose' | 'keep' | 'gain', [number, number]> = { lose: [0, 1], keep: [0.9, 1.1], gain: [0.9, 1.2] }

function bandOf(goal: Goal | null): [number, number] {
  if (goal === 'fat_loss') return BAND.lose
  if (goal === 'muscle_gain' || goal === 'performance') return BAND.gain
  return BAND.keep
}

export function dayVerdict(f: DayFacts): DayVerdict {
  if (f.kcal == null || !(f.kcal > 0) || f.atLeast) return 'neutral'
  // Below the floor is only said once the day is late or over: a morning with one coffee logged is not a verdict.
  if (f.phase === 'open' && isBelowFloor(f.kcal, f.floor)) return 'neutral'
  if (isBelowFloor(f.kcal, f.floor)) return 'below_floor'
  if (f.target == null || !(f.target > 0)) return 'neutral'
  const [lo, hi] = bandOf(f.goal)
  const ratio = f.kcal / f.target
  return ratio >= lo && ratio <= hi ? 'on_track' : 'neutral'
}

export interface WeekTally {
  /** Days with entries. */
  logged: number
  onTrack: number
  belowFloor: number
}

/** The tally of finished days (the 7 before today). Days below the floor count as logged, never as on track. */
export function weekTally(days: { kcal: number | null; atLeast: boolean; target: number | null }[], goal: Goal | null, floor: number): WeekTally {
  const t: WeekTally = { logged: 0, onTrack: 0, belowFloor: 0 }
  for (const d of days) {
    if (d.kcal == null) continue
    t.logged++
    const v = dayVerdict({ goal, kcal: d.kcal, atLeast: d.atLeast, target: d.target, floor, phase: 'closed' })
    if (v === 'on_track') t.onTrack++
    else if (v === 'below_floor') t.belowFloor++
  }
  return t
}
