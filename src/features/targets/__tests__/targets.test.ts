// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { setup } from '../../../data/__tests__/helpers'
import { estimateTarget, type Profile } from '../../../domain/estimate'
import { defaultTrainingAdjust, handleFlockEvent, readGoal } from '../../../events'
import {
  draftFromBase, emptyEstimate, estimateFormOf, estimatePreview, goalOf, choiceOf, macroKcal, macroNote, profileOf, slabOf, splitFor, toTarget,
  waterFromInput, waterText, waterToInput, strictnessOf, withCarbsFat, withEstimate, withGoal, withKcal, withProtein, withUnits,
} from '../model'

const profile: Profile = { sex: 'male', age: 35, heightCm: 180, weightKg: 80, activityLevel: 'moderate' }

describe('goal and the split of the macros', () => {
  it('Lose, Keep and Gain are fat_loss, maintain and muscle_gain; a stored performance goal shows as Gain', () => {
    expect(goalOf('lose')).toBe('fat_loss')
    expect(goalOf('keep')).toBe('maintain')
    expect(goalOf('gain')).toBe('muscle_gain')
    expect(choiceOf('performance')).toBe('gain')
    expect(choiceOf(null)).toBe('keep')
    expect(choiceOf(undefined)).toBe('keep')
  })

  it('the split is the macro rule of estimateTarget (balanced), with the weight when it is known', () => {
    for (const goal of ['maintain', 'fat_loss', 'muscle_gain'] as const) {
      const est = estimateTarget(profile, goal, 'balanced')
      expect(splitFor(est.kcal, goal, profile.weightKg)).toEqual({ protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g })
    }
  })

  it('without a weight the protein is a share of the calories and the macros still add up to them', () => {
    const s = splitFor(2000, 'maintain', null)
    expect(s.protein_g).toBe(100)
    expect(Math.abs(macroKcal(s) as number - 2000)).toBeLessThan(40)
    expect(splitFor(2000, 'fat_loss', null).protein_g).toBeGreaterThan(s.protein_g)
  })

  it('changing the goal re-splits the macros and keeps the calories; no calories yet changes only the goal', () => {
    const base = draftFromBase({ kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75, water_ml: 2500 }, 'maintain')
    expect(base).toMatchObject({ goal: 'maintain', kcal: 2350, water_ml: 2500, estimated: false })
    const lose = withGoal(base, 'lose', 80)
    expect(lose.kcal).toBe(2350)
    expect(lose.goal).toBe('fat_loss')
    expect(lose.protein_g).toBe(130) // capped near 1.6 g per kg for 80 kg (128, rounded to 5)
    expect(withGoal(draftFromBase(null, null), 'gain', null)).toMatchObject({ goal: 'muscle_gain', kcal: null, protein_g: null })
  })

  it('typed calories re-split; typed protein moves the carbs; typed carbs and fat stand', () => {
    const d = withKcal(draftFromBase(null, 'maintain'), 2000, null)
    expect(d.kcal).toBe(2000)
    expect(d.protein_g).toBe(100)
    const p = withProtein(d, 160)
    expect(p.protein_g).toBe(160)
    expect(p.carbs_g).toBeLessThan(d.carbs_g as number)
    expect(macroKcal(p) as number).toBeGreaterThan(1900)
    expect(withCarbsFat(p, 200, 60)).toMatchObject({ carbs_g: 200, fat_g: 60 })
  })

  it('water is a default of 2 L, and edited in the unit of You', () => {
    expect(draftFromBase(null, null).water_ml).toBe(2000)
    expect(waterText(2500, 'ml')).toBe('2.5 L')
    expect(waterText(2500, 'glasses')).toBe('10 glasses')
    expect(waterText(2000, 'oz')).toBe('68 oz')
    expect(waterFromInput(2.5, 'ml')).toBe(2500)
    expect(waterToInput(2500, 'ml')).toBe(2.5)
    expect(waterFromInput(10, 'glasses')).toBe(2500)
  })
})

