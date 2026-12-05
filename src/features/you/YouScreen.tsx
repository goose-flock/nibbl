// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, Text, TextInput, View } from 'react-native'
import Constants from 'expo-constants'
import { router, useFocusEffect } from 'expo-router'
import { getIcon, isIconSwitchingSupported } from '@goose/app-icons'
import { Body, FlockAbout, Label, Screen, Segmented, Slab, Switch, useTheme } from '@goose/ui-native'
import { fontFamily, space } from '@goose/tokens'
import { useDb, useRepos } from '../../app/_db'
import { seedStarterFoods } from '../../data/off/starter'
import { wipeAll } from '../../data/reset'
import type { BaseTarget } from '../../data/repo/target'
import { dayOf } from '../../domain/date'
import type { WaterUnit } from '../../domain/units'
import { defaultTrainingAdjust } from '../../events'
import { readGoal } from '../../events/goal'
import { initOffClient, setLookupsOn } from '../data/offClient'
import { clearSent, listSent, type SentItem } from '../data/sentLog'
import { KeyboardAware } from '../common/KeyboardAware'
import { toAppIcon, toDev, toExport, toImport, toMeals, toTargets } from '../routes'
import { LabelButton, NavRow, Name22, ScreenTitle, Section, WrongLine } from '../chrome'
import {
  DELETE_PHRASE, SENT_EMPTY, SENT_FOOTER, SENT_INTRO, SOURCE_LINES, confirmMatches, sentRows, targetValues, trainingOn,
} from './model'
import { LOOK_KEY, LOOKS, readLook, type Look } from './look'
import { applyLook } from './applyLook'
import { iconLabel } from '../appIcons/iconSets'
import { starterSet } from '../../data/starterSet'

const WATER_UNITS: { value: WaterUnit; label: string }[] = [{ value: 'ml', label: 'ml' }, { value: 'oz', label: 'oz' }, { value: 'glasses', label: 'glasses' }]

