// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState, Pressable, View } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { Body, Figure, Label, Mark, Screen, useTheme } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { useRepos } from '../../app/_db'
import { dayOf } from '../../domain/date'
import { toDay } from '../routes'
import { loadJudge } from '../care/load'
import { dayNote } from '../care/model'
import { DaysChart } from './DaysChart'
import { loadDays } from './data'
import { dayLabel, dayList, lastSevenDates, thousands, weekModel, type DayInput, type Judge } from './model'
import type { DayVerdict } from '../../domain/track'

/** The quiet line of a finished day in the list, or null. */
const note = (v: DayVerdict | undefined, soFar: boolean | undefined, floor: number | undefined): string | null =>
  v ? dayNote(v, !!soFar, floor)?.text ?? null : null

/** `/days` (`09-days`, top half): opens on the 7-day average against the target, neutral bars, then the last 30 days. */
export default function DaysScreen() {
  const repos = useRepos()
  const { palette } = useTheme()
  const [days, setDays] = useState<DayInput[] | null>(null)
  const [judge, setJudge] = useState<Judge | null>(null)
  const [today, setToday] = useState(() => dayOf(Date.now()))
  const gen = useRef(0)

  const refresh = useCallback(() => {
    const t = dayOf(Date.now())
    const g = ++gen.current
    void Promise.all([loadDays(repos, t), loadJudge(repos)]).then(([d, j]) => {
      if (g !== gen.current) return
      setToday(t)
      setDays(d)
      setJudge(j)
    })
  }, [repos])

  // Re-read on focus and when the app returns to the foreground (midnight passes).
  useFocusEffect(refresh)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh())
    return () => sub.remove()
  }, [refresh])

  const seven = new Set(lastSevenDates(today))
  const week = days ? weekModel(days.filter((d) => seven.has(d.date)), judge ?? undefined) : null
  const list = days ? dayList(days, judge ? { ...judge, today } : undefined) : []
  const empty = days != null && list.length === 0

  return (
    <Screen scroll>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[12], paddingTop: space[16] }}>
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden><Mark size={20} color={palette.ink} /></View>
        <Label color={palette.ink}>{dayLabel(today)}</Label>
      </View>
      {empty ? (
        <View style={{ paddingTop: space[48] }}>
          <Body tone="ink2">Days you log show up here.</Body>
        </View>
      ) : week ? (
        <>
          <View style={{ marginTop: space[24] }}>
            <Label>Last 7 days, not counting today</Label>
          </View>
          {week.average != null ? (
            <View style={{ marginTop: space[8] }}>
              <Figure size="current" value={`${week.atLeast ? '≥ ' : ''}${thousands(week.average)}`} unit="KCAL A DAY" steps={[104, 88, 72]} />
            </View>
          ) : (
            <View style={{ marginTop: space[8] }}>
              <Body tone="ink2">Nothing logged in the last 7 days.</Body>
            </View>
          )}
          {week.line ? <Body tone="ink2" style={{ marginTop: space[4] }}>{week.line}</Body> : null}
          {week.onTrackLine ? <Body size="secondary" tone="ink" style={{ marginTop: space[4] }}>{week.onTrackLine}</Body> : null}
          {week.belowLine ? <Body size="secondary" tone="ink2" style={{ marginTop: space[4] }}>{week.belowLine}</Body> : null}
          {week.loggedLine ? <Body size="secondary" tone="ink2" style={{ marginTop: space[4] }}>{week.loggedLine}</Body> : null}
          {week.average != null ? <DaysChart days={week.days} max={week.max} target={week.target} floor={judge?.floor} /> : null}
          <View style={{ marginTop: space[32] }}>
            <Label>Last 30 days</Label>
          </View>
          <View style={{ marginTop: space[8] }}>
            {list.map((r) => (
              <Pressable
                key={r.date}
                // Today is a tab: open that one, not a second copy of it without the tab bar.
                onPress={() => (r.date === today ? router.navigate('/') : router.push(toDay(r.date)))}
                accessibilityRole="button"
                accessibilityLabel={`${r.label}, ${r.atLeast ? 'at least ' : ''}${thousands(r.kcal)} kcal${r.diff ? `, ${r.diff} from target` : ''}${note(r.verdict, r.soFar, judge?.floor) ? `. ${note(r.verdict, r.soFar, judge?.floor)}` : ''}`}
                style={{ flexDirection: 'row', alignItems: 'center', minHeight: 56, borderTopWidth: 1, borderTopColor: palette.hair2, gap: space[12] }}
              >
                <View style={{ flex: 1 }}>
                  <Body>{r.label}</Body>
                  {note(r.verdict, r.soFar, judge?.floor) ? <Body size="secondary" tone="ink2">{note(r.verdict, r.soFar, judge?.floor)}</Body> : null}
                </View>
                {r.diff ? <Body tone="ink2">{`${r.diff} kcal`}</Body> : null}
                <View style={{ minWidth: 84, alignItems: 'flex-end' }}>
                  <Figure size="list" value={`${r.atLeast ? '≥ ' : ''}${thousands(r.kcal)}`} />
                </View>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </Screen>
  )
}
