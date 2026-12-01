// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The Dev screen's helpers: sample flock events, built with the package types, and the counts.
 * Not part of the product: development builds only (`__DEV__`), reached by the Dev row or a long press on About in You.
 */
import { EVENT_RUN_COMPLETED, RUNR_SOURCE, runCompletedId, type RunCompletedEvent, type SessionFinishedEvent } from '@goose/flock-events'
import type { Db } from '../../data/db'
import { SYNC_TABLES } from '../../data/repo/base'
import { dayOf } from '../../domain/date'

export type DevEvent = 'repr_session' | 'runr_run' | 'repr_run_via_runr'

/** A Repr strength session that ended now (60 minutes, RPE 7.5). */
export function sampleSession(now: number, n: number): SessionFinishedEvent {
  return {
    v: 1, type: 'repr.session.finished', id: `dev:repr:${n}`, source: 'repr', issuedAt: now,
    sessionId: `dev-session-${n}`, date: dayOf(now), startedAt: now - 3_600_000, completedAt: now, durationMin: 60, kind: 'strength',
    avgRpe: 7.5, title: 'Rings (dev sample)',
  }
}

/** A runr run of 5.2 km in 30 minutes that ended now. */
export function sampleRun(now: number, n: number): RunCompletedEvent {
  const startedAt = now - 1_860_000
  const runId = `dev-run-${n}`
  return {
    v: 1, type: EVENT_RUN_COMPLETED, id: runCompletedId(runId), source: RUNR_SOURCE, issuedAt: now,
    session: { source: RUNR_SOURCE, externalId: runId, name: 'Easy run', startedAt, durationSec: 1800, exercises: [{ exerciseId: 'run', sets: [{ distanceM: 5200, durationSec: 1800 }] }] },
    run: { id: runId, distanceM: 5200, movingSec: 1800, elapsedSec: 1860, avgPaceSecPerKm: 346, elevationGainM: null, avgHeartRate: null, caloriesKcal: null, splits: [] },
  }
}

/** The same run as Repr reports it (origin runr): the event that must be counted once. */
export function sampleReprRunViaRunr(run: RunCompletedEvent, now: number, n: number): SessionFinishedEvent {
  return {
    ...sampleSession(now, n), id: `dev:repr-run:${n}`, sessionId: `dev-repr-run-${n}`, kind: 'run', distanceM: run.run.distanceM,
    durationMin: run.run.movingSec / 60, startedAt: run.session.startedAt, completedAt: run.session.startedAt + run.run.elapsedSec * 1000, title: 'Run (dev sample)',
    origin: { source: RUNR_SOURCE, externalId: run.run.id },
  }
}

/** Rows per table (including soft-deleted, which the sync tables keep), the event inbox and the OFF cache. */
export async function tableCounts(db: Db): Promise<{ table: string; rows: number }[]> {
  const out: { table: string; rows: number }[] = []
  for (const t of [...SYNC_TABLES, 'event_inbox', 'off_product']) {
    const r = await db.get<{ c: number }>(`SELECT COUNT(*) c FROM ${t}${t === 'event_inbox' || t === 'off_product' ? '' : ' WHERE deleted=0'}`)
    out.push({ table: t, rows: r?.c ?? 0 })
  }
  return out
}
