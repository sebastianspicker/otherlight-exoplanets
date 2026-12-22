/**
 * Resolves the visible light-curve window.
 */
import type { VisibleWindow } from "./lightCurvePlotMath";
import type { LightCurveHistoryState, ResolvedLightCurvePlotOptions } from "./lightCurvePlotTypes";
import { getActiveLength } from "./lightCurvePlotBuffer";

/** Every stored sample, or the newest ones in the live view. Samples are stored in time order. */
export function getVisibleWindowInfo(
  state: LightCurveHistoryState,
  opts: ResolvedLightCurvePlotOptions,
): VisibleWindow {
  const end = getActiveLength(state);
  const shown = Math.max(2, Math.floor(opts.liveWindowSamples));
  const start = opts.trackingMode === "live" ? Math.max(0, end - shown) : 0;
  if (end === 0) return { start, end, timeDomain: null };
  const tMin = state.t[state.startIndex + start]!;
  const latest = state.t[state.startIndex + end - 1]!;
  return { start, end, timeDomain: { tMin, tMax: latest > tMin ? latest : tMin + 1 } };
}
