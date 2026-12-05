// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pressable, ScrollView, TextInput, View } from 'react-native'
import { useRouter } from 'expo-router'
import { Body, ChevronRight, Label, Pill, Screen, Sheet, UndoBar, tick, useTheme } from '@goose/ui-native'
import { fontFamily } from '@goose/tokens'
import { useGeneric, useRepos } from '../../app/_db'
import { foodToDraft, searchLocal, type LocalSearch, type SearchResult } from '../../data/off/search'
import type { Food } from '../../data/repo/food'
import type { SavedMeal } from '../../data/repo/savedMeal'
import { dayOf } from '../../domain/date'
import { slotForTime, type UsualFood } from '../../domain/usual'
import type { Slot } from '../../domain/types'
import { getOffClient, useLookupsOn } from '../data/offClient'
import { FigureInput } from '../common/FigureInput'
import { KeyboardPad } from '../common/KeyboardAware'
import { FoodRow } from '../common/FoodRow'
import { SectionHeader } from '../common/Section'
import { SearchField } from '../common/SearchField'
import { TopBar } from '../common/TopBar'
import { handleError } from '../common/errors'
import { slotOr, thousands } from '../common/format'
import { makeUndo, useUndo } from '../common/undo'
import { logAmount, logResult, logUsual } from '../portion/log'
import { putPick } from '../portion/pick'
import { toNewFood, toPortion, toScan } from '../routes'
import { COMMON_BY_SLOT, starterId } from '../today/common'
import {
  NO_MATCH, SEARCH_DEBOUNCE_MS, addedCounter, createLabel, offBlockOf, openingList, quickAddOf, rowFromFood, rowFromMeal, rowFromResult, rowFromUsual,
  type OnlineStatus,
} from './model'

