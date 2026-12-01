// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { FLOCK_APPS, FLOCK_PACKAGES, parseEnvelope } from '@goose/flock-events'
import type { InboxEntry } from '@goose/flock-link'
import { createFlockInbox, type FlockInbox } from '@goose/flock-link/inbox'
import type { Repos } from '../data/repo'
import { handleFlockEvent, type HandleResult } from './index'
import { KNOWN_CERTS } from './trust'

/**
 * Nibbl's flock inbox: the shared trust check and held-event logic over the local key/value table, handing each trusted
 * event to `handleFlockEvent`. A database error throws out of `receive`, so the drain retries that entry.
 */
export function createNibblInbox(repos: Repos, o: { now?: () => number } = {}): FlockInbox<HandleResult> {
  return createFlockInbox<HandleResult>({
    kv: repos.local,
    known: KNOWN_CERTS,
    handle: async (ev, from) => {
      const refusal = sourceMismatch(ev, from.packageName)
      if (refusal) return { status: 'rejected', reason: refusal }
      return handleFlockEvent(repos, ev, o.now ? { now: o.now() } : {})
    },
  })
}

/**
 * Defence in depth: the envelope `source` app must be the app whose package delivered the event. Returns the reason to
 * refuse, or null. An event that is not an envelope is left to `handleFlockEvent` to reject.
 */
function sourceMismatch(ev: unknown, sender: string): string | null {
  const env = parseEnvelope(ev)
  if (!env.ok) return null
  const source = env.envelope.source
  const app = FLOCK_APPS.find((a) => FLOCK_PACKAGES[a] === sender)
  if (!app || app !== source) return `Event source "${source}" does not match its sender ${sender}`
  return null
}

/** An entry the drain gave up on (peeked more than the limit): kept as a rejected row in `event_inbox`. */
export async function recordDropped(repos: Repos, entry: InboxEntry): Promise<void> {
  await repos.inbox.record({
    id: `dropped:${entry.id}`, type: 'dropped', payload: { sender: entry.sender, at: entry.at },
    status: 'rejected', result: { reason: 'dropped after 5 tries' },
  })
}
