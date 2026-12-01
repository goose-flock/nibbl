// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { openMemoryDb } from '../testDb'
import { createRepos } from '../repo'
import { loadStarter, type StarterFile } from '../off/starter'
import type { FoodDraft } from '../../domain/types'

export const ROOT = join(import.meta.dirname, '..', '..', '..')
export const fixture = (name: string): string => readFileSync(join(ROOT, 'fixtures', name), 'utf8')
const readStarter = (name: string): StarterFile => JSON.parse(readFileSync(join(ROOT, 'assets', 'foods', name), 'utf8')) as StarterFile
/** The Open Food Facts (ODbL) part and the USDA (public domain) part of the starter foods, as committed. */
export const starterOffFile = (): StarterFile => readStarter('starter-off.json')
export const starterUsdaFile = (): StarterFile => readStarter('starter-usda.json')
/** The one starter set the app seeds: both parts joined, as src/data/starterSet.ts does. */
export const starterFile = (): StarterFile => loadStarter(starterOffFile(), starterUsdaFile())

export const DAY = 86_400_000

/** A fresh in-memory database with repos and a deterministic clock that advances 1 s per call. */
export async function setup(start = new Date(2025, 5, 10, 12, 0, 0).getTime()) {
  const db = await openMemoryDb()
  let t = start
  const now = () => (t += 1000)
  const repos = createRepos(db, { now })
  return { db, repos, now, t0: start, setClock: (ms: number) => { t = ms } }
}
export type Ctx = Awaited<ReturnType<typeof setup>>

export const drafts: Record<'oats' | 'milk' | 'bar', FoodDraft> = {
  oats: { source: 'custom', name: 'Oats', baseUnit: 'g', basisAmount: 100, nutrients: { kcal: 375, protein_g: 13, carbs_g: 60, fat_g: 7, fiber_g: 10, sugar_g: 1, sat_fat_g: 1.2, sodium_mg: 5 }, portions: [{ label: '1 bowl', amount: 40 }] },
  milk: { source: 'custom', name: 'Milk', baseUnit: 'ml', basisAmount: 100, nutrients: { kcal: 47, protein_g: 3.4, carbs_g: 4.8, fat_g: 1.5, fiber_g: null, sugar_g: 4.8, sat_fat_g: 1, sodium_mg: 40 }, portions: [{ label: '1 glass', amount: 250 }] },
  bar: { source: 'custom', name: 'Protein bar', baseUnit: 'serving', basisAmount: 1, nutrients: { kcal: 200, protein_g: 20, carbs_g: 18, fat_g: 6, fiber_g: 3, sugar_g: 4, sat_fat_g: 2, sodium_mg: 150 } },
}
