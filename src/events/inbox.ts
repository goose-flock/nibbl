// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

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
    handle: (ev) => handleFlockEvent(repos, ev, o.now ? { now: o.now() } : {}),
  })
}

/** An entry the drain gave up on (peeked more than the limit): kept as a rejected row in `event_inbox`. */
export async function recordDropped(repos: Repos, entry: InboxEntry): Promise<void> {
  await repos.inbox.record({
    id: `dropped:${entry.id}`, type: 'dropped', payload: { sender: entry.sender, at: entry.at },
    status: 'rejected', result: { reason: 'dropped after 5 tries' },
  })
}
