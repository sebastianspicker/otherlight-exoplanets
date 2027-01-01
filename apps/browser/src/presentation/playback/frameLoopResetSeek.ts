/**
 * Reset and seek orchestration for the frame-loop controller.
 */
import { invalidateFixedPreview } from "./fixedPreviewCache";
import { setText } from "../shell/dom";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { resetInstrumentNoiseState } from "../../domain/photometry/instrumentNoise";
import type { SimulationFrame } from "../../domain/simulation/frames";
import { resetNoiseState } from "./actions";
import type { FrameLoopContext } from "./frameLoopControllerTypes";
import {
  clearNoiseErrorLogged,
  drawStepAndReadouts,
  readCurrentPlotModes,
  rebuildFixedPlotSafely,
  recordDynamicPlotSample,
  reportStep,
  resetDynamicPlotIfTrackingChanged,
  setRuntimeStatusWarning,
  setWarningText,
  trySimulationStep,
} from "./frameLoopControllerShared";
import { clearFixedComparisonRange } from "./frameLoopFixedPlot";
import {
  clearHistorySamples,
  displayFluxFromStep,
  pushPlotSample,
  pushHistorySamples,
  resolveDisplayFlux,
  setPlotBadges,
  setPlotComparisonInset,
  setPlotMarkers,
  setPlotOverlaySeries,
  setPlotWindowOverlays,
  truncateHistorySamplesAfter,
} from "./frameLoopVisualizationHelpers";
import {
  formatTransitHistorySummary,
  resetTransitHistoryState,
} from "../../application/runtime/transitHistory";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";

const resetTimelineState = (ctx: FrameLoopContext): void => {
  const { refs, renderer, plot, state } = ctx;
  invalidateFixedPreview(state);
  ctx.setRunning(false);
  clearNoiseErrorLogged();
  state.t = 0;
  // The window belongs to the model that computed it.
  state.computedWindow = undefined;
  state.lastValidFrame = null;
  renderer.invalidateSceneScale();
  state.lastPlottedT = Number.NaN;
  state.lastPlotMode = null;
  state.lastPlotTrackingMode = null;
  clearHistorySamples(state);
  plot.clear();
  // The fixed y-range is always auto-derived from the previous preview; a new scenario must rescale.
  clearFixedComparisonRange(state, plot);
  plot.setOptions({ title: state.displayFluxTitle });
  setPlotOverlaySeries(plot, []);
  setPlotWindowOverlays(plot, []);
  setPlotMarkers(plot, []);
  setPlotBadges(plot, []);
  setPlotComparisonInset(plot, state.comparisonInset);
  state.last = performance.now();
  state.transitHistory = resetTransitHistoryState(state.transitHistory);
  if (refs.timingHistoryVal)
    refs.timingHistoryVal.textContent = formatTransitHistorySummary(state.transitHistory);
  ctx.renderOcPanel();
};

const applyNoiseReset = (ctx: FrameLoopContext, resetNoise: boolean): void => {
  if (resetNoise) {
    ctx.state.noise = resetNoiseState(ctx.state.noise);
    return;
  }
  resetInstrumentNoiseState(ctx.state.noise.noiseState, {
    resetRng: false,
    seed: ctx.state.noise.noiseSeed,
  });
};

const resetFixedPlot = (
  ctx: FrameLoopContext,
  args: {
    simulation: AppSimulationRuntime;
    params: BrowserScenarioDraft;
    plotMode: string;
    step0: SimulationFrame;
  },
): void => {
  const { simulation, params, plotMode, step0 } = args;
  rebuildFixedPlotSafely(ctx, simulation, params, plotMode, step0);
};

const resetDynamicPlot = (
  ctx: FrameLoopContext,
  args: {
    simulation: AppSimulationRuntime;
    params: BrowserScenarioDraft;
    plotMode: string;
    trackingMode: string;
    step0: SimulationFrame;
    flux0: number;
  },
): void => {
  const { simulation, params, plotMode, trackingMode, step0, flux0 } = args;
  clearFixedComparisonRange(ctx.state, ctx.plot);
  // Not finite inside an observing gap, which the plot shows as one.
  pushPlotSample(ctx.plot, flux0, 0);
  pushHistorySamples(ctx.state, step0, 0, plotMode === "measured" ? flux0 : undefined);
  ctx.state.lastPlottedT = 0;
  ctx.state.lastPlotMode = plotMode;
  ctx.state.lastPlotTrackingMode = trackingMode;
  const dynamicWarning = ctx.applyDynamicVisualizationStateSafely({
    simulation,
    params,
    step: step0,
    plotMode,
    state: ctx.state,
    plot: ctx.plot,
    renderer: ctx.renderer,
  });
  setWarningText(ctx, dynamicWarning || "");
};

/**
 * The plotted transit starts well after time zero, where a reset would show no planet and no curve.
 * A lab opens at mid-transit, since its first questions are about the planet in front of the star.
 */
const resetTimeSec = (ctx: FrameLoopContext): number => {
  const window = ctx.state.computedWindow;
  if (window?.centreSec === undefined) return 0;
  return ctx.isLabActive?.() ? window.centreSec : window.startSec;
};

