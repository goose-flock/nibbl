// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Local-only key/value state (table local_kv). It never syncs and is not in the export: it holds this phone's flock
 * inbox (`flock.accepted`, `flock.pending`). The `setting` table is a sync table, so device state does not go there.
 */
import type { Db } from '../db'
import { fromJson, makeCtx, toJson, type Ctx, type RepoOptions } from './base'

export function createLocalRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)
  return {
    async get<T>(key: string, fallback: T): Promise<T> {
      const r = await db.get<{ value: string }>('SELECT value FROM local_kv WHERE id=?', [key])
      return r ? fromJson<T>(r.value, fallback) : fallback
    },
    async set(key: string, value: unknown): Promise<void> {
      await db.run(
        'INSERT INTO local_kv (id, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at',
        [key, toJson(value), ctx.now()],
      )
    },
    async remove(key: string): Promise<void> {
      await db.run('DELETE FROM local_kv WHERE id=?', [key])
    },
  }
}
export type LocalRepo = ReturnType<typeof createLocalRepo>