/** Add (`/add?date&slot`): the search field on top, the opening list below it, results as you type, "+" logs at once. */
export function AddScreen({ date: dateParam, slot: slotParam }: { date?: string; slot?: string }) {
  const repos = useRepos()
  const router = useRouter()
  const generic = useGeneric()
  const lookupsOn = useLookupsOn()
  const { palette } = useTheme()
  const undo = useUndo()

  const [now] = useState(() => Date.now())
  const date = dateParam ?? dayOf(now)
  const slot: Slot = slotOr(slotParam, slotForTime(now))
  const to = useMemo(() => ({ date, slot }), [date, slot])

  const [query, setQuery] = useState('')
  const [usual, setUsual] = useState<UsualFood[] | null>(null)
  const [recent, setRecent] = useState<UsualFood[]>([])
  const [meals, setMeals] = useState<SavedMeal[]>([])
  const [common, setCommon] = useState<Food[]>([])
  const [foodsById, setFoodsById] = useState<Map<string, Food>>(new Map())
  const [local, setLocal] = useState<LocalSearch | null>(null)
  const [results, setResults] = useState<SearchResult[]>([])
  const [status, setStatus] = useState<OnlineStatus>('idle')
  const [error, setError] = useState<{ kind: string; retryAfterMs?: number } | null>(null)
  const [added, setAdded] = useState<{ count: number; kcal: number }>({ count: 0, kcal: 0 })
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set())
  const [quick, setQuick] = useState(false)
  const usualRef = useRef<UsualFood[] | null>(null)

  // The opening list, read once per open (the usual list also feeds search, so typing never re-reads the history).
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const [u, r, m, starters] = await Promise.all([
          repos.entries.usual({ slot, near: now, limit: 1000, days: 180 }),
          repos.entries.recent(8),
          repos.savedMeals.list(),
          repos.foods.list({ source: 'starter', limit: 400 }),
        ])
        const first = COMMON_BY_SLOT[slot].map(starterId)
        const byId = new Map(starters.map((f) => [f.id, f]))
        const ordered = [...first.map((id) => byId.get(id)).filter((f): f is Food => !!f), ...starters.filter((f) => !first.includes(f.id))].slice(0, 28)
        const ids = new Set<string>()
        for (const x of [...u.slice(0, 3), ...r]) if (x.foodId) ids.add(x.foodId)
        const rows = await Promise.all([...ids].map((id) => repos.foods.get(id)))
        if (!live) return
        usualRef.current = u
        setUsual(u)
        setRecent(r)
        setMeals(m)
        setCommon(ordered)
        setFoodsById(new Map(rows.filter((f): f is Food => !!f).map((f) => [f.id, f])))
      } catch (e) {
        handleError(e)
      }
    })()
    return () => {
      live = false
    }
  }, [repos, slot, now])

  // Local search, debounced; the Open Food Facts part only on submit.
  useEffect(() => {
    const q = query.trim()
    let live = true
    const timer = setTimeout(async () => {
      if (!q) {
        setLocal(null)
        setResults([])
        setStatus('idle')
        setError(null)
        return
      }
      try {
        const res = await searchLocal({ repos, client: getOffClient(), generic }, q, {
          slot, online: lookupsOn ? 'auto' : 'never', usual: usualRef.current ?? undefined, near: now,
        })
        if (!live) return
        setLocal(res)
        setResults(res.results)
        setStatus('idle')
        setError(null)
      } catch (e) {
        if (live) handleError(e)
      }
    }, q ? SEARCH_DEBOUNCE_MS : 0)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [query, repos, generic, lookupsOn, slot, now])

  const submitOnline = useCallback(async () => {
    if (!local || !local.needsOnline || !lookupsOn || status === 'searching') return
    setStatus('searching')
    const out = await local.topUp()
    setResults(out.results)
    if (out.online === 'failed') {
      setError(out.error ?? { kind: 'network' })
      setStatus('failed')
    } else setStatus(out.online === 'used' ? 'used' : 'idle')
  }, [local, lookupsOn, status])

  const counted = (key: string, kcal: number) => {
    setAdded((a) => ({ count: a.count + 1, kcal: a.kcal + kcal }))
    setAddedKeys((s) => new Set(s).add(key))
  }

  const logWith = async (key: string, run: () => Promise<{ id: string; name: string; nutrients: { kcal: number } }[]>) => {
    try {
      const entries = await run()
      tick()
      const kcal = entries.reduce((s, e) => s + e.nutrients.kcal, 0)
      counted(key, kcal)
      undo.show(makeUndo(`${entries.length === 1 ? entries[0].name : `${entries.length} foods`} · ${thousands(kcal)} kcal added`, async () => {
        for (const e of entries) await repos.entries.remove(e.id)
        setAdded((a) => ({ count: Math.max(0, a.count - 1), kcal: Math.max(0, a.kcal - kcal) }))
        setAddedKeys((s) => {
          const n = new Set(s)
          n.delete(key)
          return n
        })
      }))
    } catch (e) {
      handleError(e)
    }
  }

  const pickResult = (r: SearchResult) => {
    router.push(toPortion({ pick: putPick({ draft: r.draft, food: r.food, last: r.last, origin: 'search' }), date, slot }))
  }

  const pickUsual = (u: UsualFood) => {
    const food = u.foodId ? foodsById.get(u.foodId) ?? null : null
    if (!food) return void logWith(`usual:${u.key}`, async () => [await logUsual(repos, u, null, to)])
    const last = { quantity: u.quantity, unit: u.unit, portionLabel: u.portionLabel, portionCount: u.portionCount }
    router.push(toPortion({ pick: putPick({ draft: foodToDraft(food), food, last, origin: 'recent' }), date, slot }))
  }

  const opening = openingList({ usual: usual ?? [], recent, meals })
  // COMMON FOODS never repeats a food already shown above it (USUAL NOW, RECENT), as RECENT does for USUAL NOW.
  const shownFoodIds = new Set([...opening.usual, ...opening.recent].map((u) => u.foodId).filter((id): id is string => !!id))
  const commonRows = common.filter((f) => !shownFoodIds.has(f.id))
  const q = query.trim()
  const rows = useMemo(() => results.map((r) => ({ r, row: rowFromResult(r) })), [results])
  const block = offBlockOf({ query, lookupsOn, needsOnline: !!local?.needsOnline, status, error, hasLocal: results.length > 0 })
  const counter = addedCounter(added.count, added.kcal)

  const usualRows = (list: UsualFood[]) =>
    list.map((u) => {
      const row = rowFromUsual(u)
      return (
        <FoodRow
          key={row.key}
          name={row.name}
          line2={row.line2}
          kcal={row.kcal}
          added={addedKeys.has(row.key)}
          onAdd={() => void logWith(row.key, async () => [await logUsual(repos, u, u.foodId ? foodsById.get(u.foodId) ?? null : null, to)])}
          addLabel={`Add ${row.name}, ${row.line2}`}
          onPress={() => pickUsual(u)}
        />
      )
    })

  return (
    <Screen
      scroll={false}
      footer={undo.item ? <UndoBar label={undo.item.label} token={undo.item.token} onUndo={() => void undo.run()} onExpire={undo.clear} /> : undefined}
    >
      <TopBar left={{ label: 'Cancel', icon: 'close', onPress: () => router.back() }} right={{ label: 'Scan', onPress: () => router.push(toScan({ date, slot })) }} />
      <Label tone="ink2" style={{ marginTop: 6, marginBottom: 2 }}>Search</Label>
      <SearchField value={query} onChangeText={setQuery} onSubmit={() => void submitOnline()} />
      {/* The counter's line is always there, so the list does not jump when the first "+" fills it. */}
      <View style={{ minHeight: 44, justifyContent: 'center' }}>
        {counter ? <Label tone="ink2" accessibilityLiveRegion="polite">{counter}</Label> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 24, borderTopWidth: 1, borderTopColor: palette.hair2, borderBottomWidth: 1, borderBottomColor: palette.hair2 }}>
        <ActionLink label="Quick add" a11y="Quick add calories" onPress={() => setQuick(true)} />
        <ActionLink label="Create food" a11y={q ? createLabel(q) : 'Create a food'} onPress={() => router.push(toNewFood({ name: q || undefined, date, slot, log: true }))} />
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        {q ? (
          <>
            {rows.map(({ r, row }) => (
              <FoodRow
                key={row.key}
                name={row.name}
                line2={row.line2}
                kcal={row.kcal}
                atLeast={row.atLeast}
                added={addedKeys.has(row.key)}
                onAdd={() => void logWith(row.key, async () => [await logResult(repos, r, row.amount, to, 'search')])}
                addLabel={`Add ${row.name}, ${row.line2}`}
                onPress={() => pickResult(r)}
              />
            ))}
            {rows.length === 0 && status !== 'searching' ? <Body size="secondary" tone="ink2" style={{ marginTop: 16 }}>{NO_MATCH}</Body> : null}
            <OffBlockView block={block} onSearch={() => void submitOnline()} />
          </>
        ) : (
          <>
            {opening.sections.map((s) => (
              <View key={s.id}>
                <SectionHeader title={s.title} />
                {s.id === 'usual' ? usualRows(opening.usual) : null}
                {s.id === 'recent' ? usualRows(opening.recent) : null}
                {s.id === 'meals'
                  ? opening.meals.map((m) => {
                      const row = rowFromMeal(m)
                      const key = `meal:${m.id}`
                      const log = () => void logWith(key, () => repos.savedMeals.log(m.id, { date, slot }))
                      return <FoodRow key={key} name={row.name} line2={row.line2} kcal={row.kcal} added={addedKeys.has(key)} onAdd={log} onPress={log} addLabel={`Log ${row.name}`} />
                    })
                  : null}
                {s.id === 'common'
                  ? commonRows.map((f) => {
                      const row = rowFromFood(f)
                      return (
                        <FoodRow
                          key={row.key}
                          name={row.name}
                          line2={row.line2}
                          kcal={row.kcal}
                          atLeast={row.atLeast}
                          added={addedKeys.has(row.key)}
                          onAdd={() => void logWith(row.key, async () => [await logAmount(repos, f, row.amount, to, 'search')])}
                          addLabel={`Add ${row.name}, ${row.line2}`}
                          onPress={() => router.push(toPortion({ pick: putPick({ draft: foodToDraft(f), food: f, last: null, origin: 'search' }), date, slot }))}
                        />
                      )
                    })
                  : null}
              </View>
            ))}
          </>
        )}

      </ScrollView>

      <QuickAddSheet
        visible={quick}
        onClose={() => setQuick(false)}
        onLog={(name, nutrients) => {
          setQuick(false)
          void logWith('quick', async () => [await repos.entries.logRaw({ date, slot, name, nutrients, source: 'manual' })])
        }}
        palette={palette}
      />
    </Screen>
  )
}

