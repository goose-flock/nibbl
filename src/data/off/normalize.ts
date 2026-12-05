// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Open Food Facts JSON -> OffProduct. Pure; accepts the product shape of the v2 product API
 * (brands is a comma string, nutriments has every field), of search-a-licious (brands is an array,
 * nutriments only has fields that exist) and of the legacy cgi/search.pl endpoint.
 *
 * Runtime imports are intentionally none: scripts/build-starter.ts runs this file directly under Node.
 */
import type { OffProduct } from './types'

type Json = Record<string, unknown>
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v)

function numberOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v.trim().replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }
  return null
}

const r1 = (n: number): number => Math.round(n * 10) / 10

/** GS1 check digit for EAN-8, UPC-A (12), EAN-13 and GTIN-14. */
export function barcodeCheckDigitOk(code: string): boolean {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop() as number
  let sum = 0
  digits.reverse().forEach((d, i) => {
    sum += d * (i % 2 === 0 ? 3 : 1)
  })
  return (10 - (sum % 10)) % 10 === check
}

/** Trim spaces and dashes; returns the digits when they look like a valid barcode, else null. */
export function cleanBarcode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '')
  return barcodeCheckDigitOk(code) ? code : null
}

function parseServing(sizeText: string | null, qty: number | null, unit: 'g' | 'ml' = 'g'): { amount: number | null; label: string | null } {
  let label = sizeText ? sizeText.trim().replace(/\s+/g, ' ') : null
  // "65.0g" is "65 g": a label that is only a number and a unit is written the way the rest of the app writes it.
  const plain = label ? /^(\d+(?:[.,]\d+)?)\s*(g|ml)$/i.exec(label) : null
  if (plain) label = `${Number(plain[1].replace(',', '.'))} ${plain[2].toLowerCase()}`
  let amount = qty != null && qty > 0 && qty <= 2000 ? qty : null
  if (amount == null && label) {
    const m = /(\d+(?:[.,]\d+)?)\s*(g|ml|cl|l)\b/i.exec(label)
    if (m) {
      const v = Number(m[1].replace(',', '.'))
      const u = m[2].toLowerCase()
      const a = u === 'cl' ? v * 10 : u === 'l' ? v * 1000 : v
      if (a > 0 && a <= 2000) amount = a
    }
  }
  return { amount, label: amount != null ? (label && label.length <= 40 ? label : `${amount} ${unit}`) : null }
}

/** Returns null when the product has no usable name or barcode, or lists neither energy nor any macro. */
export function normalizeOffProduct(raw: unknown): OffProduct | null {
  if (!isObj(raw)) return null
  const code = typeof raw.code === 'string' ? raw.code.trim() : typeof raw.code === 'number' ? String(raw.code) : ''
  if (!/^\d{6,14}$/.test(code)) return null

  // The English name when the product has one (Nibbl speaks English), else the local one.
  const nameRaw = [raw.product_name_en, raw.product_name, raw.generic_name_en, raw.generic_name].find(
    (v) => typeof v === 'string' && v.trim() !== '',
  ) as string | undefined
  if (!nameRaw) return null
  const name = nameRaw.trim().replace(/\s+/g, ' ').slice(0, 120)

  const n = isObj(raw.nutriments) ? raw.nutriments : {}
  let kcal = numberOf(n['energy-kcal_100g'])
  if (kcal == null) {
    const kj = numberOf(n['energy-kj_100g']) ?? numberOf(n['energy_100g'])
    if (kj != null) kcal = kj / 4.184
  }
  const protein = numberOf(n['proteins_100g'])
  const carbs = numberOf(n['carbohydrates_100g'])
  const fat = numberOf(n['fat_100g'])
  // No energy listed: with at least one macro, the energy the listed macros add up to (4/4/9) stands in as a minimum
  // and the product says so (`missing`); with nothing at all there is nothing to log, so no product.
  const energyMissing = kcal == null
  if (kcal == null) {
    if (protein == null && carbs == null && fat == null) return null
    kcal = 4 * (protein ?? 0) + 4 * (carbs ?? 0) + 9 * (fat ?? 0)
  }
  const missing: NonNullable<OffProduct['missing']> = []
  if (energyMissing) missing.push('energy')
  if (protein == null) missing.push('protein')
  if (carbs == null) missing.push('carbs')
  if (fat == null) missing.push('fat')
  const sodiumG = numberOf(n['sodium_100g'])
  const saltG = numberOf(n['salt_100g'])
  const sodium_mg = sodiumG != null ? sodiumG * 1000 : saltG != null ? (saltG / 2.5) * 1000 : null

  const quantityText = typeof raw.quantity === 'string' && raw.quantity.trim() ? raw.quantity.trim() : null
  const unitText = typeof raw.serving_quantity_unit === 'string' ? raw.serving_quantity_unit : ''
  const liquid = /\b\d+([.,]\d+)?\s*(ml|cl|dl|l|fl\.? ?oz)\b/i.test(quantityText ?? '') || /^(ml|cl|l)$/i.test(unitText)
  const brandRaw = Array.isArray(raw.brands) ? raw.brands[0] : typeof raw.brands === 'string' ? raw.brands.split(',')[0] : null
  const brand = typeof brandRaw === 'string' && brandRaw.trim() ? brandRaw.trim().slice(0, 60) : null
  const serving = parseServing(
    typeof raw.serving_size === 'string' ? raw.serving_size : null,
    numberOf(raw.serving_quantity),
    liquid ? 'ml' : 'g',
  )

  return {
    barcode: code,
    name,
    brand,
    unit: liquid ? 'ml' : 'g',
    per100: {
      kcal: Math.round(kcal),
      protein_g: r1(protein ?? 0),
      carbs_g: r1(carbs ?? 0),
      fat_g: r1(fat ?? 0),
      fiber_g: numberOf(n['fiber_100g']) == null ? null : r1(numberOf(n['fiber_100g']) as number),
      sugar_g: numberOf(n['sugars_100g']) == null ? null : r1(numberOf(n['sugars_100g']) as number),
      sat_fat_g: numberOf(n['saturated-fat_100g']) == null ? null : r1(numberOf(n['saturated-fat_100g']) as number),
      sodium_mg: sodium_mg == null ? null : Math.round(sodium_mg),
    },
    complete: !energyMissing && protein != null && carbs != null && fat != null,
    ...(missing.length ? { missing } : {}),
    servingAmount: serving.amount,
    servingLabel: serving.label,
    quantityText,
    nutriscore: typeof raw.nutriscore_grade === 'string' && /^[a-e]$/i.test(raw.nutriscore_grade) ? raw.nutriscore_grade.toLowerCase() : null,
    scans: numberOf(raw.unique_scans_n) ?? 0,
    lang: typeof raw.lang === 'string' ? raw.lang : null,
    countries: Array.isArray(raw.countries_tags) ? raw.countries_tags.filter((c): c is string => typeof c === 'string') : [],
  }
}

/** OFF fields Nibbl asks for on every request (keeps responses small). */
export const OFF_FIELDS = [
  'code', 'product_name', 'product_name_en', 'generic_name', 'brands', 'nutriments', 'quantity',
  'serving_size', 'serving_quantity', 'nutriscore_grade', 'unique_scans_n', 'lang', 'countries_tags',
] as const
