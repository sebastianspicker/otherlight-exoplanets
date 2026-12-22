/**
 * Builds the scene overlay badges, chords, and contact points.
 */
import type { BrightnessPatch, BrowserScenarioDraft } from "../../domain/model/types";
import { isFiniteNumber } from "../../domain/model/units";
import type { LightCurveBadge } from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneDidacticOverlayState } from "../render/sky/sceneTypes";
import type { RenderOcculterGeometry, SimulationFrame } from "../../domain/simulation/frames";
import { evolveBrightnessPatches } from "../../domain/photometry/spotEvolution";

type ScenePoint = NonNullable<SceneDidacticOverlayState["points"]>[number];
type SceneLine = NonNullable<SceneDidacticOverlayState["lines"]>[number];

function detectOccultedPatchLabel(
  params: BrowserScenarioDraft,
  center: { x: number; y: number },
  radius: number,
  tSec: number,
): string[] {
  const photometry = params.star.photometry;
  const patches =
    evolveBrightnessPatches({
      patches: photometry?.brightnessPatches,
      spotEvolution: photometry?.spotEvolution,
      rStar: params.star.r,
      tSec,
    }) ?? [];
  const labels: string[] = [];
  for (const patch of patches) {
    if (patchOverlapsOcculter(patch, center, radius)) labels.push(occultedPatchKind(patch));
  }
  return labels;
}

function patchOverlapsOcculter(
  patch: BrightnessPatch,
  center: { x: number; y: number },
  radius: number,
): boolean {
  if (!isFiniteNumber(patch.x) || !isFiniteNumber(patch.y)) return false;
  const distance = Math.hypot(patch.x - center.x, patch.y - center.y);
  return distance <= radius + Math.max(0, patchRadiusScale(patch));
}

function patchRadiusScale(patch: BrightnessPatch): number {
  if (isFiniteNumber(patch.r)) return patch.r;
  if (!isFiniteNumber(patch.rx)) return 0;
  return Math.max(patch.rx, isFiniteNumber(patch.ry) ? patch.ry : 0);
}

function occultedPatchKind(patch: BrightnessPatch): string {
  return isFiniteNumber(patch.factor) && patch.factor < 1 ? "occulted spot" : "occulted facula";
}

function occultingRadius(geometry: RenderOcculterGeometry): number {
  if (geometry.kind === "circle") return geometry.radius;
  if (geometry.kind === "ellipse") return Math.max(geometry.rx, geometry.ry);
  return geometry.outerRadius;
}

type SkyVelocity = { x: number; y: number };
type TransitPath = { chord?: SceneLine; contacts: ScenePoint[] };

/** Half length of the line at distance `offset` from the centre inside a circle of radius `r`. */
const halfChord = (r: number, offset: number): number | undefined =>
  Math.abs(offset) < r ? Math.sqrt(r * r - offset * offset) : undefined;

/**
 * The straight path of a body across the star, along its current direction of motion. It is shown
 * only near the transit: further out the curved orbit leaves the tangent. The contact marks sit on
 * the limb where the body's edge first and last touches it.
 */
function transitPath(
  geometry: RenderOcculterGeometry | undefined,
  velocity: SkyVelocity | undefined,
  rStar: number,
  style: { chordLabel: string; contactLabel: string; color: string },
): TransitPath {
  const none: TransitPath = { contacts: [] };
  if (!geometry || !velocity || !(rStar > 0) || !(geometry.center.z > 0)) return none;
  const { x, y } = geometry.center;
  const speed = Math.hypot(velocity.x, velocity.y);
  const contactRadius = rStar + occultingRadius(geometry);
  if (!(speed > 0) || !(Math.hypot(x, y) <= 2 * contactRadius)) return none;
  const u = { x: velocity.x / speed, y: velocity.y / speed };
  const along = x * u.x + y * u.y;
  const foot = { x: x - along * u.x, y: y - along * u.y };
  const offset = Math.hypot(foot.x, foot.y);
  const { chordLabel, contactLabel, color } = style;

  const inside = halfChord(rStar, offset);
  const chord: SceneLine | undefined =
    inside === undefined
      ? undefined
      : {
          x1: foot.x - inside * u.x,
          y1: foot.y - inside * u.y,
          x2: foot.x + inside * u.x,
          y2: foot.y + inside * u.y,
          color,
          label: chordLabel,
          dashed: true,
        };
  const reach = halfChord(contactRadius, offset);
  if (reach === undefined) return { chord, contacts: [] };
  const limb = rStar / contactRadius;
  return {
    chord,
    contacts: [
      { x: limb * (foot.x - reach * u.x), y: limb * (foot.y - reach * u.y), color, label: contactLabel },
      { x: limb * (foot.x + reach * u.x), y: limb * (foot.y + reach * u.y), color },
    ],
  };
}

export function sceneTransitPaths(
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  planet: RenderOcculterGeometry | undefined,
  moon: RenderOcculterGeometry | undefined,
): { lines: SceneLine[]; points: ScenePoint[] } {
  const frames = step.renderSignals.orbitFrames;
  const paths = [
    transitPath(planet, frames.planetSkyVelocity, params.star.r, {
      chordLabel: "planet chord",
      contactLabel: "P contact",
      color: "#8ecae6",
    }),
    transitPath(moon, frames.moonSkyVelocity, params.star.r, {
      chordLabel: "moon chord",
      contactLabel: "M contact",
      color: "#adb5bd",
    }),
  ];
  return {
    lines: paths.flatMap((path) => (path.chord ? [path.chord] : [])),
    points: paths.flatMap((path) => path.contacts),
  };
}

