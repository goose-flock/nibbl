// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useRef, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Body, Label, Pill, Screen } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useDb, useGeneric, useRepos } from '../../app/_db'
import { handleFlockEvent } from '../../events'
import { NavRow, ScreenTitle, Section, TopBar, goBack } from '../chrome'
import { sampleReprRunViaRunr, sampleRun, sampleSession, tableCounts } from './dev'

/** `/dev` (long-press the version in You): inject sample flock events, table counts, clear the OFF cache, generic table size. */
export default function DevScreen() {
  const repos = useRepos()
  const db = useDb()
  const generic = useGeneric()
  const [log, setLog] = useState<string[]>([])
  const [counts, setCounts] = useState<{ table: string; rows: number }[]>([])
  const seq = useRef(0)

  const refresh = useCallback(() => {
    void tableCounts(db).then(setCounts)
  }, [db])
  useFocusEffect(refresh)

  const send = async (what: 'repr' | 'runr' | 'both') => {
    const now = Date.now()
    const n = (seq.current += 1) + now
    const results: [string, unknown][] = []
    if (what === 'repr') results.push(['repr.session.finished', await handleFlockEvent(repos, sampleSession(now, n))])
    else {
      const run = sampleRun(now, n)
      results.push(['runr.run.completed', await handleFlockEvent(repos, run)])
      if (what === 'both') results.push(['repr.session.finished (the same run, origin runr)', await handleFlockEvent(repos, sampleReprRunViaRunr(run, now, n))])
    }
    setLog((l) => [...results.map(([t, r]) => `${t}: ${JSON.stringify(r)}`), ...l].slice(0, 12))
    refresh()
  }

  const clearCache = async () => {
    await db.run('DELETE FROM off_product')
    setLog((l) => ['Open Food Facts cache cleared.', ...l].slice(0, 12))
    refresh()
  }

  return (
    <Screen scroll>
      <TopBar onBack={goBack} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>Dev</Label>
        <ScreenTitle>Flock events</ScreenTitle>
      </View>
      <Body size="secondary" tone="ink2" style={{ marginTop: space[12] }}>
        Sample events go through the same handler the transport will use. Open Today to see the training line.
      </Body>
      <View style={{ marginTop: space[16], flexDirection: 'row', flexWrap: 'wrap', gap: space[12] }}>
        <Pill label="Repr session" onPress={() => void send('repr')} />
        <Pill label="Runr run" onPress={() => void send('runr')} />
        <Pill label="Runr run + Repr copy" onPress={() => void send('both')} />
      </View>
      <View style={{ marginTop: space[16], gap: space[8] }} accessibilityLiveRegion="polite">
        {log.map((l, i) => (
          <Body key={`${i}-${l}`} size="secondary" tone={i === 0 ? 'ink' : 'ink3'}>{l}</Body>
        ))}
      </View>

      <Section label="Data">
        {counts.map((c) => (
          <NavRow key={c.table} label={c.table} value={String(c.rows)} hairline={false} />
        ))}
        <Pill label="Clear the Open Food Facts cache" onPress={() => void clearCache()} style={{ alignSelf: 'flex-start' }} />
      </Section>

      <Section label="Generic foods">
        <Body>{generic ? `${generic.size} foods, table version ${generic.version}` : 'Not loaded yet'}</Body>
      </Section>
    </Screen>
  )
}
