// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { looksLikeCronometer, looksLikeCronometerSummary, parseCronometer } from './cronometer'
import { looksLikeMyFitnessPal, parseMyFitnessPal } from './myfitnesspal'
import { looksLikeNibblCsv, parseNibblCsv } from './nibbl'
import { parseCsv } from './csv-util'
import type { ImportResult } from './types'

export * from './types'
export { parseMyFitnessPal, parseCronometer, parseNibblCsv }
export { importEntries } from './toRepo'

/** Detect the CSV flavour from its header row and parse it. Never throws; unknown files come back with a warning. */
export function importAuto(text: string): ImportResult {
  const { headers } = parseCsv(text)
  if (looksLikeNibblCsv(headers)) return parseNibblCsv(text)
  if (looksLikeCronometer(headers) || looksLikeCronometerSummary(headers)) return parseCronometer(text)
  if (looksLikeMyFitnessPal(headers)) return parseMyFitnessPal(text)
  return { format: 'unknown', entries: [], warnings: ['Unrecognised file: expected a MyFitnessPal, Cronometer or Nibbl CSV export'], skipped: 0 }
}
