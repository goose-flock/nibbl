// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Calorie care, the words and the small logic around the safe minimum (src/domain/floor.ts) and "on track"
 * (src/domain/track.ts). Calm on purpose: no emoji, no exclamation marks, never praise below the floor. Nibbl has no
 * i18n layer yet (every screen's text is inline English); all of this feature's text lives here so it can be
 * translated in one place when that layer arrives.
 */
import { safeFloorKcal } from '../../domain/floor'
import type { Goal } from '../../domain/estimate'
import { dayVerdict, phaseOf, type DayVerdict, type WeekTally } from '../../domain/track'
import { thousands } from '../common/format'

export const COPY = {
  onTrack: 'On track',
  onTrackSoFar: 'On track so far',
  warnTitle: 'Are you sure?',
  warnBody: 'This is below the safe minimum for you. Eating this little for long can harm your health; talk to a doctor or dietitian first.',
  keepSafer: 'Keep it safer',
  setAnyway: 'Set it anyway',
} as const

export const floorText = (floor: number): string => `Safe minimum for you: ${thousands(floor)} kcal a day.`

/**
 * The quiet line (and mark) under a day's number, or null. `onTrack` verdicts carry the mark ("On track so far" on
 * today); below-floor ones never do and name the number: "Safe minimum 1,200 kcal".
 */
export function dayNote(v: DayVerdict, isToday: boolean, floor = safeFloorKcal(null)): { text: string; mark: boolean } | null {
  if (v === 'on_track') return { text: isToday ? COPY.onTrackSoFar : COPY.onTrack, mark: true }
  if (v === 'below_floor') return { text: isToday ? `Safe minimum ${thousands(floor)} kcal` : `Below the safe minimum, ${thousands(floor)} kcal`, mark: false }
  return null
}

/** The verdict of one viewed day. */
export function verdictOfDay(o: { goal: Goal | null; kcal: number | null; atLeast: boolean; target: number | null; floor: number; date: string; today: string; now: number }): DayVerdict {
  const belowHalf = o.kcal != null && o.kcal > 0 && o.kcal < o.floor / 2
  return dayVerdict({ goal: o.goal, kcal: o.kcal, atLeast: o.atLeast, target: o.target, floor: o.floor, phase: phaseOf(o.date, o.today, o.now, belowHalf) })
}

/** "4 of 6 days on track" (of the days logged); null when none were, so a bad week never shows "0 of 6". */
export function weekOnTrackLine(t: WeekTally): string | null {
  return t.onTrack > 0 ? `${t.onTrack} of ${t.logged} ${t.logged === 1 ? 'day' : 'days'} on track` : null
}

/** "2 days below your safe minimum": one neutral line, only when there were such days. */
export function weekBelowLine(t: WeekTally): string | null {
  return t.belowFloor > 0 ? `${t.belowFloor} ${t.belowFloor === 1 ? 'day' : 'days'} below your safe minimum` : null
}

// ── Setting a target below the floor ────────────────────────────────────────────────────────────────────────────

export interface FloorAsk {
  floor: number
  title: string
  body: string
  floorLine: string
  keepSafer: string
  setAnyway: string
}

/** The "Are you sure?" to show before saving `kcal`, or null when it is at or above the floor. Never blocks: the person decides. */
export function floorAsk(kcal: number | null, sex?: 'female' | 'male' | null): FloorAsk | null {
  const floor = safeFloorKcal(sex)
  if (kcal == null || !(kcal > 0) || kcal >= floor) return null
  return { floor, title: COPY.warnTitle, body: COPY.warnBody, floorLine: floorText(floor), keepSafer: COPY.keepSafer, setAnyway: COPY.setAnyway }
}
