/** Chooses the time window of the computed light curve and the track the sky view aligns with. */
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import { nextTransitStep, transitPeriodSec } from "../../application/runtime/lessonEventTiming";
import { transitTrack, type TransitTrack } from "../render/sky/timeAlignment";
import { BINARY_PLOT_SAMPLE_COUNT, finitePositive } from "./frameLoopSamplingConfig";

export type PlotWindow = { startSec: number; endSec: number };
export type ComputedWindow = PlotWindow & {
  track?: TransitTrack;
  /** Mid-transit in this window; absent without a transit. */
  centreSec?: number;
  /** Samples across the window, where the usual number would draw its events too coarsely. */
  sampleCount?: number;
};

const skySpeed = (step: SimulationFrame): number | undefined => {
  const velocity = step.renderSignals.orbitFrames?.planetSkyVelocity;
  return velocity && finitePositive(Math.hypot(velocity.x, velocity.y));
};

/** Furthest contact of planet or moon from mid-transit. */
function eventExtentSec(timing: SimulationFrame["timing"], centreSec: number): number {
  const contacts = [
    timing?.planetIngressSec,
    timing?.planetEgressSec,
    timing?.moonIngressSec,
    timing?.moonEgressSec,
  ];
  return Math.max(0, ...contacts.map((t) => (Number.isFinite(t) ? Math.abs((t as number) - centreSec) : 0)));
}

/**
 * Half the window around a transit, from its frame at mid-transit. Two star crossings on each side
 * draw the star a quarter as wide as the plot; a long transit or a moon can need more.
 */
export function transitHalfWindowSec(starRadius: number, centreStep: SimulationFrame): number | undefined {
  const speed = skySpeed(centreStep);
  const durationSec = finitePositive(centreStep.timing?.planetTransitDurationSec);
  if (speed === undefined || durationSec === undefined) return undefined;
  const extentSec = eventExtentSec(centreStep.timing, centreStep.tObsSec);
  return Math.max(1.3 * durationSec, (4 * starRadius) / speed, 1.1 * extentSec);
}

function trackAt(simulation: AppSimulationRuntime, centreStep: SimulationFrame): TransitTrack | undefined {
  const { planetIngressSec, planetEgressSec } = centreStep.timing ?? {};
  const velocity = centreStep.renderSignals.orbitFrames.planetSkyVelocity;
  if (planetIngressSec === undefined || planetEgressSec === undefined || !velocity) return undefined;
  const centreSec = centreStep.tObsSec;
  return transitTrack({
    centreSec,
    ingressSec: planetIngressSec,
    egressSec: planetEgressSec,
    velocity,
    positionAt: (tSec) =>
      tSec === centreSec ? centreStep.kinematics.planetSky : simulation.step(tSec).kinematics.planetSky,
  });
}

/** Part of an orbit shown before mid-eclipse, so that the first eclipse is whole as well. */
const BINARY_LEAD = 0.15;

/**
 * Part of an orbit shown before mid-transit where a lesson follows the planet all the way round. Not a
 * quarter: an orbit that starts at a node has its transit there, and time zero would lie on the edge.
 */
const ORBIT_LEAD = 0.3;

/** One whole orbit with the transit in its first half and the secondary eclipse in its second. */
export function wholeOrbitWindow(
  simulation: AppSimulationRuntime,
  current: SimulationFrame,
): ComputedWindow | undefined {
  const periodSec = finitePositive(transitPeriodSec(simulation));
  const anchor =
    current.timing?.planetTransitCenterSec === undefined ? nextTransitStep(simulation, current) : current;
  const centreSec = anchor?.timing?.planetTransitCenterSec;
  if (periodSec === undefined || centreSec === undefined || !Number.isFinite(centreSec)) return undefined;
  const firstSec = centreSec - ORBIT_LEAD * periodSec;
  const startSec = firstSec + Math.floor((current.tObsSec - firstSec) / periodSec) * periodSec;
  return {
    startSec,
    endSec: startSec + periodSec,
    centreSec: startSec + ORBIT_LEAD * periodSec,
    sampleCount: BINARY_PLOT_SAMPLE_COUNT,
  };
}

/** One whole orbit of a binary, so that both eclipses are in view. */
function binaryWindow(simulation: AppSimulationRuntime, tSec: number): ComputedWindow | undefined {
  const periodSec = finitePositive(transitPeriodSec(simulation));
  if (periodSec === undefined) return undefined;
  const lead = BINARY_LEAD * periodSec;
  const startSec = Math.floor((tSec + lead) / periodSec) * periodSec - lead;
  return { startSec, endSec: startSec + periodSec, sampleCount: BINARY_PLOT_SAMPLE_COUNT };
}

/** The window around the transit nearest to `current`, or undefined when the planet does not transit. */
export function computeTransitWindow(
  simulation: AppSimulationRuntime,
  starRadius: number,
  current: SimulationFrame,
): ComputedWindow | undefined {
  if (simulation.getConfig().bodies.planets.length === 0) return binaryWindow(simulation, current.tObsSec);
  const known = current.timing?.planetTransitCenterSec !== undefined;
  const anchor = known ? current : nextTransitStep(simulation, current);
  const estimate = anchor?.timing?.planetTransitCenterSec;
  if (estimate === undefined || !Number.isFinite(estimate)) return undefined;
  const centreStep = simulation.step(estimate);
  const half = transitHalfWindowSec(starRadius, centreStep);
  if (half === undefined) return undefined;
  return {
    startSec: estimate - half,
    endSec: estimate + half,
    centreSec: estimate,
    track: trackAt(simulation, centreStep),
  };
}

/** Whether playback has reached a transit, or without transits a time, that the window does not show. */
export function leavesWindow(window: ComputedWindow, step: SimulationFrame): boolean {
  const { startSec, endSec } = window;
  const outside = (tSec: number): boolean => tSec < startSec || tSec > endSec;
  if (!outside(step.tObsSec)) return false;
  if (!window.track) return true;
  const centre = step.timing?.planetTransitCenterSec;
  return centre !== undefined && Number.isFinite(centre) && outside(centre);
}
