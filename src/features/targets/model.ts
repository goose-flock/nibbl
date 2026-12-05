// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Targets, pure logic: goal (Lose · Keep · Gain) and two figures; the macros split from the calories by
 * the goal's default; the optional estimate sheet; water in the chosen unit; the quiet note when macros and calories
 * disagree. No React Native, so vitest runs it.
 */
import { PROTEIN_CAP_PER_KG, estimateTarget, fitProteinFat, isUsableProfile, type ActivityLevel, type Goal, type Profile, type Sex, type Strictness } from '../../domain/estimate'
import { mlToUnit, unitToMl, type WaterUnit } from '../../domain/units'
import type { Target } from '../../domain/types'

export type GoalChoice = 'lose' | 'keep' | 'gain'
export const GOAL_OPTIONS: readonly { value: GoalChoice; label: string }[] = [
  { value: 'lose', label: 'Lose' },
  { value: 'keep', label: 'Keep' },
  { value: 'gain', label: 'Gain' },
]

/** Lose is `fat_loss`, Keep is `maintain`, Gain is `muscle_gain`; a stored `performance` goal shows as Gain. */
export function choiceOf(goal: Goal | null | undefined): GoalChoice {
  return goal === 'fat_loss' ? 'lose' : goal === 'muscle_gain' || goal === 'performance' ? 'gain' : 'keep'
}
export function goalOf(choice: GoalChoice): Goal {
  return choice === 'lose' ? 'fat_loss' : choice === 'gain' ? 'muscle_gain' : 'maintain'
}

const round5 = (n: number): number => Math.round(n / 5) * 5

// The macro rule of estimateTarget (strictness 'balanced'): protein per kg, fat share of energy.
const PROTEIN_PER_KG: Record<Goal, number> = { maintain: 1.8, fat_loss: 2, muscle_gain: 2, performance: 1.9 }
const FAT_SHARE: Record<Goal, number> = { maintain: 0.27, fat_loss: 0.25, muscle_gain: 0.27, performance: 0.24 }
// Without a weight: protein as a share of energy.
const PROTEIN_SHARE: Record<Goal, number> = { maintain: 0.2, fat_loss: 0.25, muscle_gain: 0.22, performance: 0.22 }

export interface Split { protein_g: number; carbs_g: number; fat_g: number }

/** The default split of `kcal` for a goal: what estimateTarget would give, with the weight when it is known. */
export function splitFor(kcal: number, goal: Goal, weightKg: number | null): Split {
  const wanted = weightKg ? round5(Math.min(weightKg * PROTEIN_PER_KG[goal], weightKg * PROTEIN_CAP_PER_KG)) : round5((kcal * PROTEIN_SHARE[goal]) / 4)
  const wantedFat = Math.max(weightKg ? round5(weightKg * 0.6) : 0, round5((kcal * FAT_SHARE[goal]) / 9))
  const { protein, fat } = fitProteinFat(kcal, wanted, wantedFat)
  const carbs = round5(Math.max(kcal - protein * 4 - fat * 9, 0) / 4)
  return { protein_g: protein, carbs_g: carbs, fat_g: fat }
}

export interface TargetDraft {
  goal: Goal
  kcal: number | null
  protein_g: number | null
  carbs_g: number | null
  fat_g: number | null
  water_ml: number
  /** The figures came from "Estimate for me": the slab says "Use … from today" and the source is `estimate`. */
  estimated: boolean
}

export const DEFAULT_WATER_ML = 2000

export function draftFromBase(base: Target | null, goal: Goal | null): TargetDraft {
  return {
    goal: goal ?? 'maintain',
    kcal: base ? base.kcal : null, protein_g: base ? base.protein_g : null, carbs_g: base ? base.carbs_g : null, fat_g: base ? base.fat_g : null,
    water_ml: base ? base.water_ml : DEFAULT_WATER_ML, estimated: false,
  }
}

/** Changing the goal re-splits the macros from the current calories; the calories stay. */
export function withGoal(d: TargetDraft, choice: GoalChoice, weightKg: number | null): TargetDraft {
  const goal = goalOf(choice)
  if (d.kcal == null || !(d.kcal > 0)) return { ...d, goal }
  return { ...d, goal, ...splitFor(d.kcal, goal, weightKg), estimated: false }
}

/** New calories (typed): the macros follow the goal's split unless the person has not got any yet. */
export function withKcal(d: TargetDraft, kcal: number | null, weightKg: number | null): TargetDraft {
  if (kcal == null || !(kcal > 0)) return { ...d, kcal, estimated: false }
  return { ...d, kcal, ...splitFor(kcal, d.goal, weightKg), estimated: false }
}

