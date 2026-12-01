// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { parseEnvelope, validateFlockEvent, type MealCookedEvent, type RunCompletedEvent, type SessionFinishedEvent } from '@goose/flock-events'
import type { Repos } from '../data/repo'
import { dayOf } from '../domain/date'
import { isUsableProfile } from '../domain/estimate'
import type { Adjustment } from '../domain/targets'
import { readGoal } from './goal'
import { handleMealCooked } from './meal'
import { decideReprAdjustment, type SkipReason } from './repr'
import { defaultTrainingAdjust, type ReprSessionFinishedPayload, type TrainingAdjustConfig, type TrainingSource } from './types'

export * from './types'
export { decideReprAdjustment, metFor } from './repr'
export { readGoal } from './goal'

export type HandleResult =
  | { status: 'applied'; adjustmentId: string; kcal: number; date: string }
  | { status: 'logged'; entryId: string; kcal: number; date: string; updated: boolean }
  | { status: 'duplicate' }
  | { status: 'ignored'; reason: SkipReason | 'unknown_type' | 'no_estimate' }
  | { status: 'rejected'; reason: string }

/** A Repr `run` session and a runr run that are the same run are counted once when their start times are this close. */
export const SAME_RUN_WINDOW_MS = 120_000

/** The `target_adjustment.source` column is text; the domain type is widened to 'runr' at integration. */
const asSource = (s: TrainingSource): Adjustment['source'] => s as Adjustment['source']

/** A run reported by runr, as the facts the one training rule reads. `run.caloriesKcal` is ignored on purpose. */
export function runToSession(e: RunCompletedEvent): ReprSessionFinishedPayload {
  const moving = e.run.movingSec > 0 ? e.run.movingSec : e.session.durationSec ?? 0
  const km = e.run.distanceM / 1000
  const name = e.session.name.trim() || 'Run'
  return {
    sessionId: e.run.id,
    date: dayOf(e.session.startedAt),
    startedAt: e.session.startedAt,
    completedAt: e.session.startedAt + Math.max(e.run.elapsedSec, moving) * 1000,
    durationMin: moving / 60,
    kind: 'run',
    distanceM: e.run.distanceM,
    feel: e.session.feel,
    title: km > 0 ? `${name}, ${(Math.round(km * 10) / 10).toString()} km` : name,
  }
}

type Source = { source: TrainingSource; ref: string; session: ReprSessionFinishedPayload; origin?: { source: string; externalId: string } }

/** Is the adjustment `a`, made by the other app, the same run as the event `s` being handled? */
function isSameRun(a: Adjustment, s: Source): boolean {
  const ctx = a.context as { startedAt?: number; kind?: string; origin?: { source?: string; externalId?: string } }
  const close = typeof ctx.startedAt === 'number' && Math.abs(ctx.startedAt - s.session.startedAt) <= SAME_RUN_WINDOW_MS
  if (s.source === 'repr') {
    if ((a.source as string) !== 'runr') return false
    // The Repr session says which runr run it came from; without `origin`, a Repr `run` starting within 120 s of it.
    if (s.origin?.source === 'runr' && s.origin.externalId === a.sourceRef) return true
    return s.session.kind === 'run' && close
  }
  if (a.source !== 'repr') return false
  if (ctx.origin?.source === 'runr' && ctx.origin.externalId === s.ref) return true
  return ctx.kind === 'run' && close
}

/**
 * Apply one flock event. Safe to call twice with the same event (the inbox remembers it) and with
 * garbage (it is rejected). A database error is thrown, so the inbox retries. Handles `repr.session.finished` and
 * `runr.run.completed` (one target adjustment per session or run, a run both apps report is counted once) and
 * `recpy.meal_cooked` (one diary entry per cook). Everything else is `ignored`.
 */
