// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Today's logic, pure (no React, no repositories): the hero in its states, the secondary line, the macro bars, the
 * water line and its eggs, the training line, the day list grouped into meals by time, the compact header, the slab.
 * The screen (src/features/today/TodayScreen.tsx) loads data and draws this.
 */
import type { MealEntry } from '../../data/repo/entry'
import type { Adjustment, EffectiveTarget } from '../../domain/targets'
import type { Totals } from '../../domain/nutrients'
import { SLOTS, type Slot } from '../../domain/types'
import { slotDefaultMs, usageKey } from '../../domain/usual'
import { mlToUnit, type WaterUnit } from '../../domain/units'
import { capitalise, clockText, dayLabel, joinWords, oneDecimal, slotName, thousands } from '../common/format'

// ── Hero ────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Hero {
  /** `LEFT TODAY`, `OVER TODAY` or `EATEN TODAY` (the Label upper-cases). On another day: `LEFT`, `OVER`, `EATEN` and the date label. */
  label: string
  /** The figure: calories left, over, or eaten. Never negative. */
  value: number
  state: 'left' | 'over' | 'eaten'
  /** The line under the figure (15, ink 2). */
  line: string
  /** No target: the line is followed by the `SET A TARGET ›` button. */
  askTarget: boolean
}

/** "run", "workout", "mobility": what an adjustment is called in the one-line target text. */
export function adjustmentShort(a: Adjustment): string {
  const kind = typeof a.context?.kind === 'string' ? a.context.kind : a.source === 'runr' ? 'run' : ''
  if (kind === 'run') return 'run'
  if (kind === 'mobility') return 'mobility'
  if (kind) return 'workout'
  return 'training'
}

/** The hero: which of the three states, the figure and its line. `isToday` only changes the wording of the label. */
export function heroOf(target: EffectiveTarget, eaten: Pick<Totals, 'kcal' | 'incompleteMacros'>, isToday = true): Hero {
  const atLeast = eaten.incompleteMacros > 0
  const eatenText = `${atLeast ? '≥ ' : ''}${thousands(eaten.kcal)} eaten`
  const day = isToday ? ' today' : ''
  if (!target.total) {
    return { label: `Eaten${day}`, value: Math.round(eaten.kcal), state: 'eaten', line: 'No target yet.', askTarget: true }
  }
  // Another day is over: what was eaten against the target ("Ate 435 of 1,800"), never "left".
  if (!isToday) {
    return { label: 'Ate', value: Math.round(eaten.kcal), state: 'eaten', line: `${atLeast ? 'at least ' : ''}of ${thousands(target.total.kcal)} kcal`, askTarget: false }
  }
  const left = target.total.kcal - eaten.kcal
  const state = left >= 0 ? 'left' : 'over'
  let targetText: string
  const n = target.adjustments.length
  if (n === 1 && target.base) targetText = `target ${thousands(target.base.kcal)} + ${thousands(target.adjustedBy.kcal)} ${adjustmentShort(target.adjustments[0])}`
  else targetText = `target ${thousands(target.total.kcal)}`
  return {
    label: `${state === 'left' ? 'Left' : 'Over'}${day}`,
    value: Math.abs(Math.round(left)),
    state,
    line: `${eatenText} · ${targetText}`,
    askTarget: false,
  }
}

// ── Macros ──────────────────────────────────────────────────────────────────────────────────────────────────────

export interface MacroBar {
  grams: number
  target: number | null
  /** Some entries lacked this macro. */
  atLeast: boolean
  /** Bar fill 0..1 (full when over); null with no target (no bar). */
  fill: number | null
  /** Past 100 %: the bar is ink, never red. */
  over: boolean
}

export interface Macros {
  protein: MacroBar
  carbs: MacroBar
  fat: MacroBar
}

function bar(grams: number, target: number | null, atLeast: boolean): MacroBar {
  const t = target && target > 0 ? target : null
  const ratio = t ? grams / t : null
  return { grams: Math.round(grams), target: t, atLeast: atLeast && grams > 0, fill: ratio === null ? null : Math.min(1, Math.max(0, ratio)), over: ratio !== null && ratio > 1 }
}

/** The three macro cells. Hidden (null) on an empty diary. */
export function macrosOf(target: EffectiveTarget, eaten: Totals, diaryEmpty: boolean): Macros | null {
  if (diaryEmpty) return null
  const t = target.total
  const atLeast = eaten.incompleteMacros > 0
  return {
    protein: bar(eaten.protein_g, t?.protein_g ?? null, atLeast),
    carbs: bar(eaten.carbs_g, t?.carbs_g ?? null, atLeast),
    fat: bar(eaten.fat_g, t?.fat_g ?? null, atLeast),
  }
}

