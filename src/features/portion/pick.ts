// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Hand a search result (or a scanned food, or a usual food) from Add, Today and Scan to Portion without putting a
 * food in the URL: `putPick` stores it in memory and returns the id that `toPortion({ pick })` carries.
 * In memory only: a pick does not survive a process restart, and Portion then goes back.
 */
import type { FoodDraft } from '../../domain/types'
import type { Food } from '../../data/repo/food'
import type { SearchResult } from '../../data/off/search'
import type { EntrySource } from '../../data/repo/entry'

export interface Pick {
  /** What FoodRepo.adopt takes if `food` is null. */
  draft: FoodDraft
  /** The stored food, when the pick is already in the database. */
  food: Food | null
  /** The amount eaten last time (the prefill), or null. */
  last: SearchResult['last']
  /** Becomes the entry's `source`: 'search', 'barcode' or 'recent'. */
  origin: Extract<EntrySource, 'search' | 'barcode' | 'recent'>
}

const picks = new Map<string, Pick>()
let n = 0

export function putPick(p: Pick): string {
  const id = `p${Date.now().toString(36)}${(n++).toString(36)}`
  picks.set(id, p)
  // Portion rarely opens twice for a pick; keep the map small.
  if (picks.size > 50) picks.delete(picks.keys().next().value as string)
  return id
}

export function takePick(id: string): Pick | null {
  return picks.get(id) ?? null
}
