// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { BackHandler, View } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { Body, Label, Screen, Segmented, Sheet, Slab } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import { readGoal } from '../../events/goal'
import { dayOf } from '../../domain/date'
import { isUsableProfile, type Profile, type Strictness } from '../../domain/estimate'
import type { WaterUnit } from '../../domain/units'
import { FigureInput } from '../common/FigureInput'
import { KeyboardAware, KeyboardPad } from '../common/KeyboardAware'
import { Field, LabelButton, NavRow, ScreenTitle, TopBar, WrapChoice, goBack } from '../chrome'
import { floorAsk, type FloorAsk } from '../care/model'
import type { TargetsParams } from '../routes'
import {
  ACTIVITY_OPTIONS, ESTIMATE_WEIGHT_NOTE, PACE_OPTIONS, strictnessOf, GOAL_OPTIONS, SEX_OPTIONS, choiceOf, draftFromBase, emptyEstimate, estimateFormOf, estimatePreview,
  macroNote, profileOf, slabOf, toTarget, waterFromInput, waterText, waterToInput, waterUnitLabel, withCarbsFat, withEstimate, withGoal, withKcal,
  withProtein, withUnits, type EstimateForm, type GoalChoice, type TargetDraft,
} from './model'

type SheetKind = 'macros' | 'water' | 'estimate' | null

