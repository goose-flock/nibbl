// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Small pieces shared by the sub-screens (Scan, Food, Days, Targets, You, Saved meals, Import, Export, Dev): the
 * top row of a sub-screen, a settings row, the 34 px screen title. Built only from @goose/ui-native and tokens; nothing
 * here is a copy of a kit file. If a second app needs one, a later ui-native release takes it in.
 */
import type { ReactNode } from 'react'
import { Pressable, Text, TextInput, View } from 'react-native'
import { router } from 'expo-router'
import { BackIcon, Body, ChevronRight, Label, useTheme } from '@goose/ui-native'
import { fontFamily, space } from '@goose/tokens'

/** Back, or Today when the screen was opened straight from a link. */
export function goBack(): void {
  if (router.canGoBack()) router.back()
  else router.replace('/')
}

/** `• SCAN`: a sub-screen title carries a dot, so it never looks like an action. */
export function DotTitle({ children, color }: { children: string; color?: string }) {
  const { palette } = useTheme()
  const c = color ?? palette.ink
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[12] }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />
      <Label color={c}>{children}</Label>
    </View>
  )
}

export interface TopBarProps {
  /** `← BACK` on the left (an action with an icon). */
  onBack?: () => void
  backLabel?: string
  /** `• TITLE` on the left instead of a back action. */
  title?: string
  /** `× CLOSE` / `× CANCEL` on the right. */
  onClose?: () => void
  closeLabel?: string
  /** Anything else on the right (a label button). */
  right?: ReactNode
  /** Ink for a black screen (Scan is always black whatever the phone theme). */
  color?: string
}

export function TopBar({ onBack, backLabel = 'Back', title, onClose, closeLabel = 'Close', right, color }: TopBarProps) {
  const { palette } = useTheme()
  const c = color ?? palette.ink
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingTop: space[8] }}>
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={backLabel} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: space[8], minHeight: 44 }}>
          <BackIcon color={c} />
          <Label color={c}>{backLabel}</Label>
        </Pressable>
      ) : title ? (
        <DotTitle color={c}>{title}</DotTitle>
      ) : (
        <View />
      )}
      {onClose ? (
        <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Label color={c}>{`× ${closeLabel}`}</Label>
        </Pressable>
      ) : (
        right ?? null
      )}
    </View>
  )
}

/** A quiet 44 px label button (`SET A TARGET ›`, `CLEAR`). */
export function LabelButton({ label, onPress, tone = 'ink', disabled }: { label: string; onPress: () => void; tone?: 'ink' | 'ink2' | 'ink3' | 'warn'; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} hitSlop={6} style={{ minHeight: 44, justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Label tone={tone}>{label}</Label>
    </Pressable>
  )
}

/** The big word under a screen label: Settings (34, condensed-free Archivo SemiBold). */
export function ScreenTitle({ children }: { children: string }) {
  const { palette } = useTheme()
  return (
    <Text accessibilityRole="header" style={{ fontFamily: fontFamily.wordSemiBold, fontSize: 34, lineHeight: 40, letterSpacing: -0.7, color: palette.ink }}>
      {children}
    </Text>
  )
}

/** A statement in the condensed cut at 44 (a panel's headline, as in `08-scan-not-found`). */
export function Headline({ children, color, size = 44 }: { children: ReactNode; color?: string; size?: number }) {
  const { palette } = useTheme()
  return (
    <Text accessibilityRole="header" style={{ fontFamily: fontFamily.numSemiBold, fontSize: size, lineHeight: size + 2, letterSpacing: -0.4, color: color ?? palette.ink }}>
      {children}
    </Text>
  )
}

/** A name in 22 (a row's main word in a list of settings). */
export function Name22({ children, tone }: { children: ReactNode; tone?: 'ink' | 'ink2' | 'ink3' }) {
  const { palette } = useTheme()
  return <Text style={{ fontFamily: fontFamily.wordSemiBold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3, color: palette[tone ?? 'ink'] }}>{children}</Text>
}

/** One row of a list: label, optional second line, value and chevron; a hairline above. */
export function NavRow({ label, sub, value, onPress, right, hairline = true, accessibilityLabel }: {
  label: string
  sub?: string
  value?: string
  onPress?: () => void
  right?: ReactNode
  hairline?: boolean
  accessibilityLabel?: string
}) {
  const { palette } = useTheme()
  const body = (
    <>
      <View style={{ flex: 1, paddingVertical: space[12] }}>
        <Body>{label}</Body>
        {sub ? <Body size="secondary" tone="ink3">{sub}</Body> : null}
      </View>
      {value ? <Body tone="ink2">{value}</Body> : null}
      {right}
      {onPress && !right ? <ChevronRight color={palette.ink2} /> : null}
    </>
  )
  const style = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space[12], minHeight: 56, borderTopWidth: hairline ? 1 : 0, borderTopColor: palette.hair }
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? [label, value].filter(Boolean).join(', ')} style={style}>
      {body}
    </Pressable>
  ) : (
    <View style={style}>{body}</View>
  )
}

