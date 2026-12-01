// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Repos } from '../../data/repo'
import { addDays } from '../../domain/date'
import type { DayInput } from './model'

/** The last 30 days up to and including `today`, oldest first: what was eaten and the effective target of each day. */
export async function loadDays(repos: Repos, today: string, span = 30): Promise<DayInput[]> {
  const from = addDays(today, -(span - 1))
  const totals = new Map((await repos.entries.dailyTotals(from, today)).map((t) => [t.date, t.totals]))
  const out: DayInput[] = []
  for (let i = 0; i < span; i++) {
    const date = addDays(from, i)
    const t = totals.get(date)
    const target = (await repos.targets.effective(date)).total?.kcal ?? null
    out.push({ date, kcal: t ? Math.round(t.kcal) : null, atLeast: !!t && t.incompleteMacros > 0, target })
  }
  return out
}
