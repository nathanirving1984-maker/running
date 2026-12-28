// Calorie estimate for a run.
//
// 1. Moving your body: the ACSM metabolic equations. Running costs 0.2 ml of
//    oxygen per kg per meter plus 0.9 per meter climbed; walking costs 0.1 and
//    1.8. Between 3.5 and 4.5 mph the two are blended. 1 liter O2 = 5 kcal.
// 2. Being alive while you do it: resting burn from lean mass (Katch-McArdle).
//    This is where build matters: more muscle at the same weight burns more.
export const BODY_FAT = {
  male: { lean: 12, average: 20, muscular: 14, heavier: 30 },
  female: { lean: 20, average: 28, muscular: 22, heavier: 38 },
};
export function calories({ miles, seconds, climb_ft = 0 }, lb, profile) {
  if (!(miles > 0 && seconds > 0 && lb > 0 && profile?.sex && profile?.build)) return null;
  const kg = lb * 0.45359237, minutes = seconds / 60, mph = miles / (seconds / 3600);
  const run = Math.min(1, Math.max(0, mph - 3.5));
  const perMeter = 0.1 + 0.1 * run, perClimb = 1.8 - 0.9 * run;
  const oxygenMl = kg * (perMeter * miles * 1609.344 + perClimb * climb_ft * 0.3048);
  const fat = profile.body_fat ?? BODY_FAT[profile.sex][profile.build];
  const restingPerDay = 370 + 21.6 * kg * (1 - fat / 100);
  return oxygenMl / 1000 * 5 + restingPerDay / 1440 * minutes;
}
// Weight that applied on a date: latest entry on or before it, else the first one.
export function weightOn(date, weights) {
  let hit = weights[0];
  for (const w of weights) if (w.date <= date) hit = w;
  return hit?.lb ?? null;
}
