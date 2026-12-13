// Illustrative annual capacity model. Round once per monetary line so the bridge adds up.
export function projectedValue(incidentsPerMonth: number, minutesSaved: number, hourlyCost: number) {
  const hours = incidentsPerMonth * 12 * minutesSaved / 60;
  const gross = Math.round(hours * hourlyCost);
  const realised = Math.round(gross * 0.65);
  const cost = 68_000;
  return { hours, gross, adjustment: realised - gross, realised, cost, net: realised - cost };
}
