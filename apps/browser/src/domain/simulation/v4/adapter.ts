/**
 * Converts an accepted Education V4 scenario back into Browser authoring state.
 */
import { deepClone } from "../../model/clone";
import type { OrbitElements, PhotometryParams, BrowserScenarioDraft } from "../../model/types";
import { cloneParams } from "../../model/clone";
import type { MoonBodyV4, PlanetBodyV4, EducationScenarioV4, StarBodyV4 } from "./types";
import { applyDetachedBinaryPhotometryBridge, toBinaryStarPhotometry } from "./adapterPhotometry";

function applyCommonFields(base: BrowserScenarioDraft, config: EducationScenarioV4): void {
  base.observer = deepClone(config.observer ?? base.observer);
  base.dynamics = deepClone(config.dynamics ?? base.dynamics);
  base.didactics = deepClone(config.didactics ?? base.didactics);
}

function primaryStarParams(
  baseStar: BrowserScenarioDraft["star"],
  star: StarBodyV4,
  photometry?: PhotometryParams,
): BrowserScenarioDraft["star"] {
  return {
    ...baseStar,
    r: star.r,
    m: star.m,
    shape: star.shape,
    rings: star.rings,
    spin: star.spin,
    gravityHarmonics: star.gravityHarmonics,
    tides: star.tides,
    photometry: deepClone(photometry ?? baseStar.photometry),
  };
}

function orbitingBodyParams(
  basePlanet: BrowserScenarioDraft["planet"],
  body: StarBodyV4 | PlanetBodyV4,
  orbit: OrbitElements,
): BrowserScenarioDraft["planet"] {
  return {
    ...basePlanet,
    r: body.r,
    m: body.m,
    shape: body.shape,
    rings: body.rings,
    spin: body.spin,
    gravityHarmonics: body.gravityHarmonics,
    tides: body.tides,
    orbit: deepClone(orbit),
  };
}

function moonParams(moon: MoonBodyV4): NonNullable<BrowserScenarioDraft["moon"]> {
  return {
    r: moon.r,
    m: moon.m,
    shape: moon.shape,
    rings: moon.rings,
    spin: moon.spin,
    gravityHarmonics: moon.gravityHarmonics,
    tides: moon.tides,
    orbitAroundPlanet: deepClone(moon.orbit),
  };
}

function selectGeneralLabMoon(
  config: EducationScenarioV4,
  primaryPlanet: PlanetBodyV4 | undefined,
): MoonBodyV4 | undefined {
  return (
    config.bodies.moons.find((moon) => !primaryPlanet || moon.parentPlanetId === primaryPlanet.id) ??
    config.bodies.moons[0]
  );
}

function applyGeneralLabMoon(base: BrowserScenarioDraft, moon: MoonBodyV4 | undefined): void {
  if (moon) {
    base.moon = moonParams(moon);
    return;
  }
  delete base.moon;
}

/** The form's planet orbits the first star; names every planet that does not. */
function planetsWithAnotherHost(config: EducationScenarioV4): string[] {
  const issues: string[] = [];
  const primaryId = config.bodies.stars[0].id;
  for (const planet of config.bodies.planets) {
    const linkedParent = config.orbits.hierarchy.find((link) => link.childId === planet.id)?.parentId;
    if (planet.parentSystem === "circumbinary") {
      issues.push(`the circumbinary planet "${planet.id}"`);
    } else if ((planet.parentStarId ?? linkedParent ?? primaryId) !== primaryId) {
      issues.push(`the planet "${planet.id}" around the second star`);
    }
  }
  return issues;
}

/**
 * The Browser form edits one planet, at most one moon, and a dark companion
 * star in general-lab mode. Richer documents fail closed instead of being
 * silently reduced to that shape.
 */
