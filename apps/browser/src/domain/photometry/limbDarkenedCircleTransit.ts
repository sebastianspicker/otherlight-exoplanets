/** Visible flux of a limb-darkened star behind one opaque circle, by a radial integral. */
//
// For a radial intensity I(rho) the flux hidden by a circle of radius p centred d from the star's
// centre (star radius 1) is  ∫ I(rho) · 2 rho · kappa(rho) d rho,  where kappa is the half-angle of
// the ring of radius rho that lies inside the circle. Only the circle's radial span is integrated,
// so a small planet is resolved exactly where the 2-D grid would quantize it (audit W-13).
// The Swift port (`DiskIntegration.limbDarkenedCircleVisibility`) uses the same segments and sample
// count.

import type { LimbDarkeningLaw } from "./limbDarkening";
import { intensityNonNegative } from "./limbDarkening";

/** Samples per segment; the cosine map clusters them where kappa and the limb have root-like ends. */
const SAMPLES = 256;

const intensityAtRadius = (rho: number, law: LimbDarkeningLaw): number =>
  intensityNonNegative(Math.sqrt(Math.max(0, 1 - rho * rho)), law);

/** Half-angle of the ring of radius rho inside the circle (p, d); pi when the ring is fully inside. */
function halfAngleInside(rho: number, p: number, d: number): number {
  if (rho <= p - d) return Math.PI;
  const cosine = (rho * rho + d * d - p * p) / (2 * rho * d);
  return Math.acos(Math.min(1, Math.max(-1, cosine)));
}

/** ∫ I(rho) 2 rho kappa(rho) d rho over [lo, hi], with rho = c − h cos t. */
function radialSegment(
  lo: number,
  hi: number,
  law: LimbDarkeningLaw,
  kappa: (rho: number) => number,
): number {
  if (!(hi > lo)) return 0;
  const c = (lo + hi) / 2;
  const h = (hi - lo) / 2;
  const dt = Math.PI / SAMPLES;
  let sum = 0;
  for (let k = 0; k < SAMPLES; k++) {
    const t = (k + 0.5) * dt;
    const rho = c - h * Math.cos(t);
    sum += intensityAtRadius(rho, law) * 2 * rho * kappa(rho) * h * Math.sin(t);
  }
  return sum * dt;
}

/**
 * Visible fraction of a limb-darkened star of radius 1 behind one opaque circle of radius `p`
 * whose centre lies `d` from the star's centre (both in stellar radii).
 */
export function limbDarkenedCircleVisibility(p: number, d: number, law: LimbDarkeningLaw): number {
  if (!(p > 0) || !(d >= 0) || d >= 1 + p) return 1;
  const fullyInside = () => Math.PI;
  const total = radialSegment(0, 1, law, fullyInside);
  if (!(total > 0)) return 1;
  // Split where the ring leaves the circle (rho = p − d), so each segment has smooth ends.
  const lo = Math.max(0, d - p);
  const hi = Math.min(1, d + p);
  const inner = Math.min(hi, Math.max(lo, p - d));
  const blocked =
    radialSegment(lo, inner, law, fullyInside) +
    radialSegment(inner, hi, law, (rho) => halfAngleInside(rho, p, d));
  return Math.min(1, Math.max(0, 1 - blocked / total));
}
