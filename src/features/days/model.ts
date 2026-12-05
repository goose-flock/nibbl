// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Days, pure logic: the average of the last 7 days, not counting today, against the target, the bars,
 * and the list of the last 30 days. Over and under are plain words and the bars are neutral. With a judge (goal and safe
 * minimum) a finished day can also be "on track"; a day below the safe minimum never is (src/domain/track.ts).
 */
import { addDays } from '../../domain/date'
import type { Goal } from '../../domain/estimate'
import { isBelowFloor } from '../../domain/floor'
import { phaseOf, dayVerdict, weekTally, type DayVerdict } from '../../domain/track'
import { weekBelowLine, weekOnTrackLine } from '../care/model'

/** What the days are judged against: the person's goal and their safe minimum (src/domain/floor.ts). */
export interface Judge {
  goal: Goal | null
  floor: number
}

export interface DayInput {
  date: string
  /** Energy eaten, or null when nothing was logged that day. */
  kcal: number | null
  /** Some entry of the day lacked values (so the figure is at least what it says). */
  atLeast: boolean
  /** The effective target of that day (base plus adjustments), or null without one. */
  target: number | null
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const parts = (date: string): { y: number; m: number; d: number; wd: number } => {
  const [y, m, d] = date.split('-').map(Number)
  return { y, m, d, wd: new Date(y, m - 1, d).getDay() }
}

/** "Fri 20 Nov" (the header; Label capitalises it). */
export function dayLabel(date: string): string {
  const p = parts(date)
  return `${WEEKDAYS[p.wd]} ${p.d} ${MONTHS[p.m - 1]}`
}

/** Three letters under a bar: Fri, Sat, Sun (single letters repeat: S, S and T, T). */
export function dayLetter(date: string): string {
  return WEEKDAYS[parts(date).wd]
}

/** 2,350 */
export function thousands(n: number): string {
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** "−120" or "+80" (a real minus sign); "0" on target. */
export function signed(n: number): string {
  const r = Math.round(n)
  return r === 0 ? '0' : r < 0 ? `−${thousands(-r)}` : `+${thousands(r)}`
}

export interface WeekModel {
  /** The 7 days before today, oldest first. */
  days: DayInput[]
  /** Average energy over the logged days among them, or null with none. */
  average: number | null
  logged: number
  /** "≥" before the figure: some logged day had entries with unknown macros. */
  atLeast: boolean
  /** "9 under your target of 2,350." and so on; null without a target. */
  line: string | null
  /** "Logged 6 of 7 days" when fewer than 7; null at 7. */
  loggedLine: string | null
  /** The one target the sentence is about (average of the logged days' targets), or null. */
  target: number | null
  /** Largest bar or target, for the scale. */
  max: number
  /** "4 of 6 days on track" (of the days logged); null without a judge or with none on track. Never counts a day below the safe minimum. */
  onTrackLine: string | null
  /** "2 days below your safe minimum": neutral, only when there were such days. */
  belowLine: string | null
}

/** The 7 days before `today`, as the model reads them. */
export function lastSevenDates(today: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(today, i - 7))
}

export function weekModel(days: DayInput[], judge?: Judge): WeekModel {
  const logged = days.filter((d) => d.kcal != null)
  const average = logged.length ? logged.reduce((s, d) => s + (d.kcal as number), 0) / logged.length : null
  const withTarget = logged.filter((d) => d.target != null)
  const target = withTarget.length ? withTarget.reduce((s, d) => s + (d.target as number), 0) / withTarget.length : null
  let line: string | null = null
  // An average under the safe minimum is not "under your target" good news: say the minimum instead.
  if (average != null && judge && !logged.some((d) => d.atLeast) && isBelowFloor(average, judge.floor)) line = `Below the safe minimum, ${thousands(judge.floor)} kcal.`
  else if (average != null && target != null) {
    // Compare the same days on both sides, so a target set halfway through the week does not skew it.
    const avgOnTargetDays = withTarget.reduce((s, d) => s + (d.kcal as number), 0) / withTarget.length
    const diff = Math.round(target) - Math.round(avgOnTargetDays)
    const t = thousands(target)
    line = diff === 0 ? `On your target of ${t}.` : diff > 0 ? `${thousands(diff)} under your target of ${t}.` : `${thousands(-diff)} over your target of ${t}.`
  }
  const max = Math.max(1, ...days.map((d) => d.kcal ?? 0), ...days.map((d) => d.target ?? 0))
  const tally = judge ? weekTally(days, judge.goal, judge.floor) : null
  return {
    onTrackLine: tally ? weekOnTrackLine(tally) : null,
    belowLine: tally ? weekBelowLine(tally) : null,
    days, average, logged: logged.length, atLeast: logged.some((d) => d.atLeast), line, target,
    loggedLine: logged.length > 0 && logged.length < 7 ? `Logged ${logged.length} of 7 days` : null, max,
  }
}

/** The steps of the target line: one value per day (null where there was no target), for a polyline that steps. */
export function targetSteps(days: DayInput[]): { index: number; target: number }[] {
  return days.flatMap((d, index) => (d.target != null ? [{ index, target: d.target }] : []))
}

export interface DayRow {
  date: string
  label: string
  kcal: number
  atLeast: boolean
  /** "−120" / "+80", or null without a target that day. */
  diff: string | null
  /** Only with a judge: this day's verdict. */
  verdict?: DayVerdict
  /** The row is today (a good day reads "On track so far"). */
  soFar?: boolean
}

/** The last 30 days that have entries, newest first, today included. */
export function dayList(days: DayInput[], judge?: Judge & { today: string }): DayRow[] {
  return [...days]
    .filter((d) => d.kcal != null)
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((d) => ({
      date: d.date, label: dayLabel(d.date), kcal: d.kcal as number, atLeast: d.atLeast,
      diff: d.target == null ? null : signed((d.kcal as number) - d.target),
      ...(judge
        ? {
            soFar: d.date >= judge.today,
            verdict: dayVerdict({
              goal: judge.goal, kcal: d.kcal, atLeast: d.atLeast, target: d.target, floor: judge.floor,
              phase: d.date < judge.today ? 'closed' : phaseOf(d.date, judge.today, Date.now(), (d.kcal ?? 0) > 0 && (d.kcal ?? 0) < judge.floor / 2),
            }),
          }
        : {}),
    }))
}