/** A block under a hairline with a small label above it. */
export function Section({ label, children, gap = space[12] }: { label: string; children: ReactNode; gap?: number }) {
  const { palette } = useTheme()
  return (
    <View style={{ marginTop: space[32], borderTopWidth: 1, borderTopColor: palette.hair, paddingTop: space[16], gap }}>
      <Label>{label}</Label>
      {children}
    </View>
  )
}

/** One line in red, for a value that is wrong (an impossible number in a food form). Nothing else is ever red. */
export function WrongLine({ children }: { children: string }) {
  return (
    <Body size="secondary" tone="warn" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {children}
    </Body>
  )
}

/** What a field's unit is called aloud, so a screen reader says "Protein, in grams", not just "Protein". */
const UNIT_WORDS: Record<string, string> = { KCAL: 'calories', G: 'grams', MG: 'milligrams', ML: 'millilitres', FT: 'feet', IN: 'inches', LB: 'pounds', KG: 'kilograms', CM: 'centimetres' }

/** A text field in the kit's style: small label above, 17 text on a hairline. Numbers use the decimal keyboard. */
export function Field({ label, value, onChangeText, unit, numeric, placeholder, flex, autoFocus, accessibilityLabel, maxLength, autoCapitalize = 'sentences' }: {
  label: string
  value: string
  onChangeText: (t: string) => void
  unit?: string
  numeric?: boolean
  placeholder?: string
  flex?: number
  autoFocus?: boolean
  accessibilityLabel?: string
  maxLength?: number
  autoCapitalize?: 'none' | 'sentences' | 'words'
}) {
  const { palette } = useTheme()
  return (
    <View style={{ flex, gap: space[4] }}>
      <Label tone="ink3">{label}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: palette.hair }}>
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          placeholder={placeholder}
          placeholderTextColor={palette.ink3}
          autoFocus={autoFocus}
          maxLength={maxLength}
          autoCapitalize={numeric ? 'none' : autoCapitalize}
          autoCorrect={false}
          accessibilityLabel={accessibilityLabel ?? (unit && UNIT_WORDS[unit] ? `${label}, in ${UNIT_WORDS[unit]}` : label)}
          style={{ flex: 1, minHeight: 48, color: palette.ink, fontFamily: fontFamily.wordRegular, fontSize: 17 }}
        />
        {unit ? <Label tone="ink3">{unit}</Label> : null}
      </View>
    </View>
  )
}

/** A choice of a few short options that wraps onto a second line instead of running off the edge (the kit's Segmented never wraps). */
export function WrapChoice<T extends string>({ options, value, onChange, accessibilityLabel }: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  accessibilityLabel: string
}) {
  const { palette } = useTheme()
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[8] }}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            style={{ minHeight: 44, paddingHorizontal: 18, justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: on ? palette.invBg : palette.hair, backgroundColor: on ? palette.invBg : 'transparent' }}
          >
            <Text style={{ fontFamily: fontFamily.wordMedium, fontSize: 15, color: on ? palette.invFg : palette.ink2, includeFontPadding: false }}>{o.label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
