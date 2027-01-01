/**
 * Turns didactic comparison deltas into short learner-facing sentences.
 */
type ComparisonScalars = {
  fluxTotalDelta: number;
  fluxDisplayDelta?: number;
  fluxTransitDelta: number;
  rvStarDelta?: number;
  rvPlanetDelta?: number;
  changed: readonly string[];
};

// Non-finite deltas are left out, as in the exported report (appendComparisonScalars).
function finiteDeltaLine(label: string, value: number | undefined): string[] {
  return typeof value === "number" && Number.isFinite(value) ? [`${label}=${value.toExponential(3)}`] : [];
}

function scalarDeltaLines(cmp: ComparisonScalars): string[] {
  return [
    `ΔfluxTotal=${cmp.fluxTotalDelta.toExponential(3)}`,
    ...finiteDeltaLine("ΔfluxDisplay", cmp.fluxDisplayDelta),
    `ΔfluxTransit=${cmp.fluxTransitDelta.toExponential(3)}`,
    ...finiteDeltaLine("ΔrvStar", cmp.rvStarDelta),
    ...finiteDeltaLine("ΔrvPlanet", cmp.rvPlanetDelta),
  ];
}

export function appendScalarDeltas(lines: string[], cmp: ComparisonScalars): void {
  lines.push(...scalarDeltaLines(cmp));
  lines.push("");
}

function listed(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** Flux alone cannot tell geometry from brightness, so the cause comes from what was changed. */
function causeSentence(changed: readonly string[], differs: boolean): string {
  if (changed.length === 0)
    return differs
      ? "The flux differs, but not through one of the settings that this comparison names."
      : "No setting that shapes the light curve differs between A and B.";
  if (!differs) return `A and B differ in ${listed(changed)}, which has hardly any effect at this time.`;
  return changed.length === 1
    ? `Only ${changed[0]} differs, so it causes the change in flux.`
    : `A and B differ in ${listed(changed)}. Change one of them at a time to see which one causes the difference.`;
}

export function interpretationLine(cmp: ComparisonScalars): string {
  const deltas = [cmp.fluxTransitDelta, cmp.fluxTotalDelta, cmp.fluxDisplayDelta ?? 0];
  const differs = deltas.some((delta) => Math.abs(delta) > 1e-4);
  return `Interpretation: ${causeSentence(cmp.changed, differs)}`;
}

export function dynamicsNote(cmp: ComparisonScalars): string {
  const deltas = [cmp.rvStarDelta ?? 0, cmp.rvPlanetDelta ?? 0];
  if (deltas.some((delta) => Math.abs(delta) > 1e-3)) {
    return "Dynamics note: RV deltas indicate changed mass or orbital dynamics.";
  }
  return deltas.every(Number.isFinite)
    ? "Dynamics note: No significant radial-velocity shift."
    : "Dynamics note: The radial-velocity change is unavailable for this comparison.";
}
