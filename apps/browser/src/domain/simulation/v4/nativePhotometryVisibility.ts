/** Computes native V4 geometric overlap and stellar visibility. */
import { limbDarkenedCircleVisibility } from "../../photometry/limbDarkenedCircleTransit";
import { clamp01, clamp11 } from "../../model/units";
import { integrateDiskMidpointShapes } from "../../photometry/diskMidpoint";
import { clampGridRes, DEFAULT_TRANSIT_GRID_RES, type CircleOcculter } from "../../photometry/occulterCircle";
import type { OcculterShape } from "../../photometry/occulterTypes";
import {
  intensityNonNegative,
  type LimbDarkeningLaw,
  resolveAndValidateLimbDarkeningForStar,
} from "../../photometry/limbDarkening";
import { patchFactorAt, sanitizeBrightnessPatches } from "../../photometry/patches";
import { fluxLimbDarkenedDisk } from "../../photometry/transitLimbDarkened";
import { fluxStarWithTransmissiveOcculters } from "../../photometry/transitTransmission";
import { integrateCircularSpectralVisibility } from "./nativePhotometrySpectral";
import type { VisibilityOcculter, VisibilityStar, VisibilityStarSurface } from "./nativePhotometryTypes";
import type { EducationScenarioV4, StarBodyV4 } from "./types";

export function circleOverlapArea(r1: number, r2: number, d: number): number {
  if (!(Number.isFinite(r1) && r1 > 0 && Number.isFinite(r2) && r2 > 0 && Number.isFinite(d) && d >= 0))
    return 0;
  if (d >= r1 + r2) return 0;
  if (d <= Math.abs(r1 - r2)) {
    const rMin = Math.min(r1, r2);
    return Math.PI * rMin * rMin;
  }
  const x = (d * d + r1 * r1 - r2 * r2) / (2 * d);
  const y = Math.sqrt(Math.max(0, r1 * r1 - x * x));
  const a1 = Math.acos(clamp11(x / r1));
  const a2 = Math.acos(clamp11((d - x) / r2));
  return r1 * r1 * a1 + r2 * r2 * a2 - d * y;
}

export function gaussianPhaseWeight(phase: number, sigma: number): number {
  const d = Math.atan2(Math.sin(phase), Math.cos(phase));
  const s = Math.max(1e-6, sigma);
  return Math.exp(-(d * d) / (2 * s * s));
}

export function starVisibilityFromOpaqueOcculters(
  config: EducationScenarioV4,
  star: VisibilityStar,
  occulters: Array<{ r: number; sky: { x: number; y: number; z: number } }>,
  surface?: VisibilityStarSurface,
): number {
  return starVisibilityFromOcculters(
    config,
    star,
    occulters.map((occulter) => ({ r: occulter.r, sky: occulter.sky, opacity: 1 })),
    surface,
  );
}

/** Largest sky-plane extent from the occulter centre: disk, ring outer edge or ellipse semi-major axis. */
const occulterOuterRadius = (occulter: VisibilityOcculter): number =>
  Math.max(
    occulter.r,
    occulter.ring?.rOuter ?? 0,
    occulter.ellipse ? Math.max(occulter.ellipse.rx, occulter.ellipse.ry) : 0,
  );

/** Whether any part of the occulter's sky-plane extent overlaps the stellar disk. */
export const occulterReachesStar = (star: VisibilityStar, occulter: VisibilityOcculter): boolean =>
  !(
    Math.hypot(occulter.sky.x - star.sky.x, occulter.sky.y - star.sky.y) >=
    star.r + occulterOuterRadius(occulter)
  );

export function starVisibilityFromOcculters(
  config: EducationScenarioV4,
  star: VisibilityStar,
  allOcculters: VisibilityOcculter[],
  surface?: VisibilityStarSurface,
): number {
  if (!(star.r > 0)) return 1;
  // Occulters that cannot touch the stellar disk must not push the exact circle path onto the grid.
  const occulters = allOcculters.filter((occulter) => occulterReachesStar(star, occulter));
  if (occulters.length === 0) return 1;
  const bandedOcculters = occulters.filter((occulter) => occulter.transmissionByBand);
  if (bandedOcculters.length > 0) {
    return spectralVisibility(config, star, occulters, bandedOcculters, surface);
  }
  const opacities = occulters.map(occulterOpacity);
  const limbDarkeningLaw = resolveStarLimbDarkeningLaw(config, star);
  const brightnessPatches = surface?.brightnessPatches;
  if (occulters.some((occulter) => occulter.ring || occulter.ellipse)) {
    return starVisibilityWithShapeOcculters({
      star,
      occulters,
      opacities,
      limbDarkeningLaw,
      brightnessPatches,
      gridRes: config.photometry?.gridRes,
    });
  }
  const allOpaque = occulters.every(
    (occulter, index) => !occulter.transmissionAtRadius && opacities[index] >= 1 - 1e-12,
  );
  if (allOpaque && !brightnessPatches?.length && areMutuallyDisjoint(occulters)) {
    return clamp01(
      occulters.reduce(
        (visible, occulter) => visible - (1 - singleCircleVisibility(star, occulter, limbDarkeningLaw)),
        1,
      ),
    );
  }
  if (limbDarkeningLaw && allOpaque) {
    return fluxLimbDarkenedDisk({
      rStar: star.r,
      rOcculters: circleOccultersForStar(star, occulters),
      limbDarkeningLaw,
      brightnessPatches,
      gridRes: config.photometry?.gridRes,
    });
  }
  return fluxStarWithTransmissiveOcculters({
    rStar: star.r,
    occulters: transmissiveOccultersForStar(star, occulters, opacities),
    limbDarkening: limbDarkeningLaw,
    brightnessPatches,
    gridRes: config.photometry?.gridRes,
  });
}

