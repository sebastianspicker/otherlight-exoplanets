/**
 * Shared helpers for frame-loop reset, seek, and live frame orchestration.
 */
import { offerSpeedBoost } from "./actions";
import { setText } from "../shell/dom";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import { readPlotMode, readPlotTrackingMode } from "../scenario/inputs";
import type { FrameLoopContext, PlotModes, StepAttempt } from "./frameLoopControllerTypes";
import { fixedPreviewKey } from "./fixedPreviewCache";
import { clearFixedComparisonRange, rebuildFixedPlot } from "./frameLoopFixedPlot";
import {
  displayFluxFromStep,
  pushPlotSample,
  pushHistorySamples,
  resolveDisplayFlux,
} from "./frameLoopVisualizationHelpers";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import { alignSkyWithPlot } from "./sharedAxis";
import { updateAccessibleVisualizationSummary } from "./frameLoopAccessibility";

let noiseErrorLogged = false;

export function clearNoiseErrorLogged(): void {
  noiseErrorLogged = false;
}

export function warnNoisePipelineOnce(noiseErr: unknown): void {
  if (noiseErrorLogged) return;
  noiseErrorLogged = true;
  console.warn("[frameLoop] noise pipeline error, falling back to physical flux:", noiseErr);
}

export const setWarningText = (ctx: FrameLoopContext, message: string): void => {
  if (ctx.refs.warnVal) ctx.refs.warnVal.textContent = message;
  // Frame-loop messages are transient: the next successful frame may replace them.
  ctx.state.lastUiWarning = undefined;
};

export const readCurrentPlotModes = (ctx: FrameLoopContext): PlotModes => {
  return {
    plotMode: readPlotMode(ctx.refs.plotMode),
    trackingMode: readPlotTrackingMode(ctx.refs.plotTrackingMode),
  };
};

export const trySimulationStep = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  tSec: number,
): StepAttempt => {
  try {
    const step = simulation.step(tSec);
    ctx.state.lastValidFrame = step;
    return { ok: true, step };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { ok: false, errorMessage };
  }
};

export const setRuntimeStatusWarning = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  requireStatusMessage = false,
  onlyOnChange = false,
): void => {
  const runtimeStatus = requireStatusMessage
    ? simulation.takeStatusMessage()
    : simulation.takeStatusMessage?.();
  const uiWarning = ctx.uiWarningText(params) ?? "";
  // Per-frame callers must not rewrite the live region or clobber messages from other writers.
  if (onlyOnChange && runtimeStatus === undefined && uiWarning === ctx.state.lastUiWarning) return;
  setWarningText(ctx, runtimeStatus ?? uiWarning);
  ctx.state.lastUiWarning = uiWarning;
};

export const recordDynamicPlotSample = (
  ctx: FrameLoopContext,
  step: SimulationFrame,
  plotMode: string,
  trackingMode: string,
  fluxForPlot: number,
): void => {
  pushPlotSample(ctx.plot, fluxForPlot, ctx.state.t);
  pushHistorySamples(ctx.state, step, ctx.state.t, plotMode === "measured" ? fluxForPlot : undefined);
  ctx.state.lastPlottedT = ctx.state.t;
  ctx.state.lastPlotMode = plotMode;
  ctx.state.lastPlotTrackingMode = trackingMode;
  ctx.state.lastFluxForPlot = resolveDisplayFlux(
    fluxForPlot,
    displayFluxFromStep(step, ctx.state.displayFluxScale),
    ctx.state.lastFluxForPlot,
  );
};

const updateVisibilityReadout = (element: HTMLElement | null | undefined, value: unknown): void => {
  if (!element) return;
  element.textContent = typeof value === "number" && Number.isFinite(value) ? value.toFixed(3) : "";
};

