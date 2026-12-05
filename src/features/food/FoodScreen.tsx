// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router'
import { Body, Label, Pill, Screen, Segmented, Sheet, Slab, useTheme } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import type { Food } from '../../data/repo/food'
import { KeyboardAware } from '../common/KeyboardAware'
import { sourceWords } from '../common/source'
import { putPick } from '../portion/pick'
import { asSlot, toPortion, type NewFoodParams } from '../routes'
import { Field, Headline, LabelButton, Section, TopBar, WrongLine, goBack } from '../chrome'
import {
  BASIS_OPTIONS, MAX_FORM_PORTIONS, afterSave, canDelete, detailRows, dishLine, draftOfFood, editPlan, emptyForm, formFromFood, formToDraft,
  type Basis, type FoodForm,
} from './model'

/**
 * `/food/[id]` (detail, with Edit) and `/food/new` (create): one screen, same kit as Portion.
 * Starter and generic foods are never edited in place; Edit makes the person's own copy.
 */
export function FoodScreen({ id }: { id?: string }) {
  const repos = useRepos()
  const { palette } = useTheme()
  const params = useLocalSearchParams() as NewFoodParams
  const [food, setFood] = useState<Food | null>(null)
  const [missing, setMissing] = useState(false)
  const [editing, setEditing] = useState(!id)
  const [form, setForm] = useState<FoodForm>(() => emptyForm({ name: params.name, barcode: params.barcode }))
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Set once the screen is leaving on purpose (saved, deleted, discarded): the guard below lets it go. */
  const [done, setDone] = useState(false)

  // A half-typed food is not lost on Back: ask first. Not for a food that is only being looked at.
  const startForm = food ? formFromFood(food) : emptyForm({ name: params.name, barcode: params.barcode })
  const dirty = editing && JSON.stringify(form) !== JSON.stringify(startForm)
  const letGo = usePreventRemove(dirty && !done, ({ repeat }) => {
    Alert.alert('Discard this food?', 'What you typed is not saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { setDone(true); repeat() } },
    ])
  })

  useEffect(() => {
    if (!id) return
    let live = true
    void repos.foods.get(id).then((f) => {
      if (!live) return
      if (!f) setMissing(true)
      else {
        setFood(f)
        setForm(formFromFood(f))
      }
    })
    return () => {
      live = false
    }
  }, [id, repos])

  const set = <K extends keyof FoodForm>(k: K, v: FoodForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }))
    setError(null)
  }
  const setPortion = (i: number, k: 'label' | 'amount', v: string) => set('portions', form.portions.map((p, j) => (j === i ? { ...p, [k]: v } : p)))

  const copy = food ? editPlan(food) === 'copy' : false

  const save = async () => {
    if (saving) return
    const r = formToDraft(form, copy && food ? { provenance: { from: food.id } } : food && !copy ? { provenance: food.provenance } : {})
    if (!r.ok) {
      setError(r.error)
      return
    }
    setSaving(true)
    try {
      let saved: Food
      if (food && !copy) {
        saved = await repos.foods.update(food.id, {
          name: r.draft.name, brand: r.draft.brand, nutrients: r.draft.nutrients, portions: r.draft.portions, baseUnit: r.draft.baseUnit,
          basisAmount: r.draft.basisAmount, barcode: r.draft.barcode,
        })
      } else saved = await repos.foods.create(r.draft)
      setWarnings(r.warnings)
      setDone(true)
      letGo()
      const next = afterSave({ log: params.log, barcode: saved.barcode })
      if (!food && next.to === 'portion') {
        const pick = putPick({ draft: draftOfFood(saved), food: saved, last: null, origin: next.origin })
        router.replace(toPortion({ pick, date: params.date, slot: asSlot(params.slot) }))
      } else if (food && !copy) {
        setFood(saved)
        setEditing(false)
        setDone(false)
      } else if (food && copy) {
        router.replace({ pathname: '/food/[id]', params: { id: saved.id } })
      } else goBack()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the food.')
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!food) return
    await repos.foods.remove(food.id)
    setDone(true)
    letGo()
    setConfirmDelete(false)
    goBack()
  }

  if (id && missing) {
    return (
      <Screen scroll>
        <TopBar onBack={goBack} />
        <Headline>This food is gone.</Headline>
      </Screen>
    )
  }
  if (id && !food) return <Screen><TopBar onBack={goBack} /></Screen>

  // ── Detail ────────────────────────────────────────────────────────────────
  if (food && !editing) {
    const table = detailRows(food)
    const dish = dishLine(food)
    return (
      <Screen
        scroll
        footer={<Slab variant="ghost" label={copy ? 'YOUR COPY' : 'THIS FOOD'} figure={{ value: copy ? 'Edit a copy' : 'Edit' }} onPress={() => setEditing(true)} />}
      >
        <TopBar onBack={goBack} right={canDelete(food) ? <LabelButton label="Delete" tone="warn" onPress={() => setConfirmDelete(true)} /> : undefined} />
        <View style={{ gap: space[8], paddingTop: space[16] }}>
          <Headline>{food.name}</Headline>
          {food.brand ? <Body tone="ink2">{food.brand}</Body> : null}
          <Body size="secondary" tone="ink2">{sourceWords(food)}</Body>
        </View>
        <Section label={table.heading}>
          {table.rows.map((r, i) => (
            <View key={r.label} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 40, alignItems: 'center', borderTopWidth: i === 0 ? 0 : 1, borderTopColor: palette.hair2 }}>
              <Body tone={r.label.startsWith('of which') ? 'ink2' : 'ink'}>{r.label}</Body>
              <Body tone={r.value === '—' ? 'ink3' : 'ink'}>{r.value}</Body>
            </View>
          ))}
        </Section>
        {food.portions.length ? (
          <Section label="Portions">
            {food.portions.map((p) => (
              <View key={p.label} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Body>{p.label}</Body>
                <Body tone="ink2">{`${p.amount} ${food.baseUnit}`}</Body>
              </View>
            ))}
          </Section>
        ) : null}
        {dish ? (
          <Section label="Recipe">
            <Body size="secondary" tone="ink2">{dish}</Body>
          </Section>
        ) : null}
        {food.barcode ? (
          <Section label="Barcode">
            <Body>{food.barcode}</Body>
          </Section>
        ) : null}
        {warnings.map((w) => (
          <Body key={w} size="secondary" tone="ink3" style={{ marginTop: space[16] }}>{w}</Body>
        ))}
        <Sheet visible={confirmDelete} onClose={() => setConfirmDelete(false)} scroll={false}>
          <View style={{ gap: space[16], padding: space[24] }}>
            <Body size="title">Delete {food.name}?</Body>
            <Body size="secondary" tone="ink2">Your diary keeps what you logged with it.</Body>
            <View style={{ flexDirection: 'row', gap: space[12] }}>
              <Pill label="Cancel" onPress={() => setConfirmDelete(false)} />
              <Pill label="Delete food" height={44} accessibilityLabel="Delete food" onPress={() => void remove()} style={{ backgroundColor: palette.warn, borderColor: palette.warn }} />
            </View>
          </View>
        </Sheet>
      </Screen>
    )
  }

  // ── Create / edit ───────────────────────────────────────────────────────────
  const title = !food ? 'New food' : copy ? 'Your copy' : 'Edit food'
  const unit = form.basis === 'serving' ? '' : form.basis
  const slabLabel = !food && params.log === '1' ? 'SAVE, THEN LOG' : !food ? 'NEW FOOD' : copy ? 'YOUR COPY' : 'EDIT FOOD'
  return (
    <KeyboardAware>
    <Screen scroll footer={<Slab label={slabLabel} figure={{ value: 'Save food' }} onPress={() => void save()} />}>
      <TopBar
        onBack={() => {
          const back = () => {
            if (food && id) {
              // Leaving the form without saving: the detail shows the food as it was.
              setForm(formFromFood(food))
              setError(null)
              setEditing(false)
            } else goBack()
          }
          // Editing in place has no navigation to guard, so ask here; a new food is guarded by beforeRemove.
          if (food && id && dirty) {
            Alert.alert('Discard your changes?', 'What you typed is not saved.', [
              { text: 'Keep editing', style: 'cancel' },
              { text: 'Discard', style: 'destructive', onPress: back },
            ])
          } else back()
        }}
        backLabel={food ? 'Back' : 'Cancel'}
      />
      <View style={{ gap: space[8], paddingTop: space[16], paddingBottom: space[16] }}>
        <Label>{title}</Label>
        {copy ? <Body size="secondary" tone="ink2">Starter and generic foods stay as they are. This makes your own copy.</Body> : null}
      </View>
      <View style={{ gap: space[16] }}>
        <Field label="Name" placeholder="e.g. Greek yoghurt" value={form.name} onChangeText={(t) => set('name', t)} autoFocus={!food && !form.name} />
        <Field label="Brand (optional)" value={form.brand} onChangeText={(t) => set('brand', t)} />
        <View style={{ gap: space[8] }}>
          <Label tone="ink3">The numbers describe</Label>
          <Segmented<Basis> options={BASIS_OPTIONS} value={form.basis} onChange={(b) => set('basis', b)} accessibilityLabel="The numbers describe" />
        </View>
        <View style={{ flexDirection: 'row', gap: space[16] }}>
          <Field flex={1} label="Calories" placeholder={form.basis === 'serving' ? 'per serving' : `per 100 ${form.basis}`} value={form.kcal} onChangeText={(t) => set('kcal', t)} numeric unit="KCAL" />
          <Field flex={1} label="Protein" value={form.protein} onChangeText={(t) => set('protein', t)} numeric unit="G" />
        </View>
        <View style={{ flexDirection: 'row', gap: space[16] }}>
          <Field flex={1} label="Carbs" value={form.carbs} onChangeText={(t) => set('carbs', t)} numeric unit="G" />
          <Field flex={1} label="Fat" value={form.fat} onChangeText={(t) => set('fat', t)} numeric unit="G" />
        </View>
        <Label tone="ink3" style={{ marginTop: space[8] }}>Optional, leave empty when the label does not say</Label>
        <View style={{ flexDirection: 'row', gap: space[16] }}>
          <Field flex={1} label="Fibre" value={form.fiber} onChangeText={(t) => set('fiber', t)} numeric unit="G" />
          <Field flex={1} label="Sugar" value={form.sugar} onChangeText={(t) => set('sugar', t)} numeric unit="G" />
        </View>
        <View style={{ flexDirection: 'row', gap: space[16] }}>
          <Field flex={1} label="Saturated fat" value={form.satFat} onChangeText={(t) => set('satFat', t)} numeric unit="G" />
          <Field flex={1} label="Sodium" value={form.sodium} onChangeText={(t) => set('sodium', t)} numeric unit="MG" />
        </View>
        {form.basis !== 'serving' ? (
          <View style={{ gap: space[8], marginTop: space[8] }}>
            <Label tone="ink3">{`Portions (amount in ${unit})`}</Label>
            {form.portions.map((p, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: space[16] }}>
                <Field flex={2} label="Name" placeholder="1 slice" value={p.label} onChangeText={(t) => setPortion(i, 'label', t)} accessibilityLabel={`Portion ${i + 1} name`} />
                <Field flex={1} label="Amount" value={p.amount} onChangeText={(t) => setPortion(i, 'amount', t)} numeric unit={unit.toUpperCase()} accessibilityLabel={`Portion ${i + 1} amount`} />
              </View>
            ))}
            {form.portions.length < MAX_FORM_PORTIONS ? <LabelButton label="Add a portion" onPress={() => set('portions', [...form.portions, { label: '', amount: '' }])} /> : null}
          </View>
        ) : null}
        <Field label="Barcode (optional)" value={form.barcode} onChangeText={(t) => set('barcode', t)} numeric />
        {error ? <WrongLine>{error}</WrongLine> : null}
        {warnings.map((w) => (
          <Body key={w} size="secondary" tone="ink3">{w}</Body>
        ))}
        {!food ? <LiveWarnings form={form} /> : null}
      </View>
    </Screen>
    </KeyboardAware>
  )
}

/** The quiet note while typing: shown as soon as the numbers disagree, never blocks saving. */
function LiveWarnings({ form }: { form: FoodForm }) {
  const r = formToDraft(form)
  if (!r.ok || r.warnings.length === 0) return null
  return (
    <>
      {r.warnings.map((w) => (
        <Body key={w} size="secondary" tone="ink3">{w}</Body>
      ))}
    </>
  )
}
