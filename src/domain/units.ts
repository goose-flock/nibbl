// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** Water and weight unit conversions. Storage is always ml / g; these are display helpers. */

export type WaterUnit = 'ml' | 'oz' | 'glasses'
export const ML_PER_GLASS = 250
export const ML_PER_OZ = 29.5735

export function mlToUnit(ml: number, unit: WaterUnit): number {
  if (unit === 'oz') return Math.round((ml / ML_PER_OZ) * 10) / 10
  if (unit === 'glasses') return Math.round((ml / ML_PER_GLASS) * 10) / 10
  return Math.round(ml)
}

export function unitToMl(value: number, unit: WaterUnit): number {
  if (unit === 'oz') return Math.round(value * ML_PER_OZ)
  if (unit === 'glasses') return Math.round(value * ML_PER_GLASS)
  return Math.round(value)
}

export const WATER_PRESETS_ML = [150, 250, 330, 500] as const

export const G_PER_OZ = 28.3495
export const G_PER_LB = 453.592

/** Convert an amount with a unit word to grams or ml where it is a plain mass or volume; undefined otherwise. */
export function toBase(amount: number, unit: string): { amount: number; unit: 'g' | 'ml' } | undefined {
  const u = unit.trim().toLowerCase().replace(/\.$/, '')
  if (!(amount >= 0)) return undefined
  switch (u) {
    case 'g': case 'gram': case 'grams': case 'gr': return { amount, unit: 'g' }
    case 'kg': case 'kilogram': case 'kilograms': return { amount: amount * 1000, unit: 'g' }
    case 'mg': return { amount: amount / 1000, unit: 'g' }
    case 'oz': case 'ounce': case 'ounces': return { amount: amount * G_PER_OZ, unit: 'g' }
    case 'lb': case 'lbs': case 'pound': case 'pounds': return { amount: amount * G_PER_LB, unit: 'g' }
    case 'ml': case 'milliliter': case 'milliliters': case 'millilitre': case 'millilitres': return { amount, unit: 'ml' }
    case 'cl': return { amount: amount * 10, unit: 'ml' }
    case 'dl': return { amount: amount * 100, unit: 'ml' }
    case 'l': case 'liter': case 'liters': case 'litre': case 'litres': return { amount: amount * 1000, unit: 'ml' }
    case 'fl oz': case 'floz': case 'fl. oz': return { amount: amount * ML_PER_OZ, unit: 'ml' }
    default: return undefined
  }
}