/** Typed protein: carbs fill what the calories leave (fat stays). */
export function withProtein(d: TargetDraft, protein: number | null): TargetDraft {
  if (d.kcal == null || protein == null) return { ...d, protein_g: protein, estimated: false }
  const carbs = round5(Math.max(d.kcal - protein * 4 - (d.fat_g ?? 0) * 9, 0) / 4)
  return { ...d, protein_g: protein, carbs_g: carbs, estimated: false }
}

export function withCarbsFat(d: TargetDraft, carbs: number | null, fat: number | null): TargetDraft {
  return { ...d, carbs_g: carbs, fat_g: fat, estimated: false }
}

/** Energy the macros add up to (4/4/9), or null when one is missing. */
export function macroKcal(d: Pick<TargetDraft, 'protein_g' | 'carbs_g' | 'fat_g'>): number | null {
  if (d.protein_g == null || d.carbs_g == null || d.fat_g == null) return null
  return Math.round(d.protein_g * 4 + d.carbs_g * 4 + d.fat_g * 9)
}

/** "Macros add up to 2,280 kcal" when they differ from the calories by more than 10 %; never blocks saving. */
export function macroNote(d: Pick<TargetDraft, 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g'>): string | null {
  const m = macroKcal(d)
  if (m == null || d.kcal == null || !(d.kcal > 0)) return null
  if (Math.abs(m - d.kcal) / d.kcal <= 0.1) return null
  return `Macros add up to ${m.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')} kcal`
}

/** The Target to store; macros not typed yet come from the goal's split. Null while the calories are missing. */
export function toTarget(d: TargetDraft, weightKg: number | null): Target | null {
  if (d.kcal == null || !(d.kcal > 0)) return null
  const s = splitFor(d.kcal, d.goal, weightKg)
  return { kcal: Math.round(d.kcal), protein_g: d.protein_g ?? s.protein_g, carbs_g: d.carbs_g ?? s.carbs_g, fat_g: d.fat_g ?? s.fat_g, water_ml: d.water_ml }
}

const thousands = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')

/** The slab: "Save target from today" for hand edits, "Use 2,350 kcal from today" after an estimate. */
export function slabOf(d: Pick<TargetDraft, 'kcal' | 'estimated'>): { label: string; figure: string; enabled: boolean } {
  if (d.kcal == null || !(d.kcal > 0)) return { label: 'YOUR TARGET', figure: 'Enter your calories', enabled: false }
  return d.estimated
    ? { label: 'ESTIMATE', figure: `Use ${thousands(d.kcal)} kcal from today`, enabled: true }
    : { label: 'YOUR TARGET', figure: 'Save target from today', enabled: true }
}

// ── The estimate sheet ───────────────────────────────────────────────────────

export interface EstimateForm {
  sex: Sex
  age: string
  /** Centimetres, or feet when `imperial`. */
  height: string
  /** Inches, only when `imperial`. */
  heightIn: string
  /** Kilograms, or pounds when `imperial`. */
  weight: string
  imperial: boolean
  activity: ActivityLevel
  /** How fast, for Lose and Gain: slow is a gentler deficit or surplus, steady (the default) the usual one. */
  pace: Pace
}

export type Pace = 'slow' | 'steady'
export const PACE_OPTIONS: readonly { value: Pace; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'steady', label: 'Steady' },
]
/** Slow is the gentle strictness (-10 % / +5 %), steady the balanced one (-15 % / +10 %). */
export const strictnessOf = (p: Pace): Strictness => (p === 'slow' ? 'gentle' : 'balanced')

export const KG_PER_LB = 0.45359237
export const CM_PER_IN = 2.54

export const ACTIVITY_OPTIONS: readonly { value: ActivityLevel; label: string }[] = [
  { value: 'sedentary', label: 'Seated' },
  { value: 'light', label: 'Light' },
  { value: 'moderate', label: 'Medium' },
  { value: 'active', label: 'Active' },
]
export const SEX_OPTIONS: readonly { value: Sex; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
]

export const ESTIMATE_WEIGHT_NOTE = 'Nibbl keeps this weight on this phone.'

export const emptyEstimate = (): EstimateForm => ({ sex: 'female', age: '', height: '', heightIn: '', weight: '', imperial: false, activity: 'light', pace: 'steady' })

