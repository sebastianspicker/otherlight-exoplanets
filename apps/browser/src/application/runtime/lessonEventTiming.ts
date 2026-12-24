/** Finds the event times a lesson can jump to, also while the planet is behind the star. */
import type { StepTimingDiagnostics } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { AppSimulationRuntime } from "./v4Runtime";

/** `timing` is absent when the look ahead found no transit, as for a planet that never crosses the star. */
type NextTransit = { fromSec: number; untilSec: number; timing?: StepTimingDiagnostics };

/** The next transit per runtime: it stays the next one until it begins, so one look ahead serves many frames. */
const nextTransits = new WeakMap<AppSimulationRuntime, NextTransit>();

/** The frame's own transit, or the next one while the planet is behind the star. */
export function lessonEventTiming(
  simulation: AppSimulationRuntime,
  frame: SimulationFrame,
): StepTimingDiagnostics | undefined {
  if (frame.timing?.planetTransitCenterSec !== undefined) return frame.timing;
  const known = nextTransits.get(simulation);
  if (known && frame.tObsSec >= known.fromSec && frame.tObsSec < known.untilSec)
    return known.timing ?? frame.timing;

  const periodSec = transitPeriodSec(simulation);
  const timing = nextTransitStep(simulation, frame, periodSec)?.timing;
  nextTransits.set(simulation, {
    fromSec: frame.tObsSec,
    untilSec: timing?.planetTransitCenterSec ?? frame.tObsSec + periodSec / 4,
    ...(timing ? { timing } : {}),
  });
  return timing ?? frame.timing;
}

/** Period of the planet, or of the stars in a binary. */
export function transitPeriodSec(simulation: AppSimulationRuntime): number {
  const { bodies, orbits } = simulation.getConfig();
  return bodies.planets[0]?.orbit.period ?? orbits.binary.period;
}

/** A later frame that knows its transit, for a frame with the planet behind the star. */
export function nextTransitStep(
  simulation: AppSimulationRuntime,
  frame: SimulationFrame,
  periodSec = transitPeriodSec(simulation),
): SimulationFrame | undefined {
  // Half an orbit on for a near-circular orbit; an eccentric one can still be behind the star then.
  for (const fraction of [0.5, 0.25, 0.75]) {
    const later = simulation.step(frame.tObsSec + fraction * periodSec);
    if (later.timing?.planetTransitCenterSec !== undefined) return later;
  }
  return undefined;
}
