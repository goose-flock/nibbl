// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Scan, pure logic: what each barcode outcome does next, and the copy of its panel. Kept free of React
 * Native so vitest runs it; the screen only renders what this says.
 */
import type { BarcodeOutcome } from '../../data/off/search'
import type { FoodDraft, Slot } from '../../domain/types'
import type { Food } from '../../data/repo/food'

/** The barcode families the camera reads: EAN-13, EAN-8, UPC-A, UPC-E. */
export const SCAN_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const

export type PanelRow = { label: string; action: 'scan_again' | 'search' | 'retry' }

export interface ScanPanel {
  /** Which panel, for tests and the screen's accessibility label. */
  kind: 'not_found' | 'offline' | 'lookups_off' | 'error'
  code: string
  /** The big line (44 condensed for the not-found panel, 28 for the others). */
  title: string
  body: string
  rows: PanelRow[]
  /** The slab: label + figure; always "Type the numbers in" (reading the label with the camera is not built). */
  slab: { label: string; figure: string }
}

export type ScanStep =
  | { kind: 'portion'; draft: FoodDraft; food: Food | null; code: string }
  | { kind: 'panel'; panel: ScanPanel }
  /** An unreadable or invalid code: nothing changes, the camera keeps looking. */
  | { kind: 'keep_scanning' }

const SLAB = { label: 'NUTRITION LABEL', figure: 'Type the numbers in' } as const

/** "7 612345 678901" style grouping of a EAN-13/UPC code for the panel's label line. */
export function groupCode(code: string): string {
  if (code.length === 13) return `${code[0]} ${code.slice(1, 7)} ${code.slice(7)}`
  if (code.length === 12) return `${code[0]} ${code.slice(1, 6)} ${code.slice(6, 11)} ${code[11]}`
  if (code.length === 8) return `${code.slice(0, 4)} ${code.slice(4)}`
  return code
}

/**
 * What a lookup result means for the screen. `lookupsOn` is the You switch: with it off, an unknown code is the
 * offline panel saying so (own foods and the cache still resolve before this is reached).
 */
export function scanNext(outcome: BarcodeOutcome, o: { lookupsOn: boolean }): ScanStep {
  switch (outcome.status) {
    case 'found':
    case 'cached':
      return { kind: 'portion', draft: outcome.draft, food: outcome.food, code: outcome.barcode }
    case 'invalid':
      return { kind: 'keep_scanning' }
    case 'not_found':
      return {
        kind: 'panel',
        panel: {
          kind: 'not_found',
          code: outcome.barcode,
          title: 'Not in Open Food Facts yet',
          body: 'Open Food Facts was asked for that number and had nothing. Add it from the label in front of you. It stays on this phone.',
          rows: [{ label: 'Scan another product', action: 'scan_again' }, { label: 'Search by name', action: 'search' }],
          slab: SLAB,
        },
      }
    case 'offline':
      if (!o.lookupsOn) {
        return {
          kind: 'panel',
          panel: {
            kind: 'lookups_off',
            code: outcome.barcode,
            title: "This code isn't on your phone yet.",
            body: 'Online lookups are off (You).',
            rows: [{ label: 'Scan another product', action: 'scan_again' }, { label: 'Search by name', action: 'search' }],
            slab: SLAB,
          },
        }
      }
      return {
        kind: 'panel',
        panel: {
          kind: 'offline',
          code: outcome.barcode,
          title: "No connection, and this code isn't on your phone yet.",
          body: 'Codes you scanned before work offline. This one sends its number, only the number, to Open Food Facts when you are back online.',
          rows: [{ label: 'Try again', action: 'retry' }, { label: 'Search by name', action: 'search' }],
          slab: SLAB,
        },
      }
    case 'error':
      return {
        kind: 'panel',
        panel: {
          kind: 'error',
          code: outcome.barcode,
          title: outcome.message || 'The lookup failed.',
          body: 'Nothing was added. Try again, or search by name.',
          rows: [{ label: 'Try again', action: 'retry' }, { label: 'Search by name', action: 'search' }],
          slab: SLAB,
        },
      }
  }
}

/** Digits the person typed, ready for the same lookup as a scanned code (spaces and dashes are the lookup's job). */
export function typedCode(text: string): string {
  return text.replace(/[^\d\s-]/g, '').trim()
}

/** True when the typed text could be a barcode at all (8 to 14 digits), so the lookup button can enable. */
export function canLookUp(text: string): boolean {
  const n = text.replace(/\D/g, '').length
  return n >= 8 && n <= 14
}

/** Route for "Search by name": back to Add with the same day and slot. */
export function searchRouteParams(o: { date?: string; slot?: Slot }): { date?: string; slot?: Slot } {
  return { date: o.date, slot: o.slot }
}
