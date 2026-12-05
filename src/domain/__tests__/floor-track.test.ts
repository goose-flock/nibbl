// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { estimateTarget, type Profile } from '../estimate'
import { isBelowFloor, safeFloorKcal } from '../floor'
import { dayVerdict, LATE_HOUR, phaseOf, weekTally, type DayFacts } from '../track'

describe('the safe minimum', () => {
  it('is 1,200 for women, 1,500 for men and 1,200 when the sex is unknown', () => {
    expect(safeFloorKcal('female')).toBe(1200)
    expect(safeFloorKcal('male')).toBe(1500)
    expect(safeFloorKcal(null)).toBe(1200)
    expect(safeFloorKcal(undefined)).toBe(1200)
    expect(safeFloorKcal()).toBe(1200)
  })
  it('knows below from at or above; zero is not an energy figure', () => {
    expect(isBelowFloor(1199, 1200)).toBe(true)
    expect(isBelowFloor(1200, 1200)).toBe(false)
    expect(isBelowFloor(0, 1200)).toBe(false)
  })
  it('the auto estimate never recommends under it (men: 1,500)', () => {
    const small: Profile = { sex: 'male', age: 80, heightCm: 150, weightKg: 45, activityLevel: 'sedentary' }
    expect(estimateTarget(small, 'fat_loss', 'precise').kcal).toBe(1500)
    expect(estimateTarget({ ...small, sex: 'female' }, 'fat_loss', 'precise').kcal).toBe(1200)
  })
})

const facts = (o: Partial<DayFacts>): DayFacts => ({ goal: 'fat_loss', kcal: 1800, atLeast: false, target: 2000, floor: 1500, phase: 'closed', ...o })

describe('a day on track', () => {
  it('lose: at or under the target, above the floor', () => {
    expect(dayVerdict(facts({}))).toBe('on_track')
    expect(dayVerdict(facts({ kcal: 2000 }))).toBe('on_track')
    expect(dayVerdict(facts({ kcal: 1500 }))).toBe('on_track')
    expect(dayVerdict(facts({ kcal: 2100 }))).toBe('neutral')
  })
  it('keep: within 10 % of the target either way', () => {
    expect(dayVerdict(facts({ goal: 'maintain', kcal: 1850 }))).toBe('on_track')
    expect(dayVerdict(facts({ goal: 'maintain', kcal: 2150 }))).toBe('on_track')
    expect(dayVerdict(facts({ goal: 'maintain', kcal: 1700 }))).toBe('neutral')
    expect(dayVerdict(facts({ goal: null, kcal: 2250 }))).toBe('neutral')
  })
  it('gain: 10 % under to 20 % over', () => {
    expect(dayVerdict(facts({ goal: 'muscle_gain', kcal: 2350 }))).toBe('on_track')
    expect(dayVerdict(facts({ goal: 'performance', kcal: 1850 }))).toBe('on_track')
    expect(dayVerdict(facts({ goal: 'muscle_gain', kcal: 1600 }))).toBe('neutral')
    expect(dayVerdict(facts({ goal: 'muscle_gain', kcal: 2500 }))).toBe('neutral')
  })
  it('is not judged without entries, without a target, on a lower bound, or while the day is open', () => {
    expect(dayVerdict(facts({ kcal: null }))).toBe('neutral')
    expect(dayVerdict(facts({ target: null }))).toBe('neutral')
    expect(dayVerdict(facts({ atLeast: true }))).toBe('neutral')
  })
  it('today before the evening: "on track so far" may show, the safe-minimum note may not', () => {
    expect(dayVerdict(facts({ phase: 'open' }))).toBe('on_track')
    expect(dayVerdict(facts({ phase: 'open', kcal: 400 }))).toBe('neutral')
    expect(dayVerdict(facts({ phase: 'late', kcal: 400 }))).toBe('below_floor')
  })
  it('phaseOf: a clearly low afternoon counts as late, a low morning does not', () => {
    const at = (h: number) => new Date(2025, 5, 10, h, 0).getTime()
    expect(phaseOf('2025-06-10', '2025-06-10', at(9), true)).toBe('open')
    expect(phaseOf('2025-06-10', '2025-06-10', at(16), true)).toBe('late')
    expect(phaseOf('2025-06-10', '2025-06-10', at(16), false)).toBe('open')
  })
})

describe('never praise below the safe minimum', () => {
  it('a finished day under the floor is below_floor for every goal and any target, never on_track', () => {
    for (const goal of ['fat_loss', 'maintain', 'muscle_gain', 'performance', null] as const) {
      for (const target of [900, 1200, 1400, 1500, 2000, 3000, null]) {
        for (const kcal of [1, 600, 1100, 1299, 1499]) {
          const v = dayVerdict(facts({ goal, kcal, target }))
          expect(v, `${goal} ${kcal}/${target}`).toBe('below_floor')
        }
      }
    }
  })
  it('exactly the floor is fine; the same figure for a woman (floor 1,200) is on track', () => {
    expect(dayVerdict(facts({ kcal: 1500 }))).toBe('on_track')
    expect(dayVerdict(facts({ kcal: 1300, floor: 1200 }))).toBe('on_track')
    expect(dayVerdict(facts({ kcal: 1300, floor: 1500 }))).toBe('below_floor')
  })
  it('the note can show late today, never on a morning', () => {
    expect(dayVerdict(facts({ kcal: 300, phase: 'late' }))).toBe('below_floor')
    expect(dayVerdict(facts({ kcal: 300, phase: 'open' }))).toBe('neutral')
  })
  it('a lower-bound figure is not judged either way', () => {
    expect(dayVerdict(facts({ kcal: 300, atLeast: true }))).toBe('neutral')
  })
})

describe('phases of a day', () => {
  const at = (h: number) => new Date(2025, 5, 10, h, 0).getTime()
  it('past days are closed, today is open until the evening, then late; the future is open', () => {
    expect(phaseOf('2025-06-09', '2025-06-10', at(8))).toBe('closed')
    expect(phaseOf('2025-06-10', '2025-06-10', at(LATE_HOUR - 1))).toBe('open')
    expect(phaseOf('2025-06-10', '2025-06-10', at(LATE_HOUR))).toBe('late')
    expect(phaseOf('2025-06-11', '2025-06-10', at(22))).toBe('open')
  })
})

describe('the week tally', () => {
  const d = (kcal: number | null, target: number | null = 2000, atLeast = false) => ({ kcal, atLeast, target })
  it('counts on-track days of the logged ones; below-floor days are logged, never on track', () => {
    const t = weekTally([d(1900), d(1800), d(2400), d(900), d(null), d(1999), d(1100)], 'fat_loss', 1200)
    expect(t).toEqual({ logged: 6, onTrack: 3, belowFloor: 2 })
  })
  it('a week of eating far below the floor has nothing on track', () => {
    expect(weekTally([d(800), d(700), d(900)], 'fat_loss', 1200)).toEqual({ logged: 3, onTrack: 0, belowFloor: 3 })
  })
})
