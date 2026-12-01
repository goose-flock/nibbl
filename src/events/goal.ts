// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Repos } from '../data/repo'
import type { Goal } from '../domain/estimate'

const GOALS: readonly Goal[] = ['maintain', 'fat_loss', 'muscle_gain', 'performance']

/**
 * The person's goal: the one stored with the profile (when the estimate sheet was used), else the one Targets stored on
 * its own (`goal` setting), else null. The training default ("off for fat loss") and the Targets screen both read it.
 */
export async function readGoal(repos: Repos): Promise<Goal | null> {
  const profile = await repos.settings.get('profile')
  if (profile?.goal && GOALS.includes(profile.goal)) return profile.goal
  const own = await repos.settings.get<string>('goal')
  return GOALS.find((g) => g === own) ?? null
}
