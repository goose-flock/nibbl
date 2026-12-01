// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { describe, expect, it } from 'vitest'
import { FLOCK_PACKAGES } from '@goose/flock-events'
import type { InboxEntry } from '@goose/flock-link'
import { drainInbox } from '@goose/flock-link/inbox'
import { createNibblInbox, recordDropped } from '../inbox'
import { setup } from '../../data/__tests__/helpers'
import { acceptWords } from '../accept'

const NOW = new Date(2025, 5, 10, 18, 30).getTime()
const CERT = 'a'.repeat(64)
const session = (id: string) => JSON.stringify({
  v: 1, type: 'repr.session.finished', id, source: 'repr', issuedAt: NOW,
  sessionId: id, date: '2025-06-10', startedAt: NOW - 3_600_000, completedAt: NOW, durationMin: 60, kind: 'strength', avgRpe: 7.5,
})

/** Mimics the Kotlin store: ids, peeks counted on peek for the head only, ack removes. */
function fakeSource(entries: Partial<InboxEntry>[]) {
  const rows: InboxEntry[] = entries.map((e, i) => ({ id: `id${i}`, event: '', sender: FLOCK_PACKAGES.repr, cert: CERT, at: NOW, peeks: 0, ...e }))
  return {
    rows,
    peekInbox: () => rows.map((r, i) => ({ ...r, peeks: i === 0 ? ++r.peeks : r.peeks })), // only the head counts
    ack: (ids: string[]) => {
      let n = 0
      for (const id of ids) {
        const i = rows.findIndex((r) => r.id === id)
        if (i >= 0) { rows.splice(i, 1); n++ }
      }
      return n
    },
  }
}

async function drain(src: ReturnType<typeof fakeSource>, inbox: ReturnType<typeof createNibblInbox>, repos: Awaited<ReturnType<typeof setup>>['repos']) {
  return drainInbox(src, async (e) => { await inbox.receive(e); return 'done' }, { onDrop: (e) => recordDropped(repos, e) })
}

describe('Nibbl inbox', () => {
  it('holds an unknown-certificate sender until Accept, then applies', async () => {
    const { repos } = await setup(NOW)
    await repos.targets.setBase({ kcal: 2200, protein_g: 130, carbs_g: 250, fat_g: 70, water_ml: 2500 }, '2025-06-01')
    const inbox = createNibblInbox(repos, { now: () => NOW })
    const src = fakeSource([{ event: session('s1') }])
    await drain(src, inbox, repos)
    expect(src.rows).toHaveLength(0) // held counts as final: acked
    expect(await repos.inbox.get('s1')).toBeNull()
    expect(await inbox.held()).toHaveLength(1)
    const outcomes = await inbox.accept()
    expect(outcomes[0]).toMatchObject({ kind: 'handled', result: { status: 'applied' } })
    expect((await repos.inbox.get('s1'))?.status).toBe('applied')
    expect(await inbox.held()).toHaveLength(0)
  })

  it('refuses a package it does not list, and acks it', async () => {
    const { repos } = await setup(NOW)
    const inbox = createNibblInbox(repos, { now: () => NOW })
    const src = fakeSource([{ event: session('s1'), sender: 'com.example.other' }])
    await drain(src, inbox, repos)
    expect(src.rows).toHaveLength(0)
    expect(await inbox.held()).toHaveLength(0)
    expect(await repos.inbox.get('s1')).toBeNull()
  })

  it('refuses an event whose source app is not the sender that delivered it', async () => {
    const { repos } = await setup(NOW)
    const inbox = createNibblInbox(repos, { now: () => NOW })
    const src = fakeSource([{ event: session('s1'), sender: FLOCK_PACKAGES.runr }])
    await drain(src, inbox, repos)
    await inbox.accept()
    expect(src.rows).toHaveLength(0)
    expect(await repos.inbox.get('s1')).toBeNull()
  })

  it('a database error is retried: the entry stays and is handled on the next drain', async () => {
    const { repos } = await setup(NOW)
    const inbox = createNibblInbox(repos, { now: () => NOW })
    const src = fakeSource([{ event: session('s1') }])
    await drain(src, inbox, repos)
    await inbox.accept() // trusts the sender; later events skip the question
    src.rows.push({ id: 'again', event: session('s2'), sender: FLOCK_PACKAGES.repr, cert: CERT, at: NOW, peeks: 0 })
    const realGet = repos.inbox.get
    let fail = true
    repos.inbox.get = async (id: string) => { if (fail) throw new Error('database is locked'); return realGet(id) }
    const first = await drain(src, inbox, repos)
    expect(first.retry).toBe(1)
    expect(src.rows).toHaveLength(1)
    fail = false
    const second = await drain(src, inbox, repos)
    expect(second.done).toBe(1)
    expect(src.rows).toHaveLength(0)
  })

  it('records an entry dropped after too many tries', async () => {
    const { repos } = await setup(NOW)
    const inbox = createNibblInbox(repos, { now: () => NOW })
    const src = fakeSource([{ event: session('s1'), peeks: 5 }]) // the next peek makes it 6
    const r = await drain(src, inbox, repos)
    expect(r.dropped).toHaveLength(1)
    expect(src.rows).toHaveLength(0)
    expect(await repos.inbox.get('dropped:id0')).toMatchObject({ status: 'rejected', result: { reason: 'dropped after 5 tries' } })
  })

  it('the accept sheet names the app and the kind of event', () => {
    expect(acceptWords(FLOCK_PACKAGES.repr)).toMatchObject({ app: 'Repr', title: 'Accept training from this Repr?' })
    expect(acceptWords(FLOCK_PACKAGES.runr).body).toContain('its runs reach Nibbl')
    expect(acceptWords(FLOCK_PACKAGES.recpy)).toMatchObject({ title: 'Accept meals from this Recpy?' })
  })
})
