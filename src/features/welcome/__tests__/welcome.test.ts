// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { drafts, setup } from '../../../data/__tests__/helpers'
import { emptyEstimate, withUnits, type EstimateForm } from '../../targets/model'
import { GOALS, askFor, markWelcomed, needsWelcome, proposalOf, saveWelcome } from '../model'
import { loadToday } from '../../today/load'

const woman: EstimateForm = { sex: 'female', age: '35', height: '168', heightIn: '', weight: '82', imperial: false, pace: 'steady', activity: 'light' }

describe('the first run is shown once, and only to a phone with no data', () => {
  it('a fresh phone needs it; once marked (or skipped) it never comes back', async () => {
    const { repos } = await setup()
    expect(await needsWelcome(repos)).toBe(true)
    expect(await needsWelcome(repos)).toBe(true) // asking does not mark it
    await markWelcomed(repos)
    expect(await needsWelcome(repos)).toBe(false)
  })

  it('an existing user (a target, a profile or a diary) never sees it and is marked done', async () => {
    const a = await setup()
    await a.repos.targets.setBase({ kcal: 2000, protein_g: 100, carbs_g: 250, fat_g: 65, water_ml: 2000 }, '2025-06-01')
    expect(await needsWelcome(a.repos)).toBe(false)
    expect(await a.repos.settings.get('welcomed')).toBe(true)

    const b = await setup()
    await b.repos.settings.set('profile', { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 'light' })
    expect(await needsWelcome(b.repos)).toBe(false)

    const d = await setup()
    await d.repos.settings.set('waterUnit', 'oz')
    expect(await needsWelcome(d.repos)).toBe(false)

    const c = await setup()
    const food = await c.repos.foods.create(drafts.oats)
    await c.repos.entries.logFood({ food, quantity: 40, date: '2025-06-10', slot: 'breakfast' })
    expect(await needsWelcome(c.repos)).toBe(false)
  })

  it('skipping leaves no target: Today says "No target yet"', async () => {
    const { repos } = await setup()
    await markWelcomed(repos)
    const v = await loadToday(repos, { date: '2025-06-10', now: new Date(2025, 5, 10, 12).getTime() })
    expect(v.hero.askTarget).toBe(true)
    expect(v.hero.line).toBe('No target yet.')
  })
})

describe('step 1 starts with nothing chosen; step 2 makes the target', () => {
  it('offers Lose, Keep and Gain, and no estimate without a goal or details', () => {
    expect(GOALS.map((g) => g.label)).toEqual(['Lose', 'Keep', 'Gain'])
    expect(proposalOf(emptyEstimate(), 'lose', null)).toBeNull()
  })

  it('the estimate becomes the target, saved from today with the goal and the profile', async () => {
    const { repos, t0 } = await setup()
    const p = proposalOf(woman, 'lose', null)!
    expect(p.typed).toBe(false)
    expect(p.target.kcal).toBeGreaterThanOrEqual(1200)
    expect(askFor(p, woman)).toBeNull()
    await saveWelcome(repos, { form: woman, goal: 'lose', proposal: p, now: t0 })
    const v = await loadToday(repos, { now: t0 })
    expect(v.target.total?.kcal).toBe(p.target.kcal)
    expect(v.hero.askTarget).toBe(false)
    expect(await repos.settings.get('goal')).toBe('fat_loss')
    expect((await repos.settings.get('profile'))?.weightKg).toBe(82)
  })

  it('pounds and feet make the same estimate', () => {
    const metric = proposalOf(woman, 'keep', null)!
    const imperial = proposalOf(withUnits(woman, true), 'keep', null)!
    expect(Math.abs(imperial.target.kcal - metric.target.kcal)).toBeLessThanOrEqual(50)
  })
})

describe('below the safe minimum: warn and ask, never block', () => {
  it('a typed 1,000 asks with 1,200 for a woman, 1,500 for a man, and 1,200 is fine', () => {
    const low = proposalOf(woman, 'lose', 1000)!
    expect(low.typed).toBe(true)
    expect(low.target.kcal).toBe(1000)
    expect(askFor(low, woman)).toMatchObject({ title: 'Are you sure?', floor: 1200 })
    expect(askFor(proposalOf(woman, 'lose', 1200)!, woman)).toBeNull()
    const man: EstimateForm = { ...woman, sex: 'male', weight: '90', height: '182' }
    expect(askFor(proposalOf(man, 'lose', 1400)!, man)?.floor).toBe(1500)
    expect(askFor(proposalOf(man, 'lose', 1500)!, man)).toBeNull()
  })

  it('"Set it anyway" still saves the low target, as a manual one', async () => {
    const { repos, t0 } = await setup()
    const p = proposalOf(woman, 'lose', 1000)!
    await saveWelcome(repos, { form: woman, goal: 'lose', proposal: p, now: t0 })
    const v = await loadToday(repos, { now: t0 })
    expect(v.target.total?.kcal).toBe(1000)
    expect((await repos.targets.listBases())[0].source).toBe('manual')
  })
})
