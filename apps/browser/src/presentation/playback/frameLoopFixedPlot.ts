/**
 * Fixed-window light-curve preview rebuild and Y-range handling.
 */
import { fixedPreviewKey } from "./fixedPreviewCache";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import { createInstrumentNoiseState } from "../../domain/photometry/instrumentNoise";
import { getInstrumentCfgFromPhotometry, type NoiseState } from "../../application/runtime/noise";
import { nextTransitStep } from "../../application/runtime/lessonEventTiming";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import {
  buildGapWindowOverlays,
  buildLightCurveMarkers,
  buildMeasurementBadges,
  buildSceneDidacticOverlay,
  componentOverlaySeriesFromSamples,
} from "./visualizationDidactics";
import {
  finitePositive,
  FIXED_PLOT_MIN_HALF_WINDOW_SEC,
  FIXED_PLOT_SAMPLE_COUNT,
} from "./frameLoopSamplingConfig";
import { buildEpochGhosts } from "./frameLoopDynamicVisualization";
import {
  buildVisualizationSetters,
  type FrameLoopVisualizationState,
  pushPlotSample,
} from "./frameLoopVisualizationHelpers";
import type { FluxComponents } from "../../domain/simulation/frames";
import { sampleFluxComponents } from "../../domain/simulation/v4";
import { displayFluxValueForConfig } from "../../domain/simulation/v4/binaryBaseline";
import type { SampledFlux } from "./frameLoopControllerTypes";

export function clearFixedComparisonRange(state: FrameLoopVisualizationState, plot: LightCurvePlot): void {
  state.fixedPlotYRange = undefined;
  state.fixedPlotYRangeMode = null;
  plot.setOptions({ manualYRange: undefined });
}

function deriveFixedPlotWindow(
  step0: SimulationFrame,
  params: BrowserScenarioDraft,
): { startSec: number; endSec: number } {
  const timing = step0.timing;
  const centreSec = finiteOr(timing?.planetTransitCenterSec, step0.tObsSec);
  const durationSec = fixedPlotDurationSec(timing);
  const eventExtentSec = fixedPlotEventExtentSec(timing, centreSec);
  const cadenceSec = finitePositive(params.star.photometry?.cadenceSec) ?? 60;
  const halfWindowSec = Math.max(
    FIXED_PLOT_MIN_HALF_WINDOW_SEC,
    cadenceSec * 256,
    durationSec * 6,
    eventExtentSec + durationSec * 2,
  );
  return { startSec: centreSec - halfWindowSec, endSec: centreSec + halfWindowSec };
}

function finitePositiveOrZero(value: unknown): number {
  return finitePositive(value) ?? 0;
}

function finiteOr(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? (value as number) : fallback;
}

function fixedPlotDurationSec(timing: SimulationFrame["timing"]): number {
  return Math.max(
    finitePositiveOrZero(timing?.planetTransitDurationSec),
    finitePositiveOrZero(timing?.moonTransitDurationSec),
  );
}

/** Largest distance of a contact from the window centre. */
function fixedPlotEventExtentSec(timing: SimulationFrame["timing"], centreSec: number): number {
  const contacts = [
    timing?.planetIngressSec,
    timing?.planetEgressSec,
    timing?.moonIngressSec,
    timing?.moonEgressSec,
  ];
  return Math.max(...contacts.map((contactSec) => Math.abs(finiteOr(contactSec, centreSec) - centreSec)));
}

/** The frame the preview is built around: the current one, or a later one while the planet is behind the star. */
function previewAnchorStep(simulation: AppSimulationRuntime, current: SimulationFrame): SimulationFrame {
  if (current.timing?.planetTransitCenterSec !== undefined) return current;
  return nextTransitStep(simulation, current) ?? current;
}

