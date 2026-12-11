/**
 * Turns didactic comparison deltas into short learner-facing sentences.
 */
type ComparisonScalars = {
  fluxTotalDelta: number;
  fluxDisplayDelta?: number;
  fluxTransitDelta: number;
  rvStarDelta?: number;
  rvPlanetDelta?: number;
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

function exomoonInterpretation(absTransit: number): string {
  return absTransit > 1e-4
    ? "Interpretation: The moon or planet transit timing/geometry changed enough to alter the visible transit morphology."
    : "Interpretation: The moon contribution remains subtle; compare lead/lag and moon visibility.";
}

function binaryInterpretation(absDisplay: number): string {
  return absDisplay > 1e-4
    ? "Interpretation: The displayed binary eclipse depth changed, so the stellar flux balance or eclipse chord is different."
    : "Interpretation: The two binary cases are photometrically similar near this event.";
}

function defaultInterpretation(absTransit: number, absTotal: number): string {
  if (absTransit > 1e-4) {
    return "Interpretation: Transit geometry changed significantly (impact parameter / radius / inclination).";
  }
  if (absTotal > 1e-4) {
    return "Interpretation: Additive photometry dominates the change (reflection / emission / stellar variability).";
  }
  return "Interpretation: Only minor photometric differences; the two scenarios are similar.";
}

export function interpretationLine(cmp: ComparisonScalars, lessonId: string | undefined): string {
  const absTransit = Math.abs(cmp.fluxTransitDelta);
  const absTotal = Math.abs(cmp.fluxTotalDelta);
  const absDisplay = Math.abs(cmp.fluxDisplayDelta ?? cmp.fluxTotalDelta);

  if (lessonId === "exomoon-transit-lab") return exomoonInterpretation(absTransit);
  if (lessonId === "binary-eclipse-lab") return binaryInterpretation(absDisplay);
  return defaultInterpretation(absTransit, absTotal);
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