/** Circles that do not overlap each other block separate parts of the star, so their losses add up. */
function areMutuallyDisjoint(circles: VisibilityOcculter[]): boolean {
  return circles.every((a, index) =>
    circles.slice(index + 1).every((b) => Math.hypot(a.sky.x - b.sky.x, a.sky.y - b.sky.y) >= a.r + b.r),
  );
}

/** One opaque circle: the exact overlap on a uniform star, a radial integral on a limb-darkened one. */
function singleCircleVisibility(
  star: VisibilityStar,
  occulter: VisibilityOcculter,
  law: ReturnType<typeof resolveStarLimbDarkeningLaw>,
): number {
  const p = occulter.r / star.r;
  const d = Math.hypot(occulter.sky.x - star.sky.x, occulter.sky.y - star.sky.y) / star.r;
  return law ? limbDarkenedCircleVisibility(p, d, law) : clamp01(1 - circleOverlapArea(1, p, d) / Math.PI);
}

/** Integrates each common spectral channel after composing its foreground masks. */
function spectralVisibility(
  config: EducationScenarioV4,
  star: VisibilityStar,
  occulters: VisibilityOcculter[],
  bandedOcculters: VisibilityOcculter[],
  surface?: VisibilityStarSurface,
): number {
  const bands = bandedOcculters[0].transmissionByBand!;
  const totalWeight = bands.reduce((sum, band) => sum + band.weight, 0);
  if (bands.length === 0 || !Number.isFinite(totalWeight) || Math.abs(totalWeight - 1) > 1e-12) {
    throw new Error("Atmospheric occulter spectral weights must be normalized and non-empty.");
  }
  for (const occulter of bandedOcculters.slice(1)) {
    const otherBands = occulter.transmissionByBand!;
    if (
      otherBands.length !== bands.length ||
      otherBands.some(
        (band, index) =>
          band.lambdaNm !== bands[index].lambdaNm || Math.abs(band.weight - bands[index].weight) > 1e-12,
      )
    ) {
      throw new Error("Atmospheric occulters must share the same wavelength grid and normalized weights.");
    }
  }
  if (!occulters.some((occulter) => occulter.ring || occulter.ellipse)) {
    return integrateCircularSpectralVisibility({
      star,
      occulters,
      bands,
      limbDarkeningLaw: resolveStarLimbDarkeningLaw(config, star),
      surface,
      gridRes: config.photometry?.gridRes,
    });
  }
  return spectralVisibilityByBand(config, star, occulters, bands, surface);
}

function spectralVisibilityByBand(
  config: EducationScenarioV4,
  star: VisibilityStar,
  occulters: VisibilityOcculter[],
  bands: NonNullable<VisibilityOcculter["transmissionByBand"]>,
  surface?: VisibilityStarSurface,
): number {
  const broadbandVisibility = bands.reduce((sum, band, bandIndex) => {
    const monochromaticOcculters = occulters.map((occulter) => {
      const spectral = occulter.transmissionByBand?.[bandIndex];
      return {
        ...occulter,
        transmissionAtRadius: spectral?.transmissionAtRadius ?? occulter.transmissionAtRadius,
        transmissionByBand: undefined,
      };
    });
    return sum + band.weight * starVisibilityFromOcculters(config, star, monochromaticOcculters, surface);
  }, 0);
  return clamp01(broadbandVisibility);
}

// The un-occulted reference depends only on the star radius, grid, limb darkening and patch list.
// Static patches keep the config's array (evolving ones get a new array per time), so the
// reference is integrated once per scenario instead of once per in-transit frame.
const NO_PATCHES: object = {};
const referenceIntegrals = new WeakMap<object, Map<string, number>>();

/**
 * Mixed-shape path used when any occulter carries a ring or an oblate silhouette. Opaque disks
 * (circles, or ellipses for oblate bodies) and ring annuli go
 * through the shape integrator, so a cell inside a planet disk is fully blocked and a ring
 * cell outside it is attenuated by (1 - opacity). Partially transparent or atmospheric disks
 * enter as a radial transmission factor on the intensity. The un-occulted reference uses the
 * same grid, limb darkening and patches, so the result is exactly 1 without overlap.
 */
