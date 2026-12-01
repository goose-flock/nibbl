// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { Pressable, Text, View } from 'react-native'
import { useTheme } from '@goose/ui-native'
import { fontFamily } from '@goose/tokens'

export interface Chip<T extends string | number> {
  value: T
  label: string
}

/**
 * A row of round chips (Portion's ½ · 1 · 2 and its gram amounts): 44 px, the selected one in inverted ink, the rest
 * outlined. (The kit's `Chips` are square cells; Portion's are pills.)
 */
export function ChipRow<T extends string | number>({ options, value, onChange, accessibilityLabel }: {
  options: readonly Chip<T>[]
  value: T | null
  onChange: (v: T) => void
  accessibilityLabel?: string
}) {
  const { palette } = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={String(o.value)}
            onPress={() => onChange(o.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            style={{
              minWidth: 44, height: 44, paddingHorizontal: o.label.length > 2 ? 18 : 0, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
              borderWidth: 1, borderColor: on ? 'transparent' : palette.hair, backgroundColor: on ? palette.invBg : 'transparent',
            }}
          >
            <Text style={{ fontFamily: fontFamily.wordMedium, fontSize: 15, color: on ? palette.invFg : palette.ink, includeFontPadding: false }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
