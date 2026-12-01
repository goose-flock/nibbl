// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Nutrients, Slot } from './types'
import { normalizeName } from './text'

/** One past diary entry, reduced to what ranking and prefill need. */
export interface UsageRow {
  foodId: string | null
  name: string
  brand: string | null
  slot: Slot
  loggedAt: number
  quantity: number
  unit: string
  portionLabel: string | null
  portionCount: number | null
  nutrients: Nutrients
}

/** A food the user eats, with everything needed to log it again in one tap. */
export interface UsualFood {
  key: string
  foodId: string | null
  name: string
  brand: string | null
  uses: number
  lastLoggedAt: number
  lastSlot: Slot
  /** Prefill: what was eaten last time. */
  quantity: number
  unit: string
  portionLabel: string | null
  portionCount: number | null
  /** Energy of the prefilled amount. */
  kcal: number
  /** All nutrients of the prefilled amount. */
  nutrients: Nutrients
  score: number
}

const DAY_MS = 86_400_000

/** Meal slot for a clock time: the slot a person most likely means when they open the app now. */
export function slotForTime(ms: number): Slot {
  const h = new Date(ms).getHours()
  if (h >= 5 && h < 11) return 'breakfast'
  if (h >= 11 && h < 15) return 'lunch'
  if (h >= 15 && h < 17) return 'snack'
  if (h >= 17 && h < 22) return 'dinner'
  return 'snack'
}

/** Clock time (minutes after midnight) an entry gets when it has no real time: an import line, or a log onto a past day. */
export const SLOT_DEFAULT_TIME: Record<Slot, number> = { breakfast: 8 * 60, lunch: 12 * 60 + 30, snack: 15 * 60 + 30, dinner: 19 * 60 }

/** `logged_at` (epoch ms) of a slot's default time on a local day (`YYYY-MM-DD`). */
export function slotDefaultMs(date: string, slot: Slot): number {
  const t = SLOT_DEFAULT_TIME[slot]
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d, Math.floor(t / 60), t % 60).getTime()
}
/** How far a past use's clock time may be from "now" and still count as the same time of day. */
export const NEAR_WINDOW_MIN = 90

/** Minutes between two clock times of day (0..720), ignoring the date and wrapping past midnight. */
export function clockDistanceMin(a: number, b: number): number {
  const da = new Date(a)
  const db = new Date(b)
  const d = Math.abs(da.getHours() * 60 + da.getMinutes() - (db.getHours() * 60 + db.getMinutes()))
  return Math.min(d, 1440 - d)
}

export const usageKey = (r: Pick<UsageRow, 'foodId' | 'name' | 'brand'>): string =>
  r.foodId ?? `n:${normalizeName(`${r.name} ${r.brand ?? ''}`)}`

/**
 * Rank foods for "your usual": every use counts, newer uses count more (half-life 21 days), a use in the
 * same slot counts double, a use whose clock time is within 90 minutes of `near`'s clock time counts double again
 * (this is what makes Usual now mean "now"), and the last-eaten amount is the prefill. Pure; rows may be in any order.
 */
export function rankUsual(rows: UsageRow[], o: { now: number; slot?: Slot; near?: number; limit?: number; halfLifeDays?: number }): UsualFood[] {
  const half = (o.halfLifeDays ?? 21) * DAY_MS
  const groups = new Map<string, { latest: UsageRow; uses: number; score: number }>()
  for (const r of rows) {
    const key = usageKey(r)
    const age = Math.max(0, o.now - r.loggedAt)
    const near = o.near !== undefined && clockDistanceMin(r.loggedAt, o.near) <= NEAR_WINDOW_MIN
    const w = 0.5 ** (age / half) * (o.slot && r.slot === o.slot ? 2 : 1) * (near ? 2 : 1)
    const g = groups.get(key)
    if (!g) groups.set(key, { latest: r, uses: 1, score: w })
    else {
      g.uses++
      g.score += w
      if (r.loggedAt > g.latest.loggedAt) g.latest = r
    }
  }
  const out: UsualFood[] = [...groups.entries()].map(([key, g]) => ({
    key,
    foodId: g.latest.foodId,
    name: g.latest.name,
    brand: g.latest.brand,
    uses: g.uses,
    lastLoggedAt: g.latest.loggedAt,
    lastSlot: g.latest.slot,
    quantity: g.latest.quantity,
    unit: g.latest.unit,
    portionLabel: g.latest.portionLabel,
    portionCount: g.latest.portionCount,
    kcal: g.latest.nutrients.kcal,
    nutrients: g.latest.nutrients,
    score: g.score,
  }))
  out.sort((a, b) => b.score - a.score || b.lastLoggedAt - a.lastLoggedAt || a.name.localeCompare(b.name))
  return out.slice(0, o.limit ?? 12)
}