describe('the macros-vs-calories note', () => {
  it('says what the macros add up to when they are more than 10 % away, and is quiet otherwise', () => {
    expect(macroNote({ kcal: 2350, protein_g: 150, carbs_g: 280, fat_g: 75 })).toBeNull() // 2395
    expect(macroNote({ kcal: 2350, protein_g: 150, carbs_g: 240, fat_g: 60 })).toBe('Macros add up to 2,100 kcal')
    expect(macroNote({ kcal: 2000, protein_g: 150, carbs_g: 300, fat_g: 100 })).toBe('Macros add up to 2,700 kcal')
    expect(macroNote({ kcal: null, protein_g: 150, carbs_g: 240, fat_g: 60 })).toBeNull()
    expect(macroNote({ kcal: 2000, protein_g: null, carbs_g: 240, fat_g: 60 })).toBeNull()
  })

  it('never blocks: toTarget still gives the target, filling missing macros from the split', () => {
    const d = { ...draftFromBase(null, 'maintain'), kcal: 2000, protein_g: 150, carbs_g: 300, fat_g: 100 }
    expect(toTarget(d, null)).toEqual({ kcal: 2000, protein_g: 150, carbs_g: 300, fat_g: 100, water_ml: 2000 })
    expect(toTarget({ ...d, carbs_g: null, fat_g: null }, null)).toMatchObject({ kcal: 2000, protein_g: 150 })
    expect(toTarget({ ...d, kcal: null }, null)).toBeNull()
  })
})

describe('the estimate sheet', () => {
  it('five fields give the balanced estimate of estimateTarget for the goal, with a live preview', () => {
    const f = { sex: 'male' as const, age: '35', height: '180', heightIn: '', weight: '80', imperial: false, pace: 'steady' as const, activity: 'moderate' as const }
    const r = estimatePreview(f, 'maintain')
    const expected = estimateTarget(profile, 'maintain', 'balanced')
    expect(r?.target).toEqual(expected)
    expect(r?.text).toBe(`About ${expected.kcal.toLocaleString('en-US')} kcal a day`)
    // a different goal moves the number; strictness is never asked
    expect(estimatePreview(f, 'fat_loss')?.target.kcal).toBeLessThan(expected.kcal)
  })

  it('waits while a field is empty or silly, and reads decimals with a comma', () => {
    expect(estimatePreview(emptyEstimate(), 'maintain')).toBeNull()
    expect(profileOf({ sex: 'female', age: '30', height: '165', heightIn: '', weight: '', imperial: false, pace: 'steady', activity: 'light' })).toBeNull()
    expect(profileOf({ sex: 'female', age: '3', height: '165', heightIn: '', weight: '60', imperial: false, pace: 'steady', activity: 'light' })).toBeNull()
    expect(profileOf({ sex: 'female', age: '30', height: '165', heightIn: '', weight: '60,5', imperial: false, pace: 'steady', activity: 'light' })?.weightKg).toBe(60.5)
    expect(estimateFormOf(profile)).toEqual({ sex: 'male', age: '35', height: '180', heightIn: '', weight: '80', imperial: false, pace: 'steady', activity: 'moderate' })
    expect(estimateFormOf(null)).toEqual(emptyEstimate())
  })

  it('lb and ft+in convert to the same profile and back', () => {
    const f = { sex: 'male' as const, age: '35', height: '180', heightIn: '', weight: '80', imperial: false, pace: 'steady' as const, activity: 'moderate' as const }
    const imp = withUnits(f, true)
    expect(imp).toMatchObject({ imperial: true, height: '5', heightIn: '11', weight: '176' })
    const p = profileOf(imp)!
    expect(p.heightCm).toBeCloseTo(180.3, 0)
    expect(p.weightKg).toBeCloseTo(79.8, 0)
    expect(withUnits(imp, false)).toMatchObject({ imperial: false, height: '180', weight: '79.8' })
    expect(profileOf({ ...emptyEstimate(), imperial: true, age: '30', height: '5', heightIn: '', weight: '150' })?.heightCm).toBeCloseTo(152.4, 1)
    expect(withUnits(emptyEstimate(), true)).toMatchObject({ height: '', weight: '' })
  })

  it('protein stays near 1.6 g per kg for every goal and pace, and the example from the walk is no longer 165 g', () => {
    const f = { sex: 'female' as const, age: '35', height: '168', heightIn: '', weight: '82', imperial: false, pace: 'steady' as const, activity: 'light' as const }
    for (const goal of ['maintain', 'fat_loss', 'muscle_gain'] as const) {
      const t = estimatePreview(f, goal)!.target
      expect(t.protein_g).toBeLessThanOrEqual(Math.round(82 * 1.6 / 5) * 5)
    }
    expect(estimatePreview(f, 'fat_loss')!.target.protein_g).toBe(130)
  })

  it('pace: steady is the default, slow is a gentler deficit or surplus, and Keep ignores it', () => {
    const f = { sex: 'male' as const, age: '35', height: '180', heightIn: '', weight: '80', imperial: false, pace: 'steady' as const, activity: 'moderate' as const }
    const slow = { ...f, pace: 'slow' as const }
    expect(emptyEstimate().pace).toBe('steady')
    const steadyLose = estimatePreview(f, 'fat_loss')!.target.kcal
    const slowLose = estimatePreview(slow, 'fat_loss')!.target.kcal
    const keep = estimatePreview(f, 'maintain')!.target.kcal
    expect(steadyLose).toBeLessThan(slowLose)
    expect(slowLose).toBeLessThan(keep)
    expect(estimatePreview(slow, 'maintain')!.target.kcal).toBe(keep)
    expect(estimatePreview(slow, 'muscle_gain')!.target.kcal).toBeLessThan(estimatePreview(f, 'muscle_gain')!.target.kcal)
    expect(strictnessOf('slow')).toBe('gentle')
    expect(strictnessOf('steady')).toBe('balanced')
    expect(estimateFormOf({ ...profile, strictness: 'gentle' }).pace).toBe('slow')
    expect(estimateFormOf(profile).pace).toBe('steady')
  })

  it('using the estimate fills the figures, and the slab says "Use 2,xxx kcal from today"; a hand edit goes back to "Save target from today"', () => {
    const est = estimateTarget(profile, 'maintain', 'balanced')
    const d = withEstimate(draftFromBase(null, 'maintain'), est)
    expect(d).toMatchObject({ kcal: est.kcal, protein_g: est.protein_g, carbs_g: est.carbs_g, fat_g: est.fat_g, water_ml: est.water_ml, estimated: true })
    expect(slabOf(d)).toEqual({ label: 'ESTIMATE', figure: `Use ${est.kcal.toLocaleString('en-US')} kcal from today`, enabled: true })
    expect(slabOf(withKcal(d, est.kcal + 100, 80))).toMatchObject({ figure: 'Save target from today', enabled: true })
    expect(slabOf(draftFromBase(null, null))).toEqual({ label: 'YOUR TARGET', figure: 'Enter your calories', enabled: false })
  })
})

