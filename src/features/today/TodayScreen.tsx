// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useEffect, useRef, useState, type ComponentProps, type RefObject } from 'react'
import { AppState, Pressable, ScrollView, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { Body, ChevronRight, Egg, Figure, Label, Mark, Pill, Screen, Sheet, Slab, tick, useTheme } from '@goose/ui-native'
import { flockOrange, fontFamily } from '@goose/tokens'
import { foodToDraft } from '../../data/off/search'
import { useRepos } from '../../app/_db'
import { dayLabel, slotName, thousands } from '../common/format'
import { SectionHeader } from '../common/Section'
import { FoodRow } from '../common/FoodRow'
import { MacroRow } from '../common/MacroRow'
import { makeUndo, takeUndo, useUndo } from '../common/undo'
import { putPick } from '../portion/pick'
import { toAdd, toPortion, toTargets } from '../routes'
import { SLOTS, type Slot } from '../../domain/types'
import { WATER_PRESETS_ML } from '../../domain/units'
import { amountText } from '../portion/amount'
import { loadToday, logRow, todayCount, type TodayRow, type TodayView } from './load'
import { waterAddText, waterText, type MealGroup } from './model'
import { handleError } from '../common/errors'
import { onFlockApplied } from '../../events/changed'

const EGG_GAP = 6
/** Water eggs share one row: 14 px when they fit, smaller for a long day, never wrapping. */
function eggSize(total: number, width: number): number {
  if (total <= 0 || width <= 0) return 14
  return Math.max(6, Math.min(14, Math.floor((width - EGG_GAP * (total - 1)) / total)))
}

/** The scroll view's imperative handle (React Native 0.88 types it as an instance, not a class). */
type ScrollerRef = Extract<ComponentProps<typeof ScrollView>['ref'], RefObject<unknown>>

/** Today (`/`) and any other day (`/day/[date]`): the number, the macros, water, the training line, one-tap foods, the slab; the day below. */
export function TodayScreen({ date, inTabs = true }: { date?: string; inTabs?: boolean }) {
  const repos = useRepos()
  const router = useRouter()
  const { palette } = useTheme()
  const undo = useUndo()
  const [view, setView] = useState<TodayView | null>(null)
  /** The usage key of the food whose "+" was just pressed: its "+" stays filled for the Undo window. */
  const [added, setAdded] = useState<string | null>(null)
  const [sheet, setSheet] = useState<'water' | 'training' | { meal: MealGroup } | null>(null)
  const [waterList, setWaterList] = useState<{ id: string; ml: number; loggedAt: number }[]>([])
  const [scrolled, setScrolled] = useState(false)
  const [eggsW, setEggsW] = useState(0)
  const scroller: ScrollerRef = useRef(null)
  const dayY = useRef(0)
  const scrolledRef = useRef(false)

  const load = useCallback(async () => {
    try {
      setView(await loadToday(repos, { date }))
    } catch (e) {
      handleError(e)
    }
  }, [repos, date])

  // Re-read on focus and when the app returns to the foreground (midnight may have passed), and pick up an Undo another screen left.
  useFocusEffect(
    useCallback(() => {
      void load()
      const left = takeUndo()
      if (left) undo.show(left)
      const sub = AppState.addEventListener('change', (s) => s === 'active' && void load())
      return () => sub.remove()
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [load]),
  )

  // The clock under the Add bar ("BREAKFAST · 09:00") and the afternoon verdicts move on without a tab change.
  useEffect(() => {
    const t = setInterval(() => void load(), 60_000)
    return () => clearInterval(t)
  }, [load])

  // A flock event was applied (a training adjustment, a cooked meal): read again.
  useEffect(() => onFlockApplied(() => void load()), [load])

  const clearAdded = useCallback(() => {
    undo.clear()
    setAdded(null)
  }, [undo])

  if (!view) return <Screen />
  const v = view
  const to = { date: v.date, slot: v.isToday ? v.clockSlot : v.slab.slot }

  const onAdd = async (row: TodayRow) => {
    try {
      const e = await logRow(repos, row, to)
      tick()
      setAdded(row.usage)
      undo.show(makeUndo(`${row.name} · ${thousands(e.nutrients.kcal)} kcal added`, async () => {
        await repos.entries.remove(e.id)
        setAdded(null)
        await load()
      }))
      await load()
    } catch (e) {
      handleError(e)
    }
  }

  const addWater = async (ml: number) => {
    try {
      const id = await repos.entries.addWater(ml, v.date)
      tick()
      undo.show(makeUndo(`${waterText(ml, v.waterUnit)} water added`, async () => {
        await repos.entries.removeWater(id)
        await load()
      }))
      await load()
    } catch (e) {
      handleError(e)
    }
  }

  const openWater = async () => {
    setWaterList(await repos.entries.listWater(v.date))
    setSheet('water')
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const past = e.nativeEvent.contentOffset.y > dayY.current - 120 && dayY.current > 0
    if (past !== scrolledRef.current) {
      scrolledRef.current = past
      setScrolled(past)
    }
  }

  const rowView = (row: TodayRow) => (
    <FoodRow
      key={row.key}
      name={row.name}
      line2={row.line2}
      kcal={row.kcal}
      atLeast={row.atLeast}
      todayCount={todayCount(v, row)}
      added={added === row.usage}
      onAdd={() => void onAdd(row)}
      addLabel={`Add ${row.name}, ${row.line2}`}
      onPress={() => openRow(row)}
    />
  )

  const openRow = (row: TodayRow) => {
    // A row with a food opens Portion with that food and the last amount; a quick add has no food, so its row is just the "+".
    if (!row.food) return void onAdd(row)
    const last = row.usual ? { quantity: row.usual.quantity, unit: row.usual.unit, portionLabel: row.usual.portionLabel, portionCount: row.usual.portionCount } : null
    router.push(toPortion({ pick: putPick({ draft: foodToDraft(row.food), food: row.food, last, origin: 'recent' }), date: v.date, slot: to.slot }))
  }

  const groupAction = async (g: MealGroup, what: 'copy' | 'save' | 'move', slot?: Slot) => {
    setSheet(null)
    const ids = g.entries.map((e) => e.id)
    try {
      if (what === 'copy') {
        const rows = await repos.entries.copyEntries(ids, { date: v.today, loggedAt: Date.now() })
        tick()
        undo.show(makeUndo(`${rows.length === 1 ? rows[0].name : `${rows.length} foods`} copied to today`, async () => {
          for (const r of rows) await repos.entries.remove(r.id)
          await load()
        }))
      } else if (what === 'save') {
        const name = g.entries.slice(0, 3).map((e) => e.name).join(', ')
        const meal = await repos.savedMeals.createFromEntries(name, g.entries, { defaultSlot: g.slot })
        tick()
        undo.show(makeUndo(`Saved as a meal: ${meal.name}`, async () => void (await repos.savedMeals.remove(meal.id))))
      } else if (slot) {
        for (const id of ids) await repos.entries.update(id, { slot })
        tick()
      }
      await load()
    } catch (e) {
      handleError(e)
    }
  }

  const training = v.training

  return (
    <Screen
      scroll={false}
      footer={
        <Slab
          label={v.slab.label}
          figure={{ value: 'Add food' }}
          onPress={() => router.push(toAdd({ date: v.date, slot: v.slab.slot }))}
          inset={!inTabs}
          undo={undo.item ? { label: undo.item.label, token: undo.item.token, onUndo: () => void undo.run(), onExpire: clearAdded } : undefined}
        />
      }
    >
      {/* Header: the mark and the date; on another day a "Today ›" pill. */}
      <View style={{ height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: palette.ground }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><Mark size={20} color={palette.ink} /></View>
          <Label tone="ink" accessibilityRole="header">{dayLabel(v.date)}</Label>
        </View>
        {v.isToday ? null : <Pill label="Today" height={44} onPress={() => router.navigate('/')} trailing={<ChevronRight size={10} color={palette.ink} />} />}
      </View>

      <ScrollView ref={scroller} showsVerticalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* Hero */}
        <View style={{ paddingTop: 8 }}>
          <Label tone="ink2">{v.hero.label}</Label>
          <Figure
            size="clock"
            weight="regular"
            fit
            // Over the target the number is smaller than a day under it: it is a fact, not the headline.
            steps={v.hero.state === 'over' ? [88, 80, 72, 64] : [148, 132, 116, 100]}
            value={thousands(v.hero.value)}
            unit="KCAL"
            style={{ marginTop: 6 }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 12, marginTop: 4, marginBottom: 8, minHeight: 28 }}>
            <Body size="secondary" tone="ink2" accessibilityLiveRegion="polite">{v.hero.line}</Body>
            {v.hero.askTarget ? (
              <Pressable onPress={() => router.push(toTargets())} accessibilityRole="button" accessibilityLabel="Set a target" hitSlop={6} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Label tone="ink">Set a target</Label>
                <ChevronRight size={10} color={palette.ink} />
              </Pressable>
            ) : null}
          </View>
          {v.track ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }} accessible accessibilityLabel={v.track.text}>
              {v.track.mark ? <Egg state="done" size={10} label={null} /> : null}
              {v.track.mark ? <Label tone="ink">{v.track.text}</Label> : <Body size="secondary" tone="ink2">{v.track.text}</Body>}
            </View>
          ) : null}
        </View>

        {/* Macros */}
        {v.macros ? <MacroRow {...v.macros} /> : null}

        {/* Water */}
        {v.water ? (
          <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 1, borderBottomColor: palette.hair2, paddingVertical: 4 }}>
            <Pressable onPress={() => void openWater()} accessibilityRole="button" accessibilityLabel={`Water, ${v.water.amount}. Open the list.`} style={{ minWidth: 64, minHeight: 44, justifyContent: 'center' }}>
              <Label tone="ink2">Water</Label>
              <Body size="secondary" tone="ink2">{v.water.amount}</Body>
            </Pressable>
            <View
              onLayout={(e: LayoutChangeEvent) => setEggsW(e.nativeEvent.layout.width)}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: EGG_GAP }}
              accessible
              accessibilityLabel={v.water.eggs ? `${v.water.eggs.filled} of ${v.water.eggs.total} glasses of water` : undefined}
            >
              {v.water.eggs
                ? Array.from({ length: v.water.eggs.total }, (_, i) => <Egg key={i} size={eggSize(v.water?.eggs?.total ?? 0, eggsW)} state={i < (v.water?.eggs?.filled ?? 0) ? 'done' : 'planned'} label={null} />)
                : null}
            </View>
            <Pill label={waterAddText(250, v.waterUnit)} height={44} onPress={() => void addWater(250)} accessibilityLabel={`Add ${waterText(250, v.waterUnit)} of water`} />
          </View>
        ) : null}

        {/* Training line: another app speaking, flock orange. */}
        {training ? (
          <Pressable onPress={() => setSheet('training')} accessibilityRole="button" accessibilityLabel={`${training.head}. Details.`} style={{ minHeight: 56, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2, paddingVertical: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <Body tone="flock" strong style={{ flexShrink: 1, fontSize: 16 }}>{training.head}</Body>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Egg state="done" size={14} label={null} app={training.eggApp ?? undefined} color={training.eggApp ? undefined : flockOrange} />
                <Label tone="ink2">{training.sourceLabel}</Label>
              </View>
            </View>
            {training.detail ? <Body size="secondary" tone="ink2" style={{ marginTop: 2 }}>{training.detail}</Body> : null}
          </Pressable>
        ) : null}

        {/* USUAL NOW, or (empty diary) COMMON AT <SLOT> */}
        {v.blocks.usual ? (
          <View>
            <SectionHeader title="Usual now" action="Today's food" onAction={() => scroller.current?.scrollTo({ y: dayY.current, animated: true })} />
            {v.usual.map(rowView)}
          </View>
        ) : null}
        {v.blocks.common ? (
          <View>
            <SectionHeader title={`Common at ${v.clockSlot}`} />
            {v.common.map(rowView)}
            <Body size="secondary" tone="ink2" style={{ marginTop: 18 }}>Starter foods live on this phone. Free, no account, works offline.</Body>
          </View>
        ) : null}
        {v.blocks.emptyDay ? <Body size="secondary" tone="ink2" style={{ marginTop: 24 }}>Nothing logged yet.</Body> : null}

        {/* The day, as a timed list */}
        {v.blocks.dayList ? (
          <View onLayout={(e: LayoutChangeEvent) => (dayY.current = e.nativeEvent.layout.y)} style={{ marginTop: 20 }}>
            <View style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Label tone="ink2">{v.isToday ? "Today's food" : "That day's food"}</Label>
              <Label tone="ink2">{thousands(v.eaten.kcal)} kcal</Label>
            </View>
            {v.groups.map((g) => (
              <View key={g.at} style={{ flexDirection: 'row', paddingVertical: 4, marginBottom: 6 }}>
                <Pressable onPress={() => setSheet({ meal: g })} accessibilityRole="button" accessibilityLabel={`Meal at ${g.time}. Copy, save or move.`} hitSlop={4} style={{ width: 56, minHeight: 44, justifyContent: 'flex-start', paddingTop: 12 }}>
                  <Label tone="ink2">{g.time}</Label>
                </Pressable>
                <View style={{ flex: 1 }}>
                  {g.entries.map((e) => (
                    <Pressable key={e.id} onPress={() => router.push(toPortion({ entry: e.id }))} accessibilityRole="button" accessibilityLabel={`${e.name}, ${amountText(e)}, ${Math.round(e.nutrients.kcal)} kcal. Change or delete.`} style={{ minHeight: 44, paddingVertical: 8 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                        <Text style={{ flex: 1, fontFamily: fontFamily.wordRegular, fontSize: 17, color: palette.ink, includeFontPadding: false }} numberOfLines={2}>
                          {e.name} <Text style={{ color: palette.ink3 }}>{amountText(e)}</Text>
                        </Text>
                        <Figure size="list" weight="medium" value={thousands(e.nutrients.kcal)} />
                      </View>
                      {e.note ? <Body size="secondary" tone="ink3" numberOfLines={2}>{e.note}</Body> : null}
                    </Pressable>
                  ))}
                </View>
              </View>
            ))}
            {v.isToday ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, marginTop: 4 }}>
                <Label tone="ink" style={{ minWidth: 56 }}>{new Date(v.now).toTimeString().slice(0, 5)}</Label>
                <Egg state="now" size={22} label={null} />
                <Label tone="ink2">Now</Label>
                <View style={{ flex: 1, borderTopWidth: 1, borderTopColor: palette.ink3, borderStyle: 'dotted' }} />
              </View>
            ) : null}
            <Body size="secondary" tone="ink3" style={{ marginTop: 16 }}>Tap a food to change the amount or delete it.</Body>
          </View>
        ) : null}
      </ScrollView>

      {/* Compact header, pinned while the day list scrolls under it. */}
      {scrolled ? (
        <View style={{ position: 'absolute', left: 20, right: 20, top: 52, backgroundColor: palette.ground, paddingBottom: 8 }} pointerEvents="box-none">
          <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
            <Figure size="row" weight="medium" value={v.compact.value} unit={v.compact.unit} />
            <Pressable onPress={() => scroller.current?.scrollTo({ y: 0, animated: true })} accessibilityRole="button" accessibilityLabel="Back to the top" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Label tone="ink2">Top ↑</Label>
            </Pressable>
          </View>
          {v.compact.progress !== null ? (
            <View style={{ height: 2, backgroundColor: palette.hair }}>
              <View style={{ height: 2, width: `${Math.round(v.compact.progress * 100)}%`, backgroundColor: palette.ink }} />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Water sheet */}
      <Sheet visible={sheet === 'water'} onClose={() => setSheet(null)}>
        <Label tone="ink2">Water</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {WATER_PRESETS_ML.map((ml) => (
            <Pill key={ml} label={waterText(ml, v.waterUnit)} height={44} onPress={() => { setSheet(null); void addWater(ml) }} />
          ))}
        </View>
        <View style={{ marginTop: 16 }}>
          {waterList.length === 0 ? <Body size="secondary" tone="ink2">Nothing logged yet.</Body> : null}
          {waterList.map((w) => (
            <View key={w.id} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
              <Body>{waterText(w.ml, v.waterUnit)}</Body>
              <Pressable
                onPress={async () => {
                  await repos.entries.removeWater(w.id)
                  setWaterList((l) => l.filter((x) => x.id !== w.id))
                  await load()
                }}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${waterText(w.ml, v.waterUnit)}`}
                style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 16 }}
              >
                <Label tone="ink">Remove</Label>
              </Pressable>
            </View>
          ))}
        </View>
      </Sheet>

      {/* Training sheet: each adjustment's reason, and removing it for the day */}
      <Sheet visible={sheet === 'training'} onClose={() => setSheet(null)}>
        <Label tone="ink2">Training today</Label>
        {(training?.adjustments ?? []).map((a) => (
          <View key={a.id} style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
            <Body strong>{`+${thousands(a.kcal)} kcal`}</Body>
            <Body size="secondary" tone="ink2" style={{ marginTop: 4 }}>{a.reason}</Body>
            <Pressable
              onPress={async () => {
                setSheet(null)
                await repos.targets.removeAdjustment(a.id)
                await load()
              }}
              accessibilityRole="button"
              accessibilityLabel="Remove for today"
              style={{ minHeight: 44, justifyContent: 'center', marginTop: 4 }}
            >
              <Label tone="ink">Remove for today</Label>
            </Pressable>
          </View>
        ))}
      </Sheet>

      {/* Meal sheet: copy, save, move */}
      <Sheet visible={typeof sheet === 'object' && sheet !== null} onClose={() => setSheet(null)}>
        {typeof sheet === 'object' && sheet ? (
          <>
            <Label tone="ink2">{`${dayLabel(v.date)} · ${sheet.meal.time}`}</Label>
            <SheetRow label={v.isToday ? 'Copy again' : 'Copy to today'} onPress={() => void groupAction(sheet.meal, 'copy')} />
            <SheetRow label="Save as a meal" onPress={() => void groupAction(sheet.meal, 'save')} />
            <Label tone="ink3" style={{ marginTop: 16 }}>Move to</Label>
            {SLOTS.filter((s) => s !== sheet.meal.slot).map((s) => (
              <SheetRow key={s} label={slotName(s)} onPress={() => void groupAction(sheet.meal, 'move', s)} />
            ))}
          </>
        ) : null}
      </Sheet>
    </Screen>
  )
}

function SheetRow({ label, onPress }: { label: string; onPress: () => void }) {
  const { palette } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ minHeight: 52, justifyContent: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
      <Body>{label}</Body>
    </Pressable>
  )
}
