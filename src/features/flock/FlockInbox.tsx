// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AppState, View } from 'react-native'
import { flockLink } from '@goose/flock-link'
import { drainInbox, shownSender, type InboxOutcome, type ShownSender } from '@goose/flock-link/inbox'
import { Body, Label, Pill, Sheet } from '@goose/ui-native'
import { useRepos } from '../../app/_db'
import { notifyFlockApplied } from '../../events/changed'
import { acceptWords } from '../../events/accept'
import { createNibblInbox, recordDropped } from '../../events/inbox'
import type { HandleResult } from '../../events'

const changed = (r: HandleResult): boolean => r.status === 'applied' || r.status === 'logged'
const didApply = (o: InboxOutcome<HandleResult>): boolean => o.kind === 'handled' && changed(o.result)

/**
 * Mounted once under the data provider. It takes in what Repr, Runr and Recpy stored in Nibbl's `@goose/flock-link`
 * queue while Nibbl was closed or running: drained on mount, on `onFlockEvent` and when the app comes to the front. A sender
 * Nibbl does not know is asked about once ("Accept training from this Repr?"). Renders nothing unless it has to ask. On web
 * there is no inbox and it does nothing.
 */
export function FlockInbox() {
  const repos = useRepos()
  const inbox = useMemo(() => createNibblInbox(repos), [repos])
  // the sender the question is about (null = no question); Accept and "Not now" act on that sender only
  const [shown, setShown] = useState<ShownSender | null>(null)
  // drains, Accept and "Not now" run one after another, so an Accept never overlaps a drain adding a held event
  const chain = useRef<Promise<void>>(Promise.resolve())
  const enqueue = useCallback((fn: () => Promise<void>) => {
    chain.current = chain.current.then(fn).catch(() => {})
  }, [])

  useEffect(() => {
    let live = true
    // a question left unanswered when the app closed is asked again
    void inbox.held().then((h) => live && setShown(shownSender(h)), () => {})
    const link = flockLink
    if (!link) return () => { live = false }
    const drain = () => {
      enqueue(async () => {
        let applied = false
        await drainInbox(link, async (entry) => {
          const r = await inbox.receive(entry) // a database error throws: the entry stays for the next drain
          if (didApply(r)) applied = true
          if (live && r.kind === 'needs-accept') setShown(shownSender(r.held))
          return 'done'
        }, { onDrop: (e) => recordDropped(repos, e) })
        if (applied) notifyFlockApplied()
      })
    }
    drain()
    const sub = link.addListener('onFlockEvent', drain)
    const app = AppState.addEventListener('change', (s) => { if (s === 'active') drain() })
    return () => { live = false; sub.remove(); app.remove() }
  }, [inbox, repos, enqueue])

  // another sender may still be waiting after this one was answered: ask about it next
  const refresh = async () => setShown(shownSender(await inbox.held()))
  const accept = () => {
    const who = shown
    setShown(null)
    enqueue(async () => {
      const rs = await inbox.accept(who)
      if (rs.some(didApply)) notifyFlockApplied()
      await refresh()
    })
  }
  const notNow = () => {
    const who = shown
    setShown(null)
    enqueue(async () => {
      await inbox.decline(who)
      await refresh()
    })
  }
  const words = shown ? acceptWords(shown.packageName) : null
  return (
    <Sheet scroll={false} visible={shown !== null} onClose={notNow}>
      <Label>{`From ${words?.app ?? ''}`}</Label>
      <Body size="title" style={{ marginTop: 10 }}>{words?.title ?? ''}</Body>
      <Body size="secondary" tone="ink2" style={{ marginTop: 10 }}>{words?.body ?? ''}</Body>
      {shown ? (
        <Body size="secondary" tone="ink3" style={{ marginTop: 10 }}>
          Certificate {shown.certSha256.slice(0, 8)}…{shown.certSha256.slice(-4)}
        </Body>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
        <Pill inverted height={56} label="Accept" onPress={accept} />
        <Pill height={56} label="Not now" onPress={notNow} />
      </View>
    </Sheet>
  )
}
