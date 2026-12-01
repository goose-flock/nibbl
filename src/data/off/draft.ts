// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { FoodDraft, Portion } from '../../domain/types'
import type { OffProduct } from './types'

/** An OFF product as a food draft ready for FoodRepo.adopt. */
export function offToDraft(p: OffProduct): FoodDraft {
  const portions: Portion[] = []
  if (p.servingAmount != null) portions.push({ label: p.servingLabel ?? `${p.servingAmount} ${p.unit}`, amount: p.servingAmount })
  portions.push({ label: `100 ${p.unit}`, amount: 100 })
  return {
    source: 'off',
    sourceId: p.barcode,
    barcode: p.barcode,
    name: p.name,
    brand: p.brand,
    baseUnit: p.unit,
    basisAmount: 100,
    nutrients: p.per100,
    portions,
    complete: p.complete,
    provenance: {
      from: 'Open Food Facts',
      licence: 'ODbL',
      nutriscore: p.nutriscore,
      quantity: p.quantityText,
      lang: p.lang,
      completeMacros: p.complete,
      ...(p.missing?.length ? { missing: p.missing } : {}),
    },
  }
}
