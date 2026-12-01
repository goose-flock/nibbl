// SPDX-License-Identifier: AGPL-3.0-only
// Additional permission: see ADDITIONAL-PERMISSION.md

/**
 * Web rule: a native-only module is imported in exactly one seam file, and that seam has a
 * `.web` twin or an "On Android" stub. This test fails when one of these modules is imported anywhere else in src/.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const SRC = join(import.meta.dirname, '..')

/** module -> files (relative to src, '/' separators) allowed to import it. A seam's `.web` twin is allowed too. */
const SEAMS: Record<string, string[]> = {
  'expo-camera': ['features/scan/CameraScanner.tsx'],
  'expo-file-system': ['features/you/files.ts'],
  'expo-sharing': ['features/you/files.ts'],
  // The database: the app opens it through src/data/db.ts, which src/app/_db.ts calls.
  'expo-sqlite': ['data/db.ts', 'app/_db.ts'],
  '@goose/data-core/expo': ['data/db.ts', 'app/_db.ts'],
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== 'node_modules') walk(p, out)
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(p)
  }
  return out
}

/** Module specifiers a file imports: `from 'x'`, `import 'x'`, `import('x')`, `require('x')`. */
export function importsOf(source: string): string[] {
  const found: string[] = []
  const re = /(?:\bfrom\s+|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g
  for (let m = re.exec(source); m; m = re.exec(source)) found.push(m[1])
  return found
}

const allowed = (mod: string, file: string): boolean =>
  (SEAMS[mod] ?? []).some((seam) => file === seam || file === seam.replace(/\.tsx?$/, (e) => `.web${e}`))

describe('native imports stay in their seam files', () => {
  const files = walk(SRC).map((f) => ({ file: relative(SRC, f).split(sep).join('/'), imports: importsOf(readFileSync(f, 'utf8')) }))

  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(10)
  })

  it('imports no native module outside its seam', () => {
    const bad: string[] = []
    for (const { file, imports } of files) {
      for (const spec of imports) {
        const mod = Object.keys(SEAMS).find((m) => spec === m || spec.startsWith(`${m}/`))
        if (mod && !allowed(mod, file)) bad.push(`${file} imports ${spec} (seam: ${SEAMS[mod].join(', ')})`)
      }
    }
    expect(bad).toEqual([])
  })

  it('knows what an import looks like', () => {
    expect(importsOf(`import { a } from 'expo-camera'\nconst b = await import("expo-sqlite")\nimport 'expo-sharing'`)).toEqual(['expo-camera', 'expo-sqlite', 'expo-sharing'])
  })
})
