/**
 * Fixed-window light-curve preview rebuild and Y-range handling.
 */
import { fixedPreviewKey } from "./fixedPreviewCache";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { RenderOcculterGeometry, SimulationFrame } from "../../domain/simulation/frames";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import { createInstrumentNoiseState } from "../../domain/photometry/instrumentNoise";
import { getInstrumentCfgFromPhotometry, type NoiseState } from "../../application/runtime/noise";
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
import { computeTransitWindow, wholeOrbitWindow, type ComputedWindow } from "./transitWindow";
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

/** Without a transit the window is wide enough to show slow changes. */
function windowWithoutTransit(tSec: number, params: BrowserScenarioDraft): ComputedWindow {
  const cadenceSec = finitePositive(params.star.photometry?.cadenceSec) ?? 60;
  const halfWindowSec = Math.max(FIXED_PLOT_MIN_HALF_WINDOW_SEC, cadenceSec * FIXED_PLOT_SAMPLE_COUNT);
  return { startSec: tSec - halfWindowSec, endSec: tSec + halfWindowSec };
}

/** The range of the plotted curve, widened for a comparison that reaches further. */
function rangeWithComparison(
  range: { lo: number; hi: number } | undefined,
  comparison: LightCurveOverlaySeries[] | undefined,
): { lo: number; hi: number } | undefined {
  if (!range || !comparison) return range;
  let { lo, hi } = range;
  for (const { samples } of comparison)
    for (const { flux } of samples) {
      if (flux < lo) lo = flux;
      if (flux > hi) hi = flux;
    }
  const pad = 0.02 * (hi - lo);
  return { lo: lo < range.lo ? lo - pad : range.lo, hi: hi > range.hi ? hi + pad : range.hi };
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
  /** Draws the parts of the flux next to the total. */
  showComponents?: boolean;
}): void {
  const { simulation, params, plotMode, state, plot, renderer, sampleFluxForPlot, step0 } = args;
  state.fixedPreviewKey = undefined;
  state.fixedPreviewPresentation = undefined;
  if (state.fixedPlotYRangeMode && state.fixedPlotYRangeMode !== plotMode) {
    clearFixedComparisonRange(state, plot);
  }

  const current = step0 ?? simulation.step(0);
  const window =
    (state.labScene?.wholeOrbit ? wholeOrbitWindow(simulation, current) : undefined) ??
    computeTransitWindow(simulation, params.star.r, current) ??
    windowWithoutTransit(current.tObsSec, params);
  const { startSec, endSec } = window;
  state.computedWindow = window;
  plot.setTransit?.(window.track);
  const anchorStep = window.track ? simulation.step(window.track.centreSec) : current;
  const sampleCount = window.sampleCount ?? FIXED_PLOT_SAMPLE_COUNT;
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
  // Exposure smearing multiplies the cost of a sample, so the measured trace is computed only when drawn.
  const showsMeasured =
    plotMode === "measured" || Boolean(getInstrumentCfgFromPhotometry(params.star.photometry)?.enabled);
  plot.clear();
  for (let i = 0; i < sampleCount; i++) {
    const frac = i / (sampleCount - 1);
    const tSec = startSec + frac * spanSec;
    const dtSec = i === 0 ? 0 : spanSec / (sampleCount - 1);
    const components = sampleFluxComponents(simulation, tSec);
    const physicalFlux = displayFluxValueForConfig(config, components.total);
    const measuredFlux = showsMeasured
      ? sampleFluxForPlot(simulation, params, "measured", tSec, dtSec, previewNoiseState, {
          tObsSec: tSec,
          flux: components,
        })
      : Number.NaN;
    const fluxForPlot = plotMode === "measured" ? measuredFlux : physicalFlux;
    if (Number.isFinite(fluxForPlot)) {
      lo = Math.min(lo, fluxForPlot);
      hi = Math.max(hi, fluxForPlot);
    }
    previewSamples.push({ flux: fluxForPlot, tSec });
    physicalPreview.push({ t: tSec, flux: physicalFlux });
    if (showsMeasured) measuredPreview.push({ t: tSec, flux: measuredFlux });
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
      : showsMeasured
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
  if (args.showComponents) {
    overlaySeries.push(...componentOverlaySeriesFromSamples(componentPreview, state.displayFluxScale));
  }
  state.fixedPreviewPresentation = { anchorStep, times, overlaySeries };
  if (state.chromaticOverlay) state.chromaticOverlay.compose(overlaySeries, times, true);
  refreshFixedPlotPresentation({ simulation, params, state, plot, renderer });
  state.fixedPreviewKey = fixedPreviewKey(simulation, params, plotMode, state, {
    clampSmearedFlux: args.clampSmearedFlux,
    showComponents: args.showComponents,
  });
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
  plot.setOptions({ manualYRange: rangeWithComparison(state.fixedPlotYRange, state.comparisonCurveSeries) });
  if (state.chromaticOverlay) state.chromaticOverlay.updateBase(overlaySeries);
  else setters.setOverlaySeries(overlaySeries);
  setters.setWindowOverlays(
    buildGapWindowOverlays(getInstrumentCfgFromPhotometry(params.star.photometry)?.observer, {
      startSec: times[0],
      endSec: times[times.length - 1],
    }),
  );
  setters.setBadges(badges);
  // Across a whole orbit the names of one eclipse would cover the eclipse itself.
  const wholeOrbit = state.computedWindow?.sampleCount !== undefined;
  setters.setMarkers(radiusComparison || wholeOrbit ? [] : buildLightCurveMarkers(anchorStep));
  setters.setComparisonInset(state.comparisonInset);
  setters.setSceneOverlay(
    radiusComparison
      ? { ghosts: radiusGhosts(currentStep, state.comparisonRadiusRatio) }
      : buildSceneDidacticOverlay({
          params,
          step: currentStep,
          tSec: state.t,
          ghosts: [
            ...(state.comparisonGhosts ?? []),
            ...(state.labScene ? [] : buildEpochGhosts(simulation, params, state.t)),
          ],
          lab: state.labScene,
          extraBadges: badges,
        }),
  );
}

/** The outlines of planet A and B at the planet's present place; only the radius differs. */
function radiusGhosts(step: SimulationFrame, ratio = 1): SceneGhostGeometry[] {
  type Outline = SceneGhostGeometry["geometry"][number];
  const scaled = (item: RenderOcculterGeometry, scale: number): Outline | undefined => {
    if (item.body !== "planet" || item.kind === "ring") return undefined;
    return item.kind === "circle"
      ? { ...item, radius: item.radius * scale }
      : { ...item, rx: item.rx * scale, ry: item.ry * scale };
  };
  const outline = (scale: number): Outline[] =>
    step.renderSignals.occulterGeometry
      .map((item) => scaled(item, scale))
      .filter((item): item is Outline => item !== undefined);
  return [
    { label: "A", color: "#9ddcff", geometry: outline(1) },
    { label: "B", color: "#f3cf87", geometry: outline(ratio) },
  ];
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
