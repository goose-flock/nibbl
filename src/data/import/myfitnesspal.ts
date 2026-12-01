// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * MyFitnessPal CSV export ("Nutrition-Summary-<from>-to-<to>.csv" from Settings > Export Data).
 *
 * Documented columns (case and order vary, matched case-insensitively):
 *   Date, Meal, Calories, Fat (g), Saturated Fat, Polyunsaturated Fat, Monounsaturated Fat, Trans Fat,
 *   Cholesterol, Sodium (mg), Potassium, Carbohydrates (g), Fiber, Sugar, Protein (g),
 *   Vitamin A, Vitamin C, Calcium, Iron, Note
 * Each data row is one diary line for one meal of one day with its nutrient totals. The export has no food
 * names and no amounts; when a "Food Name" / "Food" / "Name" / "Description" column exists (some older and
 * third-party exports) it is used, otherwise the entry is named "<Meal> (MyFitnessPal)" and counts as 1 serving.
 * Rows whose Meal is "Total(s)" and rows without calories are skipped. Dates are ISO (2024-03-05); slash dates
 * are read month-first unless the first number is above 12.
 *
 * Written from the documented format (see fixtures/myfitnesspal.csv); not verified against a live export.
 */
import { externalId, parseDay, slotFromGroup } from './common'
import { num, parseCsv, str } from './csv-util'
import type { ImportedEntry, ImportResult } from './types'

const NAME_COLS = ['food name', 'food', 'name', 'description', 'item']

/** Suffix of the name given to meal totals; the usual/recent lists skip entries named like this. */
export const UNNAMED_SUFFIX = ' (MyFitnessPal)'

export function looksLikeMyFitnessPal(headers: string[]): boolean {
  const h = new Set(headers)
  return h.has('date') && h.has('meal') && h.has('calories') && (h.has('protein (g)') || h.has('carbohydrates (g)') || h.has('fat (g)'))
}

export function parseMyFitnessPal(text: string): ImportResult {
  const { headers, rows } = parseCsv(text)
  const warnings: string[] = []
  const entries: ImportedEntry[] = []
  let skipped = 0
  if (!looksLikeMyFitnessPal(headers)) {
    return { format: 'myfitnesspal', entries, warnings: ['This does not look like a MyFitnessPal export (needs Date, Meal, Calories and macro columns)'], skipped: rows.length }
  }
  const nameCol = NAME_COLS.find((c) => headers.includes(c))
  const seen = new Map<string, number>()
  const unknownMeals = new Set<string>()
  let ambiguous = 0
  let noName = 0

  rows.forEach((r, i) => {
    const line = i + 2
    const meal = str(r['meal'])
    if (meal && /^totals?$/i.test(meal)) { skipped++; return }
    const day = parseDay(r['date'])
    if (!day) { skipped++; warnings.push(`Line ${line}: unreadable date "${r['date'] ?? ''}"`); return }
    if (day.ambiguous) ambiguous++
    const kcal = num(r['calories'])
    if (kcal == null) { skipped++; return }
    if (kcal < 0 || kcal > 20000) { skipped++; warnings.push(`Line ${line}: calories ${kcal} is not plausible`); return }
    let slot = slotFromGroup(meal)
    if (!slot) {
      slot = 'snack'
      if (meal) unknownMeals.add(meal)
    }
    const nameRaw = nameCol ? str(r[nameCol]) : undefined
    if (!nameRaw) noName++
    const name = nameRaw ?? `${(meal ?? 'Meal').trim() || 'Meal'}${UNNAMED_SUFFIX}`
    entries.push({
      date: day.date,
      slot,
      name,
      quantity: 1,
      unit: 'serving',
      nutrients: {
        kcal,
        protein_g: num(r['protein (g)']) ?? 0,
        carbs_g: num(r['carbohydrates (g)']) ?? 0,
        fat_g: num(r['fat (g)']) ?? 0,
        fiber_g: num(r['fiber']) ?? num(r['fiber (g)']) ?? null,
        sugar_g: num(r['sugar']) ?? num(r['sugar (g)']) ?? null,
        sat_fat_g: num(r['saturated fat']) ?? num(r['saturated fat (g)']) ?? null,
        sodium_mg: num(r['sodium (mg)']) ?? num(r['sodium']) ?? null,
      },
      externalId: externalId('mfp', [day.date, slot, name], seen),
      unnamed: !nameRaw,
      replaceable: true,
      note: str(r['note']) ?? null,
    })
  })

  if (unknownMeals.size) warnings.push(`Meal names not recognised, filed under Snack: ${[...unknownMeals].join(', ')}`)
  if (ambiguous) warnings.push(`${ambiguous} dates were written like 03/05/2024 and read month-first`)
  if (noName) warnings.push(`${noName} rows have no food name in this export; they are named after their meal`)
  return { format: 'myfitnesspal', entries, warnings, skipped }
}
