// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useState } from 'react'
import { View } from 'react-native'
import { Body, Label, Screen } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useDb, useRepos } from '../../app/_db'
import { NavRow, ScreenTitle, TopBar, goBack } from '../chrome'
import { shareText } from './files'
import { buildExport } from './exporter'
import { EXPORT_OPTIONS, type ExportKind } from './model'

/** `/export`: Diary (CSV), Water (CSV), Full backup (JSON); each opens the share sheet. */
export default function ExportScreen() {
  const repos = useRepos()
  const db = useDb()
  const [busy, setBusy] = useState<ExportKind | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const run = async (kind: ExportKind) => {
    if (busy) return
    setMessage(null)
    setBusy(kind)
    try {
      const built = await buildExport(repos, db, kind)
      if (!built.ok) setMessage(built.empty)
      else if (!(await shareText(built.name, built.text, built.mime))) setMessage('Sharing is not available on this device.')
    } catch (e) {
      setMessage(`Export failed. ${e instanceof Error ? e.message : ''}`.trim())
    } finally {
      setBusy(null)
    }
  }

  return (
    <Screen scroll>
      <TopBar onBack={goBack} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>Export</Label>
        <ScreenTitle>Take it with you</ScreenTitle>
      </View>
      <View style={{ marginTop: space[24] }}>
        {EXPORT_OPTIONS.map((o) => (
          <NavRow key={o.kind} label={busy === o.kind ? 'Preparing…' : o.label} sub={o.sub} onPress={() => void run(o.kind)} accessibilityLabel={o.label} />
        ))}
      </View>
      {message ? (
        <Body size="secondary" tone="ink2" style={{ marginTop: space[16] }} accessibilityLiveRegion="polite">{message}</Body>
      ) : null}
    </Screen>
  )
}
