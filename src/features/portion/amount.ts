// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Amounts: how much of a food, as the app says it ("1 medium", "25 g") and as the data layer stores it. Pure.
 * Shared by Today (one-tap rows), Add (the "+" and the row line) and Portion (the prefill and the chips).
 */
import type { BaseUnit, FoodDraft, Nutrients, Portion } from '../../domain/types'
import { scaleNutrients } from '../../domain/nutrients'
import { oneDecimal } from '../common/format'

/** What an amount needs to know about a food (a stored Food, a draft or a stand-in built from an entry). */
export interface AmountFood {
  portions: Portion[]
  baseUnit: BaseUnit
  basisAmount: number
}

/** A food or a draft as the food-like Portion, Add and Today work on (a draft may have no portions). */
export interface FoodLike extends AmountFood {
  name: string
  nutrients: Nutrients
  complete?: boolean
  provenance?: Record<string, unknown>
}

export function foodLike(f: FoodDraft | (AmountFood & { name: string; nutrients: Nutrients; complete?: boolean; provenance?: Record<string, unknown> })): FoodLike {
  return { name: f.name, baseUnit: f.baseUnit, basisAmount: f.basisAmount, nutrients: f.nutrients, portions: f.portions ?? [], complete: f.complete, provenance: f.provenance }
}

/** The last amount eaten of a food, as search and usual give it. */
export interface LastAmount {
  quantity: number
  unit: string
  portionLabel: string | null
  portionCount: number | null
}

/** An amount in the food's base unit; with a portion, `count` of that portion. */
export interface Amount {
  quantity: number
  portion: Portion | null
  count: number
}

/** Words that do not take an "s" when counted ("2 medium"). */
const NO_PLURAL = new Set(['medium', 'large', 'small', 'dry', 'ml', 'g', 'kg', 'oz'])

/** "1/2" -> 0.5, "1.5" -> 1.5, "2" -> 2; null when it is not a number. */
function parseCount(s: string): number | null {
  const frac = /^(\d+)\/(\d+)$/.exec(s)
  if (frac) return Number(frac[2]) > 0 ? Number(frac[1]) / Number(frac[2]) : null
  const n = Number(s.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** "1 medium" x 2 -> "2 medium"; "1 slice" x 2 -> "2 slices"; "1/2 cup" x 2 -> "1 cup"; a label without a leading number is "n x label". */
export function countedLabel(label: string, count: number): string {
  const c = Math.round(count * 100) / 100
  if (c === 1) return label
  const m = /^(\d+(?:[.,]\d+)?|\d+\/\d+)\s+(.+)$/.exec(label.trim())
  if (!m) return `${oneDecimal(c)} × ${label}`
  const base = parseCount(m[1])
  if (base == null) return `${oneDecimal(c)} × ${label}`
  const total = Math.round(base * c * 100) / 100
  const rest = m[2]
  const words = rest.split(' ')
  const last = words[words.length - 1]
  const plural = total > 1 && words.length === 1 && !NO_PLURAL.has(last.toLowerCase()) && !last.toLowerCase().endsWith('s') ? `${last}s` : last
  return `${oneDecimal(total)} ${[...words.slice(0, -1), plural].join(' ')}`
}

/** The unit as people say it: g, ml, or "serving(s)". */
export function unitWord(unit: string, quantity: number): string {
  if (unit === 'serving') return quantity === 1 ? 'serving' : 'servings'
  return unit
}

/** The amount of an entry or a usual food as one short phrase: "1 cup", "25 g", "2 servings". */
export function amountText(a: { quantity: number; unit: string; portionLabel: string | null; portionCount: number | null }): string {
  if (a.portionLabel && a.portionCount) return countedLabel(a.portionLabel, a.portionCount)
  return `${oneDecimal(a.quantity)} ${unitWord(a.unit, a.quantity)}`
}

/** "1 medium, 118 g": a portion with its weight, for the second line of an Add row. */
export function portionLine(food: AmountFood, a: Amount): string {
  if (!a.portion) return `${oneDecimal(a.quantity)} ${unitWord(food.baseUnit, a.quantity)}`
  const label = countedLabel(a.portion.label, a.count)
  if (food.baseUnit === 'serving') return label
  const weight = `${oneDecimal(a.quantity)} ${food.baseUnit}`
  // A serving that is just its own weight ("100 g") says it once, not "100 g, 100 g".
  return label.replace(/\s+/g, '').toLowerCase() === weight.replace(/\s+/g, '').toLowerCase() ? weight : `${label}, ${weight}`
}

/** The amount that logs when nobody has chosen one: the first portion, else 100 g / 100 ml / 1 serving. */
export function defaultAmountOf(food: AmountFood): Amount {
  const p = food.portions[0]
  if (p && p.amount > 0) return { quantity: p.amount, portion: p, count: 1 }
  return { quantity: food.baseUnit === 'serving' ? 1 : food.basisAmount, portion: null, count: 1 }
}

/**
 * The amount a food opens with: what was eaten last time (same unit; the same portion when the food still has it),
 * else the default portion, else the basis.
 */
export function prefillAmount(food: AmountFood, last: LastAmount | null): Amount {
  if (last && last.unit === food.baseUnit && last.quantity > 0) {
    const portion = last.portionLabel ? food.portions.find((p) => p.label === last.portionLabel) : undefined
    if (portion && last.portionCount && last.portionCount > 0) {
      return { quantity: portion.amount * last.portionCount, portion, count: last.portionCount }
    }
    return { quantity: last.quantity, portion: null, count: 1 }
  }
  return defaultAmountOf(food)
}

/** Nutrients of an amount of a food (per `basisAmount`). */
export function amountNutrients(food: AmountFood & { nutrients: Nutrients }, quantity: number): Nutrients {
  return scaleNutrients(food.nutrients, food.basisAmount, quantity)
}
