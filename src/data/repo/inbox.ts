// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import { fromJson, makeCtx, toJson, upsert, type Ctx, type RepoOptions } from './base'

export type InboxStatus = 'applied' | 'ignored' | 'rejected'
export interface InboxRow {
  id: string
  type: string
  payload: unknown
  status: InboxStatus
  result: Record<string, unknown>
  receivedAt: number
}

const fromRow = (r: Row): InboxRow => ({
  id: r.id as string, type: r.type as string, payload: fromJson<unknown>(r.payload, null),
  status: r.status as InboxStatus, result: fromJson<Record<string, unknown>>(r.result, {}), receivedAt: Number(r.received_at),
})

/** Idempotency log for flock events: the event id is the primary key, so a re-delivered event is seen as already handled. */
export function createInboxRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)
  async function get(id: string): Promise<InboxRow | null> {
    const r = await db.get('SELECT * FROM event_inbox WHERE id=? AND deleted=0', [id])
    return r ? fromRow(r) : null
  }
  async function record(e: { id: string; type: string; payload: unknown; status: InboxStatus; result?: Record<string, unknown> }): Promise<void> {
    await upsert(ctx, 'event_inbox', {
      id: e.id, type: e.type, payload: toJson(e.payload), status: e.status, result: toJson(e.result ?? {}), received_at: ctx.now(),
    })
  }
  async function list(limit = 50): Promise<InboxRow[]> {
    return (await db.all('SELECT * FROM event_inbox WHERE deleted=0 ORDER BY received_at DESC LIMIT ?', [limit])).map(fromRow)
  }
  return { get, record, list }
}
export type InboxRepo = ReturnType<typeof createInboxRepo>
