// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { thousands } from './format'

/** Figure text for a kcal that may be unknown or a minimum: "105", "1,204", "≥ 184", "—". */
export function kcalFigureText(kcal: number | null, atLeast?: boolean): string {
  return kcal === null ? '—' : `${atLeast ? '≥ ' : ''}${thousands(kcal)}`
}

/** Props for a kit `Figure` showing a kcal. */
export function kcalFigure(kcal: number | null, atLeast?: boolean): { value: string } {
  return { value: kcalFigureText(kcal, atLeast) }
}
