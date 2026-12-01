/**
 * Builds assets/foods/generic.json (and patches the starter foods, written as assets/foods/starter-off.json and starter-usda.json) from USDA FoodData Central. Run once, commit
 * the results. Nothing in the app talks to USDA.
 *
 *   node scripts/build-generic.ts --src <dir> [--out assets/foods/generic.json] [--starter-off assets/foods/starter-off.json] [--starter-usda assets/foods/starter-usda.json]
 *                                 [--sources assets/foods/SOURCES.md] [--generated-at 2026-11-20]
 *
 * `<dir>` holds one sub-folder per USDA download, each with `food.csv`, `food_nutrient.csv`, `food_portion.csv`,
 * `food_category.csv` and `measure_unit.csv` (unzipped from https://fdc.nal.usda.gov/download-datasets: SR Legacy
 * 2018-04 and the latest Foundation Foods), or is itself such a folder. A `SOURCE.json` beside the CSV files
 * ({ name, release, file, sha256 }) names the download; without it the folder name and the sha256 of food.csv are used.
 * Only `sr_legacy_food` and `foundation_food` rows are read, so the full download can be used as it is.
 *
 * Inputs in this folder: generic-names.tsv (fdcId -> hand name, the 300 most common foods), starter-usda.tsv (starter
 * slug -> fdcId where the starter food is the same food), dishes.tsv (the typical home dishes). Erasable TypeScript
 * only; the logic is in src/data/generic/build.ts (tested on a fixture).
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildGeneric, parseDishes, serializeGeneric, parseNames, parseStarterMap, patchStarter, joinStarterParts, splitStarter, readUsdaFolder, type UsdaFood, type StarterFileLike } from '../src/data/generic/build.ts'
import type { GenericFile } from '../src/data/generic/index.ts'

const args = process.argv.slice(2)
const arg = (name: string, d?: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : d
}
const src = arg('src')
if (!src) throw new Error('--src <dir> is required (the unzipped USDA CSV folders live outside the repo)')
const root = resolve(import.meta.dirname, '..')
const outPath = resolve(root, arg('out', 'assets/foods/generic.json') as string)
const starterOffPath = resolve(root, arg('starter-off', 'assets/foods/starter-off.json') as string)
const starterUsdaPath = resolve(root, arg('starter-usda', 'assets/foods/starter-usda.json') as string)
const sourcesPath = resolve(root, arg('sources', 'assets/foods/SOURCES.md') as string)
const generatedAt = arg('generated-at', new Date().toISOString().slice(0, 10)) as string

const REQUIRED = ['food', 'food_nutrient', 'food_portion', 'food_category', 'measure_unit'] as const
const folders = existsSync(join(src, 'food.csv'))
  ? [resolve(src)]
  : readdirSync(src, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(src, d.name, 'food.csv'))).map((d) => join(src, d.name)).sort()
if (folders.length === 0) throw new Error(`no USDA folder with food.csv under ${src}`)

const usda: UsdaFood[] = []
const sources: GenericFile['sources'] = []
for (const dir of folders) {
  const files = Object.fromEntries(REQUIRED.map((n) => [n, readFileSync(join(dir, `${n}.csv`), 'utf8')])) as Record<(typeof REQUIRED)[number], string>
  const foods = readUsdaFolder(files)
  usda.push(...foods)
  const meta = existsSync(join(dir, 'SOURCE.json'))
    ? (JSON.parse(readFileSync(join(dir, 'SOURCE.json'), 'utf8')) as GenericFile['sources'][number])
    : { name: `USDA FoodData Central (${dir.split('/').pop()})`, release: 'unknown', file: 'food.csv', sha256: createHash('sha256').update(files.food).digest('hex') }
  sources.push(meta)
  console.log(`${meta.name} ${meta.release}: ${foods.length} foods read`)
}
sources.sort((a, b) => a.name.localeCompare(b.name))

const here = import.meta.dirname
const names = parseNames(readFileSync(join(here, 'generic-names.tsv'), 'utf8'))
const starterMap = parseStarterMap(readFileSync(join(here, 'starter-usda.tsv'), 'utf8'))
const dishes = parseDishes(readFileSync(join(here, 'dishes.tsv'), 'utf8'))
const byFdc = new Map(usda.map((f) => [f.fdcId, f]))
for (const id of names.keys()) if (!byFdc.has(id)) throw new Error(`generic-names.tsv: fdcId ${id} is not in the USDA data`)

// The two licence files are joined for the patch (it needs every slug) and split again afterwards.
const readStarter = (path: string): StarterFileLike => JSON.parse(readFileSync(path, 'utf8')) as StarterFileLike
const starterOff = readStarter(starterOffPath)
const starterUsda = readStarter(starterUsdaPath)
const starter = joinStarterParts(starterOff, starterUsda)
const patched = patchStarter(starter, starterMap, byFdc)
const previous = existsSync(outPath) ? (JSON.parse(readFileSync(outPath, 'utf8')) as GenericFile) : null
const previousVersion = previous?.version ?? 0

const built = buildGeneric(usda, { names, skip: new Set(starterMap.values()), dishes, generatedAt, version: previousVersion, sources })
// The version goes up only when the foods changed, so a second run over the same input changes nothing.
const same = previous != null && serializeGeneric({ ...built.file, generatedAt: previous.generatedAt }) === serializeGeneric(previous)
const file: GenericFile = same ? previous : { ...built.file, version: previousVersion + 1 }
const report = built.report
writeFileSync(outPath, `${serializeGeneric(file)}\n`)
// The date moves only when a starter food changed (the patch bumped the version), so a second run changes nothing.
const split = splitStarter(patched.file, patched.file.version === starter.version ? (starterOff.generatedAt as string) : generatedAt)
writeFileSync(starterOffPath, `${JSON.stringify(split.off, null, 1)}\n`)
writeFileSync(starterUsdaPath, `${JSON.stringify(split.usda, null, 1)}\n`)

const mb = (n: number) => `${(n / 1024).toFixed(0)} KB`
writeFileSync(
  sourcesPath,
  `# Generic foods: sources

\`generic.json\` is built from USDA FoodData Central (public domain, CC0 1.0) by \`scripts/build-generic.ts\`. The app never
contacts USDA; the table ships in the bundle and is searched in memory (\`src/data/generic/\`).

| Dataset | Release | Download | sha256 |
|---|---|---|---|
${sources.map((s) => `| ${s.name} | ${s.release} | \`${s.file}\` | \`${s.sha256}\` |`).join('\n')}

Downloads: https://fdc.nal.usda.gov/download-datasets (SR Legacy: \`FoodData_Central_sr_legacy_food_csv_2018-04.zip\`; Foundation
Foods: the Foundation Foods rows of \`FoodData_Central_csv_2026-10-29.zip\`, whose own Foundation zip carries no \`food.csv\`).
Licence: USDA FoodData Central data is in the public domain (CC0 1.0); no attribution is required, and the app says
"Starter and generic foods from USDA FoodData Central (public domain)." in About, with the citation "U.S. Department of
Agriculture, Agricultural Research Service. FoodData Central, 2026 (Foundation Foods) and 2018 (SR Legacy). fdc.nal.usda.gov."

## What is in it

- ${file.foods.length - report.dishes} USDA foods and ${report.dishes} typical home dishes, ${mb(report.bytes)} of JSON (cap 800 KB, at most 2,500 foods), version ${file.version}, built ${file.generatedAt}.
- Nutrients per 100 g (per 100 ml for beverages, taking 1 g as 1 ml): energy (1008, Foundation 2047 then 2048), protein 1003, fat 1004,
  carbohydrate 1005, fibre 1079, sugars 2000 (else 1063), saturated fat 1258, sodium 1093 (mg). A food without energy or one of the
  three macros is left out; the other values stay missing (null, never zero).
- Left out: baby foods, fast foods, restaurant foods, American Indian/Alaska Native foods, branded and quality-control rows, rows
  with a brand name; foods with implausible values; duplicates of a cleaned name (the Foundation row wins).
- Names: a mechanical clean-up (\`cleanName\`) and \`scripts/generic-names.tsv\` (fdcId to a hand name) for the most common foods.
- Portions: up to three from \`food_portion\`, and "100 g" is always available (added by \`genericToDraft\`).
- Dishes (\`scripts/dishes.tsv\`): European home dishes whose per-100 g values are computed from USDA ingredients (ingredient grams,
  and a cooked weight factor for water lost or taken up); source id \`dish:<slug>\`. They are recipe estimates, labelled "Typical home
  recipe, from USDA ingredients" in the app.
- Starter foods: \`scripts/starter-usda.tsv\` maps starter slugs to USDA foods that are the same food; the script rewrites those
  foods' nutrients and provenance (slug, name, portion and count are kept, \`version\` goes up) and does not emit them again here.
  Unmapped starter foods keep their Open Food Facts medians.
- Starter files, split by data licence: \`starter-usda.json\` holds the USDA-sourced starter foods (public domain, published as
  CC0-1.0); \`starter-off.json\` holds the Open Food Facts-derived ones (a derived database under the ODbL 1.0,
  https://opendatacommons.org/licenses/odbl/1-0/, contents under the DbCL 1.0, https://opendatacommons.org/licenses/dbcl/1-0/; credit "Contains information from Open Food Facts, made available under the ODbL (https://opendatacommons.org/licenses/odbl/1-0/)"). The app joins them into one set
  at boot (\`src/data/starterSet.ts\`) using each food's \`order\`; both files carry the same \`version\`.

Build report: ${JSON.stringify(report)}

## How to rebuild

1. Download the two datasets above into a scratch folder outside the repo and unzip them into one sub-folder each (add a
   \`SOURCE.json\` with name, release, file and sha256 to each). The full download is 485 MB: for Foundation Foods, unzip only
   \`food.csv\`, \`food_nutrient.csv\`, \`food_portion.csv\` and \`foundation_food.csv\`, keep the rows whose \`fdc_id\` belongs to a
   \`foundation_food\` food (the 2026-10-29 build used 498 foods), and add \`food_category.csv\` and \`measure_unit.csv\`.
2. \`node scripts/build-generic.ts --src <scratch>\` (Node 22.18 or newer, no dependencies). The run is deterministic for the same input.
3. Commit \`generic.json\`, \`starter-off.json\`, \`starter-usda.json\` and this file. \`src/data/generic/__tests__/\` checks the result.
`,
)
console.log(JSON.stringify(report))
console.log(`starter: patched ${patched.patched.length}, version ${patched.file.version}`)
