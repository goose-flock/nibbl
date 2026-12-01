// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import { fromJson, makeCtx, newId, toJson, upsert, type Ctx, type RepoOptions } from './base'

export type ScanKind = 'barcode' | 'label' | 'photo'
export type ScanStatus = 'found' | 'cached' | 'not_found' | 'offline' | 'error' | 'confirmed' | 'discarded'

export interface ScanEvent {
  id: string
  kind: ScanKind
  barcode: string | null
  status: ScanStatus
  foodId: string | null
  source: string | null
  meta: Record<string, unknown>
  scannedAt: number
}

const fromRow = (r: Row): ScanEvent => ({
  id: r.id as string,
  kind: r.kind as ScanKind,
  barcode: (r.barcode as string | null) ?? null,
  status: r.status as ScanStatus,
  foodId: (r.food_id as string | null) ?? null,
  source: (r.source as string | null) ?? null,
  meta: fromJson<Record<string, unknown>>(r.meta, {}),
  scannedAt: Number(r.scanned_at),
})

export function createScanRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  async function record(e: { kind: ScanKind; barcode?: string | null; status: ScanStatus; foodId?: string | null; source?: string | null; meta?: Record<string, unknown> }): Promise<ScanEvent> {
    const id = newId('sc_')
    await upsert(ctx, 'scan_event', {
      id, kind: e.kind, barcode: e.barcode ?? null, status: e.status, food_id: e.foodId ?? null, source: e.source ?? null,
      meta: toJson(e.meta ?? {}), scanned_at: ctx.now(),
    })
    return fromRow((await db.get('SELECT * FROM scan_event WHERE id=?', [id])) as Row)
  }

  async function forBarcode(barcode: string, limit = 20): Promise<ScanEvent[]> {
    return (await db.all('SELECT * FROM scan_event WHERE barcode=? AND deleted=0 ORDER BY scanned_at DESC LIMIT ?', [barcode, limit])).map(fromRow)
  }

  async function recent(limit = 30): Promise<ScanEvent[]> {
    return (await db.all('SELECT * FROM scan_event WHERE deleted=0 ORDER BY scanned_at DESC LIMIT ?', [limit])).map(fromRow)
  }

  /** Barcodes scanned (more than once, or at least once) that never resolved to a food: the "add it as a custom food" nudge list. */
  async function unresolved(limit = 20): Promise<{ barcode: string; attempts: number; lastAt: number }[]> {
    const rows = await db.all(
      `SELECT barcode, COUNT(*) attempts, MAX(scanned_at) last_at FROM scan_event
       WHERE deleted=0 AND kind='barcode' AND barcode IS NOT NULL
         AND barcode NOT IN (SELECT barcode FROM scan_event WHERE deleted=0 AND food_id IS NOT NULL AND barcode IS NOT NULL)
         AND barcode NOT IN (SELECT barcode FROM food WHERE deleted=0 AND barcode IS NOT NULL)
       GROUP BY barcode ORDER BY last_at DESC LIMIT ?`,
      [limit],
    )
    return rows.map((r) => ({ barcode: r.barcode as string, attempts: Number(r.attempts), lastAt: Number(r.last_at) }))
  }

  return { record, forBarcode, recent, unresolved }
}
export type ScanRepo = ReturnType<typeof createScanRepo>
