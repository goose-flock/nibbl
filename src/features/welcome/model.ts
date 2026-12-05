// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * The first run, pure logic: who sees it (nobody who has any data), the target the two steps make, and the safe-minimum
 * ask before saving. Two steps, both skippable; Skip leaves Today with "No target yet". No React Native, so vitest runs it.
 */
import type { Repos } from '../../data/repo'
import type { Target } from '../../domain/types'
import { dayOf } from '../../domain/date'
import { floorAsk, type FloorAsk } from '../care/model'
import { estimatePreview, goalOf, profileOf, splitFor, strictnessOf, type EstimateForm, type GoalChoice } from '../targets/model'

export const WELCOME_KEY = 'welcomed'

/**
 * True only on the very first launch: the flag is not set and the phone holds no target, no profile and no diary.
 * Anyone with data (an update from an earlier build) is marked as done, so they never see it.
 */
export async function needsWelcome(repos: Repos): Promise<boolean> {
  if (await repos.settings.get<boolean>(WELCOME_KEY)) return false
  // Anything a person on an earlier build could have set marks them as an existing user (a phone that only has a goal,
  // a water unit or a Look chosen has no target or diary yet).
  const touched = await Promise.all(['profile', 'goal', 'trainingAdjust', 'waterUnit', 'offEnabled', 'flock.look', 'look'].map((k) => repos.settings.get(k as 'profile')))
  const existing =
    touched.some((v) => v != null) ||
    (await repos.targets.listBases()).length > 0 ||
    (await repos.entries.listRange('0000-01-01', '9999-12-31')).length > 0
  if (existing) {
    await repos.settings.set(WELCOME_KEY, true)
    return false
  }
  return true
}

/** Shown once: marked when it opens, so closing it any way (Skip, Back, the app) is the same as skipping. */
export const markWelcomed = (repos: Repos): Promise<void> => repos.settings.set(WELCOME_KEY, true)

export const GOALS: readonly { value: GoalChoice; label: string }[] = [
  { value: 'lose', label: 'Lose' },
  { value: 'keep', label: 'Keep' },
  { value: 'gain', label: 'Gain' },
]

export interface Proposal {
  target: Target
  /** Typed by the person rather than estimated. */
  typed: boolean
}

/** The target for the form and goal: the estimate, or the typed calories split by the goal. Null while the form is not filled in. */
export function proposalOf(form: EstimateForm, goal: GoalChoice, typedKcal: number | null): Proposal | null {
  const preview = estimatePreview(form, goalOf(goal))
  if (!preview) return null
  if (typedKcal == null || !(typedKcal > 0)) return { target: preview.target, typed: false }
  const s = splitFor(typedKcal, goalOf(goal), profileOf(form)?.weightKg ?? null)
  return { target: { ...preview.target, kcal: Math.round(typedKcal), ...s }, typed: true }
}

/** The "Are you sure?" for this proposal (1,200 kcal for women, 1,500 for men), or null at or above the minimum. */
export const askFor = (p: Proposal, form: EstimateForm): FloorAsk | null => floorAsk(p.target.kcal, form.sex)

/** Save what the two steps made: the base target from today, the goal and the profile. */
export async function saveWelcome(repos: Repos, o: { form: EstimateForm; goal: GoalChoice; proposal: Proposal; now?: number }): Promise<void> {
  const g = goalOf(o.goal)
  await repos.targets.setBase(o.proposal.target, dayOf(o.now ?? Date.now()), o.proposal.typed ? 'manual' : 'estimate')
  await repos.settings.set('goal', g)
  const p = profileOf(o.form)
  if (p) await repos.settings.set('profile', { ...p, goal: g, strictness: strictnessOf(o.form.pace) })
}
