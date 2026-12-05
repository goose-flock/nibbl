// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Scan, the data half: one code in, the next step out. */
import { lookupBarcode } from '../../data/off/search'
import type { OffClient } from '../../data/off/client'
import type { Repos } from '../../data/repo'
import type { SearchResult } from '../../data/off/search'
import { scanNext, type ScanStep } from './model'

export type ResolvedScan = ScanStep & { last?: SearchResult['last'] }

/**
 * Own foods first, then the OFF cache, then Open Food Facts only when lookups are on. A food already logged gets its
 * last amount as the prefill (one tap again).
 */
export async function resolveScan(repos: Repos, client: OffClient | null, code: string, lookupsOn: boolean, typed = false): Promise<ResolvedScan> {
  const outcome = await lookupBarcode({ repos, client }, code, { online: lookupsOn, typed })
  const step = scanNext(outcome, { lookupsOn })
  if (step.kind !== 'portion') return step
  let last: SearchResult['last'] = null
  if (step.food) {
    const u = (await repos.entries.usual({ limit: 1000, days: 365 })).find((x) => x.foodId === step.food?.id)
    if (u) last = { quantity: u.quantity, unit: u.unit, portionLabel: u.portionLabel, portionCount: u.portionCount }
  }
  return { ...step, last }
}