export function sceneOccultedPatchBadges(
  params: BrowserScenarioDraft,
  planet: RenderOcculterGeometry | undefined,
  tSec: number,
): LightCurveBadge[] {
  if (!planet || planet.body !== "planet") return [];
  return detectOccultedPatchLabel(params, planet.center, occultingRadius(planet), tSec).map((label) => ({
    label,
    color: "#f28482",
  }));
}

function visibilityBadge(
  label: string,
  value: number | undefined,
  color: string,
): LightCurveBadge | undefined {
  if (!isFiniteNumber(value) || value >= 0.999) return undefined;
  return { label: `${label} visible ${value.toFixed(2)}`, color };
}

export function sceneVisibilityBadges(step: SimulationFrame): LightCurveBadge[] {
  return [
    visibilityBadge("planet", step.renderSignals.visibilityFractions.planet, "#8ecae6"),
    visibilityBadge("moon", step.renderSignals.visibilityFractions.moon, "#adb5bd"),
  ].filter((badge): badge is LightCurveBadge => Boolean(badge));
}

export function sceneFeatureBadges(params: BrowserScenarioDraft): LightCurveBadge[] {
  const badges: LightCurveBadge[] = [];
  if (
    params.planet?.rings &&
    Number.isFinite(params.planet.rings.outerRadius) &&
    params.planet.rings.outerRadius > 0
  ) {
    badges.push({ label: "ring orientation active", color: "#ffb703" });
  }
  if (
    params.star.photometry?.atmosphereTransmission?.enabled ||
    params.star.photometry?.atmosphereRT?.enabled
  ) {
    badges.push({ label: "transmissive halo", color: "#cdb4db" });
  }
  return badges;
}

function positiveFiniteMass(value: number | undefined): number | undefined {
  return isFiniteNumber(value) && value > 0 ? value : undefined;
}

export function sceneBarycenterPoint(
  params: BrowserScenarioDraft,
  planet: RenderOcculterGeometry | undefined,
  moon: RenderOcculterGeometry | undefined,
): ScenePoint | undefined {
  const planetMass = positiveFiniteMass(params.planet?.m);
  const moonMass = params.moon ? positiveFiniteMass(params.moon.m) : undefined;
  if (!planet || !moon || planetMass === undefined || moonMass === undefined) return undefined;

  const totalMass = planetMass + moonMass;
  return {
    x: (planet.center.x * planetMass + moon.center.x * moonMass) / totalMass,
    y: (planet.center.y * planetMass + moon.center.y * moonMass) / totalMass,
    color: "#ffd166",
    label: "barycenter",
  };
}

function leadLagLabel(leadLagSec: number): string {
  const roundedSeconds = Math.abs(leadLagSec).toFixed(0);
  return leadLagSec < 0 ? `moon leads by ${roundedSeconds} s` : `moon trails by ${roundedSeconds} s`;
}

export function sceneTimingBadges(step: SimulationFrame): LightCurveBadge[] {
  const planetTransitCenterSec = step.timing?.planetTransitCenterSec;
  const moonTransitCenterSec = step.timing?.moonTransitCenterSec;
  if (!isFiniteNumber(planetTransitCenterSec) || !isFiniteNumber(moonTransitCenterSec)) return [];
  const leadLagSec = moonTransitCenterSec - planetTransitCenterSec;
  if (Math.abs(leadLagSec) <= 1) return [];
  return [{ label: leadLagLabel(leadLagSec), color: "#ffd166" }];
}

export function sceneMutualOverlapBadges(
  planet: RenderOcculterGeometry | undefined,
  moon: RenderOcculterGeometry | undefined,
): LightCurveBadge[] {
  if (!planet || !moon) return [];
  const separation = Math.hypot(planet.center.x - moon.center.x, planet.center.y - moon.center.y);
  return separation < occultingRadius(planet) + occultingRadius(moon)
    ? [{ label: "mutual overlap", color: "#ffd166" }]
    : [];
}

function clockOffsetBadge(step: SimulationFrame): LightCurveBadge | undefined {
  const offset = step.physicsDiagnostics.advancedTiming?.barycentricClockOffsetSec;
  if (!isFiniteNumber(offset)) return undefined;
  return { label: `clock offset ${offset.toFixed(0)} s`, color: "#ffb703" };
}

function einsteinDelayBadge(step: SimulationFrame): LightCurveBadge | undefined {
  const advancedTiming = step.physicsDiagnostics.advancedTiming;
  const delaySec = (advancedTiming?.einsteinPlanetSec ?? 0) + (advancedTiming?.einsteinMoonSec ?? 0);
  if (!Number.isFinite(delaySec) || Math.abs(delaySec) <= 0) return undefined;
  return { label: `Einstein delay ${delaySec.toExponential(1)} s`, color: "#ffb703" };
}

function closeEncounterBadge(step: SimulationFrame): LightCurveBadge | undefined {
  return step.physicsDiagnostics.closeEncounterFlags.length > 0
    ? { label: "close encounter warning", color: "#ef476f" }
    : undefined;
}

export function scenePhysicsBadges(step: SimulationFrame): LightCurveBadge[] {
  return [clockOffsetBadge(step), einsteinDelayBadge(step), closeEncounterBadge(step)].filter(
    (badge): badge is LightCurveBadge => Boolean(badge),
  );
}
