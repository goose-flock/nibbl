# Calorie care: the safe minimum and "on track"

Nibbl's rule: safety is the person's call. Nibbl is clear and honest up front, warns, asks "Are you sure?", and then
does what the person chose. It never blocks, and it never praises eating less when that is below the safe minimum.

## The safe minimum

`src/domain/floor.ts` (`safeFloorKcal`): **1,200 kcal a day for women, 1,500 for men, 1,200 when the sex is unknown**.
These are the commonly cited general minimums for adults eating without medical supervision (for example the NHS
weight-loss guidance and Harvard Health / Mayo Clinic advice on very low calorie diets). It is general guidance, not
medical advice. The sex comes from the estimate profile (the "Estimate for me" sheet); without one the floor is 1,200.

The resting burn (BMR) is deliberately not part of it: a large person on an ordinary weight-loss target often eats
below their BMR safely, and a BMR floor would warn them wrongly and withhold praise.

The auto estimate ("Estimate for me") never recommends under the floor for the person's sex.

## Setting a target below it

Allowed. When the person saves calories under the floor (Save target, the phone's Back with a typed figure, or Use an
estimate), a sheet asks first:

> **Are you sure?** This is below the safe minimum for you. Eating this little for long can harm your health; talk to a
> doctor or dietitian first. Safe minimum for you: 1,200 kcal a day.
> **Keep it safer** | **Set it anyway**

Keep it safer puts the safe minimum into the calories field (nothing is saved yet); Set it anyway saves exactly what
was typed. There is no floor on what can be typed beyond "more than zero".

## On track

`src/domain/track.ts` (`dayVerdict`). Only a finished day (a past day) can be "on track", judged against the day's
effective target (training adjustments included) and the goal:

| Goal | On track |
|---|---|
| Lose | at or under the target |
| Keep | within 10 % of the target |
| Gain | from 10 % under to 20 % over |

Where it shows: under the number on a past day ("On track" with a small mark), on the Days list for each finished day,
and on the Days screen as "4 of 6 days on track" (of the days logged; hidden when none).

Never below the floor: a day whose eaten energy is below the safe minimum is never on track, whatever the goal or the
target, and no screen credits it. It shows one quiet line instead ("Below your safe minimum that day.", and the same
with "today" from 20:00 on the current day), and the Days screen counts such days as "N days below your safe minimum"
without judgement. Days with unknown macros (a lower bound) and days without a target are not judged.
