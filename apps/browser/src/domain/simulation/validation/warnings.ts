/**
 * Collects parameter warnings from the active scenario.
 */
import type { OrbitElements, BrowserScenarioDraft } from "../../model/types";
import { validateSystemParamsPhysics } from "../../orbits/hill";
import {
  MAX_TRANSIT_GRID_RES,
  MIN_TRANSIT_GRID_RES,
  spectralSampleExcess,
} from "../../model/transitComputeBudget";
import type { UiValidationMessage } from "./types";

type PlanetParams = BrowserScenarioDraft["planet"];
type MoonParams = NonNullable<BrowserScenarioDraft["moon"]>;
type PhotometryConfig = BrowserScenarioDraft["star"]["photometry"];

/**
 * Collect non-fatal parameter warnings for UI display.
 * These are soft checks meant to flag likely unphysical or numerically risky setups.
 */
export function collectParamWarnings(params: BrowserScenarioDraft): UiValidationMessage[] {
  const pOrbit = staticOrbit(params.planet.orbit);
  const mOrbit = staticOrbit(params.moon?.orbitAroundPlanet);

  return [
    ...validateSystemParamsPhysics(params),
    ...collectPlanetWarnings(params, pOrbit),
    ...collectMoonWarnings(params, mOrbit),
    ...collectPhotometryDisplayWarnings(params),
    ...collectPhotometryModelWarnings(params),
  ];
}

const staticOrbit = (orbit: unknown): OrbitElements | undefined => {
  return orbit && typeof orbit !== "function" ? (orbit as OrbitElements) : undefined;
};

const finiteNumber = (value: unknown): value is number => {
  return typeof value === "number" && Number.isFinite(value);
};

const positiveNumber = (value: unknown): value is number => {
  return finiteNumber(value) && value > 0;
};

const hasFiniteOrbitShape = (orbit: OrbitElements | undefined): orbit is OrbitElements => {
  return Boolean(orbit) && finiteNumber(orbit?.a) && finiteNumber(orbit?.e);
};

const highEccentricityWarning = (
  eccentricity: number,
  code: "HIGH_ECC_PLANET" | "HIGH_ECC_MOON",
): UiValidationMessage[] => {
  if (eccentricity < 0.95 || eccentricity >= 1) return [];

  const noun = code === "HIGH_ECC_PLANET" ? "planetary" : "moon";
  const suffix =
    code === "HIGH_ECC_PLANET"
      ? "Periastron handling may be numerically stiff."
      : "Pericenter may become non-physical.";

  return [
    {
      severity: "warn",
      code,
      message: `High ${noun} eccentricity (e=${eccentricity.toFixed(3)}). ${suffix}`,
    },
  ];
};

const collectPlanetWarnings = (
  params: BrowserScenarioDraft,
  pOrbit: OrbitElements | undefined,
): UiValidationMessage[] => {
  if (!hasFiniteOrbitShape(pOrbit)) return [];

  return [
    ...highEccentricityWarning(pOrbit.e, "HIGH_ECC_PLANET"),
    ...collectPlanetStarWarnings(params.planet, pOrbit, params.star?.r),
  ];
};

const collectPlanetStarWarnings = (
  planet: PlanetParams,
  pOrbit: OrbitElements,
  starR: number | undefined,
): UiValidationMessage[] => {
  if (!positiveNumber(starR)) return [];

  const out: UiValidationMessage[] = [];
  const qP = pOrbit.a * (1 - pOrbit.e);
  const collisionDistance = starR + (positiveNumber(planet.r) ? planet.r : 0);

  if (Number.isFinite(qP) && qP <= collisionDistance) {
    out.push({
      severity: "warn",
      code: "PLANET_PERIA_INSIDE_STAR",
      message:
        "Planet periapsis intersects the stellar surface when body radii are combined (collision/non-physical).",
    });
  }

  if (positiveNumber(planet.r) && planet.r >= starR) {
    out.push({
      severity: "warn",
      code: "PLANET_LARGER_THAN_STAR",
      message: "Planet radius is >= stellar radius; typically non-physical.",
    });
  }

  return out;
};

