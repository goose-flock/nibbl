// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Nutrients, Slot } from '../../domain/types'

/** One diary row read from a foreign export, in Nibbl's units, before it touches the database. */
export interface ImportedEntry {
  date: string
  slot: Slot
  name: string
  brand?: string | null
  /** In `unit`; 1 serving when the export has no amount. */
  quantity: number
  unit: 'g' | 'ml' | 'serving'
  portionLabel?: string | null
  portionCount?: number | null
  nutrients: Nutrients
  /** Epoch ms if the export has a time of day. */
  loggedAt?: number
  /** Stable per source row, so importing the same file twice adds nothing. */
  externalId: string
  note?: string | null
  /** The export has no food name: this is a meal total, so it makes no food row and stays out of usual/recent. */
  unnamed?: boolean
  /** A later export of the same row replaces this entry when its energy differs (a day edited in the source app). */
  replaceable?: boolean
}

export type ImportFormat = 'myfitnesspal' | 'cronometer' | 'nibbl' | 'unknown'

export interface ImportResult {
  format: ImportFormat
  entries: ImportedEntry[]
  /** Human-readable problems; the importers never throw on bad rows, they skip and say why. */
  warnings: string[]
  /** Data rows that were not turned into entries. */
  skipped: number
}

export interface ImportSummary {
  created: number
  /** Already imported earlier (same externalId). */
  duplicates: number
  foodsCreated: number
  /** Existing entries replaced because the source row changed (replaceable formats only). */
  updated: number
  failed: number
  warnings: string[]
}
