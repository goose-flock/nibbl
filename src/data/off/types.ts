// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Nutrients } from '../../domain/types'

/** An Open Food Facts product reduced to what Nibbl uses. Nutrients are per 100 g (or per 100 ml when unit is 'ml'). */
export interface OffProduct {
  barcode: string
  name: string
  brand: string | null
  unit: 'g' | 'ml'
  per100: Nutrients
  /** True when energy and protein, carbs and fat were all present. */
  complete: boolean
  /**
   * Which of energy, protein, carbs and fat the product did not list (absent when none is missing). Their stored value
   * is 0 but unknown: a missing energy is the sum of the listed macros (Atwater), so a minimum, never exact.
   */
  missing?: ('energy' | 'protein' | 'carbs' | 'fat')[]
  servingAmount: number | null
  servingLabel: string | null
  quantityText: string | null
  nutriscore: string | null
  /** unique_scans_n: a popularity proxy used for ranking and for picking starter candidates. */
  scans: number
  lang: string | null
  countries: string[]
}
