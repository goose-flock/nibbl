// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { decideReprAdjustment, metFor, MAX_PER_DAY_KCAL, MAX_PER_SESSION_KCAL, isValidPayload } from '../repr'
import { DEFAULT_TRAINING_ADJUST, type ReprSessionFinishedPayload } from '../types'

const today = '2025-06-10'
const session = (o: Partial<ReprSessionFinishedPayload> = {}): ReprSessionFinishedPayload => ({
  sessionId: 's1', date: today, startedAt: 0, completedAt: 1, durationMin: 60, kind: 'strength', avgRpe: 7.5, ...o,
})
const decide = (p: ReprSessionFinishedPayload, o: Partial<{ weightKg: number; otherSessionsKcal: number }> = {}, cfg = DEFAULT_TRAINING_ADJUST) =>
  decideReprAdjustment(p, cfg, { today, ...o })

describe('metFor', () => {
  it('scales strength and conditioning with effort', () => {
    expect(metFor({ kind: 'strength', avgRpe: 5, durationMin: 60 })).toBe(3.5)
    expect(metFor({ kind: 'strength', avgRpe: 7.5, durationMin: 60 })).toBe(5)
    expect(metFor({ kind: 'strength', avgRpe: 9, durationMin: 60 })).toBe(6)
    expect(metFor({ kind: 'conditioning', avgRpe: 8, durationMin: 30 })).toBe(8)
    expect(metFor({ kind: 'mobility', durationMin: 30 })).toBe(2.5)
  })
  it('derives run MET from pace and clamps it', () => {
    expect(metFor({ kind: 'run', durationMin: 30, distanceM: 5000 })).toBeCloseTo(1.035 * 10, 1)
    expect(metFor({ kind: 'run', durationMin: 60, distanceM: 4000 })).toBe(6) // walking pace clamps up
    expect(metFor({ kind: 'run', durationMin: 10, distanceM: 4000 })).toBe(14)
    expect(metFor({ kind: 'run', durationMin: 30 })).toBeCloseTo(1.035 * 8, 1)
  })
})

describe('decideReprAdjustment', () => {
  it('keeps the session title in the context for the training line', () => {
    const d = decide(session({ title: 'Easy run, 5.2 km' }), { weightKg: 80 })
    if (!d.apply) throw new Error()
    expect(d.proposal.context).toMatchObject({ title: 'Easy run, 5.2 km' })
  })

  it('adds half of the net burn, with macros and water, for a normal strength session', () => {
    const d = decide(session(), { weightKg: 80 })
    // (5 - 1) x 80 kg x 1 h = 320 kcal burned above resting; half = 160
    expect(d).toMatchObject({ apply: true, proposal: { date: today, kcal: 160, water_ml: 500 } })
    if (!d.apply) throw new Error()
    expect(d.proposal.protein_g).toBe(10) // 25% of 160 kcal = 40 kcal / 4 = 10 g
    expect(d.proposal.carbs_g).toBe(20) // 50%
    expect(d.proposal.fat_g).toBe(4) // 25% / 9
    expect(d.proposal.context).toMatchObject({ kind: 'strength', met: 5, netKcal: 320, measured: false, eatBackPct: 0.5, weightKg: 80, capped: false })
    expect(d.proposal.reason).toMatch(/Training day/)
  })

  it('uses 70 kg when the weight is unknown, the profile weight when known, the config weight first', () => {
    const k = (o: Parameters<typeof decide>[1], cfg = DEFAULT_TRAINING_ADJUST) => {
      const d = decide(session(), o, cfg)
      return d.apply ? d.proposal.kcal : 0
    }
    expect(k({})).toBe(140) // (5-1) x 70 x 1 / 2
    expect(k({ weightKg: 90 })).toBe(180)
    expect(k({ weightKg: 90 }, { ...DEFAULT_TRAINING_ADJUST, weightKg: 60 })).toBe(120)
  })

  it('prefers a measured burn and uses the configured share', () => {
    const d = decide(session({ measuredKcal: 400 }), {}, { enabled: true, eatBackPct: 0.25 })
    expect(d).toMatchObject({ apply: true, proposal: { kcal: 100, context: { measured: true, met: null } } })
  })

  it('caps one session and the whole day', () => {
    const big = decide(session({ kind: 'conditioning', avgRpe: 9, durationMin: 120 }), { weightKg: 100 })
    expect(big).toMatchObject({ apply: true, proposal: { kcal: MAX_PER_SESSION_KCAL, context: { capped: true } } })
    const second = decide(session({ sessionId: 's2' }), { weightKg: 80, otherSessionsKcal: MAX_PER_DAY_KCAL - 100 })
    expect(second).toMatchObject({ apply: true, proposal: { kcal: 100, context: { capped: true } } })
    expect(decide(session({ sessionId: 's3' }), { otherSessionsKcal: MAX_PER_DAY_KCAL })).toEqual({ apply: false, reason: 'day_cap_reached' })
  })

  it('ignores short, small, painful, stale and disabled cases', () => {
    expect(decide(session({ durationMin: 10 }))).toEqual({ apply: false, reason: 'too_short' })
    expect(decide(session({ kind: 'mobility', durationMin: 20 }))).toMatchObject({ apply: false, reason: 'too_small' })
    expect(decide(session({ feel: 'pain' }))).toEqual({ apply: false, reason: 'pain' })
    expect(decide(session({ date: '2025-06-01' }))).toMatchObject({ apply: false, reason: 'stale' })
    expect(decide(session({ date: '2025-06-20' }))).toMatchObject({ apply: false, reason: 'stale' })
    expect(decide(session(), {}, { enabled: false, eatBackPct: 0.5 })).toEqual({ apply: false, reason: 'disabled' })
  })

  it('accepts yesterday and the day before, which is how late syncs arrive', () => {
    expect(decide(session({ date: '2025-06-09' })).apply).toBe(true)
    expect(decide(session({ date: '2025-06-08' })).apply).toBe(true)
    expect(decide(session({ date: '2025-06-07' })).apply).toBe(false)
  })

  it('splits a run toward carbohydrate', () => {
    const d = decide(session({ kind: 'run', durationMin: 45, distanceM: 7000, avgRpe: undefined }), { weightKg: 70 })
    if (!d.apply) throw new Error('should apply')
    expect(d.proposal.carbs_g).toBeGreaterThan(d.proposal.protein_g * 4)
    expect(d.proposal.kcal % 10).toBe(0)
  })

  it('rejects malformed payloads', () => {
    for (const bad of [
      session({ sessionId: '' }), session({ date: 'today' }), session({ durationMin: 0 }), session({ durationMin: 99999 }),
      session({ kind: 'yoga' as never }), session({ avgRpe: 11 }), session({ measuredKcal: -5 }),
    ]) {
      expect(isValidPayload(bad)).toBe(false)
      expect(decide(bad)).toEqual({ apply: false, reason: 'invalid' })
    }
  })

  it('clamps the eat-back share to 0..1', () => {
    const hi = decide(session(), { weightKg: 80 }, { enabled: true, eatBackPct: 5 })
    const lo = decide(session(), { weightKg: 80 }, { enabled: true, eatBackPct: -1 })
    expect(hi).toMatchObject({ apply: true, proposal: { kcal: 320 } })
    expect(lo).toEqual({ apply: false, reason: 'day_cap_reached' })
  })
})
