// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { MealEntry } from '../../data/repo/entry'
import type { Food } from '../../data/repo/food'
import type { FoodDraft } from '../../domain/types'
import { joinOr, shortDate } from './format'

/** The values a food can lack, as the words the app uses for them. */
const MISSING_WORDS = { energy: 'energy', protein: 'protein', carbs: 'carbs', fat: 'fat' } as const
type Missing = keyof typeof MISSING_WORDS

const IMPORT_NAMES: Record<string, string> = { myfitnesspal: 'MyFitnessPal', cronometer: 'Cronometer', nibbl: 'Nibbl' }

/** Which of energy, protein, carbs and fat a food did not list, from its provenance (empty when none, or when it is not recorded). */
export function missingOf(f: Pick<Food | FoodDraft, 'provenance'>): Missing[] {
  const m = (f.provenance as Record<string, unknown> | undefined)?.missing
  return Array.isArray(m) ? m.filter((x): x is Missing => x in MISSING_WORDS) : []
}

/** What a food's `provenance.from` (the food a custom copy was made from) says in words. */
function originWords(from: string): string {
  if (from.startsWith('dish:') || from.startsWith('generic:dish:')) return 'Typical home recipe, from USDA ingredients'
  if (from.startsWith('usda:') || from.startsWith('generic:usda:')) return 'USDA'
  if (from.startsWith('starter:')) return 'Starter food'
  if (from.startsWith('off:') || /^\d{8,14}$/.test(from)) return 'Open Food Facts'
  return from
}

/**
 * The source of a food in words, for the line under the name on Portion and Food:
 * "USDA", "Typical home recipe, from USDA ingredients", "Typical of 15 Open Food Facts products",
 * "Open Food Facts · scanned 12 Nov", "Made by you", "Imported from MyFitnessPal", plus " · no energy or fat listed"
 * when values are missing and " · edited by you" when the user changed it.
 */
export function sourceWords(f: Food | FoodDraft): string {
  const prov = (f.provenance ?? {}) as Record<string, unknown>
  const stored = 'updatedAt' in f ? f.updatedAt : undefined
  let words: string
  switch (f.source) {
    case 'custom':
      words = typeof prov.from === 'string' ? originWords(prov.from) : 'Made by you'
      break
    case 'import': {
      const format = typeof prov.importedFrom === 'string' ? prov.importedFrom : typeof prov.from === 'string' ? prov.from : null
      words = format ? `Imported from ${IMPORT_NAMES[format] ?? format}` : 'Imported'
      break
    }
    case 'starter':
      words = typeof prov.table === 'string' && prov.table.startsWith('usda')
        ? 'USDA'
        : typeof prov.n === 'number' ? `Typical of ${prov.n} Open Food Facts products` : 'Starter food'
      break
    case 'generic':
      words = prov.table === 'dish' ? 'Typical home recipe, from USDA ingredients' : 'USDA'
      break
    case 'off': {
      const at = typeof prov.fetchedAt === 'number' ? prov.fetchedAt : stored
      const verb = prov.via === 'barcode' ? 'scanned' : prov.via === 'typed' ? 'typed' : 'saved'
      words = at ? `Open Food Facts · ${verb} ${shortDate(at)}` : 'Open Food Facts'
      break
    }
  }
  const missing = missingOf(f)
  if (missing.length) words += ` · no ${joinOr(missing.map((m) => MISSING_WORDS[m]))} listed`
  else if (f.complete === false) words += ' · some values not listed'
  if (f.source === 'custom' && typeof prov.from === 'string') words += ' · edited by you'
  else if (prov.editedByUser === true) words += ' · edited by you'
  return words
}

/**
 * Where a diary entry came from, for the line under the name on its detail page. An entry from another app says so
 * ("From Recpy, an estimate", the same fact the diary row's note gives); otherwise the stored food's source, or
 * "Entered by you" when the entry has no food behind it.
 */
export function entrySourceWords(e: Pick<MealEntry, 'source'>, stored: Food | null): string {
  if (e.source === 'event') return 'From Recpy, an estimate'
  return stored ? sourceWords(stored) : 'Entered by you'
}