export function resetSimTimeAndLCForContext(
  ctx: FrameLoopContext,
  opts: { resetNoise?: boolean } = {},
): void {
  const simulation = ctx.getSimulation();
  const params = ctx.getParams();
  resetTimelineState(ctx);
  applyNoiseReset(ctx, opts.resetNoise ?? true);

  const { plotMode, trackingMode } = readCurrentPlotModes(ctx);
  if (trackingMode === "fixed") {
    const step = trySimulationStep(ctx, simulation, 0);
    if (step.ok) {
      resetFixedPlot(ctx, { simulation, params, plotMode, step0: step.step });
      ctx.state.t = resetTimeSec(ctx);
    }
  }
  const attempt = trySimulationStep(ctx, simulation, ctx.state.t);
  if (!attempt.ok) {
    setText(ctx.refs.tVal, ctx.state.t.toFixed(1));
    setText(ctx.refs.fluxVal, "Unavailable");
    setWarningText(ctx, `Simulation unavailable: ${attempt.errorMessage}`);
    return;
  }
  const step0 = attempt.step;
  const flux0 = ctx.sampleFluxForPlot(
    simulation,
    params,
    plotMode,
    ctx.state.t,
    0,
    ctx.state.noise.noiseState,
    step0,
  );
  const fluxDisplay0 = resolveDisplayFlux(
    flux0,
    displayFluxFromStep(step0, ctx.state.displayFluxScale),
    ctx.state.lastFluxForPlot,
    { preferLastFinite: false },
  );

  if (trackingMode !== "fixed") {
    resetDynamicPlot(ctx, { simulation, params, plotMode, trackingMode, step0, flux0 });
  }

  setText(ctx.refs.tVal, ctx.state.t.toFixed(1));
  setText(ctx.refs.fluxVal, fluxDisplay0.toFixed(6));
  ctx.state.lastFluxForPlot = fluxDisplay0;
  // Treat reset as a meaningful sample so a paused lab starts with an active phase.
  reportStep(ctx, step0);
}

const prepareSeek = (ctx: FrameLoopContext, targetSec: number, resetNoise: boolean): void => {
  ctx.setRunning(false);
  invalidateFixedPreview(ctx.state);
  ctx.state.t = targetSec;
  ctx.state.last = performance.now();
  if (resetNoise) ctx.state.noise = resetNoiseState(ctx.state.noise);
};

const seekStep = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
): SimulationFrame | undefined => {
  const attempt = trySimulationStep(ctx, simulation, ctx.state.t);
  if (!attempt.ok) {
    setWarningText(ctx, `Simulation unavailable: ${attempt.errorMessage}`);
    return undefined;
  }
  setRuntimeStatusWarning(ctx, simulation, params);
  return attempt.step;
};

const seekFixedPlot = (
  ctx: FrameLoopContext,
  args: {
    simulation: AppSimulationRuntime;
    params: BrowserScenarioDraft;
    plotMode: string;
    step: SimulationFrame;
  },
): void => {
  const { simulation, params, plotMode, step } = args;
  rebuildFixedPlotSafely(ctx, simulation, params, plotMode, step);
  ctx.state.lastFluxForPlot = displayFluxFromStep(step, ctx.state.displayFluxScale);
};

const seekDynamicPlot = (
  ctx: FrameLoopContext,
  args: {
    simulation: AppSimulationRuntime;
    params: BrowserScenarioDraft;
    plotMode: string;
    trackingMode: string;
    step: SimulationFrame;
  },
): void => {
  const { simulation, params, plotMode, trackingMode, step } = args;
  resetDynamicPlotIfTrackingChanged(ctx, trackingMode);
  // A backward seek (e.g. "Jump to event") restarts the trace there; the plot buffer truncates
  // itself on the next push, and the overlay histories must match it.
  truncateHistorySamplesAfter(ctx.state, ctx.state.t);
  const fluxForPlot = ctx.sampleFluxForPlot(
    simulation,
    params,
    plotMode,
    ctx.state.t,
    0,
    ctx.state.noise.noiseState,
    step,
  );
  recordDynamicPlotSample(ctx, step, plotMode, trackingMode, fluxForPlot);
  ctx.applyDynamicVisualizationStateSafely({
    simulation,
    params,
    step,
    plotMode,
    state: ctx.state,
    plot: ctx.plot,
    renderer: ctx.renderer,
  });
};

export function seekToTimeForContext(
  ctx: FrameLoopContext,
  targetSec: number,
  opts: { resetNoise?: boolean } = {},
): void {
  const simulation = ctx.getSimulation();
  const params = ctx.getParams();
  const { plotMode, trackingMode } = readCurrentPlotModes(ctx);
  prepareSeek(ctx, targetSec, opts.resetNoise ?? false);

  const step = seekStep(ctx, simulation, params);
  if (!step) {
    setText(ctx.refs.tVal, ctx.state.t.toFixed(1));
    setText(ctx.refs.fluxVal, "Unavailable");
    return;
  }
  if (trackingMode === "fixed") {
    seekFixedPlot(ctx, { simulation, params, plotMode, step });
  } else {
    seekDynamicPlot(ctx, { simulation, params, plotMode, trackingMode, step });
  }

  drawStepAndReadouts(ctx, params, step, plotMode, ctx.state.lastFluxForPlot);
  reportStep(ctx, step);
}
