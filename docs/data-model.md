# Data model

How Nibbl 1 concepts map onto v2 (Nibbl 1 was a web app; this app does not include its code).

| Nibbl 1 | Nibbl v2 | What changed |
| --- | --- | --- |
| `CustomFood` (localStorage array) with `FoodComposition` of 42 nutrients, each with status/source/confidence | `food` row: 8 nutrients per `basis_amount` of `base_unit`, `portions`, `provenance` | Eight nutrients cover what the UI showed (energy, protein, carbs, fat, fibre, sugar, saturated fat, sodium). v1's per-nutrient provenance became one provenance object per food. Micronutrients are out until a screen needs them. |
| `FoodEntry` (`portion` multiplier of a serving, nutrition copied in) | `meal_entry` (`quantity` in g/ml/serving, computed nutrients) | Real quantities instead of a multiplier of an opaque serving; still a snapshot. |
| `MealType` Breakfast/Lunch/Dinner/Snack | `slot` breakfast/lunch/dinner/snack | Lower case. |
| `SavedMeal` + `SavedMealItem` | `saved_meal` + `saved_meal_item` | Same idea; items keep their computed nutrients. |
| `DailyGoals` (one object) | `target` (base, with history) + `target_adjustment` (per day) | Goals can change over time without rewriting history, and a training day can raise one day. |
| `WaterEntry` | `water_entry` | Same. |
| `ActivityEntry` (run/jog/walk, burned kcal added to budget) | not a table: activity arrives as a Repr event and becomes a `target_adjustment` | v1 added 100 % of the burn; v2 adds a capped share (see `events.md`). |
| AI scan events / `scanModelPreference` (photo, label, barcode) | `scan_event` (kind, barcode, status, food) | Records the outcome of every scan; AI scanning itself is Honk, outside this package. |
| `AppSettings`, `OnboardingProfile`, reminders | `setting` key/value; `domain/estimate.ts` for the Mifflin-St Jeor starting target | The 6-step onboarding is not ported. A profile is optional and only seeds a target. |
| `favoriteFoodIds` | `food.favorite` | |
| `food-rank.ts` text ranking, `mealSuggestions.ts` | `domain/text.ts` (`textMatchScore`), `domain/fit.ts` (`suggestFits`), `domain/usual.ts` | Ranking is pure and now also weighs how often and how recently you ate a food, and in which slot. |
| (none) | `off_product`, `event_inbox` | v1 had no food database (the failure) and no event handling. |

## Entry quantity model

A food says "these nutrients are for `basis_amount` of `base_unit`":

- solids: 100 g; liquids: 100 ml; counted items (a bar, an egg, an imported "1 serving"): 1 serving.
- `portions` is a list of `{label, amount}` in that unit; the first is the default ("1 slice" = 30 g).
- An entry logs a `quantity` in that unit; if it was logged by portion it also keeps `portion_label` and `portion_count`
  ("2 x 1 slice") so the UI can show what the person chose.

## Prefill ("recent / frequent")

`entries.usual({slot})` returns foods ranked by `sum over uses of 0.5^(age/21 days) x (2 if the same slot)`, each with
the amount eaten last time. Opening Add on a Tuesday lunch shows what you actually eat on lunches, at the amount you
ate, one tap to log. `entries.recent()` is the same grouping ordered purely by recency. Supplements are excluded.
