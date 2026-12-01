// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Cronometer CSV export (More > Account > Export Data > "Food & Recipe Entries", file servings.csv).
 *
 * Documented columns (matched case-insensitively):
 *   Day (older exports: Date), Time, Group, Food Name, Amount, Category, Energy (kcal), Protein (g), Carbs (g),
 *   Fat (g), Fiber (g), Sugars (g), Saturated (g), Sodium (mg), plus dozens of micronutrient columns we ignore.
 * Amount reads "150.00 g", "250 ml", "2.00 slice", "1.00 serving". Group is the meal (Breakfast, Lunch, Dinner,
 * Snacks, Uncategorized). Time is optional ("07:30"). Energy and macros are the totals for that amount.
 * dailysummary.csv has no foods; it is recognised and refused with a pointer to servings.csv.
 *
 * Written from the documented format (see fixtures/cronometer.csv); not verified against a live export.
 */
import { toBase } from '../../domain/units'
import { externalId, parseDay, slotFromGroup } from './common'
import { num, parseCsv, str } from './csv-util'
import type { ImportedEntry, ImportResult } from './types'

export function looksLikeCronometer(headers: string[]): boolean {
  const h = new Set(headers)
  return (h.has('day') || h.has('date')) && h.has('food name') && h.has('amount') && h.has('energy (kcal)')
}

export function looksLikeCronometerSummary(headers: string[]): boolean {
  const h = new Set(headers)
  return (h.has('date') || h.has('day')) && h.has('energy (kcal)') && !h.has('food name')
}

/** "150.00 g" -> grams; "2 slice" -> a counted portion; undefined when there is no leading number. */
export function parseAmount(v: string | undefined): { quantity: number; unit: 'g' | 'ml' | 'serving'; label?: string; count?: number } | undefined {
  const m = /^\s*([\d]+(?:[.,]\d+)?)\s*(.*?)\s*$/.exec(v ?? '')
  if (!m) return undefined
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n) || n <= 0) return undefined
  const unitText = m[2]
  const base = unitText ? toBase(n, unitText) : undefined
  if (base) return { quantity: Math.round(base.amount * 100) / 100, unit: base.unit }
  const label = unitText.replace(/\(s\)$/i, '').trim()
  return { quantity: n, unit: 'serving', label: label && label.toLowerCase() !== 'serving' ? label : undefined, count: n }
}

export function parseCronometer(text: string): ImportResult {
  const { headers, rows } = parseCsv(text)
  const warnings: string[] = []
  const entries: ImportedEntry[] = []
  let skipped = 0
  if (looksLikeCronometerSummary(headers)) {
    return { format: 'cronometer', entries, warnings: ['This is the daily summary, which has no foods. Export "Food & Recipe Entries" (servings.csv) instead.'], skipped: rows.length }
  }
  if (!looksLikeCronometer(headers)) {
    return { format: 'cronometer', entries, warnings: ['This does not look like a Cronometer servings export (needs Day, Food Name, Amount and Energy columns)'], skipped: rows.length }
  }
  const dayCol = headers.includes('day') ? 'day' : 'date'
  const seen = new Map<string, number>()
  const unknownGroups = new Set<string>()
  let ambiguous = 0

  rows.forEach((r, i) => {
    const line = i + 2
    const day = parseDay(r[dayCol])
    const name = str(r['food name'])
    if (!day || !name) { skipped++; warnings.push(`Line ${line}: missing ${!day ? 'date' : 'food name'}`); return }
    if (day.ambiguous) ambiguous++
    const kcal = num(r['energy (kcal)'])
    if (kcal == null) { skipped++; warnings.push(`Line ${line}: "${name}" has no energy value`); return }
    const amount = parseAmount(r['amount'])
    if (!amount) warnings.push(`Line ${line}: "${name}" has an unreadable amount "${r['amount'] ?? ''}", counted as 1 serving`)
    let slot = slotFromGroup(r['group'])
    if (!slot) {
      slot = 'snack'
      if (str(r['group'])) unknownGroups.add(r['group'])
    }
    const time = str(r['time'])
    let loggedAt: number | undefined
    const t = time ? /^(\d{1,2}):(\d{2})/.exec(time) : null
    if (t) {
      const [y, mo, d] = day.date.split('-').map(Number)
      loggedAt = new Date(y, mo - 1, d, +t[1], +t[2]).getTime()
    }
    const a = amount ?? { quantity: 1, unit: 'serving' as const }
    entries.push({
      date: day.date,
      slot,
      name,
      quantity: a.quantity,
      unit: a.unit,
      portionLabel: amount?.label ?? null,
      portionCount: amount?.count ?? null,
      nutrients: {
        kcal,
        protein_g: num(r['protein (g)']) ?? 0,
        carbs_g: num(r['carbs (g)']) ?? 0,
        fat_g: num(r['fat (g)']) ?? 0,
        fiber_g: num(r['fiber (g)']) ?? null,
        sugar_g: num(r['sugars (g)']) ?? null,
        sat_fat_g: num(r['saturated (g)']) ?? null,
        sodium_mg: num(r['sodium (mg)']) ?? null,
      },
      loggedAt,
      externalId: externalId('crono', [day.date, time ?? '', slot, name, r['amount'] ?? ''], seen),
    })
  })

  if (unknownGroups.size) warnings.push(`Meal groups not recognised, filed under Snack: ${[...unknownGroups].join(', ')}`)
  if (ambiguous) warnings.push(`${ambiguous} dates were written like 03/05/2024 and read month-first`)
  return { format: 'cronometer', entries, warnings, skipped }
}
