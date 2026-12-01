// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useState } from 'react'
import { View } from 'react-native'
import { Body, Label, Pill, Screen, Sheet, Slab } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useDb, useRepos } from '../../app/_db'
import { restoreJson, RestoreError } from '../../data/export'
import { importAuto, importEntries, type ImportResult } from '../../data/import'
import { ScreenTitle, TopBar, WrongLine, goBack } from '../chrome'
import { pickText } from './files'
import { RESTORE_CONFIRM, importPreview, importSummary, isBackupText, restoreLines, thousands } from './model'

type Stage =
  | { kind: 'idle' }
  | { kind: 'preview'; name: string; parsed: ImportResult }
  | { kind: 'backup'; name: string; text: string }
  | { kind: 'done'; lines: string[] }

/**
 * `/import`: pick a file, the format is detected (`importAuto`), a preview, then one slab. A Nibbl JSON backup goes to
 * Restore instead: a confirm sheet, then a count per table. Re-importing adds nothing.
 */
export default function ImportScreen() {
  const repos = useRepos()
  const db = useDb()
  const [stage, setStage] = useState<Stage>({ kind: 'idle' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  const choose = async () => {
    setError(null)
    setBusy(true)
    try {
      const picked = await pickText()
      if (!picked) return
      if (isBackupText(picked.text)) setStage({ kind: 'backup', name: picked.name, text: picked.text })
      else setStage({ kind: 'preview', name: picked.name, parsed: importAuto(picked.text) })
    } catch (e) {
      setError(`Could not read that file. ${e instanceof Error ? e.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const runImport = async () => {
    if (stage.kind !== 'preview' || busy) return
    setBusy(true)
    try {
      const s = await importEntries(repos, stage.parsed)
      setStage({ kind: 'done', lines: [importSummary(s), ...(s.warnings.length ? [`${thousands(s.warnings.length)} ${s.warnings.length === 1 ? 'warning' : 'warnings'}.`] : [])] })
    } catch (e) {
      setError(`Import failed. ${e instanceof Error ? e.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const runRestore = async () => {
    if (stage.kind !== 'backup' || busy) return
    setConfirm(false)
    setBusy(true)
    try {
      const counts = await restoreJson(db, stage.text)
      const lines = restoreLines(counts)
      setStage({ kind: 'done', lines: lines.length ? lines.map((l) => `${l.label} ${thousands(l.count)}`) : ['Nothing new: everything in that backup was already here.'] })
    } catch (e) {
      setError(e instanceof RestoreError ? e.message : `Restore failed. ${e instanceof Error ? e.message : ''}`.trim())
    } finally {
      setBusy(false)
    }
  }

  const preview = stage.kind === 'preview' ? importPreview(stage.parsed) : null
  const footer =
    stage.kind === 'preview' && preview?.slab ? (
      <Slab label="IMPORT" figure={{ value: preview.slab }} onPress={() => void runImport()} />
    ) : stage.kind === 'backup' ? (
      <Slab label="BACKUP" figure={{ value: 'Restore' }} onPress={() => setConfirm(true)} />
    ) : stage.kind === 'done' ? (
      <Slab variant="ghost" label="DONE" figure={{ value: 'Back to You' }} onPress={goBack} />
    ) : undefined

  return (
    <Screen scroll footer={footer}>
      <TopBar onBack={goBack} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>Import</Label>
        <ScreenTitle>{stage.kind === 'done' ? 'Done' : stage.kind === 'backup' ? 'Restore a backup' : 'Bring your data in'}</ScreenTitle>
      </View>

      {stage.kind === 'idle' ? (
        <View style={{ marginTop: space[24], gap: space[16] }}>
          <Body tone="ink2">A MyFitnessPal, Cronometer or Nibbl export (CSV), or a Nibbl backup (JSON). The format is detected. What is already here is skipped, so importing a file twice adds nothing.</Body>
          <Pill label={busy ? 'Reading…' : 'Choose file'} onPress={busy ? undefined : () => void choose()} style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : null}

      {stage.kind === 'preview' && preview ? (
        <View style={{ marginTop: space[24], gap: space[12] }}>
          <Label tone="ink3">{stage.name}</Label>
          <Body>{preview.line}</Body>
          {preview.warnings.map((w) => (
            <Body key={w} size="secondary" tone="ink3">{w}</Body>
          ))}
          <Pill label="Choose another file" onPress={() => void choose()} style={{ alignSelf: 'flex-start', marginTop: space[8] }} />
        </View>
      ) : null}

      {stage.kind === 'backup' ? (
        <View style={{ marginTop: space[24], gap: space[12] }}>
          <Label tone="ink3">{stage.name}</Label>
          <Body>A Nibbl backup.</Body>
          <Body size="secondary" tone="ink2">{RESTORE_CONFIRM}</Body>
        </View>
      ) : null}

      {stage.kind === 'done' ? (
        <View style={{ marginTop: space[24], gap: space[8] }} accessibilityLiveRegion="polite">
          {stage.lines.map((l) => (
            <Body key={l}>{l}</Body>
          ))}
        </View>
      ) : null}

      {error ? <View style={{ marginTop: space[16] }}><WrongLine>{error}</WrongLine></View> : null}

      <Sheet visible={confirm} onClose={() => setConfirm(false)} scroll={false}>
        <View style={{ padding: space[24], gap: space[16] }}>
          <Body size="title">Restore this backup?</Body>
          <Body size="secondary" tone="ink2">{RESTORE_CONFIRM}</Body>
          <View style={{ flexDirection: 'row', gap: space[12] }}>
            <Pill label="Cancel" onPress={() => setConfirm(false)} />
            <Pill label="Restore" inverted onPress={() => void runRestore()} />
          </View>
        </View>
      </Sheet>
    </Screen>
  )
}
