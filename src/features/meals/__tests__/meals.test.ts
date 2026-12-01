// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { drafts, setup } from '../../../data/__tests__/helpers'
import { mealItemLines, mealLine } from '../model'

describe('saved meals', () => {
  it('rename, favourite and delete work on the repository, and the lines read well', async () => {
    const { repos } = await setup()
    const oats = await repos.foods.create(drafts.oats)
    const milk = await repos.foods.create(drafts.milk)
    const meal = await repos.savedMeals.create('Breakfast', [{ food: oats, quantity: 40 }, { food: milk, quantity: 250 }])
    expect(mealLine(meal)).toBe('2 items · 268 kcal')
    expect(mealItemLines(meal).map((i) => [i.name, i.amount, i.kcal])).toEqual([['Oats', '40 g', '150 kcal'], ['Milk', '250 ml', '118 kcal']])

    await repos.savedMeals.rename(meal.id, '  Usual breakfast ')
    await repos.savedMeals.setFavorite(meal.id, true)
    const renamed = await repos.savedMeals.get(meal.id)
    expect(renamed).toMatchObject({ name: 'Usual breakfast', favorite: true })
    await expect(repos.savedMeals.rename(meal.id, '   ')).rejects.toThrow(/needs a name/)

    expect(mealLine({ items: [meal.items[0]], totals: meal.totals })).toMatch(/^1 item · /)
    expect(await repos.savedMeals.remove(meal.id)).toBe(true)
    expect(await repos.savedMeals.list()).toEqual([])
  })

  it('favourites come first in the list', async () => {
    const { repos } = await setup()
    const oats = await repos.foods.create(drafts.oats)
    const a = await repos.savedMeals.create('Alpha', [{ food: oats, quantity: 40 }])
    const z = await repos.savedMeals.create('Zulu', [{ food: oats, quantity: 40 }])
    await repos.savedMeals.setFavorite(z.id, true)
    expect((await repos.savedMeals.list()).map((m) => m.name)).toEqual(['Zulu', 'Alpha'])
    expect(a.id).not.toBe(z.id)
  })
})
