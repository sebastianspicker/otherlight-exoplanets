/** Reads a sampled curve between its samples. */
import type { LightCurveOverlayPoint } from "./lightCurvePlotTypes";

/** Linear between neighbouring samples; undefined outside them. The samples are in time order. */
export function interpolateFlux(
  samples: readonly LightCurveOverlayPoint[],
  tSec: number,
): number | undefined {
  let low = 0;
  let high = samples.length - 1;
  if (high < 0 || tSec < samples[low]!.t || tSec > samples[high]!.t) return undefined;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (samples[middle]!.t <= tSec) low = middle;
    else high = middle;
  }
  const a = samples[low]!;
  const b = samples[high]!;
  if (tSec === b.t || a.t === b.t) return b.flux;
  return a.flux + ((b.flux - a.flux) * (tSec - a.t)) / (b.t - a.t);
}
