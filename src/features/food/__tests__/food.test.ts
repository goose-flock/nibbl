// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drafts, setup } from '../../../data/__tests__/helpers'
import { genericById, genericToDraft, loadGenericIndex, type GenericFile } from '../../../data/generic'
import {
  afterSave, canDelete, detailRows, dishLine, draftOfFood, editPlan, emptyForm, formFromFood, formToDraft, parseNumber, type FoodForm,
} from '../model'

const filled = (o: Partial<FoodForm> = {}): FoodForm => ({
  ...emptyForm(), name: 'Skyr', kcal: '63', protein: '11', carbs: '4', fat: '0.2', ...o,
})

describe('the food form and FoodDraft', () => {
  it('reads decimals with a comma or a point; empty is missing, never zero', () => {
    expect(parseNumber('12,5')).toBe(12.5)
    expect(parseNumber(' 0 ')).toBe(0)
    expect(parseNumber('')).toBeNull()
    expect(Number.isNaN(parseNumber('12 g'))).toBe(true)
    expect(Number.isNaN(parseNumber('-3'))).toBe(true)
  })

  it('a filled form is a custom per-100 g draft with unknown optional values left null', () => {
    const r = formToDraft(filled({ brand: ' Arla ', barcode: '5 70012 345678' }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.draft).toMatchObject({
      source: 'custom', name: 'Skyr', brand: 'Arla', baseUnit: 'g', basisAmount: 100, barcode: '570012345678', complete: true,
      nutrients: { kcal: 63, protein_g: 11, carbs_g: 4, fat_g: 0.2, fiber_g: null, sugar_g: null, sat_fat_g: null, sodium_mg: null },
    })
    expect(r.warnings).toEqual([])
  })

  it('per serving has no portions and a basis of 1; per 100 ml is ml', () => {
    const s = formToDraft(filled({ basis: 'serving', portions: [{ label: '1 pot', amount: '150' }] }))
    expect(s).toMatchObject({ ok: true, draft: { baseUnit: 'serving', basisAmount: 1, portions: [] } })
    const ml = formToDraft(filled({ basis: 'ml', portions: [{ label: '1 glass', amount: '250' }, { label: '', amount: '' }] }))
    expect(ml).toMatchObject({ ok: true, draft: { baseUnit: 'ml', basisAmount: 100, portions: [{ label: '1 glass', amount: 250 }] } })
  })

  it('validateDraft errors come back as one line, in the order a person fixes them', () => {
    expect(formToDraft(filled({ name: '  ' }))).toEqual({ ok: false, error: 'A food needs a name.' })
    expect(formToDraft(filled({ kcal: '' }))).toEqual({ ok: false, error: 'Enter the calories. Type 0 if the label says 0.' })
    expect(formToDraft(filled({ fat: 'lots' }))).toEqual({ ok: false, error: 'The fat is not a number.' })
    expect(formToDraft(filled({ sugar: 'x' }))).toEqual({ ok: false, error: 'The sugar is not a number.' })
    expect(formToDraft(filled({ barcode: '123' }))).toEqual({ ok: false, error: 'A barcode is 8 to 14 digits.' })
    expect(formToDraft(filled({ portions: [{ label: '', amount: '30' }] }))).toMatchObject({ ok: false })
    expect(formToDraft(filled({ portions: [{ label: '1 slice', amount: '0' }] }))).toMatchObject({ ok: false, error: 'The amount of "1 slice" must be above zero.' })
    // validateDraft: more than 100 g of macros per 100 g
    const impossible = formToDraft(filled({ protein: '60', carbs: '60', fat: '10' }))
    expect(impossible).toMatchObject({ ok: false })
    if (!impossible.ok) expect(impossible.error).toMatch(/more than 100 g/)
  })

  it('draftWarnings are kept as quiet notes: the food is still saved', () => {
    const r = formToDraft(filled({ kcal: '300', protein: '10', carbs: '30', fat: '1' }))
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.warnings).toEqual(["Energy doesn't match the macros; kept as the label says."])
    const sugar = formToDraft(filled({ kcal: '60', protein: '1', carbs: '10', fat: '1', sugar: '14' }))
    if (sugar.ok) expect(sugar.warnings.join(' ')).toMatch(/Sugar is more than/)
  })

  it('round trip: a stored food becomes the same form and the same draft', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create({ ...drafts.oats, brand: 'Own', barcode: '5449000000996' })
    const form = formFromFood(f)
    expect(form).toMatchObject({ name: 'Oats', brand: 'Own', basis: 'g', kcal: '375', fiber: '10', sodium: '5', barcode: '5449000000996', portions: [{ label: '1 bowl', amount: '40' }] })
    const back = formToDraft(form)
    expect(back).toMatchObject({ ok: true, draft: { name: 'Oats', nutrients: { kcal: 375, fiber_g: 10, sodium_mg: 5 }, portions: [{ label: '1 bowl', amount: 40 }] } })
    expect(draftOfFood(f)).toMatchObject({ source: 'custom', name: 'Oats' })
  })
})

