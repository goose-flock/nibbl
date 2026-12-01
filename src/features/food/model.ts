// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Food screens, pure logic: the form as strings and its conversion to a FoodDraft, the validation
 * message for the one red line, the warnings kept as quiet notes, "Edit" on a starter or generic food (an own copy), and
 * the lines of the detail view. No React Native, so vitest runs it.
 */
import type { Food } from '../../data/repo/food'
import { draftWarnings, validateDraft, FoodError } from '../../data/repo/food'
import type { BaseUnit, FoodDraft, Nutrients, Portion } from '../../domain/types'

export type Basis = 'g' | 'ml' | 'serving'
export const BASIS_OPTIONS: readonly { value: Basis; label: string }[] = [
  { value: 'g', label: 'Per 100 g' },
  { value: 'ml', label: 'Per 100 ml' },
  { value: 'serving', label: 'Per serving' },
]

export interface FoodForm {
  name: string
  brand: string
  basis: Basis
  kcal: string
  protein: string
  carbs: string
  fat: string
  fiber: string
  sugar: string
  satFat: string
  sodium: string
  portions: { label: string; amount: string }[]
  barcode: string
}

export const MAX_FORM_PORTIONS = 3

export function emptyForm(init: { name?: string; barcode?: string } = {}): FoodForm {
  return {
    name: init.name ?? '', brand: '', basis: 'g', kcal: '', protein: '', carbs: '', fat: '', fiber: '', sugar: '', satFat: '', sodium: '',
    portions: [], barcode: init.barcode ?? '',
  }
}

const show = (v: number | null | undefined): string => (v == null ? '' : String(Math.round(v * 100) / 100))

/** The form for an existing food or a draft (Edit, or a copy of a starter or generic food). */
export function formFromFood(f: Pick<Food, 'name' | 'brand' | 'baseUnit' | 'nutrients' | 'portions' | 'barcode'>): FoodForm {
  const n = f.nutrients
  return {
    name: f.name, brand: f.brand ?? '', basis: f.baseUnit,
    kcal: show(n.kcal), protein: show(n.protein_g), carbs: show(n.carbs_g), fat: show(n.fat_g),
    fiber: show(n.fiber_g), sugar: show(n.sugar_g), satFat: show(n.sat_fat_g), sodium: show(n.sodium_mg),
    portions: (f.portions ?? []).filter((p) => f.baseUnit !== 'serving').slice(0, MAX_FORM_PORTIONS).map((p) => ({ label: p.label, amount: show(p.amount) })),
    barcode: f.barcode ?? '',
  }
}

/** "12,5" and "12.5" are both 12.5; empty is null; anything else is NaN. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.')
  if (t === '') return null
  return /^\d*\.?\d+$|^\d+\.$/.test(t) ? Number(t) : Number.NaN
}

export type FormResult = { ok: true; draft: FoodDraft; warnings: string[] } | { ok: false; error: string }

const WARNING_TEXT: Record<string, string> = {
  kcal_macro_mismatch: "Energy doesn't match the macros; kept as the label says.",
  sugar_exceeds_carbs: 'Sugar is more than the carbohydrate; kept as the label says.',
}
export const warningText = (code: string): string => WARNING_TEXT[code] ?? `Check the numbers (${code}); kept as entered.`

/**
 * The form as a custom FoodDraft. The first problem comes back as one line for the red text; softer problems come back
 * as `warnings` (the food is still saved). `source` is always custom: this is the person's own food.
 */
export function formToDraft(form: FoodForm, o: { provenance?: Record<string, unknown> } = {}): FormResult {
  const name = form.name.trim()
  if (!name) return { ok: false, error: 'A food needs a name.' }
  const num = (label: string, text: string, required: boolean): number | null | 'bad' => {
    const v = parseNumber(text)
    if (v !== null && !Number.isFinite(v)) return 'bad'
    if (v === null && required) return 'bad'
    void label
    return v
  }
  const core: [string, string][] = [['calories', form.kcal], ['protein', form.protein], ['carbs', form.carbs], ['fat', form.fat]]
  for (const [label, text] of core) {
    if (parseNumber(text) === null) return { ok: false, error: `Enter the ${label}. Type 0 if the label says 0.` }
    if (num(label, text, true) === 'bad') return { ok: false, error: `The ${label} is not a number.` }
  }
  const opt: [string, string][] = [['fibre', form.fiber], ['sugar', form.sugar], ['saturated fat', form.satFat], ['sodium', form.sodium]]
  for (const [label, text] of opt) if (num(label, text, false) === 'bad') return { ok: false, error: `The ${label} is not a number.` }

  const n = (t: string): number | null => parseNumber(t)
  const nutrients: Nutrients = {
    kcal: n(form.kcal) as number, protein_g: n(form.protein) as number, carbs_g: n(form.carbs) as number, fat_g: n(form.fat) as number,
    fiber_g: n(form.fiber), sugar_g: n(form.sugar), sat_fat_g: n(form.satFat), sodium_mg: n(form.sodium),
  }
  const baseUnit: BaseUnit = form.basis
  const portions: Portion[] = []
  if (baseUnit !== 'serving') {
    for (const p of form.portions) {
      const label = p.label.trim()
      const amount = parseNumber(p.amount)
      if (!label && amount === null) continue
      if (!label) return { ok: false, error: 'A portion needs a name, like "1 slice".' }
      if (amount === null || !Number.isFinite(amount) || !(amount > 0)) return { ok: false, error: `The amount of "${label}" must be above zero.` }
      portions.push({ label, amount })
    }
  }
  const barcode = form.barcode.replace(/[\s-]/g, '')
  if (barcode && !/^\d{8,14}$/.test(barcode)) return { ok: false, error: 'A barcode is 8 to 14 digits.' }
  const draft: FoodDraft = {
    source: 'custom', name, brand: form.brand.trim() || null, barcode: barcode || null, baseUnit,
    basisAmount: baseUnit === 'serving' ? 1 : 100, nutrients, portions, complete: true, provenance: o.provenance ?? {},
  }
  try {
    validateDraft(draft)
  } catch (e) {
    return { ok: false, error: e instanceof FoodError ? e.message : 'Check the numbers.' }
  }
  return { ok: true, draft, warnings: draftWarnings(draft).map(warningText) }
}

