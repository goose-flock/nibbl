// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Goal } from '../domain/estimate'
import type { RunCompletedEvent, SessionFinishedEvent } from '@goose/flock-events'

/**
 * Flock events as Nibbl receives them. The envelope is the package's flat one (`v: 1, type, id, source, issuedAt`
 * plus the event's own fields);  `@goose/flock-events` defines and validates every event, so this file
 * holds only what Nibbl adds: the facts the training rule needs and the user's setting.
 */
export type { RunCompletedEvent, SessionFinishedEvent }

/** The facts of one training session as the rule reads them: a Repr session, or a runr run mapped onto the same shape. */
export interface ReprSessionFinishedPayload {
  /** Repr's session id, or runr's run id. One adjustment per id and source. */
  sessionId: string
  /** The local calendar day of the session, YYYY-MM-DD. */
  date: string
  startedAt: number
  completedAt: number
  /** Wall-clock minutes (for a run: moving time). */
  durationMin: number
  kind: SessionFinishedEvent['kind']
  setsCompleted?: number
  volumeKg?: number
  /** Distance covered in metres for runs. */
  distanceM?: number
  avgRpe?: number
  /**
   * Only from a real measurement (a wearable). Nibbl's rule treats it as the NET burn (above resting).
   * runr's `run.caloriesKcal` is runr's own estimate and is never passed on.
   */
  measuredKcal?: number
  feel?: SessionFinishedEvent['feel']
  title?: string
}

/** Which app's training the adjustment came from. Stored in `target_adjustment.source`. */
export type TrainingSource = 'repr' | 'runr'

export interface TrainingAdjustConfig {
  enabled: boolean
  /** Share of the estimated net training burn that is added to the day's target (0..1). Default 0.5. */
  eatBackPct: number
  /** Body weight for the burn estimate; falls back to the profile, then 70 kg. */
  weightKg?: number
}

export const DEFAULT_TRAINING_ADJUST: TrainingAdjustConfig = { enabled: true, eatBackPct: 0.5 }

/**
 * "Training adds to target" while the user has not set `trainingAdjust`: on, except off for the
 * fat-loss goal.
 */
export function defaultTrainingAdjust(goal?: Goal | null): { enabled: boolean; eatBackPct: number } {
  return { enabled: goal !== 'fat_loss', eatBackPct: DEFAULT_TRAINING_ADJUST.eatBackPct }
}
