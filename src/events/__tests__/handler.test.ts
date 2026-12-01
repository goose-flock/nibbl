// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { EVENT_MEAL_COOKED, type RunCompletedEvent, type SessionFinishedEvent } from '@goose/flock-events'
import { defaultTrainingAdjust, handleFlockEvent, runToSession } from '../index'
import { setup } from '../../data/__tests__/helpers'

const NOW = new Date(2025, 5, 10, 18, 30).getTime()
const ev = (id: string, p: Partial<SessionFinishedEvent> = {}): SessionFinishedEvent => ({
  v: 1, type: 'repr.session.finished', id, source: 'repr', issuedAt: NOW,
  sessionId: 'sess-1', date: '2025-06-10', startedAt: NOW - 3_600_000, completedAt: NOW, durationMin: 60, kind: 'strength', avgRpe: 7.5, ...p,
})

/** A runr run of 5.2 km in 30 minutes, started at `startedAt`. */
const run = (runId: string, startedAt = NOW - 2_400_000, o: { distanceM?: number; movingSec?: number } = {}): RunCompletedEvent => ({
  v: 1, type: 'runr.run.completed', id: `runr:run:${runId}`, source: 'runr', issuedAt: NOW,
  session: {
    source: 'runr', externalId: runId, name: 'Easy run', startedAt, durationSec: o.movingSec ?? 1800,
    exercises: [{ exerciseId: 'run', sets: [{ distanceM: o.distanceM ?? 5200, durationSec: o.movingSec ?? 1800 }] }],
  },
  run: {
    id: runId, distanceM: o.distanceM ?? 5200, movingSec: o.movingSec ?? 1800, elapsedSec: (o.movingSec ?? 1800) + 60, avgPaceSecPerKm: 346,
    elevationGainM: null, avgHeartRate: null, caloriesKcal: 999, splits: [],
  },
})

async function ready() {
  const c = await setup(NOW)
  await c.repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
  await c.repos.settings.set('profile', { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 'moderate' })
  return c
}