const collectMoonWarnings = (
  params: BrowserScenarioDraft,
  mOrbit: OrbitElements | undefined,
): UiValidationMessage[] => {
  if (!params.moon || !hasFiniteOrbitShape(mOrbit)) return [];

  return [
    ...highEccentricityWarning(mOrbit.e, "HIGH_ECC_MOON"),
    ...collectMoonPlanetWarnings(params.planet, params.moon, mOrbit),
    ...collectMoonRocheWarnings(params.planet, params.moon, mOrbit),
  ];
};

const collectMoonPlanetWarnings = (
  planet: PlanetParams,
  moon: MoonParams,
  mOrbit: OrbitElements,
): UiValidationMessage[] => {
  const out: UiValidationMessage[] = [];

  if (positiveNumber(planet.r)) {
    const qM = mOrbit.a * (1 - mOrbit.e);
    const collisionDistance = planet.r + (positiveNumber(moon.r) ? moon.r : 0);
    if (Number.isFinite(qM) && qM <= collisionDistance) {
      out.push({
        severity: "warn",
        code: "MOON_PERIA_INSIDE_PLANET",
        message:
          "Moon pericenter intersects the planet surface when body radii are combined (collision/non-physical).",
      });
    }
  }

  if (finiteNumber(moon.r) && finiteNumber(planet.r) && moon.r >= planet.r) {
    out.push({
      severity: "warn",
      code: "MOON_LARGER_THAN_PLANET",
      message: "Moon radius is >= planet radius; typically non-physical.",
    });
  }

  return out;
};

const collectMoonRocheWarnings = (
  planet: PlanetParams,
  moon: MoonParams,
  mOrbit: OrbitElements,
): UiValidationMessage[] => {
  const roche = rocheLimit(planet, moon);
  const qM = mOrbit.a * (1 - mOrbit.e);

  if (!Number.isFinite(qM) || !Number.isFinite(roche) || qM >= roche) return [];

  return [
    {
      severity: "warn",
      code: "MOON_ROCHE_LIMIT",
      message: "Moon pericenter is inside the Roche limit (fluid satellite approximation).",
      details: { qM, roche },
    },
  ];
};

const rocheLimit = (planet: PlanetParams, moon: MoonParams): number => {
  if (!positiveNumber(planet.r) || !positiveNumber(moon.r)) return Number.NaN;
  if (!positiveNumber(planet.m) || !positiveNumber(moon.m)) return Number.NaN;

  const rhoPlanet = (3 * planet.m) / (4 * Math.PI * Math.pow(planet.r, 3));
  const rhoMoon = (3 * moon.m) / (4 * Math.PI * Math.pow(moon.r, 3));

  if (!positiveNumber(rhoPlanet) || !positiveNumber(rhoMoon)) return Number.NaN;

  // Fluid Roche limit (approx): 2.44 * Rp * (rho_p / rho_m)^(1/3)
  return 2.44 * planet.r * Math.cbrt(rhoPlanet / rhoMoon);
};

const collectPhotometryDisplayWarnings = (params: BrowserScenarioDraft): UiValidationMessage[] => {
  const phot = params.star?.photometry;

  return [...lowGridResWarnings(params, phot?.gridRes), ...spotEvolutionWarnings(phot)];
};

const MIN_CELLS_ACROSS_OCCULTER = 12;

const lowGridResWarnings = (params: BrowserScenarioDraft, gridRes: unknown): UiValidationMessage[] => {
  if (!positiveNumber(gridRes)) return [];

  const out: UiValidationMessage[] = [];
  if (gridRes < MIN_TRANSIT_GRID_RES) {
    out.push({
      severity: "info",
      code: "LOW_GRID_RES",
      message: "gridRes is very low; transit accuracy may degrade.",
    });
  }

  if (!gridPathCanRun(params)) return out;
  const bodies: [string, unknown][] = [
    ["planet", params.planet?.r],
    ["moon", params.moon?.r],
  ];
  for (const [name, radius] of bodies) {
    const message = occulterGridMessage(name, radius, params.star?.r, gridRes);
    if (message) out.push({ severity: "info", code: "LOW_GRID_RES", message });
  }
  return out;
};

