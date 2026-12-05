// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Repos } from '../../data/repo'
import { readGoal } from '../../events/goal'
import { isUsableProfile, type Goal } from '../../domain/estimate'
import { safeFloorKcal } from '../../domain/floor'

/** The person's goal and safe minimum: what a day is judged against. The sex comes from the estimate profile; without one the floor is 1,200. */
export async function loadJudge(repos: Repos): Promise<{ goal: Goal | null; floor: number }> {
  const [goal, profile] = await Promise.all([readGoal(repos), repos.settings.get('profile')])
  return { goal, floor: safeFloorKcal(profile && isUsableProfile(profile) ? profile.sex : null) }
}
