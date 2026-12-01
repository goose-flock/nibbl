// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Reads back exportEntriesCsv. */
import { ENTRY_COLUMNS } from '../export'
import { SLOTS } from '../../domain/types'
import type { Slot } from '../../domain/types'
import { parseDay } from './common'
import { num, parseCsv, str } from './csv-util'
import type { ImportedEntry, ImportResult } from './types'

export function looksLikeNibblCsv(headers: string[]): boolean {
  return ENTRY_COLUMNS.slice(0, 12).every((c) => headers.includes(c))
}

export function parseNibblCsv(text: string): ImportResult {
  const { headers, rows } = parseCsv(text)
  const warnings: string[] = []
  const entries: ImportedEntry[] = []
  let skipped = 0
  if (!looksLikeNibblCsv(headers)) {
    return { format: 'nibbl', entries, warnings: ['This does not look like a Nibbl entries export'], skipped: rows.length }
  }
  const seen = new Set<string>()
  rows.forEach((r, i) => {
    const line = i + 2
    const day = parseDay(r['date'])
    const slot = SLOTS.includes(r['slot'] as Slot) ? (r['slot'] as Slot) : null
    const name = str(r['name'])
    const qty = num(r['quantity'])
    if (!day || !slot || !name || qty == null || qty <= 0) { skipped++; warnings.push(`Line ${line}: missing date, slot, name or quantity`); return }
    const unit = r['unit'] === 'g' || r['unit'] === 'ml' || r['unit'] === 'serving' ? r['unit'] : 'serving'
    const id = str(r['id'])
    const ext = id ? `nibbl:${id}` : `nibbl:${day.date}:${slot}:${name}:${r['logged_at'] ?? i}`
    if (seen.has(ext)) { skipped++; return }
    seen.add(ext)
    const at = str(r['logged_at']) ? Date.parse(r['logged_at']) : NaN
    entries.push({
      date: day.date,
      slot,
      name,
      brand: str(r['brand']) ?? null,
      quantity: qty,
      unit,
      portionLabel: str(r['portion_label']) ?? null,
      portionCount: num(r['portion_count']) ?? null,
      nutrients: {
        kcal: num(r['kcal']) ?? 0, protein_g: num(r['protein_g']) ?? 0, carbs_g: num(r['carbs_g']) ?? 0, fat_g: num(r['fat_g']) ?? 0,
        fiber_g: num(r['fiber_g']) ?? null, sugar_g: num(r['sugar_g']) ?? null, sat_fat_g: num(r['sat_fat_g']) ?? null,
        sodium_mg: num(r['sodium_mg']) ?? null,
      },
      loggedAt: Number.isNaN(at) ? undefined : at,
      externalId: ext,
      note: str(r['note']) ?? null,
    })
  })
  return { format: 'nibbl', entries, warnings, skipped }
}
