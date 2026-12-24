/**
 * Live animation-frame orchestration for the frame-loop controller.
 */
import { fixedPreviewKey, matchesFixedPreview, invalidateFixedPreview } from "./fixedPreviewCache";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import { computeFrameDt, readTimeSpeed } from "./actions";
import type { FrameLoopContext, FrameSampleResult, PlotModes } from "./frameLoopControllerTypes";
import {
  drawStepAndReadouts,
  readCurrentPlotModes,
  rebuildFixedPlotSafely,
  recordDynamicPlotSample,
  readPreviewOptions,
  reportStep,
  setRuntimeStatusWarning,
  setWarningText,
  trySimulationStep,
  warnNoisePipelineOnce,
} from "./frameLoopControllerShared";
import { clearFixedComparisonRange, refreshFixedPlotPresentation } from "./frameLoopFixedPlot";
import {
  clearHistorySamples,
  displayFluxFromStep,
  pushPlotSample,
  pushHistorySamples,
} from "./frameLoopVisualizationHelpers";
import { leavesWindow } from "./transitWindow";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";

const advanceFrameTime = (ctx: FrameLoopContext, now: number): number => {
  const dtReal = computeFrameDt(now, ctx.state.last);
  ctx.state.last = now;
  const speed = readTimeSpeed(ctx.refs.timeSpeed, ctx.refs.timeSpeedVal, ctx.refs.timeSpeedMultiplier);
  const dtSim = ctx.state.running ? dtReal * speed : 0;
  if (ctx.state.running) ctx.state.t += dtSim;
  if (ctx.state.running) stopAtWindowEnd(ctx);
  return dtSim;
};

/** The simulation plays one transit; guided labs run on, since lessons can need several. */
function stopAtWindowEnd(ctx: FrameLoopContext): void {
  const window = ctx.state.computedWindow;
  if (!window || ctx.isLabActive?.() || readCurrentPlotModes(ctx).trackingMode !== "fixed") return;
  if (ctx.state.t < window.endSec) return;
  ctx.state.t = window.endSec;
  ctx.setRunning(false);
  ctx.onWindowEnd?.();
}

const frameStep = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  dtSim: number,
): SimulationFrame | undefined => {
  const attempt = trySimulationStep(ctx, simulation, ctx.state.t);
  if (attempt.ok) {
    setRuntimeStatusWarning(ctx, simulation, params, true, true);
    return attempt.step;
  }

  if (ctx.state.running) {
    ctx.state.t -= dtSim;
  }
  ctx.setRunning(false);
  setWarningText(ctx, `Simulation unavailable: ${attempt.errorMessage}`);
  return undefined;
};

const resetFramePlotIfModeChanged = (ctx: FrameLoopContext, modes: PlotModes): void => {
  if (modes.trackingMode === "fixed") return;
  const trackingChanged = modes.trackingMode !== ctx.state.lastPlotTrackingMode;
  // A plot-mode switch starts a new series: appending would mix physical and measured flux in one trace.
  const plotModeChanged = ctx.state.lastPlotMode !== null && modes.plotMode !== ctx.state.lastPlotMode;
  if (!trackingChanged && !plotModeChanged) return;
  invalidateFixedPreview(ctx.state);
  clearFixedComparisonRange(ctx.state, ctx.plot);
  ctx.plot.clear();
  clearHistorySamples(ctx.state);
  ctx.state.lastPlottedT = Number.NaN;
  ctx.state.lastPlotMode = null;
};

const shouldRebuildFixedFramePlot = (
  ctx: FrameLoopContext,
  modes: PlotModes,
  step: SimulationFrame,
): boolean => {
  if (modes.trackingMode !== "fixed") return false;
  const window = ctx.state.computedWindow;
  if (window && ctx.isLabActive?.() && leavesWindow(window, step)) {
    invalidateFixedPreview(ctx.state);
  }
  const key = fixedPreviewKey(
    ctx.getSimulation(),
    ctx.getParams(),
    modes.plotMode,
    ctx.state,
    readPreviewOptions(ctx),
  );
  if (matchesFixedPreview(ctx.state.fixedPreviewFailedKey, key)) return false;
  return ctx.state.lastPlotTrackingMode !== "fixed" || !matchesFixedPreview(ctx.state.fixedPreviewKey, key);
};

const shouldSampleFrame = (ctx: FrameLoopContext, modes: PlotModes): boolean => {
  return (
    modes.trackingMode !== "fixed" &&
    (!Number.isFinite(ctx.state.lastPlottedT) ||
      ctx.state.t !== ctx.state.lastPlottedT ||
      modes.plotMode !== ctx.state.lastPlotMode)
  );
};

