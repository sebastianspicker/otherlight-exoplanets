/** Numerically integrates limb-darkened circular-occultation transit flux. */

//
// Generic limb-darkened stellar transit photometry (numerical, robust).
//
// This module integrates an arbitrary limb-darkening law I(mu)/I(1) over the projected stellar disk,
// with union masking by multiple circular occulters (planet+moon), plus optional brightness patches.
//
// Conventions:
// - Star is a projected disk of radius rStar centered at (0,0) in the sky plane.
// - Occulters are projected circles with center offsets (dx,dy) and radius r (same units).
// - mu = cos(theta) = sqrt(1 - (rho/R)^2), rho^2 = x^2 + y^2.
// - limbDarkeningLaw is interpreted as I(mu)/I(1) with I(1)=1 at disk center.
// - Output flux is normalized to the unocculted flux of the SAME limb-darkened star and patch map.
//
// Continuity / edge-case policy (must match occulterCircle.ts):
// - Tangency is measure-zero.
// - Therefore point-in-occulter uses strict "<" (boundary does NOT count as blocked).
// - sanitizeCircleOcculters rejects d >= rStar + rOcc as "no overlap".

import type { BrightnessPatch } from "../model/types";
// Prefer the canonical single source of numeric helpers.
import { clamp01, isFinitePositive } from "../model/units";
import type { LimbDarkeningConstraints, LimbDarkeningLaw } from "./limbDarkening";
import { intensityNonNegative, validateLimbDarkeningLaw } from "./limbDarkening";
import { patchFactorAt, sanitizeBrightnessPatches } from "./patches";
import { integrateCoveredByCircles, integrateDiskMidpoint } from "./diskMidpoint";
import { diskReferenceTotal } from "./diskReference";
import type { CircleOcculter } from "./occulterCircle";
import {
  anyCircleOcculterFullyCoversStar,
  clampGridRes,
  DEFAULT_TRANSIT_GRID_RES,
  sanitizeCircleOcculters,
} from "./occulterCircle";

function requireLimbDarkenedInputs(
  rStar: number,
  law: LimbDarkeningLaw | undefined,
  constraints: LimbDarkeningConstraints | undefined,
): asserts law is LimbDarkeningLaw {
  if (!isFinitePositive(rStar)) {
    throw new Error("fluxLimbDarkenedDisk: rStar must be a positive finite number.");
  }
  if (!law) {
    throw new Error("fluxLimbDarkenedDisk: limbDarkeningLaw must be provided.");
  }
  validateLimbDarkeningLaw(law, constraints);
}

function limbDarkenedPatchIntensity(params: {
  x: number;
  y: number;
  mu: number;
  limbDarkeningLaw: LimbDarkeningLaw;
  patches: ReturnType<typeof sanitizeBrightnessPatches>;
}): number {
  const Ild = intensityNonNegative(params.mu, params.limbDarkeningLaw);
  if (Ild === 0) return 0;
  const patch = patchFactorAt(params.x, params.y, params.patches);
  const patchFactor = Number.isFinite(patch) ? Math.max(0, patch) : 1;
  const intensity = Ild * patchFactor;
  return Number.isFinite(intensity) ? intensity : 0;
}

function normalizedLimbFlux(totalIntensity: number, blockedIntensity: number): number {
  const flux = totalIntensity > 1e-12 ? 1 - blockedIntensity / totalIntensity : 1.0;
  return clamp01(flux);
}

/**
 * Normalized flux for a limb-darkened stellar disk with circular occulters and optional
 * brightness patches (spots/faculae).
 *
 * Returns the flux in [0,1], where 1 is unobscured (relative to the same patchy star).
 */
export function fluxLimbDarkenedDisk(params: {
  rStar: number;
  rOcculters: CircleOcculter[];
  limbDarkeningLaw: LimbDarkeningLaw;
  brightnessPatches?: BrightnessPatch[];
  /** Resolution parameter for the disk integral; roughly samples across stellar diameter (y). */
  gridRes?: number;
  /** Optional: physical admissibility checks for coefficients. */
  constraints?: LimbDarkeningConstraints;
}): number {
  const rStar = params.rStar;
  requireLimbDarkenedInputs(rStar, params.limbDarkeningLaw, params.constraints);

  const occulters = sanitizeCircleOcculters(params.rStar, params.rOcculters);
  if (occulters.length === 0) {
    return 1;
  }

  if (anyCircleOcculterFullyCoversStar(rStar, occulters)) {
    return 0;
  }

  const patches = sanitizeBrightnessPatches(params.brightnessPatches);
  const gridRes = clampGridRes(params.gridRes, DEFAULT_TRANSIT_GRID_RES);

  const { limbDarkeningLaw } = params;
  const intensityAt = ({ x, y, mu }: { x: number; y: number; mu: number }): number =>
    limbDarkenedPatchIntensity({ x, y, mu, limbDarkeningLaw, patches });
  const total = diskReferenceTotal(
    params.brightnessPatches,
    ["circles", rStar, gridRes, limbDarkeningLaw],
    () => integrateDiskMidpoint({ rStar, occulters: [], gridRes, intensityAt }).total,
  );
  return normalizedLimbFlux(total, integrateCoveredByCircles({ rStar, occulters, gridRes, intensityAt }));
}
