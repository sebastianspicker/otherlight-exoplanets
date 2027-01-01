/**
 * Reads the UI back into authoring parameters.
 */
import type { SystemDynamicsParams, BrowserScenarioDraft } from "../../../domain/model/types";
import { G_SI, RAD2DEG, SOLAR_MASS_KG, clamp } from "../../../domain/model/units";
import { cloneParams } from "../../../domain/model/clone";
import { setPlanetRadius } from "../../../domain/model/planetRadius";
import { MASS_LIMITS, RADIUS_LIMITS, readCheckbox, readNumberInput, sanitizeFinite } from "../inputs";
import { readUiMode } from "../../shell/mode";
import type { UiRefs } from "../../shell/refs";
import { readOblatenessInput, readOrbitInputs, readRingInputs, setObserverDirFromUI } from "./common";
import { readPhotometryFromUI } from "./photometry";

type MoonParams = NonNullable<BrowserScenarioDraft["moon"]>;

function valueOr<T>(value: T | undefined, fallback: T): T {
  return value === undefined ? fallback : value;
}

export function readUIIntoParams(
  current: BrowserScenarioDraft,
  r: UiRefs,
  scenarioDefaults: BrowserScenarioDraft,
): BrowserScenarioDraft {
  const next = cloneParams(current);
  const uiMode = readUiMode(r.uiModeSelect.value);

  readObserverAndStar(next, r, uiMode);
  readPlanetFromUI(next, r);
  readMoonFromUI(next, r, scenarioDefaults);

  readPhotometryFromUI(next, r);

  readExomoonTimingFromUI(next, r);

  return next;
}

function readObserverAndStar(
  next: BrowserScenarioDraft,
  r: UiRefs,
  uiMode: ReturnType<typeof readUiMode>,
): void {
  setObserverDirFromUI(next, r, uiMode);
  next.star.r = clamp(readNumberInput(r.starR, next.star.r), ...RADIUS_LIMITS);
}

function readPlanetFromUI(next: BrowserScenarioDraft, r: UiRefs): void {
  setPlanetRadius(next, clamp(readNumberInput(r.planetR, next.planet.r), ...RADIUS_LIMITS));
  const pOrbit = next.planet.orbit;
  if (typeof pOrbit === "function") {
    throw new Error("UI does not support a function-valued planet.orbit (OrbitElementsProvider).");
  }
  readOrbitInputs({ a: r.planetA, e: r.planetE, inc: r.planetInc, period: r.planetPeriod }, pOrbit);
  next.planet.m = clamp(readNumberInput(r.planetMass, valueOr(next.planet.m, 0)), ...MASS_LIMITS);
  readPlanetShapeFromUI(next, r);
  readPlanetRingsFromUI(next, r);
}

function readPlanetShapeFromUI(next: BrowserScenarioDraft, r: UiRefs): void {
  const pObl = readOblatenessInput(
    { enabled: r.planetOblateEnabled, oblateness: r.planetOblateness },
    valueOr(next.planet.shape?.oblateness, 0),
  );
  if (pObl !== undefined) {
    next.planet.shape = {
      ...valueOr(next.planet.shape, {}),
      oblateness: pObl,
      angle: finiteAngleOrZero(next.planet.shape?.angle),
    };
    return;
  }
  if (next.planet.shape) delete next.planet.shape;
}

function readPlanetRingsFromUI(next: BrowserScenarioDraft, r: UiRefs): void {
  const pRings = readRingInputs(
    {
      enabled: r.planetRingsEnabled,
      inner: r.planetRingInner,
      outer: r.planetRingOuter,
      incDeg: r.planetRingInc,
      angleDeg: r.planetRingAngle,
    },
    ringDefaults(next.planet.r, 2.2, next.planet.rings),
  );
  if (pRings) {
    next.planet.rings = { ...next.planet.rings, ...pRings };
    return;
  }
  if (next.planet.rings) delete next.planet.rings;
}

function readMoonFromUI(next: BrowserScenarioDraft, r: UiRefs, scenarioDefaults: BrowserScenarioDraft): void {
  if (!readCheckbox(r.moonEnabled)) {
    delete next.moon;
    return;
  }

  const moon = ensureMoon(next, scenarioDefaults);
  readMoonOrbitAndMassFromUI(moon, r);
  readMoonShapeFromUI(moon, r);
  readMoonRingsFromUI(moon, r);
}

function ensureMoon(next: BrowserScenarioDraft, scenarioDefaults: BrowserScenarioDraft): MoonParams {
  if (next.moon) return next.moon;
  const templateMoon = cloneParams(scenarioDefaults).moon;
  next.moon = valueOr(templateMoon, defaultMoon(next));
  return next.moon;
}

/**
 * The moon a moon-less scenario gains when its moon is switched on; the loader shows the same values.
 * A quarter of the planet's size, clear of the planet, within a third of its Hill radius where that is
 * possible, and in the planet's orbital plane so that it crosses the star as well.
 */
