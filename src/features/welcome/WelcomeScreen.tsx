// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { BackHandler, Pressable, Text, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Body, Egg, Label, Screen, Segmented, Sheet, Slab, useTheme } from '@goose/ui-native'
import { fontFamily, space } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import { thousands } from '../common/format'
import { FigureInput } from '../common/FigureInput'
import { KeyboardAware, KeyboardPad } from '../common/KeyboardAware'
import { Headline, LabelButton, TopBar } from '../chrome'
import { WrapChoice } from '../chrome'
import { EstimateFields } from '../targets/TargetsScreen'
import { ACTIVITY_OPTIONS, PACE_OPTIONS, SEX_OPTIONS, emptyEstimate, withUnits, type EstimateForm, type GoalChoice } from '../targets/model'
import { GOALS, askFor, markWelcomed, proposalOf, saveWelcome } from './model'

const UNIT_OPTIONS = [{ value: 'metric', label: 'kg · cm' }, { value: 'imperial', label: 'lb · ft' }] as const

/**
 * `/welcome`: the first run. Step 1, your goal (nothing chosen yet); step 2, your daily target from the estimate, which
 * can be typed over. Skip is always there and leaves Today with "No target yet". True black, edge to edge.
 */
export default function WelcomeScreen() {
  const repos = useRepos()
  const router = useRouter()
  const { palette } = useTheme()
  const [step, setStep] = useState<1 | 2>(1)
  const [goal, setGoal] = useState<GoalChoice | null>(null)
  const [form, setForm] = useState<EstimateForm>(emptyEstimate)
  const [typedKcal, setTypedKcal] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [ask, setAsk] = useState<ReturnType<typeof askFor>>(null)

  // Shown once: opening it is what marks it, so leaving any way counts as skipping.
  useEffect(() => {
    void markWelcomed(repos)
  }, [repos])

  const toToday = () => router.replace('/')
  const skip = () => toToday()

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (step === 2) setStep(1)
      else skip()
      return true
    })
    return () => sub.remove()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const proposal = goal ? proposalOf(form, goal, typedKcal) : null
  const edit = (f: EstimateForm) => {
    setForm(f)
    setTypedKcal(null)
  }

  const save = async (sure = false) => {
    if (!goal || !proposal || saving) return
    const floor = sure ? null : askFor(proposal, form)
    if (floor) {
      setAsk(floor)
      return
    }
    setSaving(true)
    try {
      await saveWelcome(repos, { form, goal, proposal })
    } finally {
      toToday()
    }
  }

  return (
    <KeyboardAware>
      <Screen
        mode="black"
        scroll
        footer={
          step === 1 ? (
            <Slab label="Step 1 of 2" figure={{ value: 'Next' }} variant={goal ? 'primary' : 'ghost'} onPress={goal ? () => setStep(2) : undefined} />
          ) : (
            <Slab
              label="Step 2 of 2"
              figure={{ value: proposal ? `Use ${thousands(proposal.target.kcal)} kcal` : 'Fill in your details' }}
              variant={proposal ? 'primary' : 'ghost'}
              onPress={proposal ? () => void save() : undefined}
            />
          )
        }
      >
        <TopBar onBack={step === 2 ? () => setStep(1) : undefined} right={<LabelButton label="Skip" tone="ink2" onPress={skip} />} />
        {step === 1 ? (
          <View style={{ paddingTop: space[24] }}>
            <Label tone="ink2">Welcome to Nibbl</Label>
            <View style={{ marginTop: space[8] }}>
              <Headline size={52}>What is your goal?</Headline>
            </View>
            <View style={{ marginTop: space[32] }} accessibilityRole="radiogroup" accessibilityLabel="Goal">
              {GOALS.map((g) => {
                const on = goal === g.value
                return (
                  <Pressable
                    key={g.value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={g.label}
                    onPress={() => setGoal(g.value)}
                    style={{ minHeight: 96, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: palette.hair }}
                  >
                    <Text style={{ fontFamily: fontFamily.numRegular, fontSize: 72, lineHeight: 80, color: on ? palette.ink : palette.ink3, includeFontPadding: false }}>{g.label}</Text>
                    {on ? <Egg state="done" size={20} label={null} /> : null}
                  </Pressable>
                )
              })}
            </View>
            <Body size="secondary" tone="ink3" style={{ marginTop: space[16] }}>Nibbl keeps everything on this phone. Skip any time; you can set this later.</Body>
          </View>
        ) : (
          <View style={{ paddingTop: space[24], gap: space[24] }}>
            <View style={{ gap: space[8] }}>
              <Label tone="ink2">Your daily target</Label>
              <Headline size={44}>A bit about you</Headline>
            </View>
            <Segmented options={SEX_OPTIONS} value={form.sex} onChange={(sex) => edit({ ...form, sex })} accessibilityLabel="Sex" />
            <Segmented options={UNIT_OPTIONS} value={form.imperial ? 'imperial' : 'metric'} onChange={(u) => edit(withUnits(form, u === 'imperial'))} accessibilityLabel="Units" />
            <EstimateFields est={form} setEst={edit} />
            <View style={{ gap: space[8] }}>
              <Label tone="ink3">Activity</Label>
              <WrapChoice options={ACTIVITY_OPTIONS} value={form.activity} onChange={(activity) => edit({ ...form, activity })} accessibilityLabel="Activity" />
            </View>
            {goal !== 'keep' ? (
              <View style={{ gap: space[8] }}>
                <Label tone="ink3">How fast</Label>
                <WrapChoice options={PACE_OPTIONS} value={form.pace} onChange={(pace) => edit({ ...form, pace })} accessibilityLabel="Pace" />
              </View>
            ) : null}
            <View>
              <Label tone="ink3">Calories a day</Label>
              <FigureInput
                value={proposal ? proposal.target.kcal : null}
                onChange={(v) => proposal && setTypedKcal(v)}
                live
                placeholder="—"
                unit="KCAL"
                size="current"
                steps={[104, 88, 72]}
                accessibilityLabel="Calories a day"
              />
              <Body size="secondary" tone="ink3" style={{ marginTop: space[8] }}>{proposal ? (proposal.typed ? 'Your own number.' : 'Estimated for you. Tap the number to change it.') : 'Fill in your age, height and weight.'}</Body>
            </View>
          </View>
        )}

        <Sheet visible={ask !== null} onClose={() => setAsk(null)} scroll={false}>
          {ask ? (
            <View style={{ padding: space[24], gap: space[16] }}>
              <Label>{ask.title}</Label>
              <Body>{ask.body}</Body>
              <Body size="secondary" tone="ink3">{ask.floorLine}</Body>
              <LabelButton label={ask.keepSafer} onPress={() => { setTypedKcal(ask.floor); setAsk(null) }} />
              <LabelButton label={ask.setAnyway} tone="ink2" onPress={() => { setAsk(null); void save(true) }} />
            </View>
          ) : null}
        </Sheet>
        <KeyboardPad />
      </Screen>
    </KeyboardAware>
  )
}