/** `/targets?estimate`: goal and two figures; the estimate is an optional sheet. */
export default function TargetsScreen() {
  const repos = useRepos()
  const params = useLocalSearchParams() as TargetsParams
  const [today] = useState(() => dayOf(Date.now()))
  const [draft, setDraft] = useState<TargetDraft | null>(null)
  const [profile, setProfile] = useState<(Profile & { strictness?: Strictness }) | null>(null)
  const [unit, setUnit] = useState<WaterUnit>('ml')
  const [sheet, setSheet] = useState<SheetKind>(params.estimate === '1' ? 'estimate' : null)
  const [est, setEst] = useState<EstimateForm>(emptyEstimate)
  const [saving, setSaving] = useState(false)
  /** A target under the safe minimum is about to be saved: the "Are you sure?" sheet. Nothing is saved until the person answers. */
  const [ask, setAsk] = useState<FloorAsk | null>(null)
  const [error, setError] = useState<string | null>(null)
  /** A calories or protein figure was typed and not saved yet: Back keeps it instead of dropping it. */
  const [typed, setTyped] = useState(false)

  useEffect(() => {
    let live = true
    void (async () => {
      const [base, goal, p, u] = await Promise.all([repos.targets.baseFor(today), readGoal(repos), repos.settings.get('profile'), repos.settings.get('waterUnit')])
      if (!live) return
      setDraft(draftFromBase(base, goal))
      const usable = p && isUsableProfile(p) ? p : null
      setProfile(usable)
      setEst(estimateFormOf(usable))
      setUnit(u ?? 'ml')
    })()
    return () => {
      live = false
    }
  }, [repos, today])

  if (!draft) {
    return (
      <Screen>
        <TopBar onBack={goBack} />
      </Screen>
    )
  }

  const weight = profile?.weightKg ?? null
  const slab = slabOf(draft)
  const note = macroNote(draft)
  const set = (d: TargetDraft) => {
    setDraft(d)
    setError(null)
  }

  const typedSet = (d: TargetDraft) => {
    set(d)
    setTyped(true)
  }

  const save = async (sure = false) => {
    const t = toTarget(draft, weight)
    if (!t || saving) return
    // Below the safe minimum: warn and ask, then do exactly what the person chooses. Never blocks.
    const floor = sure ? null : floorAsk(t.kcal, profile?.sex)
    if (floor) {
      setAsk(floor)
      return
    }
    setSaving(true)
    try {
      await repos.targets.setBase(t, today, draft.estimated ? 'estimate' : 'manual')
      await repos.settings.set('goal', draft.goal)
      if (profile) await repos.settings.set('profile', { ...profile, goal: draft.goal })
      goBack()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the target.')
      setSaving(false)
    }
  }

  // Back with a typed, usable figure saves it ("Save target from today" would have); otherwise it just leaves.
  const back = () => {
    if (typed && toTarget(draft, weight)) void save()
    else goBack()
  }

  const keepSafer = () => {
    if (ask) set(withKcal(draft, ask.floor, weight))
    setAsk(null)
  }
  const setAnyway = () => {
    setAsk(null)
    void save(true)
  }

  const preview = estimatePreview(est, draft.goal)
  const applyEstimate = async () => {
    const p = profileOf(est)
    if (!p || !preview) return
    setProfile({ ...p, strictness: strictnessOf(est.pace) })
    // The typed profile is kept on this phone so the estimate sheet opens filled in.
    await repos.settings.set('profile', { ...p, goal: draft.goal, strictness: strictnessOf(est.pace) })
    set(withEstimate(draft, preview.target))
    setSheet(null)
  }

  return (
    <KeyboardAware>
    <Screen scroll footer={<Slab label={slab.label} figure={{ value: slab.figure }} variant={slab.enabled ? 'primary' : 'ghost'} onPress={slab.enabled ? () => void save() : undefined} />}>
      <BackSaves active={typed && toTarget(draft, weight) != null && !saving} onBack={() => void save()} />
      <TopBar onBack={back} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>You</Label>
        <ScreenTitle>Daily target</ScreenTitle>
      </View>
      <View style={{ marginTop: space[24] }}>
        <Segmented<GoalChoice> options={GOAL_OPTIONS} value={choiceOf(draft.goal)} onChange={(c) => set(withGoal(draft, c, weight))} accessibilityLabel="Goal" />
      </View>
      <View style={{ marginTop: space[24] }}>
        <Label tone="ink3">Calories a day</Label>
        <FigureInput value={draft.kcal} onChange={(v) => typedSet(withKcal(draft, v, weight))} live placeholder="—" unit="KCAL" size="current" steps={[104, 88, 72]} accessibilityLabel="Calories a day" />
      </View>
      <View style={{ marginTop: space[16] }}>
        <Label tone="ink3">Protein</Label>
        <FigureInput value={draft.protein_g} onChange={(v) => typedSet(withProtein(draft, v))} live placeholder="—" unit="G" size="row" accessibilityLabel="Protein in grams" />
      </View>
      <View style={{ marginTop: space[16] }}>
        <NavRow
          label={draft.carbs_g != null && draft.fat_g != null ? `Carbs ${Math.round(draft.carbs_g)} g · Fat ${Math.round(draft.fat_g)} g` : 'Carbs and fat'}
          onPress={() => setSheet('macros')}
          accessibilityLabel="Edit carbs and fat"
        />
        <NavRow label={`Water ${waterText(draft.water_ml, unit)}`} onPress={() => setSheet('water')} accessibilityLabel="Edit water" />
        <NavRow label="Estimate for me" onPress={() => setSheet('estimate')} />
      </View>
      {note ? <Body size="secondary" tone="ink3" style={{ marginTop: space[12] }}>{note}</Body> : null}
      {error ? <Body size="secondary" tone="warn" style={{ marginTop: space[12] }}>{error}</Body> : null}

      <Sheet visible={ask !== null} onClose={() => setAsk(null)} scroll={false}>
        {ask ? (
          <View style={{ padding: space[24], gap: space[16] }}>
            <Label>{ask.title}</Label>
            <Body>{ask.body}</Body>
            <Body size="secondary" tone="ink3">{ask.floorLine}</Body>
            <LabelButton label={ask.keepSafer} onPress={keepSafer} />
            <LabelButton label={ask.setAnyway} tone="ink2" onPress={setAnyway} />
          </View>
        ) : null}
      </Sheet>

      <Sheet visible={sheet === 'macros'} onClose={() => setSheet(null)} scroll={false}>
        <View style={{ padding: space[24], gap: space[16] }}>
          <Label>Carbs and fat</Label>
          <View>
            <Label tone="ink3">Carbs</Label>
            <FigureInput value={draft.carbs_g} onChange={(v) => set(withCarbsFat(draft, v, draft.fat_g))} unit="G" size="row" accessibilityLabel="Carbs in grams" />
          </View>
          <View>
            <Label tone="ink3">Fat</Label>
            <FigureInput value={draft.fat_g} onChange={(v) => set(withCarbsFat(draft, draft.carbs_g, v))} unit="G" size="row" accessibilityLabel="Fat in grams" />
          </View>
          {note ? <Body size="secondary" tone="ink3">{note}</Body> : null}
          <LabelButton label="Done" onPress={() => setSheet(null)} />
        </View>
        <KeyboardPad />
      </Sheet>

      <Sheet visible={sheet === 'water'} onClose={() => setSheet(null)} scroll={false}>
        <View style={{ padding: space[24], gap: space[16] }}>
          <Label>Water a day</Label>
          <FigureInput
            value={waterToInput(draft.water_ml, unit)}
            onChange={(v) => v != null && v > 0 && set({ ...draft, water_ml: waterFromInput(v, unit) })}
            unit={waterUnitLabel(unit)}
            size="row"
            decimal
            accessibilityLabel="Water a day"
          />
          <LabelButton label="Done" onPress={() => setSheet(null)} />
        </View>
        <KeyboardPad />
      </Sheet>

      <Sheet visible={sheet === 'estimate'} onClose={() => setSheet(null)}>
        <View style={{ padding: space[24], gap: space[16] }}>
          <Label>Estimate for me</Label>
          <Segmented options={SEX_OPTIONS} value={est.sex} onChange={(sex) => setEst({ ...est, sex })} accessibilityLabel="Sex" />
          <Segmented options={UNIT_OPTIONS} value={est.imperial ? 'imperial' : 'metric'} onChange={(u) => setEst(withUnits(est, u === 'imperial'))} accessibilityLabel="Units" />
          <EstimateFields est={est} setEst={setEst} />
          <View style={{ gap: space[8] }}>
            <Label tone="ink3">Activity</Label>
            <WrapChoice options={ACTIVITY_OPTIONS} value={est.activity} onChange={(activity) => setEst({ ...est, activity })} accessibilityLabel="Activity" />
          </View>
          {draft.goal !== 'maintain' ? (
            <View style={{ gap: space[8] }}>
              <Label tone="ink3">How fast</Label>
              <WrapChoice options={PACE_OPTIONS} value={est.pace} onChange={(pace) => setEst({ ...est, pace })} accessibilityLabel="Pace" />
            </View>
          ) : null}
          <Body tone={preview ? 'ink' : 'ink3'} accessibilityLiveRegion="polite">{preview ? preview.text : 'Fill in the fields above.'}</Body>
          <Body size="secondary" tone="ink3">{ESTIMATE_WEIGHT_NOTE}</Body>
        </View>
        <Slab
          label="ESTIMATE"
          figure={{ value: preview ? `Use ${preview.text.replace(/^About | a day$/g, '')}` : 'Use the estimate' }}
          variant={preview ? 'primary' : 'ghost'}
          onPress={preview ? () => void applyEstimate() : undefined}
        />
        <KeyboardPad />
      </Sheet>
    </Screen>
    </KeyboardAware>
  )
}

