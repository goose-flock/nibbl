// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { Pressable, Text, View, useColorScheme } from 'react-native'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import * as SplashScreen from 'expo-splash-screen'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { AppProvider, ThemeProvider, useAppFonts } from '@goose/ui-native'
import { fontFamily, paper } from '@goose/tokens'
import { FlockInbox } from '../features/flock/FlockInbox'
import { DataProvider, bootstrapData, type AppData } from './_db'

// A link straight into a sub-screen still has Today underneath, so Back goes somewhere.
export const unstable_settings = { initialRouteName: '(tabs)' }

void SplashScreen.preventAutoHideAsync().catch(() => {})

/**
 * Root: fonts and the database come up behind the splash. Only when both are ready do screens mount, so every screen
 * can call useRepos() and get a repository, never null. A failed boot says so and offers Retry instead of leaving the
 * splash up forever.
 */
export default function Layout() {
  const [fontsLoaded, fontError] = useAppFonts()
  const [data, setData] = useState<AppData | null>(null)
  const [bootError, setBootError] = useState<Error | null>(null)
  const [attempt, setAttempt] = useState(0)
  // Behind the screens: black on a dark phone, paper on a light one.
  const ground = useColorScheme() === 'light' ? paper : '#000'

  useEffect(() => {
    let live = true
    bootstrapData()
      .then((d) => live && setData(d))
      .catch((e) => live && setBootError(e instanceof Error ? e : new Error(String(e))))
    return () => {
      live = false
    }
  }, [attempt])

  // Fonts failing is survivable (system fonts); the database failing is not.
  const ready = (fontsLoaded || fontError !== null) && (data !== null || bootError !== null)
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => {})
  }, [ready])
  if (!ready) return null

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000', justifyContent: 'center', padding: 24, gap: 12 }}>
        <StatusBar style="light" />
        <Text style={{ color: '#fff', fontSize: 20, fontFamily: fontsLoaded ? fontFamily.wordMedium : undefined }}>
          Nibbl couldn&apos;t open its data on this phone.
        </Text>
        <Text selectable style={{ color: 'rgba(255,255,255,0.62)', fontFamily: fontsLoaded ? fontFamily.wordRegular : undefined }}>
          {bootError?.message ?? 'Unknown error'}
        </Text>
        <Pressable onPress={() => {
            setBootError(null)
            setAttempt((n) => n + 1)
          }} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 15, fontFamily: fontsLoaded ? fontFamily.labelSemiBold : undefined }}>RETRY</Text>
        </Pressable>
      </View>
    )
  }

  return (
    <AppProvider app="nibbl">
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: ground }}>
        {/* Screens read useTheme() above their own <Screen>; without this the fallback is the dark palette on paper. */}
        <ThemeProvider mode="theme">
        <DataProvider value={data}>
          <FlockInbox />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: ground } }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="welcome" options={{ gestureEnabled: false, animation: 'none' }} />
            <Stack.Screen name="day/[date]" />
            <Stack.Screen name="add" />
            <Stack.Screen name="portion" />
            <Stack.Screen name="scan" />
            <Stack.Screen name="food/[id]" />
            <Stack.Screen name="food/new" />
            <Stack.Screen name="targets" />
            <Stack.Screen name="meals" />
            <Stack.Screen name="import" />
            <Stack.Screen name="export" />
            <Stack.Screen name="app-icon" />
            <Stack.Screen name="dev/index" />
          </Stack>
        </DataProvider>
        </ThemeProvider>
      </GestureHandlerRootView>
    </AppProvider>
  )
}
