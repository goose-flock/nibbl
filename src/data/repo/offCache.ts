// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import type { OffProduct } from '../off/types'
import { normalizeName, tokens, singular } from '../../domain/text'
import { fromJson, makeCtx, toJson, upsert, type Ctx, type RepoOptions } from './base'

/** How long a found product is trusted before the client may refetch it, and how long "not found" is remembered. */
export const OFF_TTL_MS = 30 * 86_400_000
export const OFF_NEGATIVE_TTL_MS = 7 * 86_400_000

export interface CachedLookup {
  /** null = OFF said the product does not exist (negative cache entry). */
  product: OffProduct | null
  fetchedAt: number
  fresh: boolean
}

const productFromRow = (r: Row): OffProduct | null => (r.found ? fromJson<OffProduct | null>(r.data, null) : null)

/** Local cache of Open Food Facts products. Never synced; safe to delete at any time. */
export function createOffCacheRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  async function put(p: OffProduct): Promise<void> {
    const now = ctx.now()
    await upsert(ctx, 'off_product', {
      id: p.barcode, barcode: p.barcode, found: 1, name: p.name, normalized_name: normalizeName(`${p.name} ${p.brand ?? ''}`),
      brand: p.brand, data: toJson(p), scans: p.scans, fetched_at: now, last_used_at: now,
    })
  }

  async function putMany(list: OffProduct[]): Promise<void> {
    await db.transaction(async () => {
      for (const p of list) await put(p)
    })
  }

  async function putMissing(barcode: string): Promise<void> {
    const now = ctx.now()
    await upsert(ctx, 'off_product', {
      id: barcode, barcode, found: 0, name: null, normalized_name: null, brand: null, data: null, scans: 0, fetched_at: now, last_used_at: now,
    })
  }

  async function getByBarcode(barcode: string): Promise<CachedLookup | null> {
    const r = await db.get('SELECT * FROM off_product WHERE id=? AND deleted=0', [barcode])
    if (!r) return null
    const fetchedAt = Number(r.fetched_at)
    const ttl = r.found ? OFF_TTL_MS : OFF_NEGATIVE_TTL_MS
    await db.run('UPDATE off_product SET last_used_at=? WHERE id=?', [ctx.now(), barcode])
    return { product: productFromRow(r), fetchedAt, fresh: ctx.now() - fetchedAt < ttl }
  }

  /** Cached products whose name contains every query word, most-scanned first. */
  async function search(query: string, limit = 40): Promise<OffProduct[]> {
    const toks = tokens(query)
    if (!toks.length) return []
    const where = toks.map(() => 'normalized_name LIKE ?').join(' AND ')
    const rows = await db.all(
      `SELECT * FROM off_product WHERE deleted=0 AND found=1 AND ${where} ORDER BY scans DESC, last_used_at DESC LIMIT ?`,
      [...toks.map((t) => `%${singular(t)}%`), limit],
    )
    return rows.map(productFromRow).filter((p): p is OffProduct => p != null)
  }

  /** Drop least-recently-used rows beyond `maxRows` and anything older than `maxAgeMs`. Returns rows removed. */
  async function prune(o: { maxRows?: number; maxAgeMs?: number } = {}): Promise<number> {
    const maxRows = o.maxRows ?? 5000
    const cutoff = ctx.now() - (o.maxAgeMs ?? 180 * 86_400_000)
    const a = await db.run('DELETE FROM off_product WHERE last_used_at<?', [cutoff])
    const b = await db.run(
      'DELETE FROM off_product WHERE id IN (SELECT id FROM off_product ORDER BY last_used_at DESC LIMIT -1 OFFSET ?)',
      [maxRows],
    )
    return a.changes + b.changes
  }

  async function count(): Promise<number> {
    return (await db.get<{ c: number }>('SELECT COUNT(*) c FROM off_product WHERE found=1'))?.c ?? 0
  }

  return { put, putMany, putMissing, getByBarcode, search, prune, count }
}
export type OffCacheRepo = ReturnType<typeof createOffCacheRepo>