// ── Water ───────────────────────────────────────────────────────────────────────────────────────────────────────

export const EGG_ML = 250
export const MAX_EGGS = 12

/** "1.25 L" for ml, "42 oz", "5 glasses". Under a litre in ml: "750 ml". */
export function waterText(ml: number, unit: WaterUnit): string {
  if (unit === 'ml') {
    if (ml >= 1000) return `${oneDecimal2(ml / 1000)} L`
    return `${Math.round(ml)} ml`
  }
  const v = mlToUnit(ml, unit)
  if (unit === 'oz') return `${oneDecimal(v)} oz`
  return `${oneDecimal(v)} ${v === 1 ? 'glass' : 'glasses'}`
}

const oneDecimal2 = (n: number): string => String(Math.round(n * 100) / 100)

/** The label of the "+250 ml" pill in the person's unit. */
export function waterAddText(ml: number, unit: WaterUnit): string {
  if (unit === 'ml') return `+${ml} ml`
  const v = mlToUnit(ml, unit)
  if (unit === 'oz') return `+${Math.round(v)} oz`
  return `+${oneDecimal(v)} ${v === 1 ? 'glass' : 'glasses'}`
}

export interface WaterLine {
  amount: string
  /** Eggs only when a water target exists: one per 250 ml of it, at most 12, filled per 250 ml drunk. */
  eggs: { total: number; filled: number } | null
}

export function waterOf(waterMl: number, target: EffectiveTarget, unit: WaterUnit, diaryEmpty: boolean): WaterLine | null {
  // An empty diary still shows the line (the amount and the +250 ml pill) so water can be logged first; the eggs wait for food.
  const goal = target.total?.water_ml ?? 0
  const total = goal > 0 ? Math.min(MAX_EGGS, Math.max(1, Math.round(goal / EGG_ML))) : 0
  return {
    amount: waterText(waterMl, unit),
    eggs: total > 0 && !diaryEmpty ? { total, filled: Math.min(total, Math.floor(waterMl / EGG_ML)) } : null,
  }
}

// ── Training line ───────────────────────────────────────────────────────────────────────────────────────────────

export interface TrainingLine {
  /** "+180 kcal · Easy run, 5.2 km" or "+430 kcal · A workout and a run". */
  head: string
  /** Two or more adjustments: "Run +180, workout +250 · target was 2,350". */
  detail: string | null
  /** `Runr` or `Repr · Runr` (capitalised names; the Label that shows it draws caps). */
  sourceLabel: string
  sources: ('repr' | 'runr')[]
  /** The egg beside the label: the source's accent for one source, flock orange for several. */
  eggApp: 'repr' | 'runr' | null
  adjustments: Adjustment[]
}

/** A readable title of one adjustment: `context.title` when the event carried one, else read out of the reason, else its short name. */
export function adjustmentTitle(a: Adjustment): string {
  const t = a.context?.title
  if (typeof t === 'string' && t.trim()) return t.trim()
  const m = /^Training day: (.*?)\. About /.exec(a.reason)
  if (m) return capitalise(m[1].replace(/\s*\(\d+ min\)$/, '').replace(/, \d+ min$/, '')) || capitalise(adjustmentShort(a))
  return capitalise(adjustmentShort(a))
}

const KIND_WORD: Record<string, [string, string]> = { run: ['a run', 'runs'], workout: ['a workout', 'workouts'], mobility: ['mobility', 'mobility'], training: ['training', 'training'] }

