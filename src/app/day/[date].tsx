// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Redirect, useLocalSearchParams } from 'expo-router'
import { isDateString } from '@/domain/date'
import { TodayScreen } from '@/features/today/TodayScreen'

/** Another day, same screen as Today with a "Today ›" pill. A date that is not one goes to Today. */
export default function Screen() {
  const { date } = useLocalSearchParams<{ date: string }>()
  const d = Array.isArray(date) ? date[0] : date
  if (!isDateString(d)) return <Redirect href="/" />
  return <TodayScreen date={d} inTabs={false} />
}