export function estimateFormOf(p: (Profile & { strictness?: Strictness }) | null | undefined): EstimateForm {
  if (!p || !isUsableProfile(p)) return emptyEstimate()
  return { sex: p.sex, age: String(p.age), height: String(p.heightCm), heightIn: '', weight: String(p.weightKg), imperial: false, activity: p.activityLevel, pace: p.strictness === 'gentle' ? 'slow' : 'steady' }
}

/** Switch between kg/cm and lb/ft+in; what is typed converts so nothing has to be typed again. */
export function withUnits(f: EstimateForm, imperial: boolean): EstimateForm {
  if (f.imperial === imperial) return f
  const w = num(f.weight)
  const weight = f.weight.trim() === '' || !Number.isFinite(w) ? '' : String(imperial ? Math.round(w / KG_PER_LB) : Math.round(w * KG_PER_LB * 10) / 10)
  let height = ''
  let heightIn = ''
  if (imperial) {
    const cm = num(f.height)
    if (f.height.trim() !== '' && Number.isFinite(cm)) {
      const totalIn = Math.round(cm / CM_PER_IN)
      height = String(Math.floor(totalIn / 12))
      heightIn = String(totalIn % 12)
    }
  } else {
    const ft = num(f.height)
    const inch = f.heightIn.trim() === '' ? 0 : num(f.heightIn)
    if (f.height.trim() !== '' && Number.isFinite(ft) && Number.isFinite(inch)) height = String(Math.round((ft * 12 + inch) * CM_PER_IN))
  }
  return { ...f, imperial, weight, height, heightIn }
}

const num = (s: string): number => Number(s.trim().replace(',', '.'))

/** The profile the five fields make, or null while a field is empty or silly (so the preview waits). */
export function profileOf(f: EstimateForm): Profile | null {
  const inch = f.heightIn.trim() === '' ? 0 : num(f.heightIn)
  const heightCm = f.imperial ? (num(f.height) * 12 + inch) * CM_PER_IN : num(f.height)
  const weightKg = f.imperial ? num(f.weight) * KG_PER_LB : num(f.weight)
  const p: Profile = { sex: f.sex, age: Math.round(num(f.age)), heightCm: f.imperial ? Math.round(heightCm * 10) / 10 : heightCm, weightKg: f.imperial ? Math.round(weightKg * 10) / 10 : weightKg, activityLevel: f.activity }
  if (!isUsableProfile(p)) return null
  if (p.age < 14 || p.age > 100 || p.heightCm < 100 || p.heightCm > 230 || p.weightKg < 30 || p.weightKg > 250) return null
  return p
}

/** The live preview "About 2,350 kcal a day" and the target it would give (the pace chooses the strictness: steady is balanced). */
export function estimatePreview(f: EstimateForm, goal: Goal): { text: string; target: Target } | null {
  const p = profileOf(f)
  if (!p) return null
  const target = estimateTarget(p, goal, strictnessOf(f.pace))
  return { text: `About ${thousands(target.kcal)} kcal a day`, target }
}

/** Use the estimate: the figures of the screen become the estimate's, and the slab says "Use … from today". */
export function withEstimate(d: TargetDraft, target: Target): TargetDraft {
  return { ...d, kcal: target.kcal, protein_g: target.protein_g, carbs_g: target.carbs_g, fat_g: target.fat_g, water_ml: target.water_ml, estimated: true }
}

// ── Water ────────────────────────────────────────────────────────────────────

/** "Water 2.5 L" in the person's unit: litres for ml, oz, or glasses. */
export function waterText(ml: number, unit: WaterUnit): string {
  if (unit === 'oz') return `${Math.round(mlToUnit(ml, 'oz'))} oz`
  if (unit === 'glasses') return `${Math.round(mlToUnit(ml, 'glasses') * 10) / 10} glasses`
  return `${Math.round(ml / 100) / 10} L`
}

/** The sheet edits water in litres, oz or glasses; this is the stored ml. */
export function waterFromInput(value: number, unit: WaterUnit): number {
  return Math.round(unit === 'ml' ? value * 1000 : unitToMl(value, unit))
}
export function waterToInput(ml: number, unit: WaterUnit): number {
  return unit === 'ml' ? Math.round(ml / 100) / 10 : Math.round(mlToUnit(ml, unit) * 10) / 10
}
export function waterUnitLabel(unit: WaterUnit): string {
  return unit === 'ml' ? 'L' : unit === 'oz' ? 'OZ' : 'GLASSES'
}
