// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The Repr -> Nibbl rule: what a finished training session does to that day's target. Pure.
 *
 * Why not "add back everything you burned" (Nibbl 1 added 100 %)? Burn estimates from a session description are
 * rough, people over-eat the correction, and the app's job is to stop a training day from silently leaving the
 * user 500 kcal short, not to be a calorie bank. So:
 *
 *  1. Burn: kcal = (MET - 1) x weight x hours, using the net-of-resting MET for the session kind and effort.
 *     A measured value (wearable) replaces the estimate. METs (Compendium of Physical Activities, rounded):
 *       strength  3.5 (RPE < 7) | 5.0 (RPE 7-8.5) | 6.0 (RPE > 8.5)      conditioning/mixed  6.0 / 8.0 / 9.0
 *       mobility  2.5                                                    run  MET = 1.035 x speed km/h, clamped 6..14
 *  2. Ignore small sessions: under 15 minutes or under 80 net kcal changes nothing.
 *  3. Eat back `eatBackPct` (default 50 %) of the net burn, at most 600 kcal per session and 800 kcal per day,
 *     rounded to 10.
 *  4. Split the extra energy into macros by session kind (strength/conditioning/mixed 25/50/25 % protein/carbs/fat,
 *     run 10/75/15, mobility 20/50/30), converted at 4/4/9 kcal/g, protein rounded to 5 g.
 *  5. Water: +500 ml per hour of training, rounded to 50, at most 1500 ml.
 *  6. Pain feel: the session counts as it happened but nothing is added (an injured day is not a bigger-eating day).
 *  7. Only sessions dated within [today - 2, today + 1] are applied; older ones are stale and reported as such.
 *
 * Idempotency is by session id: a second event for the same session replaces the first adjustment.
 */
import { addDays } from '../domain/date'
import type { ReprSessionFinishedPayload, TrainingAdjustConfig } from './types'

export const MIN_MINUTES = 15
export const MIN_NET_KCAL = 80
export const MAX_PER_SESSION_KCAL = 600
export const MAX_PER_DAY_KCAL = 800
export const DEFAULT_WEIGHT_KG = 70
export const MAX_AGE_DAYS = 2

export type SkipReason = 'disabled' | 'too_short' | 'too_small' | 'pain' | 'stale' | 'invalid' | 'day_cap_reached'

export interface AdjustmentProposal {
  date: string
  kcal: number
  protein_g: number
  carbs_g: number
  fat_g: number
  water_ml: number
  reason: string
  context: {
    kind: ReprSessionFinishedPayload['kind']
    /** The session's own title ("Easy run, 5.2 km"), when the event had one. */
    title?: string
    durationMin: number
    met: number | null
    netKcal: number
    measured: boolean
    eatBackPct: number
    weightKg: number
    capped: boolean
  }
}

export type Decision = { apply: true; proposal: AdjustmentProposal } | { apply: false; reason: SkipReason; detail?: string }

const MACRO_SPLIT = {
  strength: [0.25, 0.5, 0.25], conditioning: [0.25, 0.5, 0.25], mixed: [0.25, 0.5, 0.25],
  run: [0.1, 0.75, 0.15], mobility: [0.2, 0.5, 0.3],
} as const

/** Net-of-resting MET for a session, or null when it cannot be estimated. */
export function metFor(p: Pick<ReprSessionFinishedPayload, 'kind' | 'avgRpe' | 'distanceM' | 'durationMin'>): number {
  const rpe = p.avgRpe ?? 6
  switch (p.kind) {
    case 'strength': return rpe > 8.5 ? 6 : rpe >= 7 ? 5 : 3.5
    case 'conditioning':
    case 'mixed': return rpe > 8.5 ? 9 : rpe >= 7 ? 8 : 6
    case 'mobility': return 2.5
    case 'run': {
      const kmh = p.distanceM && p.durationMin > 0 ? (p.distanceM / 1000) / (p.durationMin / 60) : 8
      return Math.min(14, Math.max(6, 1.035 * kmh))
    }
  }
}

const round = (n: number, step: number): number => Math.round(n / step) * step

export function isValidPayload(p: ReprSessionFinishedPayload): boolean {
  return !!p && typeof p.sessionId === 'string' && p.sessionId.length > 0 && /^\d{4}-\d{2}-\d{2}$/.test(p.date) &&
    Number.isFinite(p.durationMin) && p.durationMin > 0 && p.durationMin < 24 * 60 &&
    ['strength', 'conditioning', 'run', 'mixed', 'mobility'].includes(p.kind) &&
    (p.avgRpe == null || (p.avgRpe >= 1 && p.avgRpe <= 10)) &&
    (p.measuredKcal == null || (p.measuredKcal >= 0 && p.measuredKcal < 5000))
}

/**
 * Decide what a finished session does to the target.
 * `todayAdjustedKcal` is what other sessions already added to the same date (excluding this session), for the day cap.
 */
export function decideReprAdjustment(
  p: ReprSessionFinishedPayload,
  cfg: TrainingAdjustConfig,
  o: { today: string; weightKg?: number; otherSessionsKcal?: number },
): Decision {
  if (!isValidPayload(p)) return { apply: false, reason: 'invalid' }
  if (!cfg.enabled) return { apply: false, reason: 'disabled' }
  if (p.date < addDays(o.today, -MAX_AGE_DAYS) || p.date > addDays(o.today, 1)) return { apply: false, reason: 'stale', detail: p.date }
  if (p.durationMin < MIN_MINUTES) return { apply: false, reason: 'too_short' }
  if (p.feel === 'pain') return { apply: false, reason: 'pain' }

  const weightKg = cfg.weightKg ?? o.weightKg ?? DEFAULT_WEIGHT_KG
  const measured = p.measuredKcal != null
  const met = measured ? null : metFor(p)
  const netKcal = measured ? (p.measuredKcal as number) : Math.max(0, ((met as number) - 1) * weightKg * (p.durationMin / 60))
  if (netKcal < MIN_NET_KCAL) return { apply: false, reason: 'too_small', detail: String(Math.round(netKcal)) }

  const pct = Math.min(1, Math.max(0, cfg.eatBackPct))
  const roomToday = Math.max(0, MAX_PER_DAY_KCAL - (o.otherSessionsKcal ?? 0))
  const wanted = round(netKcal * pct, 10)
  const kcal = Math.min(wanted, MAX_PER_SESSION_KCAL, roomToday)
  if (kcal < 10) return { apply: false, reason: 'day_cap_reached' }
  const capped = kcal < wanted

  const [pp, cp, fp] = MACRO_SPLIT[p.kind]
  const protein = round((kcal * pp) / 4, 5)
  const carbs = Math.round((kcal * cp) / 4)
  const fat = Math.round((kcal * fp) / 9)
  const water = Math.min(1500, round((p.durationMin / 60) * 500, 50))
  const label = p.title ? `${p.title} (${Math.round(p.durationMin)} min)` : `${p.kind} session, ${Math.round(p.durationMin)} min`
  return {
    apply: true,
    proposal: {
      date: p.date,
      kcal,
      protein_g: protein,
      carbs_g: carbs,
      fat_g: fat,
      water_ml: water,
      reason: `Training day: ${label}. About ${Math.round(netKcal)} kcal burned, ${Math.round(pct * 100)}% added to today's target.`,
      context: { kind: p.kind, ...(p.title ? { title: p.title } : {}), durationMin: p.durationMin, met, netKcal: Math.round(netKcal), measured, eatBackPct: pct, weightKg, capped },
    },
  }
}
