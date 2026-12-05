// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Repos } from '../repo'
import { FoodError } from '../repo/food'
import type { FoodDraft } from '../../domain/types'
import { scaleNutrients } from '../../domain/nutrients'
import { normalizeName, sentenceCase } from '../../domain/text'
import { slotDefaultMs } from '../../domain/usual'
import type { ImportedEntry, ImportResult, ImportSummary } from './types'

/** The food an imported line implies: per 100 g/ml, or per single serving, taken from the first line seen. */
function draftFor(e: ImportedEntry, format: string): FoodDraft {
  const per100 = e.unit === 'g' || e.unit === 'ml'
  const basis = per100 ? 100 : 1
  const portions = per100
    ? [{ label: `${e.quantity} ${e.unit}`, amount: e.quantity }]
    : e.portionLabel ? [{ label: e.portionLabel, amount: 1 }] : []
  return {
    source: 'import',
    sourceId: `${format}:${normalizeName(`${e.name} ${e.brand ?? ''}`)}:${e.unit}`,
    name: sentenceCase(e.name),
    brand: e.brand ?? null,
    baseUnit: e.unit,
    basisAmount: basis,
    nutrients: scaleNutrients(e.nutrients, e.quantity, basis),
    portions,
    complete: true,
    provenance: { importedFrom: format, firstSeen: e.date },
  }
}

/**
 * Write parsed entries into the database. Idempotent: a line whose externalId was imported before is skipped.
 * Each distinct food becomes a `food` row (source 'import') so imported history feeds "your usual" and search
 * straight away; a line whose food fails validation is still imported, just without a food row.
 */
export async function importEntries(repos: Repos, parsed: ImportResult): Promise<ImportSummary> {
  const s: ImportSummary = { created: 0, duplicates: 0, foodsCreated: 0, updated: 0, failed: 0, warnings: [...parsed.warnings] }
  const foodIds = new Map<string, string | null>()
  let foodFailures = 0
  let seq = 0 // keeps file order for lines of one day that have no time: the slot's default time plus one ms per line (ids are no longer in row order)
  const run = async () => {
    for (const e of parsed.entries) {
      try {
        const prior = await repos.entries.byExternal('import', e.externalId)
        if (prior) {
          // A re-export of a row that was edited in the source app replaces the earlier entry instead of adding a second.
          if (e.replaceable && Math.round(prior.nutrients.kcal) !== Math.round(e.nutrients.kcal)) {
            await repos.entries.logRaw({
              date: e.date, slot: e.slot, name: sentenceCase(e.name), brand: e.brand ?? null, quantity: e.quantity, unit: e.unit, nutrients: e.nutrients,
              portionLabel: e.portionLabel ?? null, portionCount: e.portionCount ?? null, foodId: prior.foodId, source: 'import',
              externalId: e.externalId, loggedAt: prior.loggedAt, note: e.note ?? null,
            })
            s.updated++
          } else s.duplicates++
          continue
        }
        // A line from Nibbl's own CSV whose entry still exists here (same id) is not imported a second time.
        if (e.externalId.startsWith('nibbl:') && (await repos.entries.get(e.externalId.slice(6)))) { s.duplicates++; continue }
        // A meal total with no food name is not a food: no food row, so it never shows up as a one-tap re-log.
        const d = e.unnamed ? null : draftFor(e, parsed.format)
        let foodId = d ? foodIds.get(d.sourceId as string) : null
        if (d && foodId === undefined) {
          try {
            const before = await repos.foods.bySource('import', d.sourceId as string)
            const f = await repos.foods.adopt(d)
            if (!before) s.foodsCreated++
            foodId = f.id
          } catch (err) {
            if (!(err instanceof FoodError)) throw err
            foodFailures++
            foodId = null
          }
          foodIds.set(d.sourceId as string, foodId)
        }
        await repos.entries.logRaw({
          date: e.date, slot: e.slot, name: sentenceCase(e.name), brand: e.brand ?? null, quantity: e.quantity, unit: e.unit, nutrients: e.nutrients,
          portionLabel: e.portionLabel ?? null, portionCount: e.portionCount ?? null, foodId, source: 'import', externalId: e.externalId,
          loggedAt: e.loggedAt ?? slotDefaultMs(e.date, e.slot) + seq++, note: e.note ?? null,
        })
        s.created++
      } catch (err) {
        s.failed++
        s.warnings.push(`Could not import "${e.name}" on ${e.date}: ${err instanceof Error ? err.message : 'unknown error'}`)
      }
    }
  }
  await repos.entries.inTransaction(run)
  if (foodFailures) s.warnings.push(`${foodFailures} foods had implausible values and were imported as plain entries without a food record`)
  return s
}
