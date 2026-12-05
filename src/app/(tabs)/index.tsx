// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

import { useEffect, useState } from 'react'
import { useRouter } from 'expo-router'
import { Screen } from '@goose/ui-native'
import { TodayScreen } from '@/features/today/TodayScreen'
import { needsWelcome } from '@/features/welcome/model'
import { useRepos } from '../_db'

/** Today. The tab bar sits below the slab. On the very first launch the first run opens instead, once. */
export default function Today() {
  const repos = useRepos()
  const router = useRouter()
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    let live = true
    needsWelcome(repos)
      .then((first) => {
        if (!live) return
        if (first) router.replace('/welcome')
        else setChecked(true)
      })
      .catch(() => live && setChecked(true))
    return () => {
      live = false
    }
  }, [repos, router])

  return checked ? <TodayScreen /> : <Screen />
}