export function rebuildFixedPlot(args: {
  simulation: AppSimulationRuntime;
  params: BrowserScenarioDraft;
  plotMode: string;
  state: FrameLoopVisualizationState;
  plot: LightCurvePlot;
  renderer: Canvas2DRenderer;
  sampleFluxForPlot: (
    simulation: AppSimulationRuntime,
    params: BrowserScenarioDraft,
    plotMode: string,
    tSec: number,
    dtSec: number,
    noiseState?: NoiseState["noiseState"],
    stepAtTime?: SampledFlux,
  ) => number;
  step0?: SimulationFrame;
  clampSmearedFlux?: boolean;
}): void {
  const { simulation, params, plotMode, state, plot, renderer, sampleFluxForPlot, step0 } = args;
  state.fixedPreviewKey = undefined;
  state.fixedPreviewPresentation = undefined;
  if (state.fixedPlotYRangeMode && state.fixedPlotYRangeMode !== plotMode) {
    clearFixedComparisonRange(state, plot);
  }

  const anchorStep = previewAnchorStep(simulation, step0 ?? simulation.step(0));
  const focusedSamples = state.comparisonCurveSeries?.find((series) => series.id === "radius-a")?.samples;
  const { startSec, endSec } = focusedSamples?.length
    ? { startSec: focusedSamples[0].t, endSec: focusedSamples[focusedSamples.length - 1].t }
    : deriveFixedPlotWindow(anchorStep, params);
  const sampleCount = Math.max(32, FIXED_PLOT_SAMPLE_COUNT);
  const spanSec = Math.max(1, endSec - startSec);
  const previewNoiseState = createInstrumentNoiseState(state.noise.noiseSeed);
  const previewSamples: Array<{ flux: number; tSec: number }> = [];
  const physicalPreview: LightCurveOverlayPoint[] = [];
  const measuredPreview: LightCurveOverlayPoint[] = [];
  const componentPreview: Array<{ t: number; components: FluxComponents }> = [];
  const times: number[] = [];
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;

  const config = simulation.getConfig();
  plot.clear();
  for (let i = 0; i < sampleCount; i++) {
    const frac = sampleCount === 1 ? 0 : i / (sampleCount - 1);
    const tSec = startSec + frac * spanSec;
    const dtSec = i === 0 ? 0 : spanSec / Math.max(1, sampleCount - 1);
    const components = sampleFluxComponents(simulation, tSec);
    const physicalFlux = displayFluxValueForConfig(config, components.total);
    const measuredFlux = sampleFluxForPlot(simulation, params, "measured", tSec, dtSec, previewNoiseState, {
      tObsSec: tSec,
      flux: components,
    });
    const fluxForPlot = plotMode === "measured" ? measuredFlux : physicalFlux;
    if (Number.isFinite(fluxForPlot)) {
      lo = Math.min(lo, fluxForPlot);
      hi = Math.max(hi, fluxForPlot);
    }
    previewSamples.push({ flux: fluxForPlot, tSec });
    physicalPreview.push({ t: tSec, flux: physicalFlux });
    measuredPreview.push({ t: tSec, flux: measuredFlux });
    componentPreview.push({ t: tSec, components });
    times.push(tSec);
  }

  // A constant preview keeps the automatic range: scaling to rounding noise would show false structure.
  if (!state.fixedPlotYRange && hi - lo > 1e-9) {
    const span = Math.max(1e-6, hi - lo);
    const pad = Math.max(1e-6, span * 0.02);
    state.fixedPlotYRange = { lo: lo - pad, hi: hi + pad };
    state.fixedPlotYRangeMode = plotMode;
  }

  plot.setOptions({ manualYRange: state.fixedPlotYRange });
  for (const sample of previewSamples) pushPlotSample(plot, sample.flux, sample.tSec);

  const overlaySeries: LightCurveOverlaySeries[] = [];
  overlaySeries.push(
    ...(plotMode === "measured"
      ? [
          {
            id: "physical-truth-fixed",
            label: "physical truth",
            color: "#4cc9f0",
            style: "dashed",
            alpha: 0.9,
            samples: physicalPreview,
          } satisfies LightCurveOverlaySeries,
        ]
      : measuredPreview.length > 0
        ? [
            {
              id: "measured-trace-fixed",
              label: "measured trace",
              color: "#ffb703",
              style: "dashed",
              alpha: 0.82,
              samples: measuredPreview,
            } satisfies LightCurveOverlaySeries,
          ]
        : []),
  );
  overlaySeries.push(...componentOverlaySeriesFromSamples(componentPreview, state.displayFluxScale));
  state.fixedPreviewPresentation = { anchorStep, times, overlaySeries };
  if (state.chromaticOverlay) state.chromaticOverlay.compose(overlaySeries, times, true);
  refreshFixedPlotPresentation({ simulation, params, state, plot, renderer });
  state.fixedPreviewKey = fixedPreviewKey(simulation, params, plotMode, state, args.clampSmearedFlux);
}

/** Refreshes time-dependent annotations and comparisons without sampling another preview. */
export function refreshFixedPlotPresentation(args: {
  simulation: AppSimulationRuntime;
  params: BrowserScenarioDraft;
  state: FrameLoopVisualizationState;
  plot: LightCurvePlot;
  renderer: Canvas2DRenderer;
}): void {
  const { simulation, params, state, plot, renderer } = args;
  const preview = state.fixedPreviewPresentation;
  if (!preview) return;
  const { anchorStep, times } = preview;
  const currentStep = state.lastValidFrame ?? anchorStep;
  const setters = buildVisualizationSetters(plot, renderer);
  const { radiusComparison, overlaySeries } = fixedPresentationSeries(state, preview.overlaySeries);
  const badges = fixedPreviewBadges(params, state, currentStep);
  if (state.chromaticOverlay) state.chromaticOverlay.updateBase(overlaySeries);
  else setters.setOverlaySeries(overlaySeries);
  setters.setWindowOverlays(
    buildGapWindowOverlays(getInstrumentCfgFromPhotometry(params.star.photometry)?.observer, {
      startSec: times[0],
      endSec: times[times.length - 1],
    }),
  );
  setters.setBadges(badges);
  setters.setMarkers(radiusComparison ? [] : buildLightCurveMarkers(anchorStep));
  setters.setComparisonInset(state.comparisonInset);
  setters.setSceneOverlay(
    radiusComparison
      ? { ghosts: state.comparisonGhosts }
      : buildSceneDidacticOverlay({
          params,
          step: currentStep,
          tSec: state.t,
          ghosts: [...(state.comparisonGhosts ?? []), ...buildEpochGhosts(simulation, params, state.t)],
          extraBadges: badges,
        }),
  );
}

function fixedPresentationSeries(
  state: FrameLoopVisualizationState,
  previewSeries: LightCurveOverlaySeries[],
): { radiusComparison: boolean; overlaySeries: LightCurveOverlaySeries[] } {
  const comparisonSeries = state.comparisonCurveSeries ?? [];
  const radiusComparison = comparisonSeries.some((series) => series.id === "radius-a");
  return {
    radiusComparison,
    overlaySeries: radiusComparison ? [...comparisonSeries] : [...previewSeries, ...comparisonSeries],
  };
}

function fixedPreviewBadges(
  params: BrowserScenarioDraft,
  state: FrameLoopVisualizationState,
  step: SimulationFrame,
) {
  const badges = [...buildMeasurementBadges(params, step, state.t), ...(state.comparisonBadges ?? [])];
  if (state.chromaticOverlay?.hasBands()) badges.push({ label: "chromatic lane", color: "#ffb703" });
  return badges;
}
