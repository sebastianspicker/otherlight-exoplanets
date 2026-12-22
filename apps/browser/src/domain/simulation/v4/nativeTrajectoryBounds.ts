/** Conservative relative speed bounds for sums of authored Kepler orbits and orientation drifts. */
import type { Vec3 } from "../../orbits/vec3";
import { vSub } from "../../orbits/vec3";
import { projectToSky } from "../../orbits/frames";
import type { TransitEventSampler } from "../transitContactIsolation";
import { buildNativeSnapshot, type NativeSnapshot, type NativeBodyState } from "./nativeSnapshot";
import type { EducationScenarioV4 } from "./types";
import type { OrbitElements } from "../../model/types";
import { solveKeplerE } from "../../orbits/kepler";

/** Whether the binary orbit moves any sampled body: not in a general lab whose star B is a massless placeholder. */
function binaryOrbitMovesBodies(config: EducationScenarioV4): boolean {
  if (config.mode === "detached-binary-lab" || config.bodies.planets.length === 0) return true;
  const [starA, starB] = config.bodies.stars;
  if ((starB.m ?? 0) > 0) return true;
  return config.bodies.planets.some(
    (planet) => planet.parentSystem === "circumbinary" || planet.parentStarId !== starA.id,
  );
}

function configOrbits(config: EducationScenarioV4): OrbitElements[] {
  return [
    ...(binaryOrbitMovesBodies(config) ? [config.orbits.binary] : []),
    ...config.bodies.planets.map((p) => p.orbit),
    ...config.bodies.moons.map((m) => m.orbit),
  ];
}

function periapsisSpeed(orbit: OrbitElements): number {
  return ((2 * Math.PI * orbit.a) / orbit.period) * Math.sqrt((1 + orbit.e) / (1 - orbit.e));
}

function orbitSpeedAt(orbit: OrbitElements, time: number): number {
  const anomaly = solveKeplerE((2 * Math.PI * (time - orbit.t0)) / orbit.period, orbit.e);
  const c = orbit.e * Math.cos(anomaly);
  return ((2 * Math.PI * orbit.a) / orbit.period) * Math.sqrt((1 + c) / (1 - c));
}

/**
 * Highest orbital speed over [start, end]. Speed falls from periapsis to apoapsis and rises
 * back, so it peaks at an endpoint unless a periapsis passage lies inside the interval.
 */
function orbitSpeedBoundOver(orbit: OrbitElements, start: number, end: number): number {
  if (!(end - start < orbit.period && Number.isFinite(orbit.t0))) return periapsisSpeed(orbit);
  const nextPeriapsis = orbit.t0 + Math.ceil((start - orbit.t0) / orbit.period) * orbit.period;
  if (nextPeriapsis <= end) return periapsisSpeed(orbit);
  return Math.max(orbitSpeedAt(orbit, start), orbitSpeedAt(orbit, end));
}

function orientationDriftSpeed(config: EducationScenarioV4): number {
  const drift = config.dynamics?.exomoonTimingShape;
  const rate = drift?.enabled
    ? Math.abs(drift.moonOmegaDot ?? 0) +
      Math.abs(drift.moonIncDot ?? 0) +
      Math.abs(drift.moonOmegaSmallDot ?? 0)
    : 0;
  return config.bodies.moons.reduce((sum, moon) => sum + moon.orbit.a * (1 + moon.orbit.e) * rate, 0);
}

/** Global bound: every orbit at periapsis speed. */
function trajectorySpeedBound(config: EducationScenarioV4): number {
  const speed = configOrbits(config).reduce((sum, orbit) => sum + periapsisSpeed(orbit), 0);
  // Every barycentric coefficient is in [-1,1]; subtracting two bodies adds at most two copies.
  return 2 * (speed + orientationDriftSpeed(config)) * (1 + 32 * Number.EPSILON);
}

/** The same bound restricted to one time interval; much tighter far from periapsis. */
function trajectorySpeedBoundOver(config: EducationScenarioV4, start: number, end: number): number {
  const speed = configOrbits(config).reduce((sum, orbit) => sum + orbitSpeedBoundOver(orbit, start, end), 0);
  // The margin covers the Kepler solve tolerance at the interval endpoints.
  return 2 * (speed + orientationDriftSpeed(config)) * (1 + 1e-9);
}

/** Adds periapsis-resolving time knots for front-side minimum searches. */
export function eccentricTimeKnots(e: number, period: number, epoch: number): number[] {
  return Array.from({ length: 193 }, (_, index) => {
    const anomaly = -Math.PI + (index * Math.PI) / 96;
    return epoch + ((anomaly - e * Math.sin(anomaly)) * period) / (2 * Math.PI);
  });
}

/** Supplies relative projected states together with their global speed bound. */
export function bodySampleAt(
  config: EducationScenarioV4,
  obs: Vec3,
  selectBody: (snapshot: NativeSnapshot) => NativeBodyState | undefined,
): TransitEventSampler {
  const sample: TransitEventSampler = (time) => {
    const snapshot = buildNativeSnapshot(config, time);
    const star = snapshot.stars[0];
    const body = selectBody(snapshot);
    if (!star || !body) return undefined;
    return {
      sky: projectToSky(vSub(body.rAbs, star.rAbs), obs),
      vSky: projectToSky(vSub(body.vAbs, star.vAbs), obs),
    };
  };
  sample.speedBound = trajectorySpeedBound(config);
  sample.speedBoundOver = (start, end) => trajectorySpeedBoundOver(config, start, end);
  return sample;
}
