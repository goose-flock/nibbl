// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The one Open Food Facts client of the app, so pacing (1 request a second), the search budget and the sent log are
 * global. `null` while "Online lookups" is off in You.
 *
 * The client carries the search budget (10 searches and 60 product reads a minute, see
 * src/data/off/client.ts) and reports every request it sends to the sent log. You's "Online lookups" switch writes
 * `settings.set('offEnabled', on)` and then calls `setLookupsOn(on)`; `useLookupsOn()` re-renders on the flip.
 */
import { useSyncExternalStore } from 'react'
import { createOffClient, type OffClient } from '../../data/off/client'
import type { Repos } from '../../data/repo'
import { recordSent } from './sentLog'

let client: OffClient | null = null
let lookupsOn = true
const listeners = new Set<() => void>()

/** Called once by bootstrapData (src/app/_db.ts) with the repositories and the stored switch. */
export function initOffClient(repos: Repos, on: boolean): void {
  // The log is a courtesy to the person: a failed write must never break a lookup.
  client = createOffClient({ onRequest: (r) => void recordSent(repos, { at: Date.now(), kind: r.kind, value: r.value }).catch(() => undefined) })
  setLookupsOn(on)
}

/** The app's client, or null when lookups are off (or before boot). */
export function getOffClient(): OffClient | null {
  return lookupsOn ? client : null
}

/** Flip the switch (You writes `settings.set('offEnabled', on)` first, then calls this). */
export function setLookupsOn(on: boolean): void {
  lookupsOn = on
  for (const l of listeners) l()
}

/** True while Open Food Facts may be asked (the "Online lookups" switch in You). Re-renders when it flips. */
export function useLookupsOn(): boolean {
  return useSyncExternalStore(subscribe, () => lookupsOn, () => true)
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => void listeners.delete(l)
}
