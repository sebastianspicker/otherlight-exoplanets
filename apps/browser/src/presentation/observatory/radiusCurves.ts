/**
 * Owns the drawn A/B light curves: when they are computed, for which window, and when they go away.
 * Only `Compare` writes a comparison into the lesson record; everything here is display.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { invalidateFixedPreview } from "../playback/fixedPreviewCache";
import type { LightCurveOverlayPoint } from "../render/lightCurve/lightCurvePlotTypes";
import { isLabProductModeActive } from "../scenario/scenarioFlow";
import type { UiRefs } from "../shell/refs";
import type { ObservatoryState } from "./observatoryNavigation";
import { radiusCurveSeries, sampleModelCurve, sampleRadiusCurve } from "./observatoryComparison";

const BOTH_COMPUTED = "Both curves are computed Education previews. B is not saved in the workspace.";
export const COMPARE_INVITATION =
  "Press Compare to compute the curve of model B. B is not saved in the workspace.";
/** Above this model B waits for Compare, so that choosing a scenario does not stall. */
const AUTOMATIC_LIMIT_MS = 600;

type ModelACurve = {
  params: BrowserScenarioDraft;
  startSec: number;
  samples: LightCurveOverlayPoint[];
  costMs: number;
};

type RadiusCurvesDeps = {
  state: ObservatoryState;
  refs: UiRefs;
  seekToTime: (timeSec: number, options?: { resetNoise?: boolean }) => void;
  invalidate: () => void;
  signal: AbortSignal;
  /** A comparison is being computed. */
  isBusy: () => boolean;
  chosenRadiusKm: () => number;
  renderEstimates: (params: BrowserScenarioDraft, radiusKm: number) => void;
  announce: (summary: string) => void;
  onAutomaticRun: () => void;
};

export function createRadiusCurves(deps: RadiusCurvesDeps) {
  const { state, refs, announce } = deps;
  let published = false;
  /** The learner cleared the comparison of this model; it stays cleared until the model changes. */
  let dismissed: BrowserScenarioDraft | undefined;
  let curveA: ModelACurve | undefined;
  let automaticRun: ReturnType<typeof setTimeout> | undefined;
  deps.signal.addEventListener("abort", () => clearTimeout(automaticRun));

  const areShown = (): boolean =>
    state.comparisonCurveSeries?.some((series) => series.id === "radius-a") ?? false;

  /** Model A changes only with the scenario, so its curve is computed once per window. */
  function modelACurve(): ModelACurve | undefined {
    const { params, computedWindow } = state;
    if (!computedWindow) return undefined;
    if (curveA?.params === params && curveA.startSec === computedWindow.startSec) return curveA;
    const begin = performance.now();
    const samples = sampleModelCurve(params, computedWindow);
    curveA = { params, startSec: computedWindow.startSec, samples, costMs: performance.now() - begin };
    return curveA;
  }

  /** Computes both curves for the window on screen, without touching time, fields or texts. */
  function drawCurves(radiusKm: number): boolean {
    const window = state.computedWindow;
    const a = modelACurve();
    if (!a || !window) return false;
    const samplesB = sampleRadiusCurve(state.params, radiusKm, window);
    state.comparisonCurveSeries = radiusCurveSeries(state.params, radiusKm, a.samples, samplesB);
    state.comparisonRadiusRatio = (radiusKm * 1000) / state.params.planet.r;
    published = true;
    return true;
  }

  /** Draws the curve of B at once; the time stays where it is unless `centre` asks for mid-transit. */
  function show(radiusKm: number, centre: boolean): boolean {
    if (!drawCurves(radiusKm)) return false;
    const { params, computedWindow } = state;
    dismissed = undefined;
    deps.renderEstimates(params, radiusKm);
    announce(BOTH_COMPUTED);
    if (centre && computedWindow?.track) {
      deps.seekToTime(computedWindow.track.centreSec, { resetNoise: false });
    } else deps.invalidate();
    return true;
  }

  const isSlow = (): boolean => (modelACurve()?.costMs ?? Infinity) > AUTOMATIC_LIMIT_MS;

  /** The curves belong to one window; when another transit is on screen they are computed for it. */
  function followWindow(): void {
    const window = state.computedWindow;
    const first = state.comparisonCurveSeries?.find(({ id }) => id === "radius-a")?.samples[0];
    if (deps.isBusy() || !window || !first || Math.abs(first.t - window.startSec) < 1) return;
    const radiusKm = ((state.comparisonRadiusRatio ?? 1) * state.params.planet.r) / 1000;
    if (isSlow() || !drawCurves(radiusKm)) {
      dismissed = state.params;
      removeCurves();
      announce(COMPARE_INVITATION);
    }
    deps.invalidate();
  }

  /** The simulation opens on a computed A/B transit. Lesson records and other comparisons are left alone. */
  function mayShowAutomatically(): boolean {
    return (
      !deps.isBusy() &&
      !state.running &&
      !state.comparisonCurveSeries &&
      dismissed !== state.params &&
      state.computedWindow?.track !== undefined &&
      (refs.plotTrackingMode?.value ?? "fixed") === "fixed" &&
      !isLabProductModeActive(refs)
    );
  }

  function scheduleAutomaticRun(): void {
    if (automaticRun !== undefined || !mayShowAutomatically()) return;
    automaticRun = setTimeout(() => {
      automaticRun = undefined;
      if (deps.signal.aborted || !mayShowAutomatically()) return;
      if (isSlow() || !show(deps.chosenRadiusKm(), true)) {
        dismissed = state.params;
        announce(COMPARE_INVITATION);
        if (state.computedWindow?.track) deps.seekToTime(state.computedWindow.track.centreSec);
      }
      deps.onAutomaticRun();
    }, 0);
  }

  /** Guided labs start without the A/B curves, which would answer their questions. */
  function hideInLab(): void {
    if (!areShown() || state.didacticsRuntime?.latestComparison) return;
    removeCurves();
    deps.invalidate();
  }

  function removeCurves(): void {
    published = false;
    state.comparisonCurveSeries = undefined;
    state.comparisonRadiusRatio = undefined;
    invalidateFixedPreview(state);
  }

  /** Another lesson or a scenario comparison takes the A/B curves away; their window and texts go too. */
  function dropReplaced(): boolean {
    if (!published || deps.isBusy() || areShown()) return false;
    published = false;
    announce(COMPARE_INVITATION);
    state.comparisonRadiusRatio = undefined;
    if (state.comparisonCurveSeries) return true;
    state.fixedPlotYRange = undefined;
    invalidateFixedPreview(state);
    deps.invalidate();
    return true;
  }

  return {
    areShown,
    show,
    followWindow,
    scheduleAutomaticRun,
    hideInLab,
    dropReplaced,
    costMs: (): number => modelACurve()?.costMs ?? 0,
    markPublished(): void {
      published = true;
      dismissed = undefined;
    },
    dismiss(): void {
      dismissed = state.params;
      removeCurves();
    },
  };
}
