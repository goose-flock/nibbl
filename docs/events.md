# Flock events: Repr and runr -> Nibbl

Why: on a training day the calorie and water targets should not silently leave you short. Repr 2 finishes a session
and tells Nibbl; runr finishes a run and tells Nibbl (and Repr). Nibbl decides what that does to today's target.

The contract is `@goose/flock-events` (vendored, 0.1.2): one flat envelope, every event validated with
`validateFlockEvent`. Nibbl keeps no event types of its own except the facts its rule reads
(`ReprSessionFinishedPayload` in `src/events/types.ts`). Transport (deep link, intent, file) is `@goose/flock-link`
later. Receiving training is not wired yet: no transport delivers events to Nibbl, so release builds have no "Training adds to target" switch. In development builds the Dev screen (You, the Dev row or a long press on the version) sends sample events through the same handler the transport will use.

## Envelope

```ts
interface FlockEnvelope<T> { v: 1; type: T; id: string; source: string; issuedAt: number } // + the event's own fields, flat
```

`id` (1 to 100 characters) makes delivery idempotent: the same id twice is `duplicate` and nothing is written. Input
from outside is untrusted: invalid is `rejected` (and logged in `event_inbox` when it has an id), unknown types are
`ignored: unknown_type`, nothing ever throws.

## What Nibbl does with each event

| Event | From | Nibbl |
| --- | --- | --- |
| `repr.session.finished` | Repr | one `target_adjustment` per session: source `repr`, `source_ref` = `sessionId`. A re-send with a new envelope id and the same `sessionId` replaces it. |
| `runr.run.completed` | runr | one adjustment per run: source `runr`, `source_ref` = `run.id`, kind `run`, `date` = the local day of `session.startedAt`, minutes = `run.movingSec / 60`, title "Easy run, 5.2 km" (`session.name`, `run.distanceM`). `run.caloriesKcal` is runr's own estimate and is ignored. |
| `recpy.meal_cooked` | Recpy | not handled yet ("I cooked this" will arrive logged with its range). It is recorded in `event_inbox` as `ignored`, reason `not_handled`. |
| anything else | - | `ignored`, reason `unknown_type`. |

### `repr.session.finished` fields

| Field | Meaning |
| --- | --- |
| `sessionId` | Repr's session id. One adjustment per session id. |
| `date` | Repr's local day `YYYY-MM-DD` (the day Nibbl adjusts) |
| `startedAt`, `completedAt` | epoch ms |
| `durationMin` | wall-clock minutes including rests |
| `kind` | `strength` / `conditioning` / `run` / `mixed` / `mobility` |
| `avgRpe` | optional, 1-10 |
| `volumeKg`, `setsCompleted`, `distanceM` | optional context; `distanceM` drives the run MET |
| `measuredKcal` | optional; only from a real measurement (wearable). Repr does not estimate calories. |
| `feel` | optional: `too_easy` / `right` / `too_hard` / `pain` |
| `title` | optional, used in the explanation shown to the user |
| `origin` | optional `{ source, externalId }`: set by Repr when the session was imported from runr |

### One run, counted once

A runr run reaches Nibbl directly and again through Repr (as a `kind: 'run'` session). Whichever arrives second is
`duplicate` and writes nothing:
- the Repr session's `origin` is `{ source: 'runr', externalId }` and a runr adjustment has `source_ref` =
  `externalId`; or
- without `origin` (a 0.1.0 sender): a Repr `run` session whose `startedAt` is within 120 s of the runr run's start
  (`SAME_RUN_WINDOW_MS`).

Each adjustment stores `startedAt` (and `origin`) in its `context` so the check works in both orders. The Nibbl 1
handoff `repr.adjust_nibbl_target` is gone (no v1 data to keep).

## The rule (`src/events/repr.ts`, all numbers in one place)

1. **Burn.** `kcal = (MET - 1) x weight x hours`, a net-of-resting estimate. MET by kind and effort:
   strength 3.5 / 5.0 / 6.0 (RPE below 7 / 7-8.5 / above 8.5), conditioning and mixed 6 / 8 / 9, mobility 2.5,
   run `1.035 x km/h` clamped to 6..14. A `measuredKcal` replaces the estimate. Weight comes from the configured
   value, then the stored profile, then 70 kg.
2. **Ignore small sessions:** under 15 minutes, or under 80 net kcal.
3. **Eat back a share:** `eatBackPct` (default 50 %) of the net burn, at most 600 kcal per session and 800 per day,
   rounded to 10 kcal. Nibbl 1 added 100 % of the burn; estimates are rough and people over-eat the correction.
4. **Macros of the extra energy:** strength/conditioning/mixed 25 / 50 / 25 % protein / carbs / fat, run 10 / 75 / 15,
   mobility 20 / 50 / 30; 4 / 4 / 9 kcal per gram; protein rounded to 5 g.
5. **Water:** +500 ml per hour, rounded to 50, at most 1500 ml.
6. **Pain:** `feel: "pain"` adds nothing.
7. **Freshness:** applied only to sessions dated within [today - 2 days, tomorrow].

A runr run is mapped onto the same facts (`runToSession`: kind `run`, `durationMin` = moving time, `distanceM`) and goes
through this rule; the day cap of 800 kcal is shared by Repr sessions and runr runs.

Settings (`setting` key `trainingAdjust`): `{ enabled, eatBackPct, weightKg? }`. While the user has not set it,
`defaultTrainingAdjust(goal)` applies: **on, except off for the fat-loss goal** (`profile.goal`), eat-back 50 %. You has
the switch "Training adds to target". Turning it off makes every event `ignored: disabled`.

## Handling guarantees (`handleFlockEvent`)

- Same event id twice -> `duplicate`, nothing written.
- Same session id (or run id) in a new event (an edited session) -> the earlier adjustment is replaced; if the edit no longer
  qualifies (pain, too short) the earlier adjustment is removed.
- Unknown event types are logged in `event_inbox` as `ignored` and never throw; malformed events are `rejected`.
- The adjustment is a `target_adjustment` row with a human-readable `reason` ("Training day: Rings (60 min). About 320
  kcal burned, 50% added to today's target.") and the numbers the rule saw in `context`, so the UI can explain it.
- The effective target for a day is `base + sum(adjustments)`; `remaining()` and `suggestFits()` use it, so "what can
  I still eat" already includes the training allowance.

## Open points

- Repr and runr emit these events; how they travel is `@goose/flock-link`. Nibbl only needs
  `handleFlockEvent(repos, event)`.
- The percentages are conservative defaults, not tuned on data; they are constants at the top of `repr.ts` and a setting.
