/**
 * Stores the bounded light-curve sample history, in time order.
 */
import type { LightCurveHistoryState, LightCurveSample } from "./lightCurvePlotTypes";

export function createLightCurveHistoryState(capacity: number): LightCurveHistoryState {
  return {
    capacity: Math.max(10, Math.floor(Number.isFinite(capacity) ? capacity : 2000)),
    flux: [],
    t: [],
    startIndex: 0,
  };
}

export function getActiveLength(state: LightCurveHistoryState): number {
  return state.flux.length - state.startIndex;
}

/**
 * Appends a sample. A non-finite flux is an observing gap: one marker per gap keeps the trace from
 * bridging it. A sample without a time has no place on the axis and is dropped.
 */
export function pushLightCurveSample(state: LightCurveHistoryState, sample: LightCurveSample): void {
  if (!Number.isFinite(sample.t)) return;
  // Viewport windows and the trace assume time order. A sample earlier than the latest one (a
  // backward seek) restarts the trace from there.
  dropSamplesAfter(state, sample.t);
  const isGap = !Number.isFinite(sample.flux);
  if (isGap && !(getActiveLength(state) > 0 && Number.isFinite(state.flux[state.flux.length - 1]))) return;
  state.flux.push(isGap ? Number.NaN : sample.flux);
  state.t.push(sample.t);
  trimToCapacity(state);
}

function dropSamplesAfter(state: LightCurveHistoryState, tSec: number): void {
  let end = state.flux.length;
  while (end > state.startIndex && state.t[end - 1] > tSec) end--;
  state.flux.length = end;
  state.t.length = end;
}

export function clearLightCurveHistory(state: LightCurveHistoryState): void {
  state.flux = [];
  state.t = [];
  state.startIndex = 0;
}

function trimToCapacity(state: LightCurveHistoryState): void {
  const overflow = getActiveLength(state) - state.capacity;
  if (overflow <= 0) return;
  state.startIndex += overflow;
  // Compact rarely: slicing on every push would copy the whole history each frame.
  if (state.startIndex < 1024 && state.startIndex * 2 < state.flux.length) return;
  state.flux = state.flux.slice(state.startIndex);
  state.t = state.t.slice(state.startIndex);
  state.startIndex = 0;
}
