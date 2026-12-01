// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { EVENT_MEAL_COOKED } from '@goose/flock-events'
import { handleFlockEvent } from '../index'
import { setup } from '../../data/__tests__/helpers'

const NOW = new Date(2025, 5, 10, 18, 30).getTime()
const DAY = 86_400_000

const meal = (id: string, o: Record<string, unknown> = {}, suggest: Record<string, unknown> = {}) => ({
  v: 1, type: EVENT_MEAL_COOKED, id, source: 'recpy', issuedAt: NOW, sourceRef: 'recpy:cook:1', recipeId: 'r1', title: 'Goulash',
  eatenAt: NOW, meal: 'dinner', servingsEaten: 1.5, recipeServings: 4,
  perServing: { kcal: 400, proteinG: 24, carbG: 32, fatG: 16 }, portion: { kcal: 600, proteinG: 36, carbG: 48, fatG: 24 },
  uncertainty: { basis: 'ingredients', confidence: 'fair', relativeError: 0.2, kcalLow: 480, kcalHigh: 720, coverage: 1, unmatched: [], notes: [] },
  suggest: { kcal: 600, kcalLow: 480, kcalHigh: 720, prefill: true, ...suggest },
  ...o,
})

describe('recpy.meal_cooked', () => {
  it('logs one entry with the nutrients mapped and the range in the note', async () => {
    const { repos } = await setup(NOW)
    const r = await handleFlockEvent(repos, meal('m1'), { now: NOW })
    expect(r).toMatchObject({ status: 'logged', kcal: 600, date: '2025-06-10', updated: false })
    const e = await repos.entries.byExternal('event', 'recpy:cook:1')
    expect(e).toMatchObject({ name: 'Goulash', slot: 'dinner', date: '2025-06-10', quantity: 1.5, unit: 'serving', source: 'event' })
    expect(e?.nutrients).toMatchObject({ kcal: 600, protein_g: 36, carbs_g: 48, fat_g: 24, fiber_g: null })
    expect(e?.note).toBe('Estimate from Recpy: about 600 kcal (480 to 720)')
    expect((await repos.inbox.get('m1'))?.status).toBe('applied')
  })

  it('ignores a meal with no estimate (prefill false) and logs nothing', async () => {
    const { repos } = await setup(NOW)
    expect(await handleFlockEvent(repos, meal('m1', {}, { prefill: false }), { now: NOW })).toEqual({ status: 'ignored', reason: 'no_estimate' })
    expect(await repos.entries.listByDate('2025-06-10')).toHaveLength(0)
    expect((await repos.inbox.get('m1'))?.result).toMatchObject({ reason: 'no_estimate' })
  })

  it('a re-send with the same sourceRef and a new id updates the entry in place', async () => {
    const { repos } = await setup(NOW)
    await handleFlockEvent(repos, meal('m1'), { now: NOW })
    const again = meal('m2', { servingsEaten: 2, portion: { kcal: 800, proteinG: 48, carbG: 64, fatG: 32 } }, { kcal: 800, kcalLow: 640, kcalHigh: 960 })
    expect(await handleFlockEvent(repos, again, { now: NOW })).toMatchObject({ status: 'logged', kcal: 800, updated: true })
    const day = await repos.entries.listByDate('2025-06-10')
    expect(day).toHaveLength(1)
    expect(day[0]).toMatchObject({ quantity: 2, note: 'Estimate from Recpy: about 800 kcal (640 to 960)' })
    expect(day[0].nutrients.kcal).toBe(800)
  })

  it('the same event id twice is a duplicate', async () => {
    const { repos } = await setup(NOW)
    await handleFlockEvent(repos, meal('m1'), { now: NOW })
    expect(await handleFlockEvent(repos, meal('m1'), { now: NOW })).toEqual({ status: 'duplicate' })
    expect(await repos.entries.listByDate('2025-06-10')).toHaveLength(1)
  })

  it('a stale meal is ignored, a meal from yesterday is logged', async () => {
    const { repos } = await setup(NOW)
    expect(await handleFlockEvent(repos, meal('old', { eatenAt: NOW - 3 * DAY, sourceRef: 'recpy:cook:old' }), { now: NOW })).toEqual({ status: 'ignored', reason: 'stale' })
    expect(await repos.entries.byExternal('event', 'recpy:cook:old')).toBeNull()
    expect(await handleFlockEvent(repos, meal('y', { eatenAt: NOW - DAY, sourceRef: 'recpy:cook:y' }), { now: NOW })).toMatchObject({ status: 'logged', date: '2025-06-09' })
  })
})