/** A stored food as the draft Portion and `adopt` take. */
export function draftOfFood(f: Food): FoodDraft {
  return {
    source: f.source, sourceId: f.sourceId, barcode: f.barcode, name: f.name, brand: f.brand, baseUnit: f.baseUnit,
    basisAmount: f.basisAmount, nutrients: f.nutrients, portions: f.portions, isSupplement: f.isSupplement, complete: f.complete,
    provenance: f.provenance,
  }
}

/** Starter and generic foods are never edited in place: "Edit" makes the person's own copy. */
export function editPlan(f: Pick<Food, 'source'>): 'in_place' | 'copy' {
  return f.source === 'starter' || f.source === 'generic' ? 'copy' : 'in_place'
}

/** Foods the person may delete (history keeps its snapshots). Starter and generic foods stay. */
export function canDelete(f: Pick<Food, 'source'>): boolean {
  return f.source !== 'starter' && f.source !== 'generic'
}

/** Where saving goes: straight to Portion for that food with `log=1` (from Scan or Add), else back. */
export function afterSave(o: { log?: string; barcode?: string | null }): { to: 'portion'; origin: 'barcode' | 'search' } | { to: 'back' } {
  if (o.log === '1') return { to: 'portion', origin: o.barcode ? 'barcode' : 'search' }
  return { to: 'back' }
}

const per = (v: number | null, unit = 'g'): string => (v == null ? '—' : `${Math.round(v * 10) / 10} ${unit}`)

export interface DetailRow { label: string; value: string }

/** The table of the detail view: per 100 g / 100 ml (or per serving), unknowns as "—". */
export function detailRows(f: Pick<Food, 'baseUnit' | 'basisAmount' | 'nutrients'>): { heading: string; rows: DetailRow[] } {
  const n = f.nutrients
  const heading = f.baseUnit === 'serving' ? 'Per serving' : `Per ${f.basisAmount} ${f.baseUnit}`
  return {
    heading,
    rows: [
      { label: 'Energy', value: `${Math.round(n.kcal)} kcal` },
      { label: 'Protein', value: per(n.protein_g) },
      { label: 'Carbs', value: per(n.carbs_g) },
      { label: 'of which sugar', value: per(n.sugar_g) },
      { label: 'Fat', value: per(n.fat_g) },
      { label: 'of which saturated', value: per(n.sat_fat_g) },
      { label: 'Fibre', value: per(n.fiber_g) },
      { label: 'Sodium', value: n.sodium_mg == null ? '—' : `${Math.round(n.sodium_mg)} mg` },
    ],
  }
}

/** "Typical home recipe: beef 135 g, onion 68 g, …": a dish's ingredients scaled to its first portion. Null for other foods. */
export function dishLine(f: Pick<Food, 'provenance' | 'portions'>): string | null {
  const p = f.provenance as { table?: string; cookedFactor?: number; ingredients?: { name: string; grams: number }[] }
  if (p.table !== 'dish' || !Array.isArray(p.ingredients) || p.ingredients.length === 0) return null
  const raw = p.ingredients.reduce((s, i) => s + i.grams, 0)
  const cooked = raw * (p.cookedFactor ?? 1)
  const portion = f.portions[0]?.amount ?? 100
  const parts = [...p.ingredients]
    .sort((a, b) => b.grams - a.grams)
    .slice(0, 6)
    .map((i) => `${i.name.split(',')[0].toLowerCase()} ${Math.max(1, Math.round((i.grams * portion) / cooked))} g`)
  return `Typical home recipe: ${parts.join(', ')}${p.ingredients.length > 6 ? ', …' : ''}`
}
