// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db, Row } from '../db'
import type { Target } from '../../domain/types'
import { isDateString } from '../../domain/date'
import { combineTarget, type Adjustment, type EffectiveTarget } from '../../domain/targets'
import { fromJson, makeCtx, newId, softDelete, toJson, upsert, type Ctx, type RepoOptions } from './base'

export class TargetError extends Error {}

export interface BaseTarget extends Target {
  id: string
  effectiveFrom: string
  source: string
}

const baseFromRow = (r: Row): BaseTarget => ({
  id: r.id as string,
  effectiveFrom: r.effective_from as string,
  kcal: Number(r.kcal),
  protein_g: Number(r.protein_g),
  carbs_g: Number(r.carbs_g),
  fat_g: Number(r.fat_g),
  water_ml: Number(r.water_ml),
  source: r.source as string,
})

const adjFromRow = (r: Row): Adjustment => ({
  id: r.id as string,
  date: r.date as string,
  source: r.source as Adjustment['source'],
  sourceRef: (r.source_ref as string | null) ?? null,
  kcal: Number(r.kcal),
  protein_g: Number(r.protein_g),
  carbs_g: Number(r.carbs_g),
  fat_g: Number(r.fat_g),
  water_ml: Number(r.water_ml),
  reason: r.reason as string,
  context: fromJson<Record<string, unknown>>(r.context, {}),
})

export interface AdjustmentInput {
  date: string
  source: Adjustment['source']
  /** With a source, makes the adjustment idempotent: the same ref replaces instead of adding. */
  sourceRef?: string | null
  kcal?: number
  protein_g?: number
  carbs_g?: number
  fat_g?: number
  water_ml?: number
  reason: string
  context?: Record<string, unknown>
}

export function createTargetRepo(db: Db, opts: RepoOptions = {}) {
  const ctx: Ctx = makeCtx(db, opts)

  /** Set the base target from `effectiveFrom` on. A second call for the same date replaces the first. */
  async function setBase(t: Target, effectiveFrom: string, source = 'manual'): Promise<BaseTarget> {
    if (!isDateString(effectiveFrom)) throw new TargetError(`Bad date: ${effectiveFrom}`)
    if (!(t.kcal > 0)) throw new TargetError('The calorie target must be above zero')
    if ([t.protein_g, t.carbs_g, t.fat_g, t.water_ml].some((v) => !(v >= 0))) throw new TargetError('Targets cannot be negative')
    const existing = await db.get<{ id: string }>('SELECT id FROM target WHERE effective_from=? AND deleted=0', [effectiveFrom])
    const id = existing?.id ?? newId('t_')
    await upsert(ctx, 'target', {
      id, effective_from: effectiveFrom, kcal: t.kcal, protein_g: t.protein_g, carbs_g: t.carbs_g, fat_g: t.fat_g,
      water_ml: t.water_ml, source,
    })
    return baseFromRow((await db.get('SELECT * FROM target WHERE id=?', [id])) as Row)
  }

  /** The base target in force on a date (latest row whose effective_from is on or before it). */
  async function baseFor(date: string): Promise<BaseTarget | null> {
    const r = await db.get('SELECT * FROM target WHERE effective_from<=? AND deleted=0 ORDER BY effective_from DESC, updated_at DESC LIMIT 1', [date])
    return r ? baseFromRow(r) : null
  }

  async function listBases(): Promise<BaseTarget[]> {
    return (await db.all('SELECT * FROM target WHERE deleted=0 ORDER BY effective_from')).map(baseFromRow)
  }

  /** Add (or, with the same source+sourceRef, replace) a one-day adjustment. */
  async function adjust(a: AdjustmentInput): Promise<Adjustment> {
    if (!isDateString(a.date)) throw new TargetError(`Bad date: ${a.date}`)
    // A sourced adjustment has a deterministic id, so the same event handled on two devices is one row and syncs without
    // tripping the (source, source_ref) unique index.
    let id: string
    if (a.sourceRef) {
      id = `ta_${a.source}:${a.sourceRef}`
      // Rows made before ids were deterministic keep their old id.
      const ex = await db.get<{ id: string }>('SELECT id FROM target_adjustment WHERE source=? AND source_ref=? AND deleted=0', [a.source, a.sourceRef])
      if (ex) id = ex.id
    } else id = newId('ta_')
    await upsert(ctx, 'target_adjustment', {
      id, date: a.date, source: a.source, source_ref: a.sourceRef ?? null, kcal: a.kcal ?? 0, protein_g: a.protein_g ?? 0,
      carbs_g: a.carbs_g ?? 0, fat_g: a.fat_g ?? 0, water_ml: a.water_ml ?? 0, reason: a.reason, context: toJson(a.context ?? {}),
    })
    return adjFromRow((await db.get('SELECT * FROM target_adjustment WHERE id=?', [id])) as Row)
  }

  /** The adjustment a source made for a ref (a Repr session), whatever day it is on now. */
  async function findBySourceRef(source: Adjustment['source'], sourceRef: string): Promise<Adjustment | null> {
    const r = await db.get('SELECT * FROM target_adjustment WHERE source=? AND source_ref=? AND deleted=0', [source, sourceRef])
    return r ? adjFromRow(r) : null
  }

  async function adjustmentsFor(date: string): Promise<Adjustment[]> {
    return (await db.all('SELECT * FROM target_adjustment WHERE date=? AND deleted=0 ORDER BY updated_at, id', [date])).map(adjFromRow)
  }

  async function removeAdjustment(id: string): Promise<boolean> {
    return (await softDelete(ctx, 'target_adjustment', 'id=?', [id])) > 0
  }

  /** Base target plus the day's adjustments. */
  async function effective(date: string): Promise<EffectiveTarget> {
    const base = await baseFor(date)
    return combineTarget(
      base ? { kcal: base.kcal, protein_g: base.protein_g, carbs_g: base.carbs_g, fat_g: base.fat_g, water_ml: base.water_ml } : null,
      await adjustmentsFor(date),
    )
  }

  return { setBase, baseFor, listBases, adjust, findBySourceRef, adjustmentsFor, removeAdjustment, effective }
}
export type TargetRepo = ReturnType<typeof createTargetRepo>
