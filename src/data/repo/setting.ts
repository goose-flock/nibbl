// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db } from '../db'
import type { WaterUnit } from '../../domain/units'
import type { Goal, Profile, Strictness } from '../../domain/estimate'
import { fromJson, makeCtx, toJson, upsert, type Ctx, type RepoOptions } from './base'

/** Keys the app stores. Anything else is allowed but untyped. */
export interface SettingsMap {
  profile: Profile & { goal?: Goal; strictness?: Strictness }
  waterUnit: WaterUnit
  /** Training-day adjustments from Repr (see events/repr.ts). */
  trainingAdjust: { enabled: boolean; eatBackPct: number; weightKg?: number }
  starterVersion: number
  offEnabled: boolean
  /** The first-run setup has been shown (or skipped, or the phone already had data). */
  welcomed: boolean
  /** Black (default), Paper or Like phone. The key the Flock's apps share (earlier builds used `look`). */
  'flock.look': 'black' | 'paper' | 'phone'
}

export function createSettingRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)
  async function get<K extends keyof SettingsMap>(key: K): Promise<SettingsMap[K] | null>
  async function get<T = unknown>(key: string): Promise<T | null>
  async function get(key: string): Promise<unknown> {
    const r = await db.get<{ value: string }>('SELECT value FROM setting WHERE id=? AND deleted=0', [key])
    return r ? fromJson<unknown>(r.value, null) : null
  }
  async function set<K extends keyof SettingsMap>(key: K, value: SettingsMap[K]): Promise<void>
  async function set(key: string, value: unknown): Promise<void>
  async function set(key: string, value: unknown): Promise<void> {
    await upsert(ctx, 'setting', { id: key, value: toJson(value) })
  }
  return { get, set }
}
export type SettingRepo = ReturnType<typeof createSettingRepo>
