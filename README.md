# Nibbl

Nibbl is a calorie and macro tracker for Android, part of The Goose Flock. You log what you just ate in one tap and see what you can still eat today. It comes with a bundled set of generic foods, so logging a common food needs no network and no account. A barcode scan looks the product up in Open Food Facts, sent from the phone. It runs on the phone, works offline and is free.

## Status

In development. Android first. Package `eu.gooseapps.flock.nibbl`. Official builds: not published yet.

## Build from source

Requirements: Node.js 22.18 or newer (the tests use `node:sqlite` and the food data scripts run TypeScript directly),
npm, and for Android builds a JDK and the Android SDK.

```sh
npm ci
npx expo run:android      # debug build on a connected device or emulator
npm test                  # unit tests (vitest)
npm run typecheck
npm run lint
```

`npm run build:apk` builds a standalone test APK. It reads `JAVA_HOME` and `ANDROID_HOME` from the environment and signs with the debug keystore. `versionCode` is a manual integer in `app.json`.

The bundled food data is rebuilt in two steps:

1. `npm run build:starter -- --cache <dir>` asks Open Food Facts for the foods in `scripts/starter-list.txt`, over the network (several minutes; raw answers are kept in `<dir>` so a re-run is quick), and writes `assets/foods/starter-off.json`. See "Starter set" in [docs/off.md](docs/off.md).
2. `npm run build:generic -- --src <dir>` reads a USDA FoodData Central download from `<dir>` and writes `assets/foods/generic.json`, `starter-off.json` and `starter-usda.json`. The download and the releases used are listed in [assets/foods/SOURCES.md](assets/foods/SOURCES.md).

## Layout

`src/app` holds the screens' routes (Expo Router), `src/features` the screens and their logic, `src/domain` pure functions
(targets, units, ranking), `src/data` the SQLite data layer, the Open Food Facts client, the importers and the bundled
generic foods, and `src/events` the handling of training events from Repr and Runr. `vendor/` holds the Goose Flock packages Nibbl depends on, `assets/foods` the bundled food data, `fixtures/` sample files for the
tests and `scripts/` the build and data tools.

More in `docs/`: [data layer](docs/README-data.md), [data model](docs/data-model.md), [Open Food Facts](docs/off.md),
[flock events](docs/events.md), [HTTP contract](docs/api.md), [licences](docs/licences.md).

## Privacy

Your data stays on the phone. There is no account, no sign-in and no analytics. When you scan a barcode, or ask for an online search, the barcode or the search words go from the phone to Open Food Facts, and nothing else does; the You screen lists every request and a switch turns online lookups off. Nibbl has no AI features.

## Contributing

See the [contributing guide](https://github.com/goose-flock/.github/blob/main/CONTRIBUTING.md). Contributions are accepted under a [contributor licence agreement](https://github.com/goose-flock/.github/blob/main/CLA.md).

## Licence

Nibbl is free software, licensed under the [GNU Affero General Public License version 3 only](LICENSE) (`AGPL-3.0-only`). Copyright (C) 2026 Goose Data SRL.

An [additional permission](ADDITIONAL-PERMISSION.md) allows the app to be combined with Google Play client libraries, such as the Play Billing Library; you may remove it from copies you distribute.

The name Nibbl, The Goose Flock name and logo, and the app icon belong to Goose Data SRL and are not covered by the licence: forks must use their own name, icon and package id ([TRADEMARKS.md](https://github.com/goose-flock/.github/blob/main/TRADEMARKS.md)). None of the names is a registered trademark.

Data files, fonts and third-party material have their own licences, and the documentation is CC BY 4.0 except the names, the Goose Flock logo, app icons, splash art and screenshots showing them, which are not licensed (TRADEMARKS.md): see [docs/licences.md](docs/licences.md). The food data comes from Open Food Facts (ODbL 1.0, contents DbCL 1.0) and USDA FoodData Central (public domain, published as CC0-1.0), each in its own file.

Self-built and forked builds: community support only.
