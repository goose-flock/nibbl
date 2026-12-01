// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** The few drawn marks Nibbl needs beyond the kit: plus, cross, arrow up. 1.6 stroke, square caps.. */
import Svg, { Path } from 'react-native-svg'

interface IconProps {
  size?: number
  color: string
}

export function PlusIcon({ size = 18, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 18 18">
      <Path d="M9 2v14M2 9h14" stroke={color} strokeWidth={1.6} fill="none" />
    </Svg>
  )
}

export function CrossIcon({ size = 12, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 12 12">
      <Path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke={color} strokeWidth={1.6} fill="none" />
    </Svg>
  )
}