/** Separate opaque circles on an unspotted star are integrated exactly; everything else samples the grid. */
const gridPathCanRun = (params: BrowserScenarioDraft): boolean => {
  const phot = params.star?.photometry;
  const oblate =
    params.dynamics?.physicsFeatures?.nonSphericalFlux === true &&
    positiveNumber(params.planet?.shape?.oblateness);
  return Boolean(
    positiveNumber(params.moon?.r) ||
      phot?.brightnessPatches?.length ||
      phot?.atmosphereTransmission?.enabled ||
      phot?.atmosphereRT?.enabled ||
      params.planet?.rings ||
      oblate,
  );
};

const occulterGridMessage = (
  name: string,
  rBody: unknown,
  rStar: unknown,
  gridRes: number,
): string | undefined => {
  if (!positiveNumber(rBody) || !positiveNumber(rStar)) return undefined;

  const ratio = rBody / rStar;
  // The integrators clamp the grid to [60, 1024]; warn about the resolution they will actually use.
  const effectiveGridRes = Math.min(MAX_TRANSIT_GRID_RES, Math.max(MIN_TRANSIT_GRID_RES, gridRes));
  const cells = ratio * effectiveGridRes;
  if (cells >= MIN_CELLS_ACROSS_OCCULTER) return undefined;

  const suggested = Math.ceil(MIN_CELLS_ACROSS_OCCULTER / ratio);
  const advice =
    suggested <= MAX_TRANSIT_GRID_RES
      ? `increase gridRes (\u2265 ${suggested} for ${MIN_CELLS_ACROSS_OCCULTER} cells) or expect quantized depths.`
      : `even the maximum gridRes ${MAX_TRANSIT_GRID_RES} gives fewer than ${MIN_CELLS_ACROSS_OCCULTER} cells, so expect quantized depths.`;
  return `gridRes ${effectiveGridRes} gives about ${cells.toFixed(1)} cells across the ${name}; ${advice}`;
};

const spotEvolutionWarnings = (phot: PhotometryConfig): UiValidationMessage[] => {
  if (!phot?.spotEvolution?.enabled) return [];
  if (Array.isArray(phot.brightnessPatches) && phot.brightnessPatches.length > 0) return [];

  return [
    {
      severity: "info",
      code: "SPOT_EVOLUTION_NO_PATCHES",
      message: "Spot evolution is enabled, but no brightness patches are configured.",
    },
  ];
};

const collectPhotometryModelWarnings = (params: BrowserScenarioDraft): UiValidationMessage[] => {
  const phot = params.star?.photometry;

  return [
    ...atmosphereTransmissionWarnings(phot),
    ...spectralCostWarnings(params),
    ...smearingWarnings(phot),
  ];
};

const spectralCostWarnings = (params: BrowserScenarioDraft): UiValidationMessage[] => {
  const excess = spectralSampleExcess(params);
  if (!excess) return [];
  return [
    {
      severity: "warn",
      code: "SPECTRAL_SAMPLES_SLOW",
      message: `${excess.count} wavelengths are more than the ${excess.max} that keep the live view responsive at this grid resolution; use fewer wavelengths or a lower gridRes.`,
    },
  ];
};

const atmosphereTransmissionWarnings = (phot: PhotometryConfig): UiValidationMessage[] => {
  const atm = phot?.atmosphereTransmission;
  if (!atm?.enabled) return [];

  const lambdaNm = Array.isArray(atm.lambdaNm) ? atm.lambdaNm : [];
  const tauScale = Array.isArray(atm.tauScale) ? atm.tauScale : [];
  if (lambdaNm.length === 0 || tauScale.length <= 1 || tauScale.length === lambdaNm.length) return [];

  return [
    {
      severity: "info",
      code: "ATM_LAMBDA_TAUSCALE_MISMATCH",
      message: "lambdaNm and tauScale have different lengths; tauScale defaults to 1.0.",
    },
  ];
};

const smearingWarnings = (phot: PhotometryConfig): UiValidationMessage[] => {
  const cadenceSec = phot?.cadenceSec;
  const nSub = phot?.nSubsamples;

  if (!positiveNumber(cadenceSec) || !finiteNumber(nSub) || nSub > 1) return [];

  return [
    {
      severity: "info",
      code: "SMEARING_DISABLED",
      message: "cadenceSec > 0 but nSubsamples <= 1; smearing is effectively disabled.",
    },
  ];
};