describe('editing, deleting and saving', () => {
  it('a starter or generic food is never edited in place: Edit makes the own copy, with provenance.from', async () => {
    expect(editPlan({ source: 'starter' })).toBe('copy')
    expect(editPlan({ source: 'generic' })).toBe('copy')
    for (const s of ['custom', 'off', 'import'] as const) expect(editPlan({ source: s })).toBe('in_place')
    expect(canDelete({ source: 'starter' })).toBe(false)
    expect(canDelete({ source: 'generic' })).toBe(false)
    expect(canDelete({ source: 'custom' })).toBe(true)

    const { repos } = await setup()
    const starter = await repos.foods.create({ ...drafts.oats, source: 'starter', sourceId: 'oats' })
    const copy = formToDraft({ ...formFromFood(starter), name: 'My oats', kcal: '380' }, { provenance: { from: starter.id } })
    expect(copy.ok).toBe(true)
    if (!copy.ok) return
    const mine = await repos.foods.create(copy.draft)
    expect(mine).toMatchObject({ source: 'custom', name: 'My oats', provenance: { from: 'starter:oats' } })
    expect(mine.id).not.toBe(starter.id)
    expect((await repos.foods.get(starter.id))?.nutrients.kcal).toBe(375) // the starter food is untouched
  })

  it('log=1 continues to Portion for the saved food, with the barcode as the origin when there is one', () => {
    expect(afterSave({ log: '1', barcode: '5449000000996' })).toEqual({ to: 'portion', origin: 'barcode' })
    expect(afterSave({ log: '1' })).toEqual({ to: 'portion', origin: 'search' })
    expect(afterSave({})).toEqual({ to: 'back' })
    expect(afterSave({ log: '0' })).toEqual({ to: 'back' })
  })

  it('deleting keeps the history: the entry keeps its snapshot of the food', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create(drafts.oats)
    const e = await repos.entries.logFood({ date: '2025-06-10', slot: 'breakfast', food: f, quantity: 40 })
    expect(await repos.foods.remove(f.id)).toBe(true)
    expect(await repos.foods.get(f.id)).toBeNull()
    expect((await repos.entries.get(e.id))?.name).toBe('Oats')
  })
})

describe('the detail view', () => {
  it('lists the per-100 table with unknowns as a dash', async () => {
    const t = detailRows({ baseUnit: 'g', basisAmount: 100, nutrients: { kcal: 63, protein_g: 11, carbs_g: 4, fat_g: 0.2, fiber_g: null, sugar_g: 3.5, sat_fat_g: null, sodium_mg: 40 } })
    expect(t.heading).toBe('Per 100 g')
    expect(t.rows.find((r) => r.label === 'Fibre')?.value).toBe('—')
    expect(t.rows.find((r) => r.label === 'Energy')?.value).toBe('63 kcal')
    expect(t.rows.find((r) => r.label === 'Sodium')?.value).toBe('40 mg')
    expect(detailRows({ baseUnit: 'serving', basisAmount: 1, nutrients: drafts.bar.nutrients }).heading).toBe('Per serving')
  })

  it('a dish lists its ingredients scaled to one portion', () => {
    const file = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', '..', '..', 'assets', 'foods', 'generic.json'), 'utf8')) as GenericFile
    const ix = loadGenericIndex(file)
    const goulash = genericToDraft(ix.byId.get('dish:goulash')!)
    const line = dishLine({ provenance: goulash.provenance ?? {}, portions: goulash.portions ?? [] })
    expect(line).toMatch(/^Typical home recipe: beef \d+ g, onion \d+ g, potato \d+ g/)
    expect(dishLine({ provenance: genericById(ix, 'usda:170026' as never)?.provenance ?? { table: 'usda-sr-legacy' }, portions: [] })).toBeNull()
    // grams in the line add up to roughly the portion (350 g bowl)
    const total = [...(line as string).matchAll(/ (\d+) g/g)].reduce((s, m) => s + Number(m[1]), 0)
    expect(total).toBeLessThanOrEqual(350 * 1.05)
    expect(total).toBeGreaterThan(200)
  })
})
