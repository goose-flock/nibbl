// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { Linking, Pressable, TextInput, View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import { Body, Label, Pill, Screen, Slab, tick } from '@goose/ui-native'
import { fontFamily, space } from '@goose/tokens'
import { useRepos } from './_db'
import { getOffClient, useLookupsOn } from '../features/data/offClient'
import { putPick } from '../features/portion/pick'
import { asSlot, toAdd, toNewFood, toPortion, type ScanParams } from '../features/routes'
import { dayOf } from '../domain/date'
import { slotForTime } from '../domain/usual'
import { cleanBarcode } from '../data/off/normalize'
import { goBack, Headline, TopBar } from '../features/chrome'
import { KeyboardAware } from '../features/common/KeyboardAware'
import { CameraScanner, type CameraState } from '../features/scan/CameraScanner'
import { canLookUp, groupCode, typedCode, type ScanPanel } from '../features/scan/model'
import { resolveScan } from '../features/scan/resolve'

const WHITE = 'rgba(255,255,255,0.96)'
const WHITE2 = 'rgba(255,255,255,0.62)'
/** An opaque dark panel (`08-scan-not-found`): whatever the camera sees must never show through the words. */
const PANEL = '#0d0d0d'

/** `07-scan-camera`, `08-scan-not-found`: always black, a camera. */
export default function ScanScreen() {
  const repos = useRepos()
  const lookupsOn = useLookupsOn()
  const params = useLocalSearchParams() as ScanParams
  const [now] = useState(() => Date.now())
  const date = typeof params.date === 'string' && params.date ? params.date : dayOf(now)
  const slot = asSlot(params.slot) ?? slotForTime(now)

  const [camera, setCamera] = useState<CameraState>('asking')
  const [torch, setTorch] = useState(false)
  const [active, setActive] = useState(true)
  const [typed, setTyped] = useState(false)
  const [text, setText] = useState('')
  const [working, setWorking] = useState<string | null>(null)
  const [panel, setPanel] = useState<ScanPanel | null>(null)
  const busy = useRef(false)
  const onState = useCallback((s: CameraState) => setCamera(s), [])

  // No camera to look through (web, or permission refused): the typed number is the way in.
  const noCamera = camera === 'denied' || camera === 'unavailable'
  const typing = typed || camera === 'unavailable'

  const handle = useCallback(
    async (raw: string) => {
      if (busy.current) return
      if (!cleanBarcode(raw)) return // an unreadable code: keep looking
      busy.current = true
      tick()
      setActive(false)
      setWorking(raw)
      try {
        const step = await resolveScan(repos, getOffClient(), raw, lookupsOn)
        if (step.kind === 'portion') {
          const pick = putPick({ draft: step.draft, food: step.food, last: step.last ?? null, origin: 'barcode' })
          router.replace(toPortion({ pick, date, slot }))
          return
        }
        if (step.kind === 'panel') setPanel(step.panel)
        else setActive(true)
      } catch (e) {
        setPanel({
          kind: 'error', code: raw, title: e instanceof Error && e.message ? e.message : 'The lookup failed.', body: 'Nothing was added. Try again, or search by name.',
          rows: [{ label: 'Try again', action: 'retry' }, { label: 'Search by name', action: 'search' }], slab: { label: 'NUTRITION LABEL', figure: 'Type the numbers in' },
        })
      } finally {
        setWorking(null)
        busy.current = false
      }
    },
    [repos, lookupsOn, date, slot],
  )

  const scanAgain = () => {
    setPanel(null)
    setTyped(false)
    setText('')
    setActive(true)
  }
  const onRow = (action: 'scan_again' | 'search' | 'retry') => {
    if (action === 'scan_again') scanAgain()
    else if (action === 'search') router.replace(toAdd({ date, slot }))
    else if (panel) {
      const code = panel.code
      setPanel(null)
      void handle(code)
    }
  }

  const slab = panel ? (
    <Slab label={panel.slab.label} figure={{ value: panel.slab.figure }} onPress={() => router.replace(toNewFood({ barcode: panel.code, date, slot, log: true }))} />
  ) : (
    <Slab variant="ghost" label="NO BARCODE?" figure={{ value: 'Type the number' }} onPress={() => setTyped((v) => !v)} />
  )

  return (
    <KeyboardAware>
    <Screen mode="black" scroll={false} footer={slab}>
      <View style={{ flex: 1 }}>
        <CameraScanner active={active && !panel && !typing} paused={!!panel || typing} torch={torch} onCode={handle} onState={onState} />
        {/* Brackets, they go quiet while a panel is up. */}
        {!noCamera ? <Brackets dim={!!panel} /> : null}
        <Scrim />
        <TopBar title="Scan" onClose={goBack} closeLabel="Close" color={WHITE} />
        <View style={{ flex: 1 }} />
        {panel ? <PanelView panel={panel} onRow={onRow} /> : (
          <View style={{ paddingBottom: space[16], gap: space[12] }}>
            {!noCamera ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Pill label="Torch" inverted={torch} onPress={() => setTorch((v) => !v)} accessibilityLabel={torch ? 'Torch on' : 'Torch off'} />
              </View>
            ) : null}
            {camera === 'denied' ? (
              <Block title="Camera is off for Nibbl." body="Allow the camera in the phone's settings to scan, or type the number.">
                <Row label="Type the number" onPress={() => setTyped(true)} />
                <Row label="Open settings" onPress={() => void Linking.openSettings()} />
              </Block>
            ) : camera === 'unavailable' ? (
              <Block title="Scanning works on Android." body="Type the number under the barcode. It is looked up the same way.">{null}</Block>
            ) : (
              <Block title="Point at a barcode." body="Codes you scanned before work offline. A new code sends its number, only the number, to Open Food Facts.">{null}</Block>
            )}
            {working ? <Body size="secondary" color={WHITE2}>Looking up {groupCode(working)}…</Body> : null}
            {typing ? <TypedNumber text={text} onChange={setText} onGo={() => void handle(typedCode(text))} /> : null}
          </View>
        )}
      </View>
    </Screen>
    </KeyboardAware>
  )
}