const UNIT_OPTIONS = [{ value: 'metric', label: 'kg · cm' }, { value: 'imperial', label: 'lb · ft' }] as const

/** Age, height and weight in the chosen units (shared with the first-run setup). */
export function EstimateFields({ est, setEst }: { est: EstimateForm; setEst: (f: EstimateForm) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: space[16] }}>
      <Field flex={1} label="Age" value={est.age} onChangeText={(age) => setEst({ ...est, age })} numeric unit="YRS" accessibilityLabel="Age, in years" />
      {est.imperial ? (
        <>
          <Field flex={1} label="Height" value={est.height} onChangeText={(height) => setEst({ ...est, height })} numeric unit="FT" accessibilityLabel="Height, in feet" />
          <Field flex={1} label="Inches" value={est.heightIn} onChangeText={(heightIn) => setEst({ ...est, heightIn })} numeric unit="IN" accessibilityLabel="Height, extra inches" />
        </>
      ) : (
        <Field flex={1} label="Height" value={est.height} onChangeText={(height) => setEst({ ...est, height })} numeric unit="CM" />
      )}
      <Field flex={1} label="Weight" value={est.weight} onChangeText={(weight) => setEst({ ...est, weight })} numeric unit={est.imperial ? 'LB' : 'KG'} accessibilityLabel={est.imperial ? 'Weight, in pounds' : 'Weight, in kilograms'} />
    </View>
  )
}

/** The phone's own Back with a typed figure saves it too (one press: save, then leave). */
function BackSaves({ active, onBack }: { active: boolean; onBack: () => void }) {
  useEffect(() => {
    if (!active) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack()
      return true
    })
    return () => sub.remove()
  }, [active, onBack])
  return null
}
