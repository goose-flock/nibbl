// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * "Sent from this phone": every request Nibbl makes to Open Food Facts, newest first, at most 100, kept in the
 * `sentLog` setting (no migration; it never syncs off the phone). Written by the OFF client hook in offClient.ts,
 * read by You, cleared by You's CLEAR and by "Delete everything" (wipeAll).
 */
import type { Repos } from '../../data/repo'

export interface SentItem {
  at: number
  kind: 'search' | 'barcode'
  /** The search word or the barcode digits, exactly as sent. */
  value: string
}

export const SENT_LOG_KEY = 'sentLog'
export const SENT_LOG_MAX = 100

// One writer at a time, so two requests in the same tick cannot lose an entry.
let chain: Promise<unknown> = Promise.resolve()

export function recordSent(repos: Repos, item: SentItem): Promise<void> {
  const run = chain.then(async () => {
    const cur = (await repos.settings.get<SentItem[]>(SENT_LOG_KEY)) ?? []
    await repos.settings.set(SENT_LOG_KEY, [item, ...cur].slice(0, SENT_LOG_MAX))
  })
  chain = run.catch(() => undefined)
  return run
}

/** Newest first, at most 100. */
export async function listSent(repos: Repos): Promise<SentItem[]> {
  const cur = await repos.settings.get<SentItem[]>(SENT_LOG_KEY)
  return Array.isArray(cur) ? [...cur].sort((a, b) => b.at - a.at).slice(0, SENT_LOG_MAX) : []
}

export async function clearSent(repos: Repos): Promise<void> {
  await repos.settings.set(SENT_LOG_KEY, [])
}
