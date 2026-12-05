// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Portion's logic, pure: segmented options, the figure and its unit, the chips, the four readouts, the paragraph that
 * explains missing values, the slab sentences, validation. The screen (src/app/portion.tsx) only draws this.
 */
import type { Nutrients, Portion, Slot } from '../../domain/types'
import { scaleNutrients } from '../../domain/nutrients'
import { clockText, joinWords, oneDecimal, slotName, thousands } from '../common/format'
import { missingOf } from '../common/source'
import { prefillAmount, type Amount, type AmountFood, type LastAmount } from './amount'

/** What Portion works on: a food (stored, from a draft, or a stand-in built from an entry) and how it is eaten. */
export interface PortionFood extends AmountFood {
  name: string
  nutrients: Nutrients
  complete?: boolean
  provenance?: Record<string, unknown>
}

export type PortionMode = 'portion' | 'grams'

/** Segmented options, or null when the food has only one way to be counted (a serving, or no portions): no control then. */
export function segmentOptions(food: AmountFood): { value: PortionMode; label: string }[] | null {
  if (food.baseUnit === 'serving' || food.portions.length === 0) return null
  return [
    { value: 'portion', label: 'Portion' },
    { value: 'grams', label: food.baseUnit === 'ml' ? 'Millilitres' : 'Grams' },
  ]
}

/** The mode a food opens in: Portion when it has portions and the prefill is one, Grams when the last amount was typed in grams. */
export function openingMode(food: AmountFood, amount: Amount): PortionMode {
  if (food.baseUnit === 'serving') return 'portion'
  if (food.portions.length === 0) return 'grams'
  return amount.portion ? 'portion' : 'grams'
}

/** Does the figure count weight (grams or ml) rather than portions or servings? A food without portions always does. */
export function byWeight(food: AmountFood, mode: PortionMode, portion: Portion | null): boolean {
  return food.baseUnit !== 'serving' && (mode === 'grams' || !portion)
}

/** The count chips of Portion mode. Another typed count selects none. */
export const COUNT_CHIPS: { value: number; label: string }[] = [
  { value: 0.5, label: '½' },
  { value: 1, label: '1' },
  { value: 2, label: '2' },
]

/** `1 medium` -> `medium`, `1/2 cup dry` -> `cup dry`: a portion's name without its leading number. */
export function portionWord(label: string): string {
  return label.replace(/^(\d+(?:[.,]\d+)?|\d+\/\d+)\s+/, '')
}

const round5 = (n: number): number => Math.max(5, Math.round(n / 5) * 5)

/** Up to four gram chips: the food's portions in grams and the last amount, rounded to 5 g, de-duplicated, sorted; filled to three with 50 / 100 / 150. */
export function gramChips(food: AmountFood, last: number | null): number[] {
  const want: number[] = []
  const push = (n: number) => {
    const v = round5(n)
    if (!want.includes(v)) want.push(v)
  }
  if (last && last > 0) push(last)
  for (const p of food.portions) if (p.amount > 0) push(p.amount)
  const picked = want.slice(0, 4)
  for (const f of [50, 100, 150]) if (picked.length < 3 && !picked.includes(f)) picked.push(f)
  return picked.sort((a, b) => a - b)
}

export interface Figure104 {
  value: string
  unit: string
}

/** The big figure and its unit for the current mode. */
export function figureFor(food: AmountFood, mode: PortionMode, a: Amount | { quantity: number; portion: Portion | null; count: number }): Figure104 {
  if (food.baseUnit === 'serving') return { value: oneDecimal(a.quantity), unit: a.quantity === 1 ? 'SERVING' : 'SERVINGS' }
  if (mode === 'grams' || !a.portion) return { value: oneDecimal(a.quantity), unit: food.baseUnit === 'ml' ? 'ML' : 'G' }
  const u = food.baseUnit === 'ml' ? 'ML' : 'G'
  const word = portionWord(a.portion.label)
  // A portion that is only its weight ("100 g") reads "1 × 100 G", never "1 G · 100 G" (one gram).
  if (/^(g|ml)$/i.test(word)) return { value: oneDecimal(a.count), unit: `× ${oneDecimal(a.portion.amount)} ${u}` }
  return { value: oneDecimal(a.count), unit: `${word} · ${oneDecimal(a.portion.amount)} ${u}`.toUpperCase() }
}

export interface Readouts {
  kcal: number | null
  protein: number | null
  carbs: number | null
  fat: number | null
  /** The kcal is a minimum: the pack listed no energy and it is what the listed macros add up to. */
  kcalAtLeast: boolean
}