export function defaultMoon({ star, planet }: BrowserScenarioDraft): MoonParams {
  const r = planet.r / 4;
  const planetMass = valueOr(planet.m, 0);
  const orbit = typeof planet.orbit === "function" ? undefined : planet.orbit;
  const clearOfPlanet = 1.4 * (planet.r + r);
  const hillRadius = valueOr(orbit?.a, 0) * Math.cbrt(planetMass / (3 * valueOr(star.m, SOLAR_MASS_KG)));
  const a = Math.max(clearOfPlanet, Math.min(0.33 * hillRadius, 6 * planet.r));
  const period = planetMass > 0 ? 2 * Math.PI * Math.sqrt(a ** 3 / (G_SI * planetMass)) : 1e5;
  return {
    r,
    m: 0,
    orbitAroundPlanet: { a, e: 0, inc: valueOr(orbit?.inc, 0), Omega: 0, omega: 0, period, t0: 0 },
  };
}

function readMoonOrbitAndMassFromUI(moon: MoonParams, r: UiRefs): void {
  const mOrbit = moon.orbitAroundPlanet;
  if (typeof mOrbit === "function") {
    throw new Error("UI does not support a function-valued moon.orbitAroundPlanet (OrbitElementsProvider).");
  }

  moon.r = clamp(readNumberInput(r.moonR, moon.r), ...RADIUS_LIMITS);
  readOrbitInputs({ a: r.moonA, e: r.moonE, inc: r.moonInc, period: r.moonPeriod }, mOrbit);
  moon.m = clamp(readNumberInput(r.moonMass, valueOr(moon.m, 0)), ...MASS_LIMITS);
}

function readMoonShapeFromUI(moon: MoonParams, r: UiRefs): void {
  const mObl = readOblatenessInput(
    { enabled: r.moonOblateEnabled, oblateness: r.moonOblateness },
    valueOr(moon.shape?.oblateness, 0),
  );
  if (mObl !== undefined) {
    moon.shape = {
      ...valueOr(moon.shape, {}),
      oblateness: mObl,
      angle: finiteAngleOrZero(moon.shape?.angle),
    };
    return;
  }
  if (moon.shape) delete moon.shape;
}

function readMoonRingsFromUI(moon: MoonParams, r: UiRefs): void {
  const mRings = readRingInputs(
    {
      enabled: r.moonRingsEnabled,
      inner: r.moonRingInner,
      outer: r.moonRingOuter,
      incDeg: r.moonRingInc,
      angleDeg: r.moonRingAngle,
    },
    ringDefaults(moon.r, 2.0, moon.rings),
  );
  if (mRings) {
    moon.rings = { ...moon.rings, ...mRings };
    return;
  }
  if (moon.rings) delete moon.rings;
}

function finiteAngleOrZero(angle: number | undefined): number {
  return Number.isFinite(valueOr(angle, Number.NaN)) ? (angle as number) : 0;
}

function ringDefaults(
  radius: number,
  outerScale: number,
  rings: { inclination?: number; positionAngle?: number } | undefined,
): { inner: number; outer: number; incDeg: number; angleDeg: number } {
  return {
    inner: radius * 1.4,
    outer: radius * outerScale,
    incDeg: angleRadToDegOrZero(rings?.inclination),
    angleDeg: angleRadToDegOrZero(rings?.positionAngle),
  };
}

function angleRadToDegOrZero(angle: number | undefined): number {
  return Number.isFinite(valueOr(angle, Number.NaN)) ? (angle as number) * RAD2DEG : 0;
}

function ensureDynamics(next: BrowserScenarioDraft): SystemDynamicsParams {
  const dynamics = valueOr(next.dynamics, {} as SystemDynamicsParams);
  next.dynamics = dynamics;
  return dynamics;
}

function readExomoonTimingFromUI(next: BrowserScenarioDraft, r: UiRefs): void {
  if (readCheckbox(r.exoEnabled)) {
    const dynamics = ensureDynamics(next);
    dynamics.exomoonTimingShape = readExomoonTimingShapeFromUI(r, dynamics.exomoonTimingShape);
    return;
  }
  if (next.dynamics?.exomoonTimingShape) delete next.dynamics.exomoonTimingShape;
}

function readExomoonTimingShapeFromUI(
  r: UiRefs,
  prev: SystemDynamicsParams["exomoonTimingShape"],
): SystemDynamicsParams["exomoonTimingShape"] {
  // A blank or non-finite tRef stays undefined so the domain uses the planet transit epoch.
  const tRef = readNumberInput(r.exoTRef, Number.NaN);
  const kept = { ...prev };
  delete kept.tRef;
  return {
    ...kept,
    enabled: true,
    ...(Number.isFinite(tRef) ? { tRef } : {}),
    moonOmegaDot: sanitizeFinite(readNumberInput(r.exoMoonOmegaDot, valueOr(prev?.moonOmegaDot, 0)), 0),
    moonIncDot: sanitizeFinite(readNumberInput(r.exoMoonIncDot, valueOr(prev?.moonIncDot, 0)), 0),
    moonOmegaSmallDot: sanitizeFinite(
      readNumberInput(r.exoMoonOmegaSmallDot, valueOr(prev?.moonOmegaSmallDot, 0)),
      0,
    ),
  };
}
