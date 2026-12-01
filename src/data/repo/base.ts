// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Repository helpers come from @goose/data-core (context, ids, JSON columns, upsert, soft delete, sync read and write);
 * only the list of synced tables is Nibbl's own. `changedSince` keeps its old default of "all synced tables".
 */
import { changedSince as coreChangedSince, type Ctx } from '@goose/data-core'
import type { Row } from '../db'

export { applyRemote, bool, fromJson, makeCtx, newId, nn, placeholders, softDelete, toJson, upsert } from '@goose/data-core'
export type { Ctx, RepoOptions } from '@goose/data-core'

/** Tables that sync (the OFF cache is a local cache and never syncs; event_inbox is per device). */
export const SYNC_TABLES = [
  'food', 'meal_entry', 'water_entry', 'target', 'target_adjustment', 'saved_meal', 'saved_meal_item', 'scan_event', 'setting',
] as const
export type SyncTable = (typeof SYNC_TABLES)[number]

/** Rows (including soft-deleted) changed after `since`, for the blob sync. */
export function changedSince(ctx: Ctx, since: number, tables: readonly SyncTable[] = SYNC_TABLES): Promise<Record<string, Row[]>> {
  return coreChangedSince(ctx, since, tables)
}
