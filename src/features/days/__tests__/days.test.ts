// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { drafts, setup } from '../../../data/__tests__/helpers'
import { loadDays } from '../data'
import { dayLabel, dayLetter, dayList, lastSevenDates, signed, targetSteps, thousands, weekModel, type DayInput } from '../model'

const TODAY = '2025-06-10' // a Tuesday
const week = (kcals: (number | null)[], target: number | null = 2350, o: { atLeast?: number[]; targets?: (number | null)[] } = {}): DayInput[] =>
  lastSevenDates(TODAY).map((date, i) => ({ date, kcal: kcals[i], atLeast: (o.atLeast ?? []).includes(i), target: o.targets ? o.targets[i] : target }))

describe('the 7 days, not counting today', () => {
  it('covers the seven days before today, oldest first', () => {
    expect(lastSevenDates(TODAY)).toEqual(['2025-06-03', '2025-06-04', '2025-06-05', '2025-06-06', '2025-06-07', '2025-06-08', '2025-06-09'])
  })

  it('averages the logged days only and says how far from the target, in plain words', () => {
    const m = weekModel(week([2300, 2400, 2250, 2330, 2420, 2310, 2380]))
    expect(m.average).toBeCloseTo(2341.4, 0)
    expect(m.logged).toBe(7)
    expect(m.line).toBe('9 under your target of 2,350.')
    expect(m.loggedLine).toBeNull()
    expect(m.atLeast).toBe(false)
  })

  it('"Logged 6 of 7 days" appears when a day is missing, and the missing day does not count as zero', () => {
    const m = weekModel(week([2000, 2000, null, 2000, 2000, 2000, 2000]))
    expect(m.average).toBe(2000)
    expect(m.loggedLine).toBe('Logged 6 of 7 days')
    expect(m.line).toBe('350 under your target of 2,350.')
    expect(weekModel(week([null, null, null, null, null, null, null]))).toMatchObject({ average: null, line: null, loggedLine: null, logged: 0 })
  })

  it('over target is a plain sentence, never graded; on target says so; no target says nothing', () => {
    expect(weekModel(week([2470, 2470, 2470, 2470, 2470, 2470, 2470])).line).toBe('120 over your target of 2,350.')
    expect(weekModel(week([2350, 2350, 2350, 2350, 2350, 2350, 2350])).line).toBe('On your target of 2,350.')
    expect(weekModel(week([2000, 2000, 2000, 2000, 2000, 2000, 2000], null)).line).toBeNull()
    // no grading count of any kind
    const keys = Object.keys(weekModel(week([2000, 2000, 2000, 2000, 2000, 2000, 2000])))
    expect(keys.join(' ')).not.toMatch(/within|good|bad|grade|streak|score/i)
  })

  it('compares the same days on both sides when a target was set halfway through the week', () => {
    const m = weekModel(week([3000, 3000, 3000, 2000, 2000, 2000, 2000], null, { targets: [null, null, null, 2200, 2200, 2200, 2200] }))
    expect(m.target).toBe(2200)
    expect(m.line).toBe('200 under your target of 2,200.')
    expect(m.average).toBeCloseTo(2428.6, 0)
  })

  it('the effective target differs by day (a training day), so the line steps', () => {
    const days = week([2300, 2300, 2300, 2300, 2300, 2300, 2300], 2350, { targets: [2350, 2350, 2350, 2530, 2350, 2350, 2350] })
    expect(targetSteps(days).map((s) => s.target)).toEqual([2350, 2350, 2350, 2530, 2350, 2350, 2350])
    expect(weekModel(days).max).toBe(2530)
    expect(targetSteps(week([1, 1, 1, 1, 1, 1, 1], null))).toEqual([])
  })

  it('"≥" when a logged day had entries with unknown macros', () => {
    expect(weekModel(week([2000, 2000, 2000, 2000, 2000, 2000, 2000], 2350, { atLeast: [2] })).atLeast).toBe(true)
    // an incomplete day that was not logged cannot exist; an incomplete flag on an empty day is ignored
    expect(weekModel(week([2000, null, 2000, 2000, 2000, 2000, 2000], 2350, { atLeast: [1] })).atLeast).toBe(false)
  })
})