/** "A workout and a run", "2 runs". */
function phrase(list: Adjustment[]): string {
  const counts = new Map<string, number>()
  for (const a of list) {
    const k = adjustmentShort(a)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const parts = [...counts.entries()].map(([k, n]) => {
    const [one, many] = KIND_WORD[k] ?? [k, k]
    return n === 1 ? one : `${n} ${many}`
  })
  return capitalise(joinWords(parts))
}

const SOURCE_NAME = { repr: 'Repr', runr: 'Runr' } as const

/** The orange line (only when the target has adjustments), or null. */
export function trainingOf(target: EffectiveTarget): TrainingLine | null {
  const list = target.adjustments
  if (!list.length || !target.total) return null
  const sources = (['repr', 'runr'] as const).filter((s) => list.some((a) => a.source === s))
  const kcal = `+${thousands(target.adjustedBy.kcal)} kcal`
  const sourceLabel = sources.length ? sources.map((s) => SOURCE_NAME[s]).join(' · ') : 'Manual'
  const eggApp = sources.length === 1 ? sources[0] : null
  if (list.length === 1) return { head: `${kcal} · ${adjustmentTitle(list[0])}`, detail: null, sourceLabel, sources, eggApp, adjustments: list }
  const parts = list.map((a) => `${adjustmentShort(a)} +${thousands(a.kcal)}`)
  const base = target.base ? ` · target was ${thousands(target.base.kcal)}` : ''
  return { head: `${kcal} · ${phrase(list)}`, detail: `${capitalise(parts.join(', '))}${base}`, sourceLabel, sources, eggApp, adjustments: list }
}

// ── The day list ────────────────────────────────────────────────────────────────────────────────────────────────

export interface MealGroup {
  /** `Breakfast`, `Lunch`, `Dinner` or `Snacks`. */
  label: string
  /** `08:10`: the time of the meal's first entry. */
  time: string
  /** Epoch ms of the meal's first entry. */
  at: number
  /** The meal the entries were logged to (the one the person picked, or the one the clock said when they added). */
  slot: Slot
  entries: MealEntry[]
  kcal: number
}

const SLOT_LABEL: Record<Slot, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' }

/**
 * The day's entries grouped by meal: breakfast, lunch, dinner, snacks, in that order, only the ones with entries; inside
 * a meal by the time they were logged. The meal is the entry's own slot, which is the time of day unless it was picked.
 */
export function groupBySlot(entries: MealEntry[]): MealGroup[] {
  const groups: MealGroup[] = []
  for (const slot of SLOTS) {
    const list = entries.filter((e) => e.slot === slot).sort((a, b) => a.loggedAt - b.loggedAt || (a.id < b.id ? -1 : 1))
    if (list.length === 0) continue
    groups.push({ label: SLOT_LABEL[slot], time: clockText(list[0].loggedAt), at: list[0].loggedAt, slot, entries: list, kcal: list.reduce((s, e) => s + e.nutrients.kcal, 0) })
  }
  return groups
}

/** How many times each food was logged in these entries, by `usageKey`: the "×2 today" count. */
export function countsByFood(entries: Pick<MealEntry, 'foodId' | 'name' | 'brand'>[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const e of entries) {
    const k = usageKey(e)
    out.set(k, (out.get(k) ?? 0) + 1)
  }
  return out
}

// ── Header, compact header, slab ────────────────────────────────────────────────────────────────────────────────

/** The compact header that pins when the day list scrolls under it: `1,248` and `KCAL LEFT` / `OVER` / `EATEN`, and a progress fraction. */
export function compactOf(hero: Hero, target: EffectiveTarget, eaten: Pick<Totals, 'kcal'>): { value: string; unit: string; progress: number | null } {
  const unit = hero.state === 'left' ? 'KCAL LEFT' : hero.state === 'over' ? 'KCAL OVER' : 'KCAL EATEN'
  const t = target.total
  const progress = t && t.kcal > 0 ? Math.min(1, Math.max(0, eaten.kcal / t.kcal)) : null
  return { value: thousands(hero.value), unit, progress }
}

/** The slot of the last entry of a day (the one you would add to next), else dinner. */
export function slotOfLast(entries: MealEntry[]): Slot {
  const last = [...entries].sort((a, b) => a.loggedAt - b.loggedAt).at(-1)
  return last?.slot ?? 'dinner'
}

/** The slab label: `SNACK · 15:10` on today, `TUE 18 NOV · DINNER` on another day. */
export function slabLabel(o: { date: string; today: string; now: number; slot: Slot; entries: MealEntry[] }): { label: string; slot: Slot } {
  if (o.date === o.today) return { label: `${slotName(o.slot)} · ${clockText(o.now)}`, slot: o.slot }
  const slot = slotOfLast(o.entries)
  return { label: `${dayLabel(o.date)} · ${slotName(slot)}`, slot }
}

// ── Which blocks show ───────────────────────────────────────────────────────────────────────────────────────────

export interface Blocks {
  macros: boolean
  water: boolean
  training: boolean
  /** USUAL NOW: today only, the diary has at least one entry and there is something to offer. */
  usual: boolean
  /** COMMON AT <SLOT>: only while the diary is empty, in place of usual (today only). */
  common: boolean
  dayList: boolean
  emptyDay: boolean
}

export function blocksOf(o: { entries: number; hasTraining: boolean; usualCount: number; isToday: boolean }): Blocks {
  const empty = o.entries === 0
  return {
    macros: !empty,
    water: true,
    training: o.hasTraining,
    usual: !empty && o.usualCount > 0 && o.isToday,
    common: empty && o.isToday,
    dayList: !empty,
    emptyDay: empty && !o.isToday,
  }
}

/** The time an entry logged onto a past day carries: the slot's default time (shown in Portion's context label). */
export function pastDayTime(date: string, slot: Slot): number {
  return slotDefaultMs(date, slot)
}