const sampleFramePlot = (
  ctx: FrameLoopContext,
  args: {
    simulation: AppSimulationRuntime;
    params: BrowserScenarioDraft;
    modes: PlotModes;
    step: SimulationFrame;
    dtSim: number;
  },
): FrameSampleResult => {
  const { simulation, params, modes, step, dtSim } = args;
  const shouldSample = shouldSampleFrame(ctx, modes);
  // The computed plot takes no samples; its readout then shows the flux of the step itself.
  const lastFlux =
    modes.trackingMode === "fixed"
      ? displayFluxFromStep(step, ctx.state.displayFluxScale)
      : ctx.state.lastFluxForPlot;
  if (!shouldSample) return { fluxForPlot: lastFlux, shouldSample };

  try {
    const fluxForPlot = ctx.sampleFluxForPlot(
      simulation,
      params,
      modes.plotMode,
      ctx.state.t,
      dtSim,
      ctx.state.noise.noiseState,
      step,
    );
    recordDynamicPlotSample(ctx, step, modes.plotMode, modes.trackingMode, fluxForPlot);
    return { fluxForPlot, shouldSample };
  } catch (noiseErr) {
    warnNoisePipelineOnce(noiseErr);
    const fluxForPlot = displayFluxFromStep(step, ctx.state.displayFluxScale);
    pushPlotSample(ctx.plot, fluxForPlot, ctx.state.t);
    pushHistorySamples(ctx.state, step, ctx.state.t, undefined);
    ctx.state.lastPlottedT = ctx.state.t;
    ctx.state.lastPlotMode = modes.plotMode;
    ctx.state.lastPlotTrackingMode = modes.trackingMode;
    ctx.state.lastFluxForPlot = fluxForPlot;
    return { fluxForPlot, shouldSample };
  }
};

const applyDynamicVisualizationForFrame = (
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  modes: PlotModes,
  step: SimulationFrame,
): void => {
  if (modes.trackingMode === "fixed") return;
  ctx.applyDynamicVisualizationStateSafely({
    simulation,
    params,
    step,
    plotMode: modes.plotMode,
    state: ctx.state,
    plot: ctx.plot,
    renderer: ctx.renderer,
  });
};

function refreshFixedFramePresentation(
  ctx: FrameLoopContext,
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
): void {
  try {
    refreshFixedPlotPresentation({
      simulation,
      params,
      state: ctx.state,
      plot: ctx.plot,
      renderer: ctx.renderer,
    });
  } catch (error) {
    setWarningText(ctx, `Visualization overlay failed: ${String(error)}`);
  }
}

/** A drawing failure stops playback with a message instead of silently ending the frame loop. */
function drawFrameSafely(
  ctx: FrameLoopContext,
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  plotMode: string,
  fluxForPlot: number,
): void {
  try {
    drawStepAndReadouts(ctx, params, step, plotMode, fluxForPlot);
  } catch (error) {
    ctx.setRunning(false);
    setWarningText(ctx, `Drawing failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function frameForContext(ctx: FrameLoopContext, now: number): void {
  const simulation = ctx.getSimulation();
  const params = ctx.getParams();
  const dtSim = advanceFrameTime(ctx, now);
  const modes = readCurrentPlotModes(ctx);
  const step = frameStep(ctx, simulation, params, dtSim);

  if (!step) {
    const lastValidFrame = ctx.state.lastValidFrame;
    if (lastValidFrame) {
      drawFrameSafely(ctx, params, lastValidFrame, modes.plotMode, ctx.state.lastFluxForPlot);
    }
    ctx.queueNextFrame();
    return;
  }

  resetFramePlotIfModeChanged(ctx, modes);
  if (shouldRebuildFixedFramePlot(ctx, modes, step)) {
    rebuildFixedPlotSafely(ctx, simulation, params, modes.plotMode, step);
  } else if (modes.trackingMode === "fixed") {
    refreshFixedFramePresentation(ctx, simulation, params);
  }

  const sample = sampleFramePlot(ctx, { simulation, params, modes, step, dtSim });
  applyDynamicVisualizationForFrame(ctx, simulation, params, modes, step);
  drawFrameSafely(ctx, params, step, modes.plotMode, sample.fluxForPlot);
  // A fixed preview takes no plot samples, but lessons and the transit history still follow the time.
  if (sample.shouldSample || (modes.trackingMode === "fixed" && ctx.state.t !== ctx.state.lastReportedT))
    reportStep(ctx, step);
  ctx.queueNextFrame();
}
