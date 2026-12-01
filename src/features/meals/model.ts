// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { SavedMeal } from '../../data/repo/savedMeal'

const thousands = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** "3 items · 520 kcal" */
export function mealLine(m: Pick<SavedMeal, 'items' | 'totals'>): string {
  const n = m.items.length
  return `${n} ${n === 1 ? 'item' : 'items'} · ${thousands(m.totals.kcal)} kcal`
}

/** The names of the items, for the sheet: "Oats · 40 g". */
export function mealItemLines(m: Pick<SavedMeal, 'items'>): { key: string; name: string; amount: string; kcal: string }[] {
  return m.items.map((i) => ({
    key: i.id, name: i.name,
    amount: i.portionLabel && i.portionCount ? `${i.portionCount} × ${i.portionLabel}` : `${Math.round(i.quantity * 10) / 10} ${i.unit === 'serving' ? (i.quantity === 1 ? 'serving' : 'servings') : i.unit}`,
    kcal: `${thousands(i.nutrients.kcal)} kcal`,
  }))
}