const starVisibilityWithShapeOcculters = (args: {
  star: VisibilityStar;
  occulters: VisibilityOcculter[];
  opacities: number[];
  limbDarkeningLaw: LimbDarkeningLaw | undefined;
  brightnessPatches: VisibilityStarSurface["brightnessPatches"];
  gridRes: number | undefined;
}): number => {
  const { star, occulters, opacities, limbDarkeningLaw } = args;
  const patches = sanitizeBrightnessPatches(args.brightnessPatches);
  const surfaceIntensity = (x: number, y: number, mu: number): number =>
    (limbDarkeningLaw ? intensityNonNegative(mu, limbDarkeningLaw) : 1) * patchFactorAt(x, y, patches);
  const shapes: OcculterShape[] = [];
  const transmissive: ReturnType<typeof transmissiveOccultersForStar> = [];
  occulters.forEach((occulter, index) => {
    const dx = occulter.sky.x - star.sky.x;
    const dy = occulter.sky.y - star.sky.y;
    if (occulter.ring) shapes.push({ kind: "ring", dx, dy, ...occulter.ring });
    if (!occulter.transmissionAtRadius && opacities[index] >= 1 - 1e-12)
      shapes.push(
        occulter.ellipse ? { kind: "ellipse", dx, dy, ...occulter.ellipse } : { dx, dy, r: occulter.r },
      );
    else transmissive.push(...transmissiveOccultersForStar(star, [occulter], [opacities[index]]));
  });
  const gridRes = clampGridRes(args.gridRes, DEFAULT_TRANSIT_GRID_RES);
  const referenceKey = `${star.r}|${gridRes}|${JSON.stringify(limbDarkeningLaw ?? null)}`;
  const references =
    referenceIntegrals.get(args.brightnessPatches ?? NO_PATCHES) ?? new Map<string, number>();
  referenceIntegrals.set(args.brightnessPatches ?? NO_PATCHES, references);
  const reference =
    references.get(referenceKey) ??
    integrateDiskMidpointShapes({
      rStar: star.r,
      occulters: [],
      gridRes,
      intensityAt: ({ x, y, mu }) => surfaceIntensity(x, y, mu),
    }).total;
  references.set(referenceKey, reference);
  const occulted = integrateDiskMidpointShapes({
    rStar: star.r,
    occulters: shapes,
    gridRes,
    intensityAt: ({ x, y, mu }) => surfaceIntensity(x, y, mu) * radialTransmissionAt(x, y, transmissive),
  });
  return reference > 1e-12 ? clamp01((occulted.total - occulted.blocked) / reference) : 1;
};

const transmissiveOccultersForStar = (
  star: VisibilityStar,
  occulters: VisibilityOcculter[],
  opacities: number[],
): Array<{ dx: number; dy: number; r0: number; transmission: (rho: number) => number }> =>
  occulters.map((occulter, index) => ({
    dx: occulter.sky.x - star.sky.x,
    dy: occulter.sky.y - star.sky.y,
    r0: occulter.r,
    transmission: occulter.transmissionAtRadius ?? ((rho) => (rho <= occulter.r ? 1 - opacities[index] : 1)),
  }));

const radialTransmissionAt = (
  x: number,
  y: number,
  occulters: ReturnType<typeof transmissiveOccultersForStar>,
): number =>
  occulters.reduce((product, occulter) => {
    const transmission = occulter.transmission(Math.hypot(x - occulter.dx, y - occulter.dy));
    return product * (Number.isFinite(transmission) ? clamp01(transmission) : 1);
  }, 1);

const circleOccultersForStar = (star: VisibilityStar, occulters: VisibilityOcculter[]): CircleOcculter[] =>
  occulters.map((occulter) => ({
    dx: occulter.sky.x - star.sky.x,
    dy: occulter.sky.y - star.sky.y,
    r: occulter.r,
  }));
const occulterOpacity = (occulter: VisibilityOcculter): number =>
  clamp01(Number.isFinite(occulter.opacity) ? (occulter.opacity as number) : 1);

export const resolveStarLimbDarkeningLaw = (config: EducationScenarioV4, star: VisibilityStar) => {
  const model = config.photometry?.limbDarkeningModel;
  if (!model) return undefined;
  const stellarSource = star.kind === "star" ? (star.source as StarBodyV4) : undefined;
  return resolveAndValidateLimbDarkeningForStar({
    model,
    star: stellarSource
      ? {
          teffK: stellarSource.teffK,
          loggCgs: stellarSource.loggCgs,
          metallicityDex: stellarSource.metallicityDex,
          bandpass: stellarSource.passband,
        }
      : undefined,
  });
};
