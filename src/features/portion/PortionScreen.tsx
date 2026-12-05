// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Body, ChevronDown, Label, Screen, Segmented, Sheet, Slab, useTheme } from '@goose/ui-native'
import { fontFamily } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import type { MealEntry } from '../../data/repo/entry'
import { FoodError, type Food } from '../../data/repo/food'
import { dayOf } from '../../domain/date'
import { SLOTS, type Portion, type Slot } from '../../domain/types'
import { slotForTime, slotDefaultMs } from '../../domain/usual'
import { ChipRow } from '../common/ChipRow'
import { FigureInput } from '../common/FigureInput'
import { KeyboardAware } from '../common/KeyboardAware'
import { MacroCells } from '../common/MacroCells'
import { TopBar } from '../common/TopBar'
import { handleError } from '../common/errors'
import { slotName, slotOr, thousands } from '../common/format'
import { entrySourceWords, sourceWords } from '../common/source'
import { handoffUndo, makeUndo } from '../common/undo'
import { toDay, toFood, toNewFood } from '../routes'
import { foodLike, prefillAmount, type FoodLike } from './amount'
import {
  COUNT_CHIPS, NOTE_MAX, amountOk, byWeight, contextLabel, figureFor, gramChips, missingParagraph, openingMode, quantityOf, readoutsFor, segmentOptions, slabFor,
  type PortionMode,
} from './model'
import { takePick, type Pick } from './pick'

interface Loaded {
  food: FoodLike
  /** The stored food, when the pick or the entry has one. */
  stored: Food | null
  pick: Pick | null
  entry: MealEntry | null
  name: string
  source: string
  /** The last amount in grams, for the gram chips. */
  lastQuantity: number | null
}