/** The four readouts for an amount, with "—" (null) for a value the food did not list and "≥" when the energy was worked out from the macros. */
export function readoutsFor(food: PortionFood, quantity: number): Readouts {
  const n = scaleNutrients(food.nutrients, food.basisAmount, quantity > 0 ? quantity : 0)
  const missing = new Set(missingOf(food))
  // A food stored before the missing list existed: an incomplete food shows a zero macro as unknown rather than 0.
  const legacy = missing.size === 0 && food.complete === false
  const gone = (key: 'protein' | 'carbs' | 'fat', value: number): boolean => missing.has(key) || (legacy && value === 0)
  return {
    kcal: n.kcal,
    protein: gone('protein', food.nutrients.protein_g) ? null : n.protein_g,
    carbs: gone('carbs', food.nutrients.carbs_g) ? null : n.carbs_g,
    fat: gone('fat', food.nutrients.fat_g) ? null : n.fat_g,
    kcalAtLeast: missing.has('energy'),
  }
}

/** The paragraph under the readouts when the food lacks values (05b); null when nothing is missing. */
export function missingParagraph(food: PortionFood, quantity: number): string | null {
  const missing = missingOf(food)
  const r = readoutsFor(food, quantity)
  if (missing.length === 0) return r.protein === null || r.carbs === null || r.fat === null ? 'Some values are not listed for this food. Nibbl leaves them out of your totals rather than count them as zero.' : null
  const names = joinWords(missing.map((m) => `no ${m}`))
  const listed = (['protein', 'carbs', 'fat'] as const).filter((k) => !missing.includes(k))
  const lead = `The pack lists ${names}.`
  if (missing.includes('energy')) {
    const add = listed.length ? ` ${thousands(r.kcal ?? 0)} kcal is what its ${joinWords(listed)} add up to, so the real figure is higher.` : ''
    return `${lead}${add} Nibbl shows it as a minimum, never as exact.`
  }
  return `${lead} Nibbl leaves what is not listed out of your totals rather than count it as zero.`
}

export interface SlabText {
  label: string
  /** The figure sentence: "Banana · 105 kcal". */
  figure: string
  /** False when the amount is not usable: the slab is quiet and says what is needed. */
  ready: boolean
}

/** The kcal sentence of a slab: "105 kcal" or "≥ 184 kcal". */
export function kcalText(kcal: number | null, atLeast: boolean): string {
  return kcal === null ? '— kcal' : `${atLeast ? '≥ ' : ''}${thousands(kcal)} kcal`
}

/**
 * The slab of Portion. New: label `ADD TO SNACK · 15:10`, figure "Banana · 105 kcal". Edit: `SAVE · LUNCH 12:35`.
 * An amount of zero or nothing makes it quiet: "Enter an amount".
 */
export function slabFor(o: { name: string; kcal: number | null; atLeast: boolean; slot: Slot; at: number; edit: boolean; amountOk: boolean }): SlabText {
  const time = clockText(o.at)
  const label = o.edit ? `Save · ${slotName(o.slot)} ${time}` : `Add to ${slotName(o.slot)} · ${time}`
  if (!o.amountOk) return { label, figure: 'Enter an amount', ready: false }
  return { label, figure: `${o.name} · ${kcalText(o.kcal, o.atLeast)}`, ready: true }
}

/** The context label above the name: `SNACK · 15:10`, the slot and the time it will be logged at. */
export function contextLabel(slot: Slot, at: number): string {
  return `${slotName(slot)} · ${clockText(at)}`
}

/** Is this amount usable: above zero and a number. */
export function amountOk(quantity: number): boolean {
  return Number.isFinite(quantity) && quantity > 0
}

/** Quantity in the base unit for a typed count of a portion, or a typed amount. */
export function quantityOf(food: AmountFood, mode: PortionMode, state: { portion: Portion | null; count: number; grams: number }): number {
  if (food.baseUnit === 'serving') return state.count
  if (mode === 'portion' && state.portion) return state.portion.amount * state.count
  return state.grams
}

/** The state Portion opens with for a food and its last amount (new log) . */
export function openingState(food: PortionFood, last: LastAmount | null): { mode: PortionMode; portion: Portion | null; count: number; grams: number } {
  const a = prefillAmount(food, last)
  const mode = openingMode(food, a)
  const portion = a.portion ?? food.portions[0] ?? null
  return {
    mode,
    portion,
    count: a.portion ? a.count : 1,
    grams: a.quantity,
  }
}

/** The line shown on a stand-in food: "1 cup" style text of the current amount (used by logs' Undo bars). */
export function logText(name: string, kcal: number | null, atLeast = false): string {
  return `${name} · ${kcalText(kcal, atLeast)} added`
}

/** Longest note an entry may carry. */
export const NOTE_MAX = 200
