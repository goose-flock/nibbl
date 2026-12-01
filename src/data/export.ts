// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Exporters.
 *  - exportEntriesCsv: one row per diary entry, the format people open in a spreadsheet and Nibbl can read back
 *    (import/nibbl.ts). Free text is guarded against spreadsheet formula injection.
 *  - exportWaterCsv: one row per glass.
 *  - exportJson / restoreJson: a lossless backup of every synced table (rows exactly as stored, soft-deleted
 *    rows included; starter foods only when something still refers to them, the rest are re-seeded), restored with last-writer-wins.
 */
import Papa from 'papaparse'
import type { Db } from './db'
import { LATEST_VERSION } from './schema'
import { applyRemote, SYNC_TABLES, type SyncTable } from './repo/base'
import type { MealEntry } from './repo/entry'
import { dayOf } from '../domain/date'

export const NIBBL_EXPORT_FORMAT = 'nibbl-export'
export const NIBBL_EXPORT_VERSION = 1

export const ENTRY_COLUMNS = [
  'date', 'slot', 'name', 'brand', 'quantity', 'unit', 'portion_label', 'portion_count', 'kcal', 'protein_g', 'carbs_g',
  'fat_g', 'fiber_g', 'sugar_g', 'sat_fat_g', 'sodium_mg', 'logged_at', 'source', 'note', 'id',
] as const

// Guard against spreadsheet formula injection in free text.
const safe = (s: string | null | undefined): string => (s && /^[=+\-@\t\r]/.test(s) ? `'${s}` : (s ?? ''))
const cell = (v: number | null | undefined): number | '' => (v == null ? '' : v)

export function exportEntriesCsv(entries: MealEntry[]): string {
  const rows = entries.map((e) => [
    e.date, e.slot, safe(e.name), safe(e.brand), e.quantity, e.unit, safe(e.portionLabel), cell(e.portionCount),
    e.nutrients.kcal, e.nutrients.protein_g, e.nutrients.carbs_g, e.nutrients.fat_g, cell(e.nutrients.fiber_g), cell(e.nutrients.sugar_g),
    cell(e.nutrients.sat_fat_g), cell(e.nutrients.sodium_mg), new Date(e.loggedAt).toISOString(), e.source, safe(e.note), e.id,
  ])
  return Papa.unparse({ fields: [...ENTRY_COLUMNS], data: rows }, { newline: '\n' })
}

export function exportWaterCsv(water: { id: string; date?: string; ml: number; loggedAt: number }[]): string {
  const rows = water.map((w) => [w.date ?? dayOf(w.loggedAt), w.ml, new Date(w.loggedAt).toISOString(), w.id])
  return Papa.unparse({ fields: ['date', 'ml', 'logged_at', 'id'], data: rows }, { newline: '\n' })
}

type Rows = Record<string, unknown>[]
export interface NibblExport {
  format: typeof NIBBL_EXPORT_FORMAT
  version: number
  schema: number
  exportedAt: number
  tables: Partial<Record<SyncTable, Rows>>
}

export async function exportJson(db: Db, now = Date.now()): Promise<string> {
  const tables: NibblExport['tables'] = {}
  for (const t of SYNC_TABLES) {
    // Starter foods are re-seeded, except those a diary line, saved meal or scan still points at (foreign keys).
    const where = t === 'food'
      ? `WHERE source <> 'starter' OR id IN (
           SELECT food_id FROM meal_entry WHERE food_id IS NOT NULL
           UNION SELECT food_id FROM saved_meal_item WHERE food_id IS NOT NULL
           UNION SELECT food_id FROM scan_event WHERE food_id IS NOT NULL)`
      : t === 'setting'
        ? "WHERE id <> 'starterVersion'" // per-device marker, never restored
        : ''
    const rows = await db.all(`SELECT * FROM ${t} ${where} ORDER BY updated_at, id`)
    if (rows.length) tables[t] = rows
  }
  const out: NibblExport = { format: NIBBL_EXPORT_FORMAT, version: NIBBL_EXPORT_VERSION, schema: LATEST_VERSION, exportedAt: now, tables }
  return JSON.stringify(out, null, 2)
}

export class RestoreError extends Error {}

/** Restore an exportJson file. Rows older than what is already stored are skipped. Returns rows written per table. */
export async function restoreJson(db: Db, text: string): Promise<Record<string, number>> {
  let o: NibblExport
  try {
    o = JSON.parse(text) as NibblExport
  } catch {
    throw new RestoreError('Not a Nibbl export (not JSON)')
  }
  if (o?.format !== NIBBL_EXPORT_FORMAT || typeof o.tables !== 'object' || o.tables === null) throw new RestoreError('Not a Nibbl export')
  if (o.schema > LATEST_VERSION) throw new RestoreError(`This export is from a newer Nibbl (schema ${o.schema}); update the app first`)
  const now = () => Date.now()
  const out: Record<string, number> = {}
  await db.transaction(async () => {
    // Parents before children so foreign keys hold.
    for (const t of SYNC_TABLES) {
      const rows = o.tables[t]
      if (!rows) continue
      if (!Array.isArray(rows)) throw new RestoreError(`Table ${t} is malformed`)
      out[t] = await applyRemote({ db, now }, t, rows as never)
    }
  })
  return out
}