/** Portion (`/portion?pick&date&slot`, or `?entry` to edit): the amount of one food, then one slab. */
export function PortionScreen({ pick, entry, date: dateParam, slot: slotParam }: { pick?: string; entry?: string; date?: string; slot?: string }) {
  const repos = useRepos()
  const router = useRouter()
  const { palette } = useTheme()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [mode, setMode] = useState<PortionMode>('portion')
  const [portion, setPortion] = useState<Portion | null>(null)
  const [count, setCount] = useState(1)
  const [grams, setGrams] = useState<number | null>(null)
  const [slot, setSlot] = useState<Slot>('snack')
  const [note, setNote] = useState('')
  const [noting, setNoting] = useState(false)
  const [sheet, setSheet] = useState<'slot' | 'size' | 'more' | null>(null)
  const [favorite, setFavorite] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [now] = useState(() => Date.now())
  const today = dayOf(now)
  const date = dateParam ?? today

  // Load the pick, or the entry being edited.
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        if (entry) {
          const e = await repos.entries.get(entry)
          if (!e) return void router.back()
          const stored = e.foodId ? await repos.foods.get(e.foodId) : null
          const portions = stored?.portions.length ? stored.portions : e.portionLabel && e.portionCount ? [{ label: e.portionLabel, amount: e.quantity / e.portionCount }] : []
          // The entry's own numbers are the basis, so editing still works after the food was edited or deleted.
          const food: FoodLike = { name: e.name, baseUnit: e.unit as FoodLike['baseUnit'], basisAmount: e.quantity, nutrients: e.nutrients, portions, complete: stored?.complete, provenance: stored?.provenance }
          const p = e.portionLabel ? portions.find((x) => x.label === e.portionLabel) ?? null : null
          if (!live) return
          setLoaded({ food, stored, pick: null, entry: e, name: e.name, source: entrySourceWords(e, stored), lastQuantity: e.quantity })
          setMode(p && e.portionCount ? 'portion' : food.baseUnit === 'serving' ? 'portion' : 'grams')
          setPortion(p ?? portions[0] ?? null)
          setCount(e.portionCount ?? (food.baseUnit === 'serving' ? e.quantity : 1))
          setGrams(e.quantity)
          setSlot(e.slot)
          setNote(e.note ?? '')
          setFavorite(stored?.favorite ?? false)
          return
        }
        const pk = pick ? takePick(pick) : null
        if (!pk) return void router.back()
        const food = foodLike(pk.draft)
        const a = prefillAmount(food, pk.last)
        if (!live) return
        setLoaded({
          food, stored: pk.food, pick: pk, entry: null, name: pk.draft.name,
          source: sourceWords(pk.food ?? pk.draft), lastQuantity: pk.last && pk.last.unit === food.baseUnit ? pk.last.quantity : null,
        })
        setMode(openingMode(food, a))
        setPortion(a.portion ?? food.portions[0] ?? null)
        setCount(a.portion ? a.count : food.baseUnit === 'serving' ? a.quantity : 1)
        setGrams(a.quantity)
        setSlot(slotOr(slotParam, slotForTime(now)))
        setFavorite(pk.food?.favorite ?? false)
      } catch (e) {
        handleError(e)
      }
    })()
    return () => {
      live = false
    }
    // Load once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!loaded) return <Screen />
  const { food, stored, entry: editing } = loaded
  const segments = segmentOptions(food)
  const quantity = quantityOf(food, mode, { portion, count, grams: grams ?? 0 })
  const ok = amountOk(quantity)
  const r = readoutsFor(food, quantity)
  const paragraph = missingParagraph(food, quantity)
  const at = editing ? editing.loggedAt : date === today ? now : slotDefaultMs(date, slot)
  const slab = slabFor({ name: loaded.name, kcal: r.kcal, atLeast: r.kcalAtLeast, slot, at, edit: !!editing, amountOk: ok })
  const fig = figureFor(food, mode, { quantity, portion, count })
  const nameSize = loaded.name.length <= 14 ? 64 : loaded.name.length <= 28 ? 52 : 44
  const weight = byWeight(food, mode, portion)
  const chips = weight ? gramChips(food, loaded.lastQuantity) : []
  const sizeLabel = fig.unit

  const setAmountMode = (m: PortionMode) => {
    if (m === mode) return
    if (m === 'grams') setGrams(Math.round(quantity * 10) / 10)
    else if (portion) setCount(Math.max(0.5, Math.round((quantity / portion.amount) * 2) / 2))
    setMode(m)
  }

  const leave = () => (date === today ? router.dismissTo('/') : router.dismissTo(toDay(date)))

  const adopt = async (): Promise<Food | null> => {
    if (stored) return stored
    try {
      return await repos.foods.adopt(loaded.pick!.draft)
    } catch (e) {
      if (e instanceof FoodError) {
        setProblem(e.message)
        return null
      }
      throw e
    }
  }

  const save = async () => {
    if (!ok || busy) return
    setBusy(true)
    try {
      if (editing) {
        await repos.entries.update(editing.id, {
          ...(!weight && portion && food.baseUnit !== 'serving' ? { portion, count } : { quantity }),
          slot,
          note: note.trim() ? note.trim().slice(0, NOTE_MAX) : null,
        })
        router.back()
        return
      }
      const f = await adopt()
      if (!f) return
      const e = await repos.entries.logFood({
        date, slot, food: f, source: loaded.pick!.origin,
        ...(!weight && portion && f.baseUnit !== 'serving' ? { portion, count } : { quantity }),
      })
      handoffUndo(makeUndo(`${f.name} · ${thousands(e.nutrients.kcal)} kcal added`, async () => void (await repos.entries.remove(e.id))))
      leave()
    } catch (e) {
      handleError(e)
    } finally {
      setBusy(false)
    }
  }

  const toggleFavorite = async () => {
    setSheet(null)
    try {
      const f = await adopt()
      if (!f) return
      await repos.foods.setFavorite(f.id, !favorite)
      setFavorite(!favorite)
    } catch (e) {
      handleError(e)
    }
  }

  const details = async () => {
    setSheet(null)
    const f = await adopt()
    if (f) router.push(toFood(f.id))
  }

  const removeEntry = async () => {
    if (!editing) return
    setSheet(null)
    await repos.entries.remove(editing.id)
    handoffUndo(makeUndo(`${editing.name} deleted`, async () => void (await repos.entries.restore(editing.id))))
    router.back()
  }

  const copyToToday = async () => {
    if (!editing) return
    setSheet(null)
    const rows = await repos.entries.copyEntries([editing.id], { date: today, loggedAt: Date.now() })
    handoffUndo(makeUndo(`${editing.name} copied to today`, async () => void (await Promise.all(rows.map((x) => repos.entries.remove(x.id))))))
    router.dismissTo('/')
  }

  return (
    <KeyboardAware>
    <Screen
      scroll={false}
      footer={
        <Slab
          label={slab.label}
          figure={{ value: slab.figure }}
          variant={slab.ready ? 'primary' : 'ghost'}
          onPress={slab.ready ? () => void save() : undefined}
          accessibilityLabel={`${slab.label}. ${slab.figure}`}
        />
      }
    >
      <TopBar left={{ label: 'Back', icon: 'back', onPress: () => router.back() }} right={{ label: 'More', onPress: () => setSheet('more') }} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* The context label: the slot and the time it will be logged at. The only slot control in the app. */}
        <Pressable onPress={() => setSheet('slot')} accessibilityRole="button" accessibilityLabel={`${contextLabel(slot, at)}. Change the meal.`} style={{ minHeight: 44, justifyContent: 'center', marginTop: 4 }}>
          <Label tone="ink3">{contextLabel(slot, at)}</Label>
        </Pressable>
        <Text
          accessibilityRole="header"
          style={{ fontFamily: fontFamily.numBold, fontSize: nameSize, lineHeight: Math.round(nameSize * 0.95), letterSpacing: -0.02 * nameSize, color: palette.ink, includeFontPadding: false }}
          numberOfLines={3}
        >
          {loaded.name}
        </Text>
        <Body size="secondary" tone="ink2" style={{ marginTop: 8 }}>{loaded.source}</Body>

        {segments ? (
          <View style={{ marginTop: 24 }}>
            <Segmented options={segments} value={mode} onChange={setAmountMode} accessibilityLabel="Count by portion or by weight" />
          </View>
        ) : null}

        {/* The figure: the count (Portion) or the amount (Grams), and its unit. */}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 22, flexWrap: 'wrap' }}>
          <FigureInput
            value={weight ? grams : count}
            onChange={(v) => (weight ? setGrams(v) : setCount(v ?? 0))}
            size="current"
            steps={[104, 88, 72]}
            decimal={!weight}
            noUnderline
            accessibilityLabel={weight ? (food.baseUnit === 'ml' ? 'Amount in millilitres' : 'Amount in grams') : food.baseUnit === 'serving' ? 'Number of servings' : 'Number of portions'}
          />
          {!weight && food.baseUnit !== 'serving' && portion ? (
            <Pressable
              onPress={() => food.portions.length > 1 && setSheet('size')}
              accessibilityRole="button"
              accessibilityLabel={`Size: ${sizeLabel}. Change.`}
              style={{ minHeight: 44, marginLeft: 12, flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fontFamily.labelSemiBold, fontSize: 15, letterSpacing: 1, color: palette.ink2, includeFontPadding: false }}>{sizeLabel}</Text>
              {food.portions.length > 1 ? <ChevronDown size={12} color={palette.ink2} /> : null}
            </Pressable>
          ) : (
            <Text style={{ marginLeft: 12, fontFamily: fontFamily.labelSemiBold, fontSize: 15, letterSpacing: 1, color: palette.ink2, includeFontPadding: false }}>{fig.unit}</Text>
          )}
        </View>
        <View style={{ height: 3, width: 140, backgroundColor: palette.ink, marginTop: 6 }} />
        <Body size="secondary" tone="ink3" style={{ marginTop: 10 }}>
          {!weight && food.baseUnit !== 'serving' && food.portions.length > 1 ? 'Tap the number to type it. Tap the size to change it.' : 'Tap the number to type it.'}
        </Body>

        <View style={{ marginTop: 18 }}>
          {!weight ? (
            <ChipRow options={COUNT_CHIPS} value={COUNT_CHIPS.find((c) => c.value === count)?.value ?? null} onChange={setCount} accessibilityLabel="Number of portions" />
          ) : (
            <ChipRow options={chips.map((g) => ({ value: g, label: `${g} ${food.baseUnit === 'ml' ? 'ml' : 'g'}` }))} value={chips.includes(Math.round(quantity)) ? Math.round(quantity) : null} onChange={setGrams} accessibilityLabel="Amount" />
          )}
        </View>

        <View style={{ marginTop: 26 }}>
          <MacroCells kcal={ok ? r.kcal : null} protein={ok ? r.protein : null} carbs={ok ? r.carbs : null} fat={ok ? r.fat : null} kcalAtLeast={r.kcalAtLeast} />
        </View>
        {paragraph ? <Body size="secondary" tone="ink2" style={{ marginTop: 16 }}>{paragraph}</Body> : null}

        {/* Edit mode: a note, saved with the slab. */}
        {editing ? (
          <View style={{ marginTop: 16 }}>
            {noting || note ? (
              <TextInput
                value={note}
                onChangeText={(t) => setNote(t.slice(0, NOTE_MAX))}
                onBlur={() => setNoting(false)}
                autoFocus={noting && !note}
                placeholder="Add a note"
                placeholderTextColor={palette.ink3}
                accessibilityLabel="Note"
                maxLength={NOTE_MAX}
                multiline
                style={{ minHeight: 44, fontFamily: fontFamily.wordRegular, fontSize: 15, color: palette.ink, borderBottomWidth: 1, borderBottomColor: palette.hair, paddingVertical: 8 }}
              />
            ) : (
              <Pressable onPress={() => setNoting(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
                <Body size="secondary" tone="ink2">Add a note</Body>
              </Pressable>
            )}
          </View>
        ) : null}

        {problem ? (
          <View style={{ marginTop: 16 }}>
            <Body size="secondary" tone="warn">{problem}</Body>
            <Pressable
              onPress={() => router.push(toNewFood({ name: loaded.name, barcode: loaded.pick?.draft.barcode ?? undefined, date, slot, log: true }))}
              accessibilityRole="button"
              style={{ minHeight: 44, justifyContent: 'center' }}
            >
              <Label tone="ink">Edit the food</Label>
            </Pressable>
          </View>
        ) : null}
        {!ok ? <Body size="secondary" tone="ink2" style={{ marginTop: 12 }}>Enter an amount</Body> : null}
      </ScrollView>

      {/* Meal slot */}
      <Sheet visible={sheet === 'slot'} onClose={() => setSheet(null)} scroll={false}>
        <Label tone="ink2">Meal</Label>
        {SLOTS.map((s) => (
          <SheetRow key={s} label={slotName(s)} selected={s === slot} onPress={() => { setSlot(s); setSheet(null) }} />
        ))}
      </Sheet>

      {/* Size: the food's portions */}
      <Sheet visible={sheet === 'size'} onClose={() => setSheet(null)}>
        <Label tone="ink2">Size</Label>
        {food.portions.slice(0, 5).map((p) => (
          <SheetRow key={p.label} label={`${p.label} · ${Math.round(p.amount * 10) / 10} ${food.baseUnit === 'ml' ? 'ml' : 'g'}`} selected={p.label === portion?.label} onPress={() => { setPortion(p); setSheet(null) }} />
        ))}
      </Sheet>

      {/* More */}
      <Sheet visible={sheet === 'more'} onClose={() => setSheet(null)} scroll={false}>
        <SheetRow label={favorite ? 'Remove from favourites' : 'Favourite'} onPress={() => void toggleFavorite()} />
        {stored || loaded.pick ? <SheetRow label="Details" onPress={() => void details()} /> : null}
        {editing && editing.date !== today ? <SheetRow label="Copy to today" onPress={() => void copyToToday()} /> : null}
        {editing ? <SheetRow label="Delete" danger onPress={() => void removeEntry()} /> : null}
      </Sheet>
    </Screen>
    </KeyboardAware>
  )
}

function SheetRow({ label, onPress, selected, danger }: { label: string; onPress: () => void; selected?: boolean; danger?: boolean }) {
  const { palette } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!selected }} style={{ minHeight: 52, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
      <Body strong={!!selected} tone={danger ? 'warn' : undefined}>{label}</Body>
    </Pressable>
  )
}