/** `/you`: settings, the sent list, data, About. */
export default function YouScreen() {
  const repos = useRepos()
  const db = useDb()
  const { palette } = useTheme()
  const [base, setBase] = useState<BaseTarget | null>(null)
  const [training, setTraining] = useState(true)
  const [lookups, setLookups] = useState(true)
  const [unit, setUnit] = useState<WaterUnit>('ml')
  const [sent, setSent] = useState<SentItem[]>([])
  const [now, setNow] = useState(() => Date.now())
  const [confirming, setConfirming] = useState(false)
  const [typed, setTyped] = useState('')
  const [about, setAbout] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [look, setLook] = useState<Look>('black')
  const [icon, setIconId] = useState<string>(() => getIcon())
  const gen = useRef(0)

  const refresh = useCallback(() => {
    const g = ++gen.current
    void (async () => {
      const [b, goal, stored, off, u, items, lk] = await Promise.all([
        repos.targets.baseFor(dayOf(Date.now())),
        readGoal(repos),
        repos.settings.get('trainingAdjust'),
        repos.settings.get('offEnabled'),
        repos.settings.get('waterUnit'),
        listSent(repos),
        readLook(repos.settings),
      ])
      if (g !== gen.current) return
      setBase(b)
      setTraining(trainingOn(stored, goal))
      setLookups(off !== false)
      setUnit(u ?? 'ml')
      setLook(lk)
      setSent(items)
      setNow(Date.now())
    })()
  }, [repos])

  useFocusEffect(refresh)
  useFocusEffect(useCallback(() => setIconId(getIcon()), []))
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh())
    return () => sub.remove()
  }, [refresh])

  const values = targetValues(base)
  const rows = sentRows(sent, now)
  const version = Constants.expoConfig?.version ?? '2.0.0'

  const setTrainingOn = async (on: boolean) => {
    setTraining(on)
    const stored = await repos.settings.get('trainingAdjust')
    const goal = await readGoal(repos)
    await repos.settings.set('trainingAdjust', { ...defaultTrainingAdjust(goal), ...(stored ?? {}), enabled: on })
  }
  const setLookupsSwitch = async (on: boolean) => {
    setLookups(on)
    await repos.settings.set('offEnabled', on)
    setLookupsOn(on)
  }
  const pickLook = async (l: Look) => {
    setLook(l)
    applyLook(l)
    await repos.settings.set(LOOK_KEY, l)
  }

  const setWaterUnit = async (u: WaterUnit) => {
    setUnit(u)
    await repos.settings.set('waterUnit', u)
  }
  const clear = async () => {
    await clearSent(repos)
    setSent([])
  }

  const deleteAll = async () => {
    if (!confirmMatches(typed) || busy) return
    setBusy(true)
    setMessage(null)
    try {
      await wipeAll(db)
      applyLook('black') // the wipe took the Look setting with it
      setLook('black')
      await seedStarterFoods(repos.foods, repos.settings, starterSet)
      initOffClient(repos, true)
      setConfirming(false)
      setTyped('')
      router.replace('/')
    } catch (e) {
      setMessage(`Could not delete: ${e instanceof Error ? e.message : 'unknown error'}`)
    } finally {
      setBusy(false)
    }
  }

  const footer = confirming ? (
    <Slab
      label="THIS CANNOT BE UNDONE"
      figure={{ value: 'Delete everything' }}
      variant={confirmMatches(typed) ? 'primary' : 'ghost'}
      onPress={confirmMatches(typed) ? () => void deleteAll() : undefined}
      haptic={confirmMatches(typed) ? 'heavy' : false}
    />
  ) : undefined

  return (
    <KeyboardAware>
    <Screen scroll footer={footer}>
      <View style={{ paddingTop: space[32], gap: space[8] }}>
        <Label>You</Label>
        <ScreenTitle>Settings</ScreenTitle>
      </View>

      <View style={{ marginTop: space[24] }}>
        <NavRow label="Bring your data" sub="From MyFitnessPal, Cronometer or a Nibbl backup" onPress={() => router.push(toImport())} hairline={false} />
        <NavRow label="Target" value={values.target} onPress={() => router.push(toTargets())} />
        <NavRow label="Protein" value={values.protein} onPress={() => router.push(toTargets())} />
        <NavRow
          label="Training adds to target"
          sub="From Repr and Runr, on this phone"
          right={<Switch value={training} onChange={(v) => void setTrainingOn(v)} accessibilityLabel="Training adds to target" tone="ink" />}
        />
      </View>

      <View style={{ marginTop: space[24], gap: space[8] }}>
        <Label>Privacy</Label>
        <Name22>Sent from this phone</Name22>
        <Body tone="ink2">{SENT_INTRO}</Body>
      </View>
      <View style={{ marginTop: space[12], borderTopWidth: 1, borderTopColor: palette.hair }}>
        {rows.length === 0 ? (
          <View style={{ minHeight: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
            <Body tone="ink2">{SENT_EMPTY}</Body>
          </View>
        ) : (
          rows.map((r) => (
            <View key={r.key} accessible accessibilityLabel={`${r.time}, ${r.kind.toLowerCase()}, ${r.value}`} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, gap: space[12], borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
              <View style={{ width: 112 }}>
                <Body tone="ink2">{r.time}</Body>
              </View>
              <View style={{ width: 112 }}>
                <Label tone="ink3" numberOfLines={1}>{r.kind}</Label>
              </View>
              <Text numberOfLines={1} style={{ flex: 1, color: palette.ink, fontFamily: fontFamily.numMedium, fontSize: 22 }}>{r.value}</Text>
            </View>
          ))
        )}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56, gap: space[12], borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
          <View style={{ flex: 1 }}>
            <Body size="secondary" tone="ink2">{SENT_FOOTER}</Body>
          </View>
          <LabelButton label="Clear" onPress={() => void clear()} disabled={rows.length === 0} />
        </View>
        <NavRow
          label="Online lookups"
          sub="Look up barcodes and searches in Open Food Facts"
          hairline={false}
          right={<Switch value={lookups} onChange={(v) => void setLookupsSwitch(v)} accessibilityLabel="Online lookups" tone="ink" />}
        />
      </View>

      <View style={{ marginTop: space[24], gap: space[8] }}>
        <Label tone="ink3">Water unit</Label>
        <Segmented<WaterUnit> options={WATER_UNITS} value={unit} onChange={(u) => void setWaterUnit(u)} accessibilityLabel="Water unit" />
      </View>

      <View style={{ marginTop: space[24], gap: space[8] }}>
        <Label>Look</Label>
        <Segmented<Look> options={LOOKS} value={look} onChange={(l) => void pickLook(l)} accessibilityLabel="Look" />
        {isIconSwitchingSupported ? <NavRow label="App icon" value={iconLabel(icon)} onPress={() => router.push(toAppIcon())} hairline={false} /> : null}
      </View>

      <View style={{ marginTop: space[24] }}>
        <NavRow label="Saved meals" onPress={() => router.push(toMeals())} />
        <NavRow label="Export" onPress={() => router.push(toExport())} />
        <NavRow label="Restore a backup" onPress={() => router.push(toImport())} />
        <NavRow label="Delete everything" onPress={() => setConfirming((c) => !c)} />
        {__DEV__ ? <NavRow label="Dev" sub="Sample flock events, table counts" onPress={() => router.push(toDev())} /> : null}
      </View>

      {confirming ? (
        <View style={{ marginTop: space[12], gap: space[12] }}>
          <Body size="secondary" tone="ink2">
            This erases your diary, foods, saved meals, targets and settings from this phone, and the list above. The starter foods come back. It cannot be undone. Type {DELETE_PHRASE} to confirm.
          </Body>
          <TextInput
            value={typed}
            onChangeText={setTyped}
            autoCapitalize="characters"
            autoCorrect={false}
            placeholder={DELETE_PHRASE}
            placeholderTextColor={palette.ink3}
            accessibilityLabel="Type DELETE to confirm"
            style={{ height: 48, borderBottomWidth: 1, borderBottomColor: palette.hair, color: palette.ink, fontFamily: fontFamily.wordRegular, fontSize: 17 }}
          />
          {message ? <WrongLine>{message}</WrongLine> : null}
        </View>
      ) : null}

      {/* Sources, licences and the flock's About block: one row, open on demand. */}
      <View style={{ marginTop: space[24] }}>
        <NavRow
          label="About Nibbl"
          sub={`Version ${version}, food sources and licences`}
          right={<Label tone="ink2">{about ? 'Hide' : 'Show'}</Label>}
          onPress={() => setAbout((a) => !a)}
          accessibilityLabel={`About Nibbl, version ${version}, food sources and licences. ${about ? 'Hide' : 'Show'}`}
        />
      </View>
      {about ? (
        <>
          <Section label="Sources">
            {SOURCE_LINES.map((l) => (
              <Body key={l} size="secondary" tone="ink2">{l}</Body>
            ))}
          </Section>
          {/* The same About block as every flock app. In development builds a long press on it opens Dev. */}
          <Pressable
            onLongPress={__DEV__ ? () => router.push(toDev()) : undefined}
            delayLongPress={1200}
            accessible={false}
            style={{ marginTop: space[32], borderTopWidth: 1, borderTopColor: palette.hair, paddingTop: space[16] }}
          >
            <FlockAbout app="nibbl" version={version} hasAccount={false} />
          </Pressable>
        </>
      ) : null}
    </Screen>
    </KeyboardAware>
  )
}
