// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The safe minimum a day's energy should not go under: general guidance, not medical advice and not a rule Nibbl
 * enforces. Nibbl warns and asks below it, and never praises a day that ends below it; the person always decides.
 *
 * Source: the commonly cited general minimums for adults eating without medical supervision: 1,200 kcal a day for
 * women and 1,500 kcal for men (for example the NHS "Eat well" weight-loss guidance and the Harvard Health / Mayo
 * Clinic advice on very low calorie diets). When the sex is not known the lower figure, 1,200, applies. The resting
 * burn (BMR) is deliberately not used: a large person on an ordinary weight-loss target often eats below their BMR
 * safely, and a BMR floor would warn them wrongly and withhold praise.
 */

export const SAFE_FLOOR_WOMEN_KCAL = 1200
export const SAFE_FLOOR_MEN_KCAL = 1500

/** The safe minimum in kcal a day for the person's sex; 1,200 when the sex is unknown. */
export function safeFloorKcal(sex?: 'female' | 'male' | null): number {
  return sex === 'male' ? SAFE_FLOOR_MEN_KCAL : SAFE_FLOOR_WOMEN_KCAL
}

/** True when `kcal` is under the floor. Zero and negative figures are not energy figures and are not "below". */
export function isBelowFloor(kcal: number, floor: number): boolean {
  return kcal > 0 && kcal < floor
}
