// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Tabs } from 'expo-router'
import { TabBar } from '@goose/ui-native'

const TITLES: Record<string, string> = { index: 'Today', days: 'Days', you: 'You' }

export default function TabsLayout() {
  return (
    <Tabs tabBar={(props) => <TabBar titles={TITLES} {...props} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: 'Today' }} />
      <Tabs.Screen name="days" options={{ title: 'Days' }} />
      <Tabs.Screen name="you" options={{ title: 'You' }} />
    </Tabs>
  )
}
