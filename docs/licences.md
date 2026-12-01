# Licences

This page lists everything in this repository with its source and licence. The short version:

- **Code:** GNU AGPL version 3 only (`AGPL-3.0-only`), with an [additional permission](../ADDITIONAL-PERMISSION.md) for Google Play client libraries.
- **Data:** each data file has its own licence, listed below.
- **Fonts:** SIL Open Font License 1.1.
- **Names, icons and brand art:** not licensed, except the permissions in [TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md).
- **Documentation** (`README.md` and the Markdown files under `docs/`; not comments in source files): CC BY 4.0, except the names, the Goose Flock logo, app icons, splash art and screenshots showing them, which are not licensed (TRADEMARKS.md).

Copyright (C) 2026 Goose Data SRL, unless a row below says otherwise.

## Code

| What | Source | Licence |
|---|---|---|
| This app's source code | Goose Data SRL | [AGPL-3.0-only](../LICENSE) with the [Google Play additional permission](../ADDITIONAL-PERMISSION.md) |
| Shared Goose Flock packages (vendored in `vendor/goose/`) | Goose Data SRL (goose-ui-native, goose-tokens, goose-data-core, goose-flock-events, goose-app-icons). Source: https://github.com/goose-flock/packages | Apache-2.0, except the Goose Flock logo in `@goose/ui-native` (Mark), which is brand art and not licensed; see that package's NOTICE and [TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md) |
| npm dependencies | see `package.json` and `package-lock.json` | each package's own licence |

## Data

| What | Source | Licence |
|---|---|---|
| Nibbl food data from Open Food Facts (`assets/foods/starter-off.json`) | [Open Food Facts](https://world.openfoodfacts.org) | Contains information from Open Food Facts, made available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Individual contents under the [Database Contents License (DbCL) 1.0](https://opendatacommons.org/licenses/dbcl/1-0/) |
| Open Food Facts answers used as test data (`fixtures/off/*.json`) | [Open Food Facts](https://world.openfoodfacts.org) | ODbL 1.0 and DbCL 1.0, as above. No images |
| Nibbl food data from USDA (`assets/foods/starter-usda.json`, `assets/foods/generic.json`) | [USDA FoodData Central](https://fdc.nal.usda.gov). Cite as: U.S. Department of Agriculture, Agricultural Research Service. FoodData Central, 2026 (Foundation Foods) and 2018 (SR Legacy). fdc.nal.usda.gov | Public domain; published here under [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) |
| Import samples (`fixtures/myfitnesspal.csv`, `fixtures/cronometer.csv`) | Goose Data SRL; made-up data in the documented export formats | AGPL-3.0-only |

The Open Food Facts file is kept separate from all other data on purpose, so that the ODbL share-alike terms apply to that file only. If you change it and publish the result, publish your changed file under the ODbL as well. The file carries its own attribution and licence field, and the app's Open Food Facts credit names the ODbL with its URI, because the app contains the database. `starter-off.json` holds no Open Food Facts images; images on Open Food Facts are under a different licence (CC BY-SA). How the files are built is in [assets/foods/SOURCES.md](../assets/foods/SOURCES.md).

## Fonts

| What | Source | Licence |
|---|---|---|
| Archivo (font files `assets/fonts/*.ttf` inside the vendored `@goose/ui-native` package, `vendor/goose/goose-ui-native-*.tgz`) | [Omnibus-Type/Archivo](https://github.com/Omnibus-Type/Archivo), Copyright 2020 The Archivo Project Authors | SIL Open Font License 1.1 (text in `assets/fonts/OFL.txt` inside the same package) |

## Icons and brand

| What | Source | Licence |
|---|---|---|
| App name, app icon and splash art (`assets/icons/`) | Goose Data SRL | All rights reserved, except the permissions in [TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md) |
| The Goose Flock logo in the vendored `@goose/ui-native` package (Mark, `vendor/goose/goose-ui-native-*.tgz`) | Goose Data SRL | All rights reserved; not covered by the package's Apache-2.0 licence (see that package's NOTICE), except the permissions in [TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md) |

Forks must replace the app icon, the splash art and the Goose Flock logo, and use their own name and package id.

## Documentation

| What | Source | Licence |
|---|---|---|
| `README.md` and the Markdown files under `docs/` (not comments in source files) | Goose Data SRL | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), except the names, the Goose Flock logo, app icons, splash art and screenshots showing them, which are not licensed ([TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md)) |
