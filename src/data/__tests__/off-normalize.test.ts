// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { barcodeCheckDigitOk, cleanBarcode, normalizeOffProduct } from '../off/normalize'
import { offToDraft } from '../off/draft'
import { fixture } from './helpers'

const json = (f: string) => JSON.parse(fixture(`off/${f}`))

describe('barcodes', () => {
  it('checks the GS1 check digit for EAN-13, EAN-8, UPC-A', () => {
    expect(barcodeCheckDigitOk('3017620422003')).toBe(true) // EAN-13 (Nutella)
    expect(barcodeCheckDigitOk('5449000000996')).toBe(true) // EAN-13 (Coca-Cola)
    expect(barcodeCheckDigitOk('96385074')).toBe(true) // EAN-8
    expect(barcodeCheckDigitOk('036000291452')).toBe(true) // UPC-A
    expect(barcodeCheckDigitOk('3017620422004')).toBe(false)
    expect(barcodeCheckDigitOk('12345')).toBe(false)
    expect(barcodeCheckDigitOk('abcdefghijklm')).toBe(false)
  })
  it('cleans spaces and dashes, rejects bad codes', () => {
    expect(cleanBarcode(' 3017 6204-22003 ')).toBe('3017620422003')
    expect(cleanBarcode('3017620422004')).toBeNull()
    expect(cleanBarcode('')).toBeNull()
  })
})

describe('normalizeOffProduct', () => {
  it('reads the v2 product answer (Nutella)', () => {
    const p = normalizeOffProduct(json('product-nutella.json').product && { code: json('product-nutella.json').code, ...json('product-nutella.json').product })!
    expect(p.barcode).toBe('3017620422003')
    expect(p.name).toMatch(/nutella/i)
    expect(p.brand).toBe('Nutella')
    expect(p.per100).toMatchObject({ kcal: 539, protein_g: 6.3, carbs_g: 57.5, fat_g: 30.9, fiber_g: 0, sugar_g: 56.3, sat_fat_g: 10.6, sodium_mg: 43 })
    expect(p.complete).toBe(true)
    expect(p.unit).toBe('g')
  })

  it('detects liquids from the quantity (Coca-Cola 330 ml)', () => {
    const j = json('product-cola.json')
    const p = normalizeOffProduct({ code: j.code, ...j.product })!
    expect(p.unit).toBe('ml')
    expect(p.per100.kcal).toBe(42)
  })

  it('reads search-a-licious hits: array brands, sparse nutriments, skipping unusable ones', () => {
    const hits = json('search-banana.json').hits as unknown[]
    const products = hits.map(normalizeOffProduct)
    const usable = products.filter(Boolean)
    expect(usable.length).toBe(3) // only hits with nutriments carry energy
    const banana = usable.find((p) => p!.barcode === '01129441')!
    expect(banana.per100).toMatchObject({ kcal: 89, protein_g: 1.1, carbs_g: 23, fat_g: 0.3, fiber_g: 2.6, sugar_g: 12 })
    expect(banana.brand).toBe('fairtrade')
    expect(banana.countries).toContain('en:united-kingdom')
  })

  it('reads the legacy search answer and skips nameless products', () => {
    const items = json('legacy-oat-milk.json').products as unknown[]
    const p = items.map(normalizeOffProduct)
    expect(p[0]).toMatchObject({ barcode: '7394376616228', unit: 'ml', brand: 'Oatly' })
    expect(p[0]!.per100.sodium_mg).toBe(40) // from salt 0.1 g
    expect(p[1]).toBeNull()
  })

  it('falls back to kJ when kcal is missing, marks missing macros as incomplete', () => {
    const p = normalizeOffProduct({ code: '12345670', product_name: 'Mystery', nutriments: { 'energy-kj_100g': 418.4 } })!
    expect(p.per100.kcal).toBe(100)
    expect(p.complete).toBe(false)
    expect(p.per100.protein_g).toBe(0)
  })

  it('rejects junk', () => {
    expect(normalizeOffProduct(null)).toBeNull()
    expect(normalizeOffProduct('x')).toBeNull()
    expect(normalizeOffProduct({ code: 'abc', product_name: 'x', nutriments: { 'energy-kcal_100g': 1 } })).toBeNull()
    expect(normalizeOffProduct({ code: '12345670', product_name: 'x', nutriments: {} })).toBeNull()
    expect(normalizeOffProduct({ code: '12345670', nutriments: { 'energy-kcal_100g': 1 } })).toBeNull()
  })

  it('parses serving sizes', () => {
    const base = { code: '12345670', product_name: 'Snack', nutriments: { 'energy-kcal_100g': 400, proteins_100g: 5, carbohydrates_100g: 50, fat_100g: 20 } }
    expect(normalizeOffProduct({ ...base, serving_size: '30 g', serving_quantity: 30 })).toMatchObject({ servingAmount: 30, servingLabel: '30 g' })
    expect(normalizeOffProduct({ ...base, serving_size: '2 biscuits (25 g)' })).toMatchObject({ servingAmount: 25 })
    expect(normalizeOffProduct({ ...base, serving_quantity: '45' })).toMatchObject({ servingAmount: 45 })
    expect(normalizeOffProduct({ ...base, serving_quantity: 99999 })!.servingAmount).toBeNull()
  })

  it('turns a product into an adoptable draft with provenance', () => {
    const j = json('product-nutella.json')
    const d = offToDraft(normalizeOffProduct({ code: j.code, ...j.product })!)
    expect(d).toMatchObject({ source: 'off', sourceId: '3017620422003', barcode: '3017620422003', baseUnit: 'g', basisAmount: 100 })
    expect(d.portions!.at(-1)).toEqual({ label: '100 g', amount: 100 })
    expect(d.provenance).toMatchObject({ from: 'Open Food Facts', licence: 'ODbL' })
  })
})

describe('serving label', () => {
  it('writes a bare number and unit the way the app does ("65.0g" -> "65 g")', () => {
    const p = normalizeOffProduct({ code: '5000112637922', product_name: 'Bar', serving_size: '65.0g', serving_quantity: 65, nutriments: { 'energy-kcal_100g': 400, proteins_100g: 5, carbohydrates_100g: 50, fat_100g: 10 } })
    expect(p?.servingLabel).toBe('65 g')
  })
})

describe('names from online results', () => {
  const base = { code: '3017620422003', nutriments: { 'energy-kcal_100g': 100, proteins_100g: 1, carbohydrates_100g: 1, fat_100g: 1 } }
  it('the English name wins over the local one; without one the local name stays', () => {
    expect(normalizeOffProduct({ ...base, product_name: 'Płatki owsiane', product_name_en: 'Rolled oats' })?.name).toBe('Rolled oats')
    expect(normalizeOffProduct({ ...base, product_name: 'Płatki owsiane' })?.name).toBe('Płatki owsiane')
  })
})
