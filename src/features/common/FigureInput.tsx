// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useState } from 'react'
import { Pressable, TextInput } from 'react-native'
import { Figure, useTheme } from '@goose/ui-native'
import { fontFamily, figureStyles, type FigureSize } from '@goose/tokens'

export interface FigureInputProps {
  /** Null shows an empty figure. */
  value: number | null
  /** Called with the typed number, or null when the field is cleared. */
  onChange: (v: number | null) => void
  unit?: string
  size?: FigureSize
  /** Fit steps, largest first (Figure's `steps`). */
  steps?: readonly number[]
  /** Allow a decimal point (grams: no; litres: yes). Default false. */
  decimal?: boolean
  accessibilityLabel: string
  /** The screen draws its own rule under the figure (Portion): no short hairline under the number itself. */
  noUnderline?: boolean
  /** Report the number on every keystroke too, not only on blur (Targets: leaving with the keyboard up must keep it). */
  live?: boolean
  /** What an empty figure shows (default "0"): Targets shows a dash, so it reads as a prompt, not as a value. */
  placeholder?: string
}

/**
 * A figure you tap to type a number (numeric keyboard); Portion's amount, Targets' kcal and protein, the quick-add
 * sheet. The figure is underlined ("tap to edit"); while typing, a field of the same size takes its place and the
 * value is read when it loses focus or submits.
 */
export function FigureInput({ value, onChange, unit, size = 'current', steps, decimal = false, accessibilityLabel, noUnderline = false, live = false, placeholder = '0' }: FigureInputProps) {
  const { palette, accent } = useTheme()
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const begin = () => {
    setText(value === null ? '' : String(value))
    setEditing(true)
  }
  const end = () => {
    setEditing(false)
    const n = Number(text.replace(',', '.'))
    onChange(text.trim() === '' || !Number.isFinite(n) ? null : n)
  }
  const big = size === 'current' || size === 'clock'
  const weight = big ? 'regular' : undefined
  if (editing) {
    const base = figureStyles[size]
    const px = steps?.[0] ?? base.fontSize
    return (
      <TextInput
        autoFocus
        value={text}
        onChangeText={(t) => {
          setText(t)
          if (live) {
            const n = Number(t.replace(',', '.'))
            onChange(t.trim() === '' || !Number.isFinite(n) ? null : n)
          }
        }}
        onBlur={end}
        onSubmitEditing={end}
        keyboardType={decimal ? 'decimal-pad' : 'number-pad'}
        selectTextOnFocus
        cursorColor={accent}
        selectionColor={accent}
        accessibilityLabel={accessibilityLabel}
        style={{
          fontFamily: big ? fontFamily.numRegular : base.family, fontSize: px, lineHeight: Math.round(px * base.lineHeightEm),
          color: palette.ink, minWidth: Math.round(px * 0.5), paddingVertical: 0, paddingHorizontal: 0, includeFontPadding: false,
          borderBottomWidth: noUnderline ? 0 : 2, borderBottomColor: palette.ink, paddingBottom: noUnderline ? 0 : 4,
        }}
      />
    )
  }
  return (
    <Pressable onPress={begin} accessibilityRole="button" accessibilityLabel={`${accessibilityLabel}, ${value === null ? 'empty' : value}. Tap to type.`} hitSlop={6}>
      <Figure size={size} steps={steps} weight={weight} value={value === null ? placeholder : String(value)} unit={unit} empty={value === null} editable={!noUnderline} />
    </Pressable>
  )
}