describe('handleFlockEvent', () => {
  it('turns a finished Repr session into a target adjustment for that day', async () => {
    const { repos } = await ready()
    const r = await handleFlockEvent(repos, ev('e1'), { now: NOW })
    expect(r).toMatchObject({ status: 'applied', kcal: 160, date: '2025-06-10' }) // 80 kg from the profile
    const t = await repos.targets.effective('2025-06-10')
    expect(t.total).toEqual({ kcal: 2360, protein_g: 140, carbs_g: 270, fat_g: 74, water_ml: 3000 })
    expect(t.adjustments[0]).toMatchObject({ source: 'repr', sourceRef: 'sess-1' })
    expect(t.adjustments[0].reason).toMatch(/160|burned/)
    expect((await repos.targets.effective('2025-06-11')).total?.kcal).toBe(2200)
  })

  it('applies a re-delivered event once', async () => {
    const { repos } = await ready()
    expect((await handleFlockEvent(repos, ev('e1'), { now: NOW })).status).toBe('applied')
    expect(await handleFlockEvent(repos, ev('e1'), { now: NOW })).toEqual({ status: 'duplicate' })
    expect((await repos.targets.adjustmentsFor('2025-06-10'))).toHaveLength(1)
  })

  it('an edited session (new event, same session id) replaces its adjustment instead of adding', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, ev('e1'), { now: NOW })
    const r = await handleFlockEvent(repos, ev('e2', { durationMin: 90 }), { now: NOW })
    expect(r).toMatchObject({ status: 'applied', kcal: 240 })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
    expect((await repos.targets.effective('2025-06-10')).total?.kcal).toBe(2440)
  })

  it('an edit that no longer qualifies removes the earlier adjustment', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, ev('e1'), { now: NOW })
    const r = await handleFlockEvent(repos, ev('e2', { feel: 'pain' }), { now: NOW })
    expect(r).toEqual({ status: 'ignored', reason: 'pain' })
    expect((await repos.targets.effective('2025-06-10')).total?.kcal).toBe(2200)
  })

  it('two sessions in a day add up until the daily cap', async () => {
    const { repos } = await ready()
    const heavy = { kind: 'conditioning' as const, avgRpe: 9, durationMin: 120 }
    const a = await handleFlockEvent(repos, ev('e1', { sessionId: 'a', ...heavy }), { now: NOW })
    const b = await handleFlockEvent(repos, ev('e2', { sessionId: 'b', ...heavy }), { now: NOW })
    expect(a).toMatchObject({ kcal: 600 })
    expect(b).toMatchObject({ kcal: 200 }) // 800 per day - 600
    expect((await repos.targets.effective('2025-06-10')).adjustedBy.kcal).toBe(800)
  })

  it('respects the user switching training adjustments off, and a custom share', async () => {
    const { repos } = await ready()
    await repos.settings.set('trainingAdjust', { enabled: false, eatBackPct: 0.5 })
    expect(await handleFlockEvent(repos, ev('e1'), { now: NOW })).toEqual({ status: 'ignored', reason: 'disabled' })
    await repos.settings.set('trainingAdjust', { enabled: true, eatBackPct: 1 })
    expect(await handleFlockEvent(repos, ev('e2', { sessionId: 'other' }), { now: NOW })).toMatchObject({ status: 'applied', kcal: 320 })
  })

  it('works before the user has set any target (the adjustment waits for the base)', async () => {
    const { repos } = await setup(NOW)
    expect((await handleFlockEvent(repos, ev('e1'), { now: NOW })).status).toBe('applied')
    expect((await repos.targets.effective('2025-06-10')).total).toBeNull()
    await repos.targets.setBase({ kcal: 2000, protein_g: 100, carbs_g: 200, fat_g: 60, water_ml: 2000 }, '2025-06-01')
    expect((await repos.targets.effective('2025-06-10')).total?.kcal).toBe(2140) // default 70 kg: 140
  })

  it('ignores unknown and not-yet-handled event types and logs them, rejects garbage without throwing', async () => {
    const { repos } = await ready()
    const other = { v: 1, type: 'recpy.recipe.cooked', id: 'x1', source: 'recpy', issuedAt: NOW }
    expect(await handleFlockEvent(repos, other, { now: NOW })).toEqual({ status: 'ignored', reason: 'unknown_type' })
    expect((await repos.inbox.get('x1'))?.status).toBe('ignored')
    for (const garbage of [null, 5, 'x', {}, { id: 'y', type: 'repr.session.finished' }, { ...ev('z'), v: 2 }]) {
      expect((await handleFlockEvent(repos, garbage, { now: NOW })).status).toBe('rejected')
    }
    const bad = await handleFlockEvent(repos, ev('bad', { durationMin: -3 }), { now: NOW })
    expect(bad).toMatchObject({ status: 'rejected' })
    expect((await repos.inbox.get('bad'))?.status).toBe('rejected')
    // The old Nibbl 1 handoff and the nested envelope are gone: they are not flock events any more.
    const nested = { id: 'n1', type: 'repr.session.finished', version: 1, occurredAt: NOW, source: 'repr', payload: {} }
    expect((await handleFlockEvent(repos, nested, { now: NOW })).status).toBe('rejected')
  })

  it('recpy.meal_cooked is logged as a diary entry (details in meal.test.ts)', async () => {
    const { repos } = await ready()
    const meal = {
      v: 1, type: EVENT_MEAL_COOKED, id: 'recpy:cook:1', source: 'recpy', issuedAt: NOW, sourceRef: 'recpy:cook:1', recipeId: 'r1', title: 'Goulash',
      eatenAt: NOW, meal: 'dinner', servingsEaten: 1, recipeServings: 4,
      perServing: { kcal: 500, proteinG: 30, carbG: 40, fatG: 20 }, portion: { kcal: 500, proteinG: 30, carbG: 40, fatG: 20 },
      uncertainty: { basis: 'ingredients', confidence: 'fair', relativeError: 0.2, kcalLow: 400, kcalHigh: 600, coverage: 1, unmatched: [], notes: [] },
      suggest: { kcal: 500, kcalLow: 400, kcalHigh: 600, prefill: true },
    }
    expect(await handleFlockEvent(repos, meal, { now: NOW })).toMatchObject({ status: 'logged', kcal: 500, updated: false })
    expect((await repos.inbox.get('recpy:cook:1'))?.status).toBe('applied')
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(0)
  })

  it('does not apply sessions from long ago', async () => {
    const { repos } = await ready()
    expect(await handleFlockEvent(repos, ev('e1', { date: '2025-05-01' }), { now: NOW })).toEqual({ status: 'ignored', reason: 'stale' })
  })

  it('a runr run gives one adjustment of source runr, on the local day it started, and ignores runr\'s own calorie guess', async () => {
    const { repos } = await ready()
    const e = run('run-1')
    expect(runToSession(e)).toMatchObject({ sessionId: 'run-1', kind: 'run', durationMin: 30, distanceM: 5200, title: 'Easy run, 5.2 km', date: '2025-06-10' })
    expect(runToSession(e).measuredKcal).toBeUndefined() // caloriesKcal: 999 is runr's estimate, not a measurement
    const r = await handleFlockEvent(repos, e, { now: NOW })
    expect(r).toMatchObject({ status: 'applied', kcal: 200, date: '2025-06-10' }) // 80 kg, 10.4 km/h
    const adj = (await repos.targets.adjustmentsFor('2025-06-10'))[0]
    expect(adj).toMatchObject({ source: 'runr', sourceRef: 'run-1' })
    expect(adj.reason).toMatch(/Easy run, 5\.2 km/)
    expect(await handleFlockEvent(repos, e, { now: NOW })).toEqual({ status: 'duplicate' })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
  })

  it('a runr run started late in the evening belongs to the day it started on', async () => {
    const { repos } = await ready()
    const late = new Date(2025, 5, 9, 23, 40).getTime()
    expect(runToSession(run('late', late)).date).toBe('2025-06-09')
    expect(await handleFlockEvent(repos, run('late', late), { now: NOW })).toMatchObject({ status: 'applied', date: '2025-06-09' })
  })

  it('a Repr run with origin runr, after the runr event, is a duplicate (one run, counted once)', async () => {
    const { repos } = await ready()
    await handleFlockEvent(repos, run('run-1'), { now: NOW })
    const viaRepr = ev('e9', { sessionId: 'repr-run-9', kind: 'run', distanceM: 5200, durationMin: 30, startedAt: NOW - 9_000_000, origin: { source: 'runr', externalId: 'run-1' } })
    expect(await handleFlockEvent(repos, viaRepr, { now: NOW })).toEqual({ status: 'duplicate' })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
  })

  it('without origin, a Repr run within 120 s of a runr run is a duplicate; 3 minutes apart it is not', async () => {
    const { repos } = await ready()
    const start = NOW - 2_400_000
    await handleFlockEvent(repos, run('run-1', start), { now: NOW })
    const near = ev('e1', { sessionId: 'rr-1', kind: 'run', distanceM: 5200, durationMin: 30, startedAt: start + 90_000 })
    expect(await handleFlockEvent(repos, near, { now: NOW })).toEqual({ status: 'duplicate' })
    const far = ev('e2', { sessionId: 'rr-2', kind: 'run', distanceM: 5200, durationMin: 30, startedAt: start + 180_000 })
    expect(await handleFlockEvent(repos, far, { now: NOW })).toMatchObject({ status: 'applied' })
    // a strength session at the same time is never the run
    const strength = ev('e3', { sessionId: 'rr-3', kind: 'strength', startedAt: start })
    expect(await handleFlockEvent(repos, strength, { now: NOW })).toMatchObject({ status: 'applied' })
  })

  it('the other order: the Repr run arrives first, then runr reports it: counted once', async () => {
    const { repos } = await ready()
    const start = NOW - 2_400_000
    const viaRepr = ev('e1', { sessionId: 'rr-1', kind: 'run', distanceM: 5200, durationMin: 30, startedAt: start, origin: { source: 'runr', externalId: 'run-1' } })
    expect(await handleFlockEvent(repos, viaRepr, { now: NOW })).toMatchObject({ status: 'applied' })
    expect(await handleFlockEvent(repos, run('run-1', start + 5_000), { now: NOW })).toEqual({ status: 'duplicate' })
    expect(await repos.targets.adjustmentsFor('2025-06-10')).toHaveLength(1)
    const plain = ev('e2', { sessionId: 'rr-2', kind: 'run', distanceM: 5200, durationMin: 30, startedAt: start })
    await handleFlockEvent(repos, plain, { now: NOW })
    expect(await handleFlockEvent(repos, run('run-2', start + 60_000), { now: NOW })).toEqual({ status: 'duplicate' })
  })

  it('two different runs on one day both count, up to the day cap shared with Repr sessions', async () => {
    const { repos } = await ready()
    const a = await handleFlockEvent(repos, run('run-a', NOW - 20_000_000, { distanceM: 21000, movingSec: 7200 }), { now: NOW })
    const b = await handleFlockEvent(repos, run('run-b', NOW - 2_400_000, { distanceM: 21000, movingSec: 7200 }), { now: NOW })
    const c = await handleFlockEvent(repos, ev('e5', { sessionId: 'lift', durationMin: 90 }), { now: NOW })
    expect(a).toMatchObject({ status: 'applied', kcal: 600 })
    expect(b).toMatchObject({ status: 'applied', kcal: 200 })
    expect(c).toEqual({ status: 'ignored', reason: 'day_cap_reached' })
  })

  it('a runr run counts as a Repr one when the setting is off: ignored, disabled', async () => {
    const { repos } = await ready()
    await repos.settings.set('trainingAdjust', { enabled: false, eatBackPct: 0.5 })
    expect(await handleFlockEvent(repos, run('run-1'), { now: NOW })).toEqual({ status: 'ignored', reason: 'disabled' })
  })

  it('without a stored setting, training adds to target except on the fat-loss goal', async () => {
    expect(defaultTrainingAdjust('fat_loss').enabled).toBe(false)
    for (const g of ['maintain', 'muscle_gain', 'performance'] as const) expect(defaultTrainingAdjust(g).enabled).toBe(true)
    expect(defaultTrainingAdjust().enabled).toBe(true)
    expect(defaultTrainingAdjust(null).eatBackPct).toBe(0.5)
    const { repos } = await ready()
    await repos.settings.set('profile', { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 'moderate', goal: 'fat_loss' })
    expect(await handleFlockEvent(repos, ev('e1'), { now: NOW })).toEqual({ status: 'ignored', reason: 'disabled' })
    // the user's own choice wins over the default
    await repos.settings.set('trainingAdjust', { enabled: true, eatBackPct: 0.5 })
    expect(await handleFlockEvent(repos, ev('e2', { sessionId: 'other' }), { now: NOW })).toMatchObject({ status: 'applied' })
  })

  it('the adjusted target feeds "what can I still eat"', async () => {
    const { repos } = await ready()
    const { remaining } = await import('../../domain/targets')
    const before = remaining((await repos.targets.effective('2025-06-10')).total!, await repos.entries.totals('2025-06-10'), 0)
    await handleFlockEvent(repos, ev('e1'), { now: NOW })
    const after = remaining((await repos.targets.effective('2025-06-10')).total!, await repos.entries.totals('2025-06-10'), 0)
    expect(after.kcal - before.kcal).toBe(160)
    expect(after.water_ml - before.water_ml).toBe(500)
  })
})

describe('handleFlockEvent: settings', () => {
  it('fills missing keys of a partial trainingAdjust setting from the defaults', async () => {
    const { repos } = await setup(NOW)
    await repos.settings.set('trainingAdjust', { eatBackPct: 1 } as never)
    expect(await handleFlockEvent(repos, ev('e1'), { now: NOW })).toMatchObject({ status: 'applied', kcal: 280 }) // 70 kg default, enabled by default
  })
})