function Block({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <View style={{ gap: space[8] }}>
      <Body color={WHITE} style={{ fontSize: 22, lineHeight: 28 }} accessibilityRole="header">{title}</Body>
      <Body size="secondary" color={WHITE2}>{body}</Body>
      {children}
    </View>
  )
}

function Row({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.16)' }}>
      <Body color={WHITE}>{label}</Body>
      <Body color={WHITE2}>›</Body>
    </Pressable>
  )
}

function TypedNumber({ text, onChange, onGo }: { text: string; onChange: (t: string) => void; onGo: () => void }) {
  const ok = canLookUp(text)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 2, borderBottomColor: WHITE, gap: space[12] }}>
      <TextInput
        value={text}
        onChangeText={onChange}
        onSubmitEditing={ok ? onGo : undefined}
        keyboardType="number-pad"
        autoFocus
        placeholder="Barcode number"
        placeholderTextColor={WHITE2}
        accessibilityLabel="Barcode number"
        style={{ flex: 1, minHeight: 56, color: WHITE, fontFamily: fontFamily.numMedium, fontSize: 34 }}
      />
      <Pressable onPress={ok ? onGo : undefined} disabled={!ok} accessibilityRole="button" accessibilityLabel="Look up" style={{ minHeight: 44, justifyContent: 'center', opacity: ok ? 1 : 0.4 }}>
        <Label color={WHITE}>Look up ›</Label>
      </Pressable>
    </View>
  )
}

function PanelView({ panel, onRow }: { panel: ScanPanel; onRow: (a: 'scan_again' | 'search' | 'retry') => void }) {
  return (
    <View style={{ backgroundColor: PANEL, marginHorizontal: -20, paddingHorizontal: 20, paddingTop: space[24], paddingBottom: space[8], gap: space[12], borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.16)' }}>
      <Label color={WHITE2}>{groupCode(panel.code)}</Label>
      {panel.kind === 'not_found' ? <Headline color={WHITE}>{panel.title}</Headline> : <Headline color={WHITE} size={28}>{panel.title}</Headline>}
      <Body size="secondary" color={WHITE2}>{panel.body}</Body>
      <View>
        {panel.rows.map((r) => (
          <Row key={r.label} label={r.label} onPress={() => onRow(r.action)} />
        ))}
      </View>
    </View>
  )
}

/** A dark vignette behind the header (`07-scan-camera`), so white SCAN and CLOSE read against a bright kitchen. */
function Scrim() {
  const band = (h: number, a: number) => <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: h, backgroundColor: `rgba(0,0,0,${a})` }} />
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -20, right: -20, top: -64, height: 190 }}>
      {band(190, 0.14)}
      {band(150, 0.2)}
      {band(110, 0.3)}
    </View>
  )
}

function Brackets({ dim }: { dim: boolean }) {
  const c = dim ? 'rgba(255,255,255,0.25)' : WHITE
  const arm = { position: 'absolute' as const, width: 34, height: 34, borderColor: c }
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: '22%', alignItems: 'center' }}>
      <View style={{ width: 276, height: 236 }}>
        <View style={[arm, { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 }]} />
        <View style={[arm, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 }]} />
        <View style={[arm, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 }]} />
        <View style={[arm, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 }]} />
      </View>
    </View>
  )
}