describe('saving: the target from today, the profile with the typed weight, and the goal for the training default', () => {
  it('stores the base from today with source estimate or manual, and the weight stays in profile', async () => {
    const { repos } = await setup(new Date(2025, 5, 10, 12).getTime())
    const est = estimateTarget(profile, 'fat_loss', 'balanced')
    await repos.targets.setBase(est, '2025-06-10', 'estimate')
    await repos.settings.set('profile', { ...profile, goal: 'fat_loss' })
    expect((await repos.targets.baseFor('2025-06-10'))?.source).toBe('estimate')
    expect((await repos.settings.get('profile'))?.weightKg).toBe(80)
    expect(await readGoal(repos)).toBe('fat_loss')
    // a hand edit later the same day replaces it
    await repos.targets.setBase({ ...est, kcal: 2100 }, '2025-06-10', 'manual')
    expect(await repos.targets.baseFor('2025-06-10')).toMatchObject({ kcal: 2100, source: 'manual' })
  })

  it('a goal chosen without a profile is remembered, and Lose turns the training default off', async () => {
    const { repos } = await setup(new Date(2025, 5, 10, 12).getTime())
    expect(await readGoal(repos)).toBeNull()
    await repos.settings.set('goal', 'fat_loss')
    expect(await readGoal(repos)).toBe('fat_loss')
    expect(defaultTrainingAdjust(await readGoal(repos)).enabled).toBe(false)
    const NOW = new Date(2025, 5, 10, 18, 30).getTime()
    const ev = { v: 1, type: 'repr.session.finished', id: 'g1', source: 'repr', issuedAt: NOW, sessionId: 's1', date: '2025-06-10', startedAt: NOW - 3_600_000, completedAt: NOW, durationMin: 60, kind: 'strength', avgRpe: 7.5 }
    expect(await handleFlockEvent(repos, ev, { now: NOW })).toEqual({ status: 'ignored', reason: 'disabled' })
    await repos.settings.set('goal', 'maintain')
    expect(await handleFlockEvent(repos, { ...ev, id: 'g2' }, { now: NOW })).toMatchObject({ status: 'applied' })
  })
})
