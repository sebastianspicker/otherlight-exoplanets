/**
 * Estimates transit event times.
 */
import type { SkyPoint } from "../model/types";
import { solveTransitEventExact } from "./transitTimingExact";
import { computeTtvSec } from "./transitTimingEphemeris";
import type { TransitEventEstimate, TransitEventSolveResult } from "./transitTimingTypes";
import type { TransitEventSampler } from "./transitContactIsolation";

type LinearCenterProjection = {
  dtCenter: number;
  impactMin: number;
  zCenter: number;
};

function estimateTransitEventLinearized(args: {
  tObsSec: number;
  rStar: number;
  rBody: number;
  sky: SkyPoint;
  vSky: SkyPoint;
  periodSec?: number;
  transitReferenceEpochSec?: number;
}): TransitEventEstimate | undefined {
  const { tObsSec, rStar, rBody, sky, vSky, periodSec, transitReferenceEpochSec } = args;
  if (!hasValidLinearTransitInputs(rStar, rBody, sky, vSky)) return undefined;

  const speed2 = skyPlaneSpeedSquared(vSky);
  if (speed2 === undefined) return undefined;

  const center = projectLinearCenter(sky, vSky, speed2);
  const rSum = rStar + rBody;

  if (!isVisibleTransitCenter(center, rSum)) return undefined;

  const durationSec = linearTransitDurationSec(rSum, center.impactMin, speed2);
  if (durationSec === undefined) return undefined;

  const centerSec = tObsSec + center.dtCenter;
  const ingressSec = centerSec - durationSec / 2;
  const egressSec = centerSec + durationSec / 2;
  const ttvSec = computeTtvSec(centerSec, periodSec, transitReferenceEpochSec);

  return { centerSec, durationSec, ingressSec, egressSec, ttvSec };
}

function hasValidLinearTransitInputs(rStar: number, rBody: number, sky: SkyPoint, vSky: SkyPoint): boolean {
  return (
    Number.isFinite(rStar) &&
    rStar > 0 &&
    Number.isFinite(rBody) &&
    rBody > 0 &&
    isFiniteSkyPoint(sky) &&
    isFiniteSkyPoint(vSky)
  );
}

function isFiniteSkyPoint(sky: SkyPoint): boolean {
  return Number.isFinite(sky.x) && Number.isFinite(sky.y) && Number.isFinite(sky.z);
}

function skyPlaneSpeedSquared(vSky: SkyPoint): number | undefined {
  const speed2 = vSky.x * vSky.x + vSky.y * vSky.y;
  return speed2 > 0 ? speed2 : undefined;
}

function projectLinearCenter(sky: SkyPoint, vSky: SkyPoint, speed2: number): LinearCenterProjection {
  const dtCenter = -((sky.x * vSky.x + sky.y * vSky.y) / speed2);
  const xCenter = sky.x + vSky.x * dtCenter;
  const yCenter = sky.y + vSky.y * dtCenter;

  return {
    dtCenter,
    impactMin: Math.hypot(xCenter, yCenter),
    zCenter: sky.z + vSky.z * dtCenter,
  };
}

function isVisibleTransitCenter(center: LinearCenterProjection, rSum: number): boolean {
  return center.impactMin < rSum && center.zCenter > 0;
}

function linearTransitDurationSec(rSum: number, impactMin: number, speed2: number): number | undefined {
  const chord = Math.sqrt(Math.max(0, rSum * rSum - impactMin * impactMin)) * 2;
  const speed = Math.sqrt(speed2);
  return speed > 0 ? chord / speed : undefined;
}

/**
 * Seed for a body in front of the star whose current tangent misses it, as near elongation or on an
 * inclined orbit: the scenario's own transit epoch, moved to the orbit of the observation time.
 */
function seedFromReferenceEpoch(args: {
  tObsSec: number;
  rStar: number;
  rBody: number;
  sky: SkyPoint;
  periodSec?: number;
  transitReferenceEpochSec?: number;
  sampleAt?: TransitEventSampler;
}): TransitEventEstimate | undefined {
  const { tObsSec, rStar, rBody, sky, periodSec, transitReferenceEpochSec, sampleAt } = args;
  if (!sampleAt || !(sky.z > 0) || !(periodSec !== undefined && periodSec > 0)) return undefined;
  if (transitReferenceEpochSec === undefined) return undefined;
  const orbits = Math.round((tObsSec - transitReferenceEpochSec) / periodSec);
  const centerSec = transitReferenceEpochSec + orbits * periodSec;
  const sample = sampleAt(centerSec);
  const speed2 = sample && skyPlaneSpeedSquared(sample.vSky);
  if (!speed2) return undefined;
  const durationSec = (2 * (rStar + rBody)) / Math.sqrt(speed2);
  return {
    centerSec,
    durationSec,
    ingressSec: centerSec - durationSec / 2,
    egressSec: centerSec + durationSec / 2,
  };
}

export function estimateTransitEventWithDiagnostics(args: {
  tObsSec: number;
  rStar: number;
  rBody: number;
  sky: SkyPoint;
  vSky: SkyPoint;
  periodSec?: number;
  transitReferenceEpochSec?: number;
  sampleAt?: TransitEventSampler;
}): TransitEventSolveResult {
  const linear = estimateTransitEventLinearized(args) ?? seedFromReferenceEpoch(args);
  if (!linear) {
    return {
      event: undefined,
      diagnostics: {
        status: "invalid-input",
        converged: false,
        usedExact: false,
        centerIterations: 0,
        ingressIterations: 0,
        egressIterations: 0,
        validityFlags: ["invalid-input"],
      },
    };
  }
  if (!args.sampleAt) {
    return {
      event: linear,
      diagnostics: {
        status: "linear-estimate",
        converged: false,
        usedExact: false,
        centerIterations: 0,
        ingressIterations: 0,
        egressIterations: 0,
        validityFlags: [],
      },
    };
  }
  return solveTransitEventExact({
    linear,
    tObsSec: args.tObsSec,
    rStar: args.rStar,
    rBody: args.rBody,
    sampleAt: args.sampleAt,
    periodSec: args.periodSec,
    transitReferenceEpochSec: args.transitReferenceEpochSec,
  });
}