export async function handleFlockEvent(repos: Repos, input: unknown, o: { now?: number } = {}): Promise<HandleResult> {
  const now = o.now ?? Date.now()
  const env = parseEnvelope(input)
  if (!env.ok) return { status: 'rejected', reason: `Not a flock event: ${env.errors.slice(0, 2).join('; ')}` }
  const { id, type } = env.envelope
  if ((await repos.inbox.get(id)) != null) return { status: 'duplicate' }

  const checked = validateFlockEvent(input)
  if (!checked.ok) {
    if ('unknownType' in checked && checked.unknownType) {
      await repos.inbox.record({ id, type, payload: input, status: 'ignored', result: { reason: 'unknown_type' } })
      return { status: 'ignored', reason: 'unknown_type' }
    }
    const reason = checked.errors.slice(0, 3).join('; ')
    await repos.inbox.record({ id, type, payload: input, status: 'rejected', result: { reason } })
    return { status: 'rejected', reason }
  }
  const ev = checked.event
  if (ev.type === 'recpy.meal_cooked') return handleMealCooked(repos, ev as MealCookedEvent, input, now)
  if (ev.type !== 'repr.session.finished' && ev.type !== 'runr.run.completed') {
    // The other event types are not for Nibbl.
    await repos.inbox.record({ id, type, payload: input, status: 'ignored', result: { reason: 'unknown_type' } })
    return { status: 'ignored', reason: 'unknown_type' }
  }

  const s: Source = ev.type === 'repr.session.finished'
    ? (() => {
        const e = ev as SessionFinishedEvent
        const { v: _v, type: _t, id: _i, source: _s, issuedAt: _a, origin, ...facts } = e
        void _v; void _t; void _i; void _s; void _a
        return { source: 'repr' as const, ref: e.sessionId, session: facts as ReprSessionFinishedPayload, origin }
      })()
    : { source: 'runr' as const, ref: (ev as RunCompletedEvent).run.id, session: runToSession(ev as RunCompletedEvent) }
  const session = s.session

  const profile = await repos.settings.get('profile')
  const stored = await repos.settings.get('trainingAdjust')
  const cfg: TrainingAdjustConfig = { ...defaultTrainingAdjust(await readGoal(repos)), ...(stored ?? {}) }
  const today = dayOf(now)

  // What other sessions already added to that day (not counting this one, which may be an edit of an earlier event).
  const existing = await repos.targets.adjustmentsFor(session.date)
  const others = existing.filter((a) => !(a.source === (s.source as string) && a.sourceRef === s.ref))
  const training = others.filter((a) => a.source === 'repr' || (a.source as string) === 'runr')
  const otherSessionsKcal = training.reduce((n, a) => n + a.kcal, 0)

  const ignore = async (reason: SkipReason | 'duplicate', detail?: string): Promise<HandleResult> => {
    // An edited session that no longer qualifies removes its earlier adjustment, on whatever day it was. A stale
    // re-delivery says nothing about the session today, so it leaves the earlier adjustment alone.
    const prior = reason === 'stale' ? null : await repos.targets.findBySourceRef(asSource(s.source), s.ref)
    if (prior) await repos.targets.removeAdjustment(prior.id)
    await repos.inbox.record({ id, type, payload: input, status: 'ignored', result: { reason, detail: detail ?? null } })
    return reason === 'duplicate' ? { status: 'duplicate' } : { status: 'ignored', reason }
  }

  if (cfg.enabled && training.some((a) => isSameRun(a, s))) return ignore('duplicate', 'same run reported by both apps')

  const decision = decideReprAdjustment(session, cfg, {
    today,
    weightKg: isUsableProfile(profile) ? profile.weightKg : undefined,
    otherSessionsKcal,
  })
  if (!decision.apply) return ignore(decision.reason, decision.detail)

  const p = decision.proposal
  const adj = await repos.targets.adjust({
    date: p.date, source: asSource(s.source), sourceRef: s.ref, kcal: p.kcal, protein_g: p.protein_g, carbs_g: p.carbs_g,
    fat_g: p.fat_g, water_ml: p.water_ml, reason: p.reason,
    context: { ...p.context, eventId: id, startedAt: session.startedAt, ...(s.origin ? { origin: s.origin } : {}) },
  })
  await repos.inbox.record({ id, type, payload: input, status: 'applied', result: { adjustmentId: adj.id, kcal: p.kcal, date: p.date } })
  return { status: 'applied', adjustmentId: adj.id, kcal: p.kcal, date: p.date }
}