export const drawStepAndReadouts = (
  ctx: FrameLoopContext,
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  plotMode: string,
  fluxCandidate: number,
): void => {
  const { trackingMode } = readCurrentPlotModes(ctx);
  const computed = trackingMode === "fixed";
  // A comparison the learner asked for in a lab is the answer, so it is shown whole.
  const revealing = Boolean(computed && ctx.isLabActive?.() && !ctx.state.comparisonCurveSeries);
  const covered = revealing && ctx.state.labScene?.covered === true;
  ctx.plot.setOptions({
    title: ctx.state.displayFluxTitle,
    showsModelA: computed && plotMode === "physical",
  });
  ctx.plot.setCursor?.(computed && !covered ? ctx.state.t : undefined);
  ctx.plot.setReveal?.(covered ? Number.NEGATIVE_INFINITY : revealing ? ctx.state.t : undefined);
  if (!computed) ctx.plot.setTransit?.(undefined);
  ctx.plot.draw();
  alignSkyWithPlot(ctx, params, step, { trackingMode, revealing });
  if (!ctx.isBinaryModeActive() || ctx.getBinaryLabState().skyVisible) {
    ctx.renderer.drawFrame(params, step);
  }
  setText(ctx.refs.tVal, ctx.state.t.toFixed(1));
  const fluxForDisplay = resolveDisplayFlux(
    fluxCandidate,
    displayFluxFromStep(step, ctx.state.displayFluxScale),
    ctx.state.lastFluxForPlot,
  );
  setText(ctx.refs.fluxVal, covered ? "after your prediction" : fluxForDisplay.toFixed(6));
  if (ctx.refs.plotModeVal) ctx.refs.plotModeVal.textContent = plotMode;
  if (ctx.refs.nOccultersVal) ctx.refs.nOccultersVal.textContent = String(step.debug?.nOcculters ?? "");
  updateVisibilityReadout(ctx.refs.vPlanetVal, step.renderSignals.visibilityFractions.planet);
  updateVisibilityReadout(ctx.refs.vMoonVal, step.renderSignals.visibilityFractions.moon);
  updateAccessibleVisualizationSummary(ctx, params, step, { plotMode, covered });
};

export const resetDynamicPlotIfTrackingChanged = (ctx: FrameLoopContext, trackingMode: string): void => {
  clearFixedComparisonRange(ctx.state, ctx.plot);
  if (trackingMode === ctx.state.lastPlotTrackingMode) return;
  ctx.plot.clear();
  ctx.state.lastPlottedT = Number.NaN;
  ctx.state.lastPlotMode = null;
};

/** The controls that change which curves the computed preview holds. */
export const readPreviewOptions = (
  ctx: FrameLoopContext,
): { clampSmearedFlux: boolean; showComponents: boolean } => ({
  clampSmearedFlux: ctx.refs.clampSmearedFlux?.checked ?? false,
  showComponents: ctx.refs.uiModeSelect?.value === "expert",
});

/** Lessons and the transit history follow the time, also when no plot sample is taken. */
export const reportStep = (ctx: FrameLoopContext, step: SimulationFrame): void => {
  ctx.state.lastReportedT = ctx.state.t;
  ctx.onSampleStep(step, ctx.state.t);
};

/** Rebuilds the fixed preview window; a failure keeps the frame loop running and says why. */
export const rebuildFixedPlotSafely = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  plotMode: string,
  step0?: SimulationFrame,
): void => {
  try {
    rebuildFixedPlot({
      simulation,
      params,
      plotMode,
      state: ctx.state,
      plot: ctx.plot,
      renderer: ctx.renderer,
      sampleFluxForPlot: ctx.sampleFluxForPlot,
      ...readPreviewOptions(ctx),
      step0,
    });
    const window = ctx.state.computedWindow;
    if (window) offerSpeedBoost(ctx.refs, window.endSec - window.startSec);
    ctx.state.lastPlottedT = Number.NaN;
    ctx.state.lastPlotMode = plotMode;
    ctx.state.lastPlotTrackingMode = "fixed";
    // The next status check replaces a failure message left by an earlier attempt.
    if (ctx.state.fixedPreviewFailedKey) ctx.state.lastUiWarning = undefined;
    ctx.state.fixedPreviewFailedKey = undefined;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setWarningText(ctx, `Fixed preview unavailable: ${message}`);
    // Later frames skip the rebuild, so the per-frame status check must leave this message alone.
    ctx.state.lastUiWarning = ctx.uiWarningText(params) ?? "";
    const options = readPreviewOptions(ctx);
    ctx.state.fixedPreviewFailedKey = fixedPreviewKey(simulation, params, plotMode, ctx.state, options);
  }
};
