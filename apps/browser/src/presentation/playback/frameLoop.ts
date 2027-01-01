/**
 * Creates the animation frame loop controller.
 */
import { ChromaticOverlay } from "./chromaticOverlay";
import type { UiRefs } from "../shell/refs";
import { setRunningState } from "./actions";
import { readPlotTrackingMode } from "../scenario/inputs";
import { frameForContext } from "./frameLoopFrame";
import { resetSimTimeAndLCForContext, seekToTimeForContext } from "./frameLoopResetSeek";
import { sampleFluxForPlotForContext } from "./frameLoopSampleFlux";
import type {
  FrameLoopContext,
  FrameLoopControllerApi,
  FrameLoopDeps,
  FrameLoopState,
  SampleFluxForPlot,
} from "./frameLoopControllerTypes";
import { applyDynamicVisualizationState } from "./frameLoopDynamicVisualization";
import { initializeVisualizationState } from "./frameLoopVisualizationHelpers";

export type { FrameLoopDeps, FrameLoopState } from "./frameLoopControllerTypes";

/**
 * Runs the dynamic overlay step without letting its failure stop the primary frame. A recurring
 * failure writes the live-region warning and logs once per distinct message instead of every frame.
 */
export function createDynamicVisualizationGuard(
  refs: UiRefs,
  state: FrameLoopState,
): (args: Parameters<typeof applyDynamicVisualizationState>[0]) => string | undefined {
  let failure: string | undefined;
  return (args) => {
    try {
      applyDynamicVisualizationState(args);
      if (failure !== undefined) {
        failure = undefined;
        // The next status check restores the UI warning the failure text replaced.
        state.lastUiWarning = undefined;
      }
      return undefined;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message !== failure) {
        failure = message;
        console.warn("[frameLoop] dynamic visualization error, continuing primary frame:", error);
      }
      const warning = `Visualization overlay failed: ${message}`;
      if (refs.warnVal && refs.warnVal.textContent !== warning) refs.warnVal.textContent = warning;
      return warning;
    }
  };
}

export function createFrameLoopController(deps: FrameLoopDeps): FrameLoopControllerApi {
  const { refs, state } = deps;
  let disposed = false;
  let rafId: number | null = null;

  initializeVisualizationState(state);
  const overlayWarning = typeof document === "undefined" ? undefined : document.createElement("span");
  if (overlayWarning) {
    overlayWarning.setAttribute("role", "status");
    overlayWarning.id = "chromaticOverlayWarning";
    overlayWarning.className = "runtime-warning";
    refs.warnVal?.after(overlayWarning);
  }
  if (deps.chromaticSampler)
    state.chromaticOverlay = new ChromaticOverlay(deps.chromaticSampler, deps.plot, (message) => {
      if (overlayWarning) overlayWarning.textContent = message;
    });
  if (typeof document !== "undefined" && document.hidden) state.chromaticOverlay?.suspend(true);
  function configureOverlay(): void {
    state.labScene = deps.labScene?.();
    state.chromaticOverlay?.configure(deps.getSimulation(), deps.getParams(), deps.isBinaryModeActive());
  }

  const applyDynamicVisualizationStateSafely = createDynamicVisualizationGuard(refs, state);

  function requestFrame(): void {
    if (disposed || rafId !== null || (typeof document !== "undefined" && document.hidden)) return;
    rafId = requestAnimationFrame(frame);
  }

  function queueNextFrame(): void {
    if (!state.running) return;
    requestFrame();
  }

  function dispose(): void {
    disposed = true;
    state.chromaticOverlay?.dispose();
    overlayWarning?.remove();
    if (rafId !== null) cancelAnimationFrame(rafId);
    rafId = null;
  }

  function setRunning(next: boolean): void {
    const uiState = setRunningState(next, refs.btnStart);
    state.running = uiState.running;
    state.last = uiState.last;
    if (state.running) {
      requestFrame();
    } else if (rafId !== null) {
      // One more frame at the time shown, for the readers that lag during playback (summaries for
      // screen readers). Time no longer advances in it.
      cancelAnimationFrame(rafId);
      rafId = null;
      requestFrame();
    }
  }

  function play(): void {
    const window = state.computedWindow;
    const inSimulation = window && !deps.isLabActive?.();
    if (inSimulation && readPlotTrackingMode(refs.plotTrackingMode) === "fixed") {
      if (state.t < window.startSec || state.t >= window.endSec) state.t = window.startSec;
    }
    setRunning(true);
  }

  function scrubTo(tSec: number): void {
    if (!Number.isFinite(tSec)) return;
    if (state.running) setRunning(false);
    // The last moment of a window is the first of the next one, which would replace the plot.
    const window = state.computedWindow;
    const last = window ? window.endSec - 1e-4 * (window.endSec - window.startSec) : tSec;
    state.t = Math.min(tSec, last);
    requestFrame();
  }

  const sampleFluxForPlot: SampleFluxForPlot = (
    simulation,
    params,
    plotMode,
    tSec,
    dtSec,
    noiseState = state.noise.noiseState,
    stepAtTime,
  ) => sampleFluxForPlotForContext(ctx, simulation, params, plotMode, tSec, dtSec, noiseState, stepAtTime);

  function resetSimTimeAndLC(opts: { resetNoise?: boolean } = {}): void {
    configureOverlay();
    resetSimTimeAndLCForContext(ctx, opts);
    // A paused loop draws nothing by itself, so the old curve and sky would stay on screen.
    requestFrame();
  }

  function seekToTime(targetSec: number, opts: { resetNoise?: boolean } = {}): void {
    configureOverlay();
    seekToTimeForContext(ctx, targetSec, opts);
    requestFrame();
  }

  function frame(now: number): void {
    if (disposed) return;
    rafId = null;
    configureOverlay();
    frameForContext(ctx, now);
  }

  const onVisibilityChange = (): void => {
    state.chromaticOverlay?.suspend(document.hidden);
    if (document.hidden) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      return;
    }
    state.last = performance.now();
    requestFrame();
  };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibilityChange);

  const ctx: FrameLoopContext = {
    ...deps,
    applyDynamicVisualizationStateSafely,
    queueNextFrame,
    sampleFluxForPlot,
    setRunning,
  };

  function disposeController(): void {
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibilityChange);
    dispose();
  }

  return {
    frame,
    start: requestFrame,
    dispose: disposeController,
    setRunning,
    play,
    scrubTo,
    resetSimTimeAndLC,
    seekToTime,
    invalidate: requestFrame,
  };
}
