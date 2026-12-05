// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * App bootstrap data: opens the on-device database once, migrates it, seeds the starter foods on first launch and
 * hands the repositories to every screen through context. The bundled generic food table loads after the first
 * render (a dynamic import, so the web build can split it) and arrives through useGeneric().
 *
 * Lives in src/app so the routes and the data bootstrap sit together; the default export only keeps Expo Router (which treats every file here
 * as a route) from warning about a missing component. Nobody navigates to it.
 *
 * Exports: bootstrapData, AppData, DataProvider, useRepos, useDb, useGeneric. This file is
 * also a seam of the native-import guard (it may reach expo-sqlite through src/data/db.ts).
 */
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'
import { Redirect } from 'expo-router'
import { openDb, type Db } from '../data/db'
import { createRepos, type Repos } from '../data/repo'
import { seedStarterFoods } from '../data/off/starter'
import { loadGenericIndex, type GenericFile, type GenericIndex } from '../data/generic'
import { initOffClient } from '../features/data/offClient'
import { starterSet } from '../data/starterSet'
import { applyLook } from '../features/you/applyLook'
import { lookOf } from '../features/you/look'

export interface AppData {
  db: Db
  repos: Repos
}

let booting: Promise<AppData> | null = null

/** Open, migrate, seed. Runs once per process; every caller shares the same promise. Local only, never the network. */
export function bootstrapData(): Promise<AppData> {
  booting ??= (async () => {
    const db = await openDb()
    const repos = createRepos(db)
    await seedStarterFoods(repos.foods, repos.settings, starterSet)
    await repos.offCache.prune()
    // The Look (Black by default) is applied before the first screen draws, so there is no flash of the phone's scheme.
    applyLook(lookOf(await repos.settings.get('look')))
    initOffClient(repos, (await repos.settings.get('offEnabled')) !== false)
    return { db, repos }
  })()
  // A failed boot may be retried by the next call.
  booting.catch(() => {
    booting = null
  })
  return booting
}

const DataContext = createContext<AppData | null>(null)
const GenericContext = createContext<GenericIndex | null>(null)

/** Load the generic table once per process, after the first render has had its turn. */
let genericLoading: Promise<GenericIndex> | null = null
function loadGeneric(): Promise<GenericIndex> {
  genericLoading ??= import('../../assets/foods/generic.json').then((m) => loadGenericIndex((m.default ?? m) as unknown as GenericFile))
  return genericLoading
}

export function DataProvider({ value, children }: { value: AppData; children?: ReactNode }) {
  const [generic, setGeneric] = useState<GenericIndex | null>(null)
  useEffect(() => {
    let live = true
    // A short delay so Today's first frame is not competed with.
    const timer = setTimeout(() => {
      loadGeneric()
        .then((ix) => live && setGeneric(ix))
        .catch(() => {
          // The table is an extra; the app works on the starter set without it.
        })
    }, 50)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [])
  return createElement(DataContext.Provider, { value }, createElement(GenericContext.Provider, { value: generic }, children))
}

function useData(): AppData {
  const v = useContext(DataContext)
  if (!v) throw new Error('useRepos/useDb used outside the data provider (src/app/_layout.tsx)')
  return v
}

/** The repositories. Never null: the root layout keeps the splash up until the database is ready. */
export function useRepos(): Repos {
  return useData().repos
}

export function useDb(): Db {
  return useData().db
}

/** The generic food table, or null until it has loaded (just after Today first renders) or when it failed to. Pass it to searchLocal as `deps.generic`. */
export function useGeneric(): GenericIndex | null {
  return useContext(GenericContext)
}

export default function NotARoute() {
  return createElement(Redirect, { href: '/' })
}
