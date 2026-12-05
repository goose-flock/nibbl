// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Today's data, assembled from the repositories (the screen only draws it). `loadToday` reads one day and returns the
 * model pieces of ./model.ts plus the rows of USUAL NOW or COMMON AT <SLOT>; `logRow` is what their "+" does.
 * Local only: Today never touches the network.
 */
import type { Repos } from '../../data/repo'
import type { MealEntry } from '../../data/repo/entry'
import type { Food } from '../../data/repo/food'
import type { EffectiveTarget } from '../../domain/targets'
import type { Totals } from '../../domain/nutrients'
import type { Slot } from '../../domain/types'
import { dayOf } from '../../domain/date'
import type { WaterUnit } from '../../domain/units'
import { slotForTime, usageKey, type UsualFood } from '../../domain/usual'
import { amountText, defaultAmountOf, foodLike, portionLine, type Amount } from '../portion/amount'
import { kcalOf } from '../add/model'
import { logAmount, logUsual } from '../portion/log'
import { loadJudge } from '../care/load'
import { dayNote, verdictOfDay } from '../care/model'
import { COMMON_BY_SLOT, starterId } from './common'
import {
  blocksOf, compactOf, countsByFood, groupBySlot, heroOf, macrosOf, slabLabel, trainingOf, waterOf,
  type Blocks, type Hero, type MealGroup, type Macros, type TrainingLine, type WaterLine,
} from './model'

/** One row of USUAL NOW or COMMON AT <SLOT>: what it says and what its "+" logs. */
export interface TodayRow {
  key: string
  name: string
  /** The amount line: "1 cup", "25 g". */
  line2: string
  kcal: number | null
  atLeast: boolean
  /** `usageKey` of the food, to count today's logs ("×2 today"). */
  usage: string
  food: Food | null
  usual: UsualFood | null
  /** The amount a common-at row logs (usual rows log their own last amount). */
  amount: Amount | null
}

export interface TodayView {
  date: string
  today: string
  isToday: boolean
  now: number
  entries: MealEntry[]
  eaten: Totals
  target: EffectiveTarget
  waterMl: number
  waterUnit: WaterUnit
  hero: Hero
  macros: Macros | null
  water: WaterLine | null
  training: TrainingLine | null
  blocks: Blocks
  usual: TodayRow[]
  /** COMMON AT rows, only while the diary is empty (today). */
  common: TodayRow[]
  /** The slot the clock says ("Common at BREAKFAST"). */
  clockSlot: Slot
  slab: { label: string; slot: Slot }
  groups: MealGroup[]
  /** Logs per food today, by `usageKey`. */
  counts: Map<string, number>
  compact: { value: string; unit: string; progress: number | null }
  /** The quiet line under the number: "On track" (finished days only) or the below-the-safe-minimum note; null mostly. */
  track: { text: string; mark: boolean } | null
}

export const USUAL_ROWS = 3

function usualRow(u: UsualFood, food: Food | null): TodayRow {
  return {
    key: `usual:${u.key}`, name: u.name, line2: amountText(u), kcal: u.kcal, atLeast: false,
    usage: u.key, food, usual: u, amount: null,
  }
}

function commonRow(f: Food): TodayRow {
  const food = foodLike(f)
  const amount = defaultAmountOf(food)
  const { kcal, atLeast } = kcalOf(food, amount)
  return {
    key: `common:${f.id}`, name: f.name, line2: portionLine(food, amount).split(',')[0], kcal, atLeast,
    usage: f.id, food: f, usual: null, amount,
  }
}

export async function loadToday(repos: Repos, o: { date?: string; now?: number } = {}): Promise<TodayView> {
  const now = o.now ?? Date.now()
  const today = dayOf(now)
  const date = o.date ?? today
  const isToday = date === today
  const clockSlot = slotForTime(now)

  const [target, eaten, waterMl, entries, unit, judge] = await Promise.all([
    repos.targets.effective(date),
    repos.entries.totals(date),
    repos.entries.waterTotal(date),
    repos.entries.listByDate(date),
    repos.settings.get('waterUnit'),
    loadJudge(repos),
  ])
  const diaryEmpty = entries.length === 0

  let usual: TodayRow[] = []
  if (!diaryEmpty) {
    const list = await repos.entries.usual({ slot: clockSlot, near: now, limit: USUAL_ROWS })
    usual = await Promise.all(list.map(async (u) => usualRow(u, u.foodId ? await repos.foods.get(u.foodId) : null)))
  }
  let common: TodayRow[] = []
  if (diaryEmpty && isToday) {
    const foods = await Promise.all(COMMON_BY_SLOT[clockSlot].map((slug) => repos.foods.get(starterId(slug))))
    common = foods.filter((f): f is Food => f !== null).map(commonRow)
  }

  const hero = heroOf(target, eaten, isToday)
  const training = trainingOf(target)
  return {
    date, today, isToday, now, entries, eaten, target, waterMl, waterUnit: unit ?? 'ml',
    hero,
    macros: macrosOf(target, eaten, diaryEmpty),
    water: waterOf(waterMl, target, unit ?? 'ml', diaryEmpty),
    training,
    blocks: blocksOf({ entries: entries.length, hasTraining: training !== null, usualCount: usual.length, isToday }),
    usual, common, clockSlot,
    slab: slabLabel({ date, today, now, slot: clockSlot, entries }),
    groups: groupBySlot(entries),
    counts: countsByFood(entries),
    compact: compactOf(hero, target, eaten),
    track: diaryEmpty
      ? null
      : dayNote(
          verdictOfDay({ goal: judge.goal, kcal: eaten.kcal, atLeast: eaten.incompleteMacros > 0, target: target.total?.kcal ?? null, floor: judge.floor, date, today, now }),
          isToday,
          judge.floor,
        ),
  }
}

/** What a row's "+" does: log its amount (a usual food: the amount last eaten). Returns the new entry. */
export async function logRow(repos: Repos, row: TodayRow, to: { date: string; slot: Slot }): Promise<MealEntry> {
  if (row.usual) return logUsual(repos, row.usual, row.food, to)
  if (row.food && row.amount) return logAmount(repos, row.food, row.amount, to, 'search')
  throw new Error('This row has nothing to log')
}

/** How many times this row's food was logged today (for "×2 today"). */
export const todayCount = (v: Pick<TodayView, 'counts'>, row: Pick<TodayRow, 'usage' | 'food'>): number =>
  v.counts.get(row.usage) ?? (row.food ? v.counts.get(usageKey({ foodId: row.food.id, name: row.food.name, brand: row.food.brand })) ?? 0 : 0)