function unrepresentableGeneralLabContent(config: EducationScenarioV4): string[] {
  const issues: string[] = [];
  const { planets, moons, stars } = config.bodies;
  if (planets.length === 0) issues.push("no planet (the Browser always edits one)");
  if (planets.length > 1) issues.push(`${planets.length} planets (the Browser edits one)`);
  if (moons.length > 1) issues.push(`${moons.length} moons (the Browser edits at most one)`);
  if ((stars[1].luminosityScale ?? 0) > 0) {
    issues.push(`a luminous second star "${stars[1].id}" (the Browser has no general-lab editor for it)`);
  }
  if ((stars[1].m ?? 0) > 0) {
    issues.push(`a second star "${stars[1].id}" with mass (the Browser has no general-lab editor for it)`);
  }
  return [...issues, ...planetsWithAnotherHost(config)];
}

function toGeneralLabDraft(
  config: EducationScenarioV4,
  defaultParams: BrowserScenarioDraft,
): BrowserScenarioDraft {
  const unsupported = unrepresentableGeneralLabContent(config);
  if (unsupported.length > 0) {
    throw new Error(
      `This general-lab scenario contains content the Browser cannot represent: ${unsupported.join("; ")}.`,
    );
  }
  const base = cloneParams(defaultParams);
  const starA = deepClone(config.bodies.stars[0]);
  const primaryPlanet = config.bodies.planets[0] ? deepClone(config.bodies.planets[0]) : undefined;
  const moon = selectGeneralLabMoon(config, primaryPlanet);

  applyCommonFields(base, config);
  base.star = primaryStarParams(base.star, starA, config.photometry);
  if (primaryPlanet) base.planet = orbitingBodyParams(base.planet, primaryPlanet, primaryPlanet.orbit);
  applyGeneralLabMoon(base, moon);
  carryPrimaryStarPhotometry(base, starA);
  return base;
}

/**
 * The form has no field for these star properties, so the draft carries them to the next save. The
 * passband has one, the limb-darkening bandpass: the star's own value goes there, where an edit counts.
 */
function carryPrimaryStarPhotometry(base: BrowserScenarioDraft, starA: StarBodyV4): void {
  const photometry = toBinaryStarPhotometry(starA);
  delete base.binaryStars;
  if (!photometry) return;
  const { luminosityScale = 1, passband, ...limbDarkeningInputs } = photometry;
  const model = base.star.photometry?.limbDarkeningModel;
  if (model && passband !== undefined) model.bandpass = passband;
  const carried = { ...photometry };
  if (model) delete carried.passband;
  const isDefault =
    luminosityScale === 1 && carried.passband === undefined && Object.keys(limbDarkeningInputs).length === 0;
  if (!isDefault) base.binaryStars = { primary: carried };
}

function toDetachedBinaryDraft(
  config: EducationScenarioV4,
  defaultParams: BrowserScenarioDraft,
): BrowserScenarioDraft {
  const { planets, moons } = config.bodies;
  if (planets.length + moons.length > 0) {
    throw new Error(
      `This detached-binary scenario contains content the Browser cannot represent: ${planets.length + moons.length} orbiting planets or moons.`,
    );
  }
  const base = cloneParams(defaultParams);

  const starA = deepClone(config.bodies.stars[0]);
  const starB = deepClone(config.bodies.stars[1]);
  const binaryOrbit = deepClone(config.orbits.binary);

  applyCommonFields(base, config);
  base.star = primaryStarParams(base.star, starA, config.photometry);
  base.planet = orbitingBodyParams(base.planet, starB, binaryOrbit);

  delete base.moon;

  base.binaryStars = {
    primary: toBinaryStarPhotometry(starA),
    secondary: toBinaryStarPhotometry(starB),
  };

  applyDetachedBinaryPhotometryBridge(base, starB);
  return base;
}

export function toBrowserScenarioDraftFromEducationScenarioV4(
  config: EducationScenarioV4,
  defaultParams: BrowserScenarioDraft,
): BrowserScenarioDraft {
  if (config.mode === "general-lab") return toGeneralLabDraft(config, defaultParams);
  return toDetachedBinaryDraft(config, defaultParams);
}