function ActionLink({ label, a11y, onPress }: { label: string; a11y: string; onPress: () => void }) {
  const { palette } = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Label tone="ink">{label}</Label>
      <ChevronRight size={10} color={palette.ink} />
    </Pressable>
  )
}

/** The Open Food Facts block in its states. */
function OffBlockView({ block, onSearch }: { block: ReturnType<typeof offBlockOf>; onSearch: () => void }) {
  const { palette } = useTheme()
  if (block.kind === 'none') return null
  const frame = { marginTop: 18, borderTopWidth: 1, borderTopColor: palette.hair, paddingTop: 14 } as const
  if (block.kind === 'ask') {
    return (
      <View style={[frame, { flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
        <View style={{ flex: 1 }}>
          <Label tone="ink3">Not here?</Label>
          <Body strong style={{ marginTop: 6 }}>{block.title}</Body>
          <Body size="secondary" tone="ink2" style={{ marginTop: 2 }}>{block.note}</Body>
        </View>
        <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel={`${block.title}. ${block.note}`} style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Label tone="ink">{block.action}</Label>
          <ChevronRight size={10} color={palette.ink} />
        </Pressable>
      </View>
    )
  }
  if (block.kind === 'offline') {
    return (
      <View style={frame}>
        <Label tone="ink3">{block.title}</Label>
        <Body size="secondary" tone="ink2" style={{ marginTop: 8 }}>{block.text}</Body>
      </View>
    )
  }
  return (
    <View style={frame}>
      <Body size="secondary" tone="ink2" accessibilityLiveRegion="polite">{block.text}</Body>
    </View>
  )
}

/** Quick add: calories, optional protein, carbs, fat and a name; the slab says what will be logged. */
function QuickAddSheet({ visible, onClose, onLog, palette }: {
  visible: boolean
  onClose: () => void
  onLog: (name: string, n: import('../../domain/types').Nutrients) => void
  palette: ReturnType<typeof useTheme>['palette']
}) {
  const [kcal, setKcal] = useState<number | null>(null)
  const [protein, setProtein] = useState<number | null>(null)
  const [carbs, setCarbs] = useState<number | null>(null)
  const [fat, setFat] = useState<number | null>(null)
  const [name, setName] = useState('')
  const r = quickAddOf({ kcal, protein, carbs, fat, name })
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Label tone="ink2">Quick add calories</Label>
      <View style={{ marginTop: 12 }}>
        <FigureInput value={kcal} onChange={setKcal} unit="KCAL" size="row" accessibilityLabel="Calories" />
      </View>
      <View style={{ flexDirection: 'row', gap: 20, marginTop: 16 }}>
        {([['Protein', protein, setProtein], ['Carbs', carbs, setCarbs], ['Fat', fat, setFat]] as const).map(([label, v, set]) => (
          <View key={label} style={{ flex: 1 }}>
            <FigureInput value={v} onChange={set} unit="G" size="list" decimal accessibilityLabel={`${label} in grams, optional`} />
            <Label tone="ink3" style={{ marginTop: 4 }}>{label}</Label>
          </View>
        ))}
      </View>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Name (optional)"
        placeholderTextColor={palette.ink3}
        accessibilityLabel="Name, optional"
        maxLength={60}
        style={{ marginTop: 16, minHeight: 48, fontFamily: fontFamily.wordRegular, fontSize: 17, color: palette.ink, borderBottomWidth: 1, borderBottomColor: palette.hair }}
      />
      {!r.ok && kcal !== null ? <Body size="secondary" tone="warn" style={{ marginTop: 8 }}>{r.error}</Body> : null}
      <View style={{ marginTop: 16, alignItems: 'stretch' }}>
        <Pill label={r.slab} inverted height={56} onPress={r.ok ? () => onLog(r.name, r.nutrients) : undefined} accessibilityLabel={r.slab} style={{ alignSelf: 'stretch', justifyContent: 'center' }} />
      </View>
      <KeyboardPad />
    </Sheet>
  )
}
