// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Nutrients, Slot } from '../../domain/types'
import { isDateString, pad2 } from '../../domain/date'
import { normalizeName } from '../../domain/text'
import { parseLocalDate } from './csv-util'

/** Meal-group names used by MyFitnessPal and Cronometer (and a few translations) -> slot. */
export function slotFromGroup(v: string | undefined): Slot | null {
  const s = normalizeName(v ?? '')
  if (!s) return null
  if (/^(breakfast|brunch|morning)/.test(s) || s === 'meal 1') return 'breakfast'
  if (/^(lunch|midday)/.test(s) || s === 'meal 2') return 'lunch'
  if (/^(dinner|supper|evening)/.test(s) || s === 'meal 3') return 'dinner'
  if (/^(snack|dessert|uncategorized|other|pre workout|post workout)/.test(s) || /^meal [4-9]/.test(s)) return 'snack'
  return null
}

/**
 * Day of a CSV date cell as YYYY-MM-DD. Accepts ISO, "12 Apr 2023" and d/m/y or m/d/y with slashes
 * (day-first only when the first number cannot be a month). Returns `ambiguous: true` when a slash date
 * could be read either way (we then assume month-first, MyFitnessPal's US default).
 */
export function parseDay(v: string | undefined): { date: string; ambiguous: boolean; time?: number } | null {
  const s = v?.trim();
  if (!s) return null
  const slash = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2}))?$/.exec(s)
  if (slash) {
    const a = +slash[1]
    const b = +slash[2]
    const y = +slash[3]
    const dayFirst = a > 12
    const [mo, d] = dayFirst ? [b, a] : [a, b]
    const date = `${y}-${pad2(mo)}-${pad2(d)}`
    if (!isDateString(date)) return null
    return { date, ambiguous: !dayFirst && b <= 12 && a !== b }
  }
  const ms = parseLocalDate(s)
  if (ms == null) return null
  const d = new Date(ms)
  const date = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  return isDateString(date) ? { date, ambiguous: false, time: /\d:\d/.test(s) ? ms : undefined } : null
}

export const blankNutrients = (): Nutrients => ({
  kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null,
})

/** Stable id for the n-th row with the same natural key (so two identical rows in one file stay two entries). */
export function externalId(prefix: string, parts: string[], seen: Map<string, number>): string {
  const base = `${prefix}:${parts.map((p) => normalizeName(p)).join(':')}`
  const n = (seen.get(base) ?? 0) + 1
  seen.set(base, n)
  return n === 1 ? base : `${base}#${n}`
}
