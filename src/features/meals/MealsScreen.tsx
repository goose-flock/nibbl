// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { Body, Label, Pill, Screen, Sheet, Switch, useTheme } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import type { SavedMeal } from '../../data/repo/savedMeal'
import { Field, Headline, ScreenTitle, TopBar, WrongLine, goBack } from '../chrome'
import { mealItemLines, mealLine } from './model'

/** `/meals` (You → Saved meals): rename, favourite, delete. Meals are saved from a meal group on Today. */
export default function MealsScreen() {
  const repos = useRepos()
  const { palette } = useTheme()
  const [meals, setMeals] = useState<SavedMeal[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const reload = useCallback(() => {
    void repos.savedMeals.list().then(setMeals)
  }, [repos])
  useFocusEffect(reload)
  const open = meals?.find((m) => m.id === openId) ?? null
  const choose = (m: SavedMeal) => {
    setOpenId(m.id)
    setName(m.name)
    setError(null)
    setConfirmDelete(false)
  }

  const rename = async () => {
    if (!open) return
    try {
      await repos.savedMeals.rename(open.id, name)
      reload()
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not rename.')
    }
  }
  const toggleFavorite = async (on: boolean) => {
    if (!open) return
    await repos.savedMeals.setFavorite(open.id, on)
    reload()
  }
  const remove = async () => {
    if (!open) return
    await repos.savedMeals.remove(open.id)
    setOpenId(null)
    reload()
  }

  return (
    <Screen scroll>
      <TopBar onBack={goBack} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>You</Label>
        <ScreenTitle>Saved meals</ScreenTitle>
      </View>
      <View style={{ marginTop: space[24] }}>
        {meals && meals.length === 0 ? (
          <Body tone="ink2">No saved meals yet. On Today, tap the time of a meal and choose “Save as a meal”.</Body>
        ) : null}
        {(meals ?? []).map((m) => (
          <Pressable
            key={m.id}
            onPress={() => choose(m)}
            accessibilityRole="button"
            accessibilityLabel={`${m.name}, ${mealLine(m)}${m.favorite ? ', favourite' : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: space[12], borderTopWidth: 1, borderTopColor: palette.hair }}
          >
            <View style={{ flex: 1 }}>
              <Body numberOfLines={1}>{m.name}</Body>
              <Body size="secondary" tone="ink3">{mealLine(m)}</Body>
            </View>
            {m.favorite ? <Label tone="ink2">Favourite</Label> : null}
          </Pressable>
        ))}
      </View>

      <Sheet visible={open != null} onClose={() => setOpenId(null)}>
        {open ? (
          <View style={{ padding: space[24], gap: space[16] }}>
            <Headline size={28}>{open.name}</Headline>
            <Field label="Name" value={name} onChangeText={(t) => { setName(t); setError(null) }} />
            {name.trim() !== open.name ? <Pill label="Save name" inverted onPress={() => void rename()} style={{ alignSelf: 'flex-start' }} /> : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 56 }}>
              <View style={{ flex: 1 }}>
                <Body>Favourite</Body>
                <Body size="secondary" tone="ink3">Favourites come first when you add a meal</Body>
              </View>
              <Switch value={open.favorite} onChange={(v) => void toggleFavorite(v)} accessibilityLabel="Favourite" tone="ink" />
            </View>
            <View>
              {mealItemLines(open).map((i) => (
                <View key={i.key} style={{ flexDirection: 'row', justifyContent: 'space-between', minHeight: 40, alignItems: 'center', borderTopWidth: 1, borderTopColor: palette.hair2 }}>
                  <View style={{ flex: 1 }}>
                    <Body numberOfLines={1}>{i.name}</Body>
                    <Body size="secondary" tone="ink3">{i.amount}</Body>
                  </View>
                  <Body tone="ink2">{i.kcal}</Body>
                </View>
              ))}
            </View>
            {error ? <WrongLine>{error}</WrongLine> : null}
            {confirmDelete ? (
              <View style={{ flexDirection: 'row', gap: space[12] }}>
                <Pill label="Keep" onPress={() => setConfirmDelete(false)} />
                <Pill label="Delete meal" inverted onPress={() => void remove()} />
              </View>
            ) : (
              <Pill label="Delete" onPress={() => setConfirmDelete(true)} style={{ alignSelf: 'flex-start' }} />
            )}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  )
}
