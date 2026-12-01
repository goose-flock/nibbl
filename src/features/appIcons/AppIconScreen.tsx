// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

// /app-icon: the three launcher icon sets, one tap switches (@goose/app-icons).
import { View } from 'react-native'
import { AppIconPicker, type AppIconSet } from '@goose/app-icons'
import { Label, Screen } from '@goose/ui-native'
import { space } from '@goose/tokens'
import { ScreenTitle, TopBar, goBack } from '../chrome'
import { ICON_NOTE, ICON_SETS } from './iconSets'

const PREVIEWS = {
  clay: require('../../../assets/icons/clay/preview.png'),
  cutout: require('../../../assets/icons/cutout/preview.png'),
  monogram: require('../../../assets/icons/monogram/preview.png'),
} as const

const SETS: AppIconSet[] = ICON_SETS.map((s) => ({ ...s, preview: PREVIEWS[s.id] }))

export default function AppIconScreen() {
  return (
    <Screen scroll>
      <TopBar onBack={goBack} />
      <View style={{ paddingTop: space[16], gap: space[8] }}>
        <Label>You</Label>
        <ScreenTitle>App icon</ScreenTitle>
      </View>
      <AppIconPicker sets={SETS} note={ICON_NOTE} style={{ marginTop: space[24] }} />
    </Screen>
  )
}
