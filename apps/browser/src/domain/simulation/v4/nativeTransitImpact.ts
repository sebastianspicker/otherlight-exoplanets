/** Finds a front-side minimum without allowing tangent extrapolation outside its bracket. */
type SkyVector = { x: number; y: number; z: number };
type ProjectedSample = { sky: SkyVector; vSky: SkyVector };
type SampleAt = (trialSec: number) => ProjectedSample | undefined;

export type ClosestApproach = { tSec: number; separation: number };

/** Depth below this share of the separation is rounding: a face-on orbit is never in front of the star. */
const FRONT_DEPTH_FLOOR = 1e-12;

function frontSkySeparation(sample: ProjectedSample | undefined): number {
  const sky = sample?.sky;
  if (!sky) return Number.POSITIVE_INFINITY;
  const separation = Math.hypot(sky.x, sky.y);
  if (!(sky.z > FRONT_DEPTH_FLOOR * separation)) return Number.POSITIVE_INFINITY;
  return Number.isFinite(separation) ? separation : Number.POSITIVE_INFINITY;
}

/** Golden-section minimization stays in the candidate's finite time bracket. */
function refineClosestApproach(
  sampleAt: SampleAt,
  coarse: ClosestApproach,
  left: number,
  right: number,
): ClosestApproach {
  const ratio = (Math.sqrt(5) - 1) / 2;
  let best = coarse;
  let a = right - ratio * (right - left);
  let b = left + ratio * (right - left);
  let fa = frontSkySeparation(sampleAt(a));
  let fb = frontSkySeparation(sampleAt(b));
  for (let iteration = 0; iteration < 96 && right - left > 1e-7; iteration++) {
    if (fa < best.separation) best = { tSec: a, separation: fa };
    if (fb < best.separation) best = { tSec: b, separation: fb };
    if (fa <= fb) {
      right = b;
      b = a;
      fb = fa;
      a = right - ratio * (right - left);
      fa = frontSkySeparation(sampleAt(a));
    } else {
      left = a;
      a = b;
      fa = fb;
      b = left + ratio * (right - left);
      fb = frontSkySeparation(sampleAt(b));
    }
  }
  return best;
}

export function closestFrontApproach(
  sampleAt: SampleAt,
  startSec: number,
  endSec: number,
  samples: number,
  extraTimes: number[] = [],
): ClosestApproach | undefined {
  const times = [
    ...Array.from({ length: samples + 1 }, (_, i) => startSec + ((endSec - startSec) * i) / samples),
    ...extraTimes.filter((time) => time >= startSec && time <= endSec),
  ].sort((a, b) => a - b);
  const values = times.map((tSec) => ({ tSec, separation: frontSkySeparation(sampleAt(tSec)) }));
  let best: ClosestApproach | undefined;
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (!Number.isFinite(value.separation)) continue;
    if (!best || value.separation < best.separation) best = value;
    // End samples are refined on their one inner side: the window is centred on the orbit
    // epoch, not the transit, so the true minimum can sit between the last two samples.
    const left = Math.max(0, i - 1);
    const right = Math.min(values.length - 1, i + 1);
    if (
      right > left &&
      value.separation <= values[left].separation &&
      value.separation <= values[right].separation
    ) {
      const refined = refineClosestApproach(sampleAt, value, times[left], times[right]);
      if (refined.separation < best.separation) best = refined;
    }
  }
  return best;
}
