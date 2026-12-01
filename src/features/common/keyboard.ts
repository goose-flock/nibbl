// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/** How far to lift a screen: the part of its box below the keyboard's top edge. Pure (React Native free), for tests. */
export function keyboardOverlap(boxBottomY: number, keyboardTopY: number): number {
  return Math.max(0, Math.round(boxBottomY - keyboardTopY))
}
