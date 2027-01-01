/** Finds the event times a lesson can jump to, also while the planet is behind the star. */
import type { StepTimingDiagnostics } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import { getLessonById } from "../../domain/education";
import type { AppSimulationRuntime } from "./v4Runtime";

/** Times of the events a lesson can name. */
export type LessonEventTiming = StepTimingDiagnostics & { planetSecondaryEclipseSec?: number };

/** `timing` is absent when the look ahead found no transit, as for a planet that never crosses the star. */
type NextTransit = { fromSec: number; untilSec: number; timing?: StepTimingDiagnostics };

/** The next transit per runtime: it stays the next one until it begins, so one look ahead serves many frames. */
const nextTransits = new WeakMap<AppSimulationRuntime, NextTransit>();

/** Event times for a lesson; the secondary eclipse is searched for only where the lesson names it. */
export function lessonEventTiming(
  simulation: AppSimulationRuntime,
  frame: SimulationFrame,
  lessonId?: string,
): LessonEventTiming | undefined {
  const timing = nearestTransitTiming(simulation, frame);
  if (!getLessonById(lessonId)?.eventTargets.includes("planetSecondaryEclipse")) return timing;
  return { ...timing, planetSecondaryEclipseSec: secondaryEclipseSec(simulation, frame.tObsSec) };
}

/** One secondary eclipse per runtime; the others follow by whole periods. */
const secondaryEclipses = new WeakMap<AppSimulationRuntime, number | null>();

/** The secondary eclipse of this orbit: the one coming up, or the one of the last quarter period. */
function secondaryEclipseSec(simulation: AppSimulationRuntime, tSec: number): number | undefined {
  const periodSec = transitPeriodSec(simulation);
  let known = secondaryEclipses.get(simulation);
  if (known === undefined) {
    known = findSecondaryEclipse(simulation, tSec, periodSec) ?? null;
    secondaryEclipses.set(simulation, known);
  }
  if (known === null) return undefined;
  return known + Math.ceil((tSec - periodSec / 4 - known) / periodSec) * periodSec;
}

/** Part of an orbit before the secondary eclipse at which the planet is beside the star and nearly full. */
const BEFORE_ECLIPSE = 0.1;

/** A time shortly before the secondary eclipse that follows mid-transit, if there is one. */
export function brightPlanetTimeSec(
  simulation: AppSimulationRuntime,
  midTransitSec: number,
): number | undefined {
  const eclipseSec = secondaryEclipseSec(simulation, midTransitSec);
  return eclipseSec === undefined ? undefined : eclipseSec - BEFORE_ECLIPSE * transitPeriodSec(simulation);
}

/** Closest approach on the sky with the planet behind the star, if the star then covers part of it. */
function findSecondaryEclipse(
  simulation: AppSimulationRuntime,
  fromSec: number,
  periodSec: number,
): number | undefined {
  const { bodies } = simulation.getConfig();
  const separation = (tSec: number): number => {
    const planet = simulation.step(tSec).kinematics.planetSky;
    return planet && planet.z < 0 ? Math.hypot(planet.x, planet.y) : Number.POSITIVE_INFINITY;
  };
  const stepSec = periodSec / 64;
  let best = { tSec: fromSec, distance: Number.POSITIVE_INFINITY };
  const consider = (tSec: number): void => {
    const distance = separation(tSec);
    if (distance < best.distance) best = { tSec, distance };
  };
  for (let index = 0; index < 64; index++) consider(fromSec + index * stepSec);
  for (let width = stepSec / 2; width > 1; width /= 2) {
    const { tSec } = best;
    consider(tSec - width);
    consider(tSec + width);
  }
  return best.distance < bodies.stars[0].r + (bodies.planets[0]?.r ?? 0) ? best.tSec : undefined;
}

/** The frame's own transit, or the next one while the planet is behind the star. */
function nearestTransitTiming(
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
  for (const fraction of [0.5, 0.25, 0.75, 0.125, 0.375, 0.625, 0.875]) {
    const later = simulation.step(frame.tObsSec + fraction * periodSec);
    if (later.timing?.planetTransitCenterSec !== undefined) return later;
  }
  return undefined;
}
