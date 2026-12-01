// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import type { Db } from '../db'
import type { RepoOptions } from './base'
import { createEntryRepo } from './entry'
import { createFoodRepo } from './food'
import { createDayRepo } from './day'
import { createInboxRepo } from './inbox'
import { createLocalRepo } from './local'
import { createOffCacheRepo } from './offCache'
import { createSavedMealRepo } from './savedMeal'
import { createScanRepo } from './scan'
import { createSettingRepo } from './setting'
import { createTargetRepo } from './target'

export function createRepos(db: Db, opts?: RepoOptions) {
  const entries = createEntryRepo(db, opts)
  const targets = createTargetRepo(db, opts)
  const savedMeals = createSavedMealRepo(db, entries, opts)
  return {
    foods: createFoodRepo(db, opts),
    entries,
    savedMeals,
    targets,
    day: createDayRepo(entries, targets, savedMeals),
    offCache: createOffCacheRepo(db, opts),
    scans: createScanRepo(db, opts),
    inbox: createInboxRepo(db, opts),
    local: createLocalRepo(db, opts),
    settings: createSettingRepo(db, opts),
  }
}
export type Repos = ReturnType<typeof createRepos>

export * from './base'
export * from './day'
export * from './entry'
export * from './food'
export * from './inbox'
export * from './local'
export * from './offCache'
export * from './savedMeal'
export * from './scan'
export * from './setting'
export * from './target'
