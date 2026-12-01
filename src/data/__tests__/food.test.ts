// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { FoodError } from '../repo/food'
import { drafts, setup } from './helpers'
import type { FoodDraft } from '../../domain/types'

describe('FoodRepo', () => {
  it('creates and reads back a custom food with all nutrients and portions', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create(drafts.oats as FoodDraft)
    expect(f.id).toMatch(/^f_/)
    expect(f.nutrients.fiber_g).toBe(10)
    expect(f.portions).toEqual([{ label: '1 bowl', amount: 40 }])
    expect((await repos.foods.get(f.id))?.name).toBe('Oats')
  })

  it('keeps unknown optional nutrients as null', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create(drafts.milk as FoodDraft)
    expect(f.nutrients.fiber_g).toBeNull()
  })

  it.each([
    ['empty name', { name: '  ' }],
    ['zero basis', { basisAmount: 0 }],
    ['negative kcal', { nutrients: { ...drafts.oats.nutrients, kcal: -1 } }],
    ['more than 100 g per 100 g', { nutrients: { ...drafts.oats.nutrients, kcal: 300, protein_g: 70, carbs_g: 70 } }],
  ])('rejects %s', async (_n, patch) => {
    const { repos } = await setup()
    await expect(repos.foods.create({ ...drafts.oats, ...patch } as FoodDraft)).rejects.toBeInstanceOf(FoodError)
  })

  it('allows a per-serving custom food with big numbers', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create({ ...drafts.bar, nutrients: { ...drafts.bar.nutrients, kcal: 1200, carbs_g: 150 } } as FoodDraft)
    expect(f.nutrients.kcal).toBe(1200)
  })

  it('adopt is idempotent by (source, sourceId) and never overwrites without refresh', async () => {
    const { repos } = await setup()
    const d: FoodDraft = { ...drafts.oats, source: 'starter', sourceId: 'oats' } as FoodDraft
    const a = await repos.foods.adopt(d)
    const b = await repos.foods.adopt({ ...d, nutrients: { ...d.nutrients, kcal: 999 } })
    expect(b.id).toBe(a.id)
    expect(b.nutrients.kcal).toBe(375)
    const c = await repos.foods.adopt({ ...d, nutrients: { ...d.nutrients, kcal: 380 } }, { refresh: true })
    expect(c.id).toBe(a.id)
    expect(c.nutrients.kcal).toBe(380)
    expect(await repos.foods.count()).toBe(1)
  })

  it("adopt returns the user's own food when the barcode is already known", async () => {
    const { repos } = await setup()
    const mine = await repos.foods.create({ ...drafts.bar, barcode: '4006381333931' } as FoodDraft)
    const off = await repos.foods.adopt({ ...drafts.bar, source: 'off', sourceId: '4006381333931', barcode: '4006381333931', name: 'Bar (OFF)' } as FoodDraft)
    expect(off.id).toBe(mine.id)
  })

  it('byBarcode prefers custom over off over starter', async () => {
    const { repos } = await setup()
    await repos.foods.create({ ...drafts.bar, source: 'starter', sourceId: 's', barcode: '5449000000996', name: 'S' } as FoodDraft)
    await repos.foods.create({ ...drafts.bar, source: 'off', sourceId: 'o', barcode: '5449000000996', name: 'O' } as FoodDraft)
    expect((await repos.foods.byBarcode('5449000000996'))?.name).toBe('O')
    await repos.foods.create({ ...drafts.bar, barcode: '5449000000996', name: 'Mine' } as FoodDraft)
    expect((await repos.foods.byBarcode('5449000000996'))?.name).toBe('Mine')
  })

  it('updates, favourites and soft-deletes', async () => {
    const { repos } = await setup()
    const f = await repos.foods.create(drafts.oats as FoodDraft)
    const u = await repos.foods.update(f.id, { name: 'Porridge oats', nutrients: { ...f.nutrients, kcal: 380 } })
    expect(u.name).toBe('Porridge oats')
    expect(u.provenance.edited).toBe(true)
    await repos.foods.setFavorite(f.id, true)
    expect((await repos.foods.list({ favoritesOnly: true })).map((x) => x.id)).toEqual([f.id])
    expect(await repos.foods.remove(f.id)).toBe(true)
    expect(await repos.foods.get(f.id)).toBeNull()
    expect(await repos.foods.remove(f.id)).toBe(false)
    await expect(repos.foods.update(f.id, { name: 'x' })).rejects.toBeInstanceOf(FoodError)
  })

  it('candidates narrow by all tokens and tolerate a typo', async () => {
    const { repos } = await setup()
    await repos.foods.adoptMany([
      { ...drafts.oats, name: 'Rolled oats' }, { ...drafts.oats, name: 'Oat milk' }, { ...drafts.milk, name: 'Banana' }, { ...drafts.milk, name: 'Cheddar' },
    ] as FoodDraft[])
    expect((await repos.foods.candidates('rolled oats')).map((f) => f.name)).toEqual(['Rolled oats'])
    expect((await repos.foods.candidates('oat')).map((f) => f.name).sort()).toEqual(['Oat milk', 'Rolled oats'])
    expect((await repos.foods.candidates('bananna')).map((f) => f.name)).toContain('Banana')
    expect(await repos.foods.candidates('')).toEqual([])
  })

  it('matches accents and plurals', async () => {
    const { repos } = await setup()
    await repos.foods.create({ ...drafts.oats, name: 'Crème fraîche' } as FoodDraft)
    await repos.foods.create({ ...drafts.oats, name: 'Tomatoes' } as FoodDraft)
    expect((await repos.foods.candidates('creme fraiche')).map((f) => f.name)).toEqual(['Crème fraîche'])
    expect((await repos.foods.candidates('tomato')).map((f) => f.name)).toEqual(['Tomatoes'])
  })
})

describe('FoodRepo: ids and database foods', () => {
  it('foods from a source get the same id on every device', async () => {
    const a = await setup()
    const b = await setup()
    const d: FoodDraft = { ...drafts.oats, source: 'off', sourceId: '3017620422003', barcode: '3017620422003' }
    expect((await a.repos.foods.adopt(d)).id).toBe('off:3017620422003')
    expect((await b.repos.foods.adopt(d)).id).toBe('off:3017620422003')
    expect((await a.repos.foods.create(drafts.oats)).id).toMatch(/^f_/)
  })

  it('keeps a database food whose energy does not match its macros, and records a warning', async () => {
    const { repos } = await setup()
    const f = await repos.foods.adopt({ ...drafts.oats, source: 'off', sourceId: '12345670', barcode: '12345670', nutrients: { ...drafts.oats.nutrients, kcal: 120 } })
    expect(f.nutrients.kcal).toBe(120)
    expect(f.provenance.warnings).toEqual(['kcal_macro_mismatch'])
  })

  it('still refuses physically impossible database foods', async () => {
    const { repos } = await setup()
    await expect(repos.foods.adopt({ ...drafts.oats, source: 'off', sourceId: '12345670', nutrients: { ...drafts.oats.nutrients, kcal: 5000 } })).rejects.toBeInstanceOf(FoodError)
  })
})
