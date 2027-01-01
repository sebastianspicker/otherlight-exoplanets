/** Names what differs between two compared scenarios, so that a difference in flux is given its real cause. */
import { stableJson } from "../model/stableJson";
import type { EducationScenarioV4 } from "../simulation/v4/types";

type Aspect = { label: string; of: (config: EducationScenarioV4) => unknown };

const planetOf = (config: EducationScenarioV4) => config.bodies.planets[0];
const moonOf = (config: EducationScenarioV4) => config.bodies.moons[0];
/** A shape or ring that changes nothing is the same as none. */
const shapeOf = (body: { shape?: { oblateness?: number } } | undefined): unknown =>
  body?.shape?.oblateness ? body.shape : undefined;

function direction(config: EducationScenarioV4): unknown {
  const { x, y, z } = config.observer?.dir ?? { x: 0, y: 0, z: 1 };
  const length = Math.hypot(x, y, z) || 1;
  return [x, y, z].map((part) => Number((part / length).toFixed(12)));
}

const isOn = (part: { enabled?: boolean } | undefined): unknown => (part?.enabled ? part : undefined);

const ASPECTS: readonly Aspect[] = [
  { label: "the presence of the moon", of: (config) => moonOf(config) !== undefined },
  { label: "the planet radius", of: (config) => planetOf(config)?.r },
  {
    label: "the planet's shape or rings",
    of: (config) => [shapeOf(planetOf(config)), planetOf(config)?.rings],
  },
  { label: "the planet's orbit", of: (config) => planetOf(config)?.orbit },
  // With a planet this field repeats the planet's orbit.
  {
    label: "the stars' orbit",
    of: (config) => (config.bodies.planets.length === 0 ? config.orbits?.binary : undefined),
  },
  {
    label: "a mass",
    of: ({ bodies }) => [...bodies.stars, ...bodies.planets].map(({ m }) => m),
  },
  { label: "the star radius", of: (config) => config.bodies.stars.map(({ r }) => r) },
  {
    label: "the brightness of the stars",
    of: (config) => config.bodies.stars.map(({ teffK, luminosityScale }) => [teffK, luminosityScale]),
  },
  { label: "the limb darkening", of: (config) => config.photometry?.limbDarkeningModel },
  {
    label: "the spots or faculae",
    of: (config) => [config.photometry?.brightnessPatches ?? [], isOn(config.photometry?.spotEvolution)],
  },
  {
    label: "the atmosphere of the planet",
    of: ({ photometry }) => [isOn(photometry?.atmosphereTransmission), isOn(photometry?.atmosphereRT)],
  },
  {
    label: "the light added by planet, moon or star",
    of: ({ photometry, bodies }) => [
      isOn(photometry?.phaseCurve),
      bodies.moons.length > 0 ? isOn(photometry?.moonPhaseCurve) : undefined,
      isOn(photometry?.forwardScattering),
      isOn(photometry?.ringScattering),
      isOn(photometry?.stellarVariability),
    ],
  },
  { label: "the observer's direction", of: direction },
];

const moonSettings = (config: EducationScenarioV4): string => {
  const moon = moonOf(config);
  const timing = isOn(config.dynamics?.exomoonTimingShape);
  return stableJson([moon?.r, moon?.m, moon?.orbit, shapeOf(moon), timing]);
};

/** The moon's own settings matter only while both scenarios have one. */
function moonDiffers(a: EducationScenarioV4, b: EducationScenarioV4): boolean {
  return Boolean(moonOf(a) && moonOf(b)) && moonSettings(a) !== moonSettings(b);
}

export function changedAspects(a: EducationScenarioV4, b: EducationScenarioV4): string[] {
  const labels = ASPECTS.filter(({ of }) => stableJson(of(a)) !== stableJson(of(b))).map(
    ({ label }) => label,
  );
  return moonDiffers(a, b) ? [...labels, "the moon itself (size, mass, shape or orbit)"] : labels;
}
