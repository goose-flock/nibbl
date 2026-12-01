// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db } from './db'
import { TABLES } from './schema'

/** Child tables first, so the foreign keys (meal_entry, saved_meal_item and scan_event point at food) never block a delete. */
const DELETE_ORDER = [
  'meal_entry', 'saved_meal_item', 'scan_event', 'saved_meal', 'water_entry', 'target', 'target_adjustment', 'event_inbox',
  'off_product', 'setting', 'local_kv', 'food',
] as const satisfies readonly (typeof TABLES)[number][]

/**
 * Delete every row of every table in one transaction (the "Delete everything" action in You). The caller re-seeds the
 * starter foods afterwards (seedStarterFoods: the cleared `starterVersion` setting makes it write them again). The OFF
 * cache and the `sentLog` setting go too; the schema and `user_version` stay. Rows are removed for real, not soft
 * deleted: this is the person's "forget everything", and nothing syncs yet.
 */
export async function wipeAll(db: Db): Promise<void> {
  await db.transaction(async () => {
    for (const t of DELETE_ORDER) await db.run(`DELETE FROM ${t}`)
  })
}
