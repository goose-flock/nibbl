// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db } from '../../data/db'
import { exportEntriesCsv, exportJson, exportWaterCsv } from '../../data/export'
import type { Repos } from '../../data/repo'
import { dayOf } from '../../domain/date'
import { exportFile, type ExportKind } from './model'

export type Built = { ok: true; name: string; mime: string; text: string } | { ok: false; empty: string }

/** The text and file name of one export; `empty` is the sentence to show when there is nothing to export yet. */
export async function buildExport(repos: Repos, db: Db, kind: ExportKind, now = Date.now()): Promise<Built> {
  let text: string
  if (kind === 'diary') {
    const entries = await repos.entries.listRange('0000-01-01', '9999-12-31')
    if (entries.length === 0) return { ok: false, empty: 'Nothing to export yet. Log a food first.' }
    text = exportEntriesCsv(entries)
  } else if (kind === 'water') {
    const water = await db.all('SELECT id, date, ml, logged_at FROM water_entry WHERE deleted=0 ORDER BY logged_at, id')
    if (water.length === 0) return { ok: false, empty: 'No water logged yet.' }
    text = exportWaterCsv(water.map((w) => ({ id: String(w.id), date: String(w.date), ml: Number(w.ml), loggedAt: Number(w.logged_at) })))
  } else text = await exportJson(db, now)
  return { ok: true, ...exportFile(kind, dayOf(now)), text }
}