describe('words and numbers', () => {
  it('formats dates, letters, thousands and signed differences', () => {
    expect(dayLabel('2025-11-20')).toBe('Thu 20 Nov')
    expect(dayLetter('2025-06-09')).toBe('Mon')
    expect(thousands(2350)).toBe('2,350')
    expect(thousands(999.6)).toBe('1,000')
    expect(signed(-120)).toBe('−120')
    expect(signed(80)).toBe('+80')
    expect(signed(0.2)).toBe('0')
  })

  it('the day list: days with entries, newest first, with the difference to that day\'s target', () => {
    const days: DayInput[] = [
      { date: '2025-06-08', kcal: 2230, atLeast: false, target: 2350 },
      { date: '2025-06-09', kcal: null, atLeast: false, target: 2350 },
      { date: '2025-06-10', kcal: 2430, atLeast: true, target: 2350 },
      { date: '2025-06-07', kcal: 1900, atLeast: false, target: null },
    ]
    expect(dayList(days)).toEqual([
      { date: '2025-06-10', label: 'Tue 10 Jun', kcal: 2430, atLeast: true, diff: '+80' },
      { date: '2025-06-08', label: 'Sun 8 Jun', kcal: 2230, atLeast: false, diff: '−120' },
      { date: '2025-06-07', label: 'Sat 7 Jun', kcal: 1900, atLeast: false, diff: null },
    ])
    expect(dayList([])).toEqual([])
  })
})

describe('loadDays: the data behind the screen', () => {
  it('reads eaten energy and the effective target per day, adjustments included', async () => {
    const NOW = new Date(2025, 5, 10, 18, 0).getTime()
    const { repos } = await setup(NOW)
    await repos.targets.setBase({ kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75, water_ml: 2500 }, '2025-05-01')
    await repos.targets.adjust({ date: '2025-06-06', source: 'repr', sourceRef: 's1', kcal: 180, reason: 'Training day' })
    const oats = await repos.foods.create(drafts.oats)
    await repos.entries.logFood({ date: '2025-06-06', slot: 'breakfast', food: oats, quantity: 200 }) // 750 kcal
    await repos.entries.logFood({ date: '2025-06-09', slot: 'lunch', food: oats, quantity: 100 }) // 375
    await repos.entries.logFood({ date: '2025-06-10', slot: 'lunch', food: oats, quantity: 100 })
    const days = await loadDays(repos, '2025-06-10')
    expect(days).toHaveLength(30)
    expect(days[0].date).toBe('2025-05-12')
    expect(days.at(-1)?.date).toBe('2025-06-10')
    const d6 = days.find((d) => d.date === '2025-06-06')
    expect(d6).toMatchObject({ kcal: 750, target: 2530, atLeast: false })
    expect(days.find((d) => d.date === '2025-06-07')).toMatchObject({ kcal: null, target: 2350 })
    // before the base target existed there is no target
    expect(days.find((d) => d.date === '2025-05-12')?.target).toBe(2350)
    const m = weekModel(days.filter((d) => lastSevenDates('2025-06-10').includes(d.date)))
    expect(m.logged).toBe(2)
    expect(m.average).toBe(562.5)
    expect(m.line).toBe('1,877 under your target of 2,440.')
    expect(dayList(days).map((r) => r.date)).toEqual(['2025-06-10', '2025-06-09', '2025-06-06'])
  })
})

describe('on track, and never below the safe minimum', () => {
  const judge = { goal: 'fat_loss' as const, floor: 1200 }
  it('the week says "N of M days on track" and counts below-floor days as not on track', () => {
    const m = weekModel(week([1900, 1800, 2400, 900, null, 1999, 1100], 2000), judge)
    expect(m.onTrackLine).toBe('3 of 6 days on track')
    expect(m.belowLine).toBe('2 days below your safe minimum')
  })
  it('without a judge the week has no verdicts; with none on track no "0 of 6"', () => {
    expect(weekModel(week([1900, 1800, 1700, 1900, 1900, 1900, 1900])).onTrackLine).toBeNull()
    expect(weekModel(week([900, 900, 900, 900, 900, 900, 900]), judge).onTrackLine).toBeNull()
  })
  it('an average that is only a lower bound (unknown macros) is not called below the minimum', () => {
    const days = week([900, 900, 900, 900, 900, 900, 900], 2000, { atLeast: [0] })
    expect(weekModel(days, judge).line).not.toMatch(/safe minimum/)
    expect(weekModel(week([900, 900, 900, 900, 900, 900, 900], 2000), judge).line).toMatch(/safe minimum/)
  })
  it('the day list marks finished days; today is never judged; no verdict key without a judge', () => {
    const days = [
      { date: '2025-06-08', kcal: 1900, atLeast: false, target: 2000 },
      { date: '2025-06-09', kcal: 800, atLeast: false, target: 2000 },
      { date: '2025-06-10', kcal: 1900, atLeast: false, target: 2000 },
    ]
    // newest first: today ("on track so far"), yesterday below the floor, the day before on track
    const list = dayList(days, { ...judge, today: '2025-06-10' })
    expect(list.map((r) => r.verdict)).toEqual(['on_track', 'below_floor', 'on_track'])
    expect(list.map((r) => r.soFar)).toEqual([true, false, false])
    expect('verdict' in dayList(days)[0]).toBe(false)
  })
})
