// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { COPY, dayNote, floorAsk, verdictOfDay, weekBelowLine, weekOnTrackLine } from '../model'
import { loadJudge } from '../load'
import { drafts, setup } from '../../../data/__tests__/helpers'
import { loadToday } from '../../today/load'

describe('the warning when a target is under the safe minimum', () => {
  it('asks under the floor with the honest text and the two answers', () => {
    const a = floorAsk(1000, 'female')!
    expect(a.title).toBe('Are you sure?')
    expect(a.body).toBe('This is below the safe minimum for you. Eating this little for long can harm your health; talk to a doctor or dietitian first.')
    expect([a.keepSafer, a.setAnyway]).toEqual(['Keep it safer', 'Set it anyway'])
    expect(a.floor).toBe(1200)
    expect(a.floorLine).toBe('Safe minimum for you: 1,200 kcal a day.')
  })
  it('does not ask at or above the floor, or for a missing figure; men have 1,500', () => {
    expect(floorAsk(1200, 'female')).toBeNull()
    expect(floorAsk(1499, 'male')?.floor).toBe(1500)
    expect(floorAsk(1500, 'male')).toBeNull()
    expect(floorAsk(null)).toBeNull()
    expect(floorAsk(1199)).not.toBeNull()
    expect(floorAsk(1, 'male')).not.toBeNull() // allowed, with the warning: no hard floor on what a person types
  })
})

describe('the quiet lines', () => {
  it('on track has the mark; below the floor has a neutral line without one; neutral has nothing', () => {
    expect(dayNote('on_track', false)).toEqual({ text: 'On track', mark: true })
    expect(dayNote('on_track', true)).toEqual({ text: 'On track so far', mark: true })
    expect(dayNote('below_floor', true, 1200)).toEqual({ text: 'Safe minimum 1,200 kcal', mark: false })
    expect(dayNote('below_floor', true, 1500)).toEqual({ text: 'Safe minimum 1,500 kcal', mark: false })
    expect(dayNote('below_floor', false, 1200)).toEqual({ text: 'Below the safe minimum, 1,200 kcal', mark: false })
    expect(dayNote('neutral', false)).toBeNull()
  })
  it('no praise words, emoji or exclamation marks in any of the copy', () => {
    for (const s of Object.values(COPY)) expect(s).not.toMatch(/[!\u{1F300}-\u{1FAFF}]|great|well done|good job|amazing|proud/iu)
  })
  it('the below-floor line never carries the on-track words', () => {
    expect(dayNote('below_floor', true)?.text).not.toMatch(/on track/i)
  })
  it('the week lines: "4 of 6 days on track", hidden at none; the below count is neutral', () => {
    expect(weekOnTrackLine({ logged: 6, onTrack: 4, belowFloor: 0 })).toBe('4 of 6 days on track')
    expect(weekOnTrackLine({ logged: 1, onTrack: 1, belowFloor: 0 })).toBe('1 of 1 day on track')
    expect(weekOnTrackLine({ logged: 6, onTrack: 0, belowFloor: 2 })).toBeNull()
    expect(weekBelowLine({ logged: 6, onTrack: 4, belowFloor: 1 })).toBe('1 day below your safe minimum')
    expect(weekBelowLine({ logged: 6, onTrack: 3, belowFloor: 2 })).toBe('2 days below your safe minimum')
    expect(weekBelowLine({ logged: 6, onTrack: 4, belowFloor: 0 })).toBeNull()
  })
  it('verdictOfDay: yesterday under the floor is below_floor, even with a lose goal and a target above it', () => {
    const now = new Date(2025, 5, 10, 9, 0).getTime()
    const base = { goal: 'fat_loss' as const, atLeast: false, target: 2000, floor: 1200, today: '2025-06-10', now }
    expect(verdictOfDay({ ...base, kcal: 900, date: '2025-06-09' })).toBe('below_floor')
    expect(verdictOfDay({ ...base, kcal: 1700, date: '2025-06-09' })).toBe('on_track')
    expect(verdictOfDay({ ...base, kcal: 1700, date: '2025-06-10' })).toBe('on_track') // today, so far
    expect(verdictOfDay({ ...base, kcal: 300, date: '2025-06-10' })).toBe('neutral') // today, morning, low
    expect(verdictOfDay({ ...base, kcal: 900, date: '2025-06-10' })).toBe('neutral') // morning, under the floor but not under half
  })
})

describe('the judge', () => {
  it('sex comes from the estimate profile; without one the floor is 1,200 and the goal is null', async () => {
    const { repos } = await setup()
    expect(await loadJudge(repos)).toEqual({ goal: null, floor: 1200 })
    await repos.settings.set('profile', { sex: 'male', age: 30, heightCm: 180, weightKg: 80, activityLevel: 'light', goal: 'fat_loss' })
    expect(await loadJudge(repos)).toEqual({ goal: 'fat_loss', floor: 1500 })
  })
})

describe('on the day view', () => {
  const NOW = new Date(2025, 5, 10, 9, 0).getTime()
  it('a finished day: on track within a lose target, the neutral line under the floor, nothing on today morning', async () => {
    const { repos } = await setup(NOW)
    await repos.targets.setBase({ kcal: 1800, protein_g: 120, carbs_g: 180, fat_g: 60, water_ml: 2000 }, '2025-05-01')
    await repos.settings.set('goal', 'fat_loss')
    const oats = await repos.foods.create(drafts.oats) // 375 kcal per 100
    await repos.entries.logFood({ date: '2025-06-08', slot: 'lunch', food: oats, quantity: 400 }) // 1,500
    await repos.entries.logFood({ date: '2025-06-09', slot: 'lunch', food: oats, quantity: 100 }) // 375, under 1,200
    await repos.entries.logFood({ date: '2025-06-10', slot: 'lunch', food: oats, quantity: 100 })
    expect((await loadToday(repos, { date: '2025-06-08', now: NOW })).track).toEqual({ text: 'On track', mark: true })
    expect((await loadToday(repos, { date: '2025-06-09', now: NOW })).track).toEqual({ text: 'Below the safe minimum, 1,200 kcal', mark: false })
    expect((await loadToday(repos, { date: '2025-06-10', now: NOW })).track).toBeNull() // 375 on a morning: nothing yet
    const evening = new Date(2025, 5, 10, 21, 0).getTime()
    expect((await loadToday(repos, { date: '2025-06-10', now: evening })).track).toEqual({ text: 'Safe minimum 1,200 kcal', mark: false })
  })
})
