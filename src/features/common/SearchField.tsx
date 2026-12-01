// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { Label, useTheme } from '@goose/ui-native'
import { fontFamily } from '@goose/tokens'

export interface SearchFieldProps {
  value: string
  onChangeText: (t: string) => void
  /** The keyboard's submit key: Add calls `topUp()` (the Open Food Facts search) here. */
  onSubmit?: () => void
  placeholder?: string
  autoFocus?: boolean
}

/** Add's search field: 34, cursor in Nibbl green, `CLEAR` on the right, a 2 px ink rule under it. */
export function SearchField({ value, onChangeText, onSubmit, placeholder = 'Search foods', autoFocus }: SearchFieldProps) {
  const { palette, accent } = useTheme()
  const [focused, setFocused] = useState(false)
  return (
    <View style={{ borderBottomWidth: 2, borderBottomColor: palette.ink, flexDirection: 'row', alignItems: 'center', height: 58 }}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={palette.ink3}
        autoFocus={autoFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        // Unfocused, a long query shows its start, not its tail.
        selection={focused ? undefined : { start: 0, end: 0 }}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        cursorColor={accent}
        selectionColor={accent}
        accessibilityLabel={placeholder}
        style={{ flex: 1, fontFamily: fontFamily.wordMedium, fontSize: 34, color: palette.ink, paddingVertical: 0, paddingHorizontal: 0, includeFontPadding: false, letterSpacing: -0.34 }}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel="Clear" hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', paddingLeft: 12 }}>
          <Label tone="ink2">Clear</Label>
        </Pressable>
      ) : null}
    </View>
  )
}
