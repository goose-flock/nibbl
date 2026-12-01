// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * "Common at <meal>": four starter foods per slot, offered with a "+" while the diary is empty.
 * Slugs from the starter set (assets/foods/starter-off.json and starter-usda.json) (a test checks every one exists there). Everyday foods first, then what goes with them.
 */
import type { Slot } from '../../domain/types'

export const COMMON_BY_SLOT: Record<Slot, [string, string, string, string]> = {
  breakfast: ['latte', 'banana', 'oats-rolled', 'egg-whole'],
  lunch: ['sandwich', 'chicken-breast', 'white-rice-cooked', 'apple'],
  dinner: ['pasta-dry', 'chicken-breast', 'salmon', 'salad-mixed-leaves'],
  snack: ['apple', 'almonds', 'skyr', 'dark-chocolate'],
}

/** The food id of a starter slug (the food repo builds ids as `<source>:<sourceId>`). */
export const starterId = (slug: string): string => `starter:${slug}`
