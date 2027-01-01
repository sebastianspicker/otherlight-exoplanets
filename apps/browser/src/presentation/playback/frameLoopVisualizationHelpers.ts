/**
 * Shared visualization helpers: state init, plot setters, flux/history sampling.
 */
import type { LabScene } from "./labSceneTypes";
import type { FixedPreviewKey, FixedPreviewPresentation } from "./fixedPreviewCache";
import type { ChromaticOverlay } from "./chromaticOverlay";
import type { ComputedWindow } from "./transitWindow";
import type { FluxComponents, SimulationFrame } from "../../domain/simulation/frames";
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveMarker,
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
  LightCurveWindowOverlay,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";
import { scaleFluxForDisplay } from "../../application/runtime/displayFlux";
import type { NoiseState } from "../../application/runtime/noise";
import type { buildSceneDidacticOverlay } from "./visualizationDidactics";
import { pushCappedOverlayPoint } from "./visualizationDidactics";
import { componentFluxes } from "./visualizationSignals";

export type FrameLoopVisualizationState = {
  t: number;
  lastValidFrame?: SimulationFrame | null;
  lastFluxForPlot: number;
  displayFluxScale: number;
  fixedPreviewKey?: FixedPreviewKey;
  fixedPreviewPresentation?: FixedPreviewPresentation;
  previewGeneration?: number;
  /** Time window of the computed curve and the transit in it. */
  computedWindow?: ComputedWindow;
  chromaticOverlay?: ChromaticOverlay;
  fixedPlotYRange?: { lo: number; hi: number };
  fixedPlotYRangeMode?: string | null;
  noise: NoiseState;
  physicalHistory?: LightCurveOverlayPoint[];
  measuredHistory?: LightCurveOverlayPoint[];
  /** Noise-envelope points reused across frames instead of reallocated. */
  noiseEnvelope?: { upper: LightCurveOverlayPoint[]; lower: LightCurveOverlayPoint[] };
  componentBaselineHistory?: LightCurveOverlayPoint[];
  componentTransitHistory?: LightCurveOverlayPoint[];
  componentScatterHistory?: LightCurveOverlayPoint[];
  comparisonCurveSeries?: LightCurveOverlaySeries[];
  comparisonInset?: LightCurveComparisonInset;
  comparisonGhosts?: SceneGhostGeometry[];
  comparisonBadges?: LightCurveBadge[];
  /** Radius of planet B over planet A while the A/B curves are shown. */
  comparisonRadiusRatio?: number;
  /** Set for each frame while a guided lab is open. */
  labScene?: LabScene;
};

export type VisualizationSetters = {
  setOverlaySeries: (series: LightCurveOverlaySeries[]) => void;
  setWindowOverlays: (overlays: LightCurveWindowOverlay[]) => void;
  setMarkers: (markers: LightCurveMarker[]) => void;
  setBadges: (badges: LightCurveBadge[]) => void;
  setComparisonInset: (inset?: LightCurveComparisonInset) => void;
  setSceneOverlay: (overlay: ReturnType<typeof buildSceneDidacticOverlay> | undefined) => void;
};

const HISTORY_SAMPLE_CAP = 900;

function historyArray<T>(history: T[] | undefined): T[] {
  return history ?? [];
}

function optionalComparisonValue<T>(value: T | null | undefined): T | undefined {
  return value ?? undefined;
}

function initializeHistoryState(state: FrameLoopVisualizationState): void {
  state.physicalHistory = historyArray(state.physicalHistory);
  state.measuredHistory = historyArray(state.measuredHistory);
  state.componentBaselineHistory = historyArray(state.componentBaselineHistory);
  state.componentTransitHistory = historyArray(state.componentTransitHistory);
  state.componentScatterHistory = historyArray(state.componentScatterHistory);
}

function initializeComparisonState(state: FrameLoopVisualizationState): void {
  state.comparisonCurveSeries = optionalComparisonValue(state.comparisonCurveSeries);
  state.comparisonInset = optionalComparisonValue(state.comparisonInset);
  state.comparisonGhosts = optionalComparisonValue(state.comparisonGhosts);
  state.comparisonBadges = optionalComparisonValue(state.comparisonBadges);
}

export function initializeVisualizationState(state: FrameLoopVisualizationState): void {
  initializeHistoryState(state);
  initializeComparisonState(state);
}

export function setPlotOverlaySeries(plot: LightCurvePlot, series: LightCurveOverlaySeries[]): void {
  plot.setOverlaySeries?.(series);
}

export function setPlotWindowOverlays(plot: LightCurvePlot, overlays: LightCurveWindowOverlay[]): void {
  plot.setWindowOverlays?.(overlays);
}

export function setPlotMarkers(plot: LightCurvePlot, markers: LightCurveMarker[]): void {
  plot.setMarkers?.(markers);
}

export function setPlotBadges(plot: LightCurvePlot, badges: LightCurveBadge[]): void {
  plot.setBadges?.(badges);
}

export function setPlotComparisonInset(plot: LightCurvePlot, inset?: LightCurveComparisonInset): void {
  plot.setComparisonInset?.(inset);
}

function setSceneDidacticOverlayForRenderer(
  renderer: Canvas2DRenderer,
  overlay: ReturnType<typeof buildSceneDidacticOverlay> | undefined,
): void {
  renderer.setDidacticOverlay?.(overlay);
}

export function resolveDisplayFlux(
  candidate: number,
  fallback: number,
  lastFluxForPlot: number,
  opts?: { preferLastFinite?: boolean },
): number {
  if (Number.isFinite(candidate)) return candidate;
  if (opts?.preferLastFinite !== false && Number.isFinite(lastFluxForPlot)) return lastFluxForPlot;
  return fallback;
}

/** Adds a sample; a non-finite flux reaches the plot as an observing gap. */
export function pushPlotSample(plot: LightCurvePlot, flux: number, tSec: number): void {
  plot.push(flux, tSec);
}

export function displayFluxFromStep(step: SimulationFrame, displayFluxScale: number): number {
  const displayFlux = step.debug?.displayFluxValue;
  return displayFlux !== undefined && Number.isFinite(displayFlux)
    ? displayFlux
    : scaleFluxForDisplay(step.flux.total, displayFluxScale);
}

function pushHistoryPoint(
  history: LightCurveOverlayPoint[] | undefined,
  sample: LightCurveOverlayPoint,
): void {
  pushCappedOverlayPoint(history ?? [], sample, HISTORY_SAMPLE_CAP);
}

function pushMeasuredHistorySample(
  state: FrameLoopVisualizationState,
  tSec: number,
  measuredFlux: number | undefined,
): void {
  // Undefined means "not sampled"; NaN is an observing gap and stays in the history as one.
  if (measuredFlux !== undefined) pushHistoryPoint(state.measuredHistory, { t: tSec, flux: measuredFlux });
}

function pushComponentHistorySamples(
  state: FrameLoopVisualizationState,
  components: FluxComponents,
  tSec: number,
): void {
  const [baseline, transit, scatter] = componentFluxes(components, state.displayFluxScale);
  pushHistoryPoint(state.componentBaselineHistory, { t: tSec, flux: baseline });
  pushHistoryPoint(state.componentTransitHistory, { t: tSec, flux: transit });
  pushHistoryPoint(state.componentScatterHistory, { t: tSec, flux: scatter });
}

export function pushHistorySamples(
  state: FrameLoopVisualizationState,
  step: SimulationFrame,
  tSec: number,
  measuredFlux?: number,
): void {
  const physicalFlux = displayFluxFromStep(step, state.displayFluxScale);
  const components = step.renderSignals.fluxComponents;
  pushHistoryPoint(state.physicalHistory, { t: tSec, flux: physicalFlux });
  pushMeasuredHistorySample(state, tSec, measuredFlux);
  pushComponentHistorySamples(state, components, tSec);
}

/** Empties every overlay history, e.g. when the plot trace starts over. */
export function clearHistorySamples(state: FrameLoopVisualizationState): void {
  state.physicalHistory = [];
  state.measuredHistory = [];
  state.componentBaselineHistory = [];
  state.componentTransitHistory = [];
  state.componentScatterHistory = [];
}

/** Drops overlay-history samples later than `tSec`, e.g. before resuming from a backward seek. */
export function truncateHistorySamplesAfter(state: FrameLoopVisualizationState, tSec: number): void {
  const keep = (history: LightCurveOverlayPoint[] | undefined) =>
    history?.filter((sample) => sample.t <= tSec);
  state.physicalHistory = keep(state.physicalHistory);
  state.measuredHistory = keep(state.measuredHistory);
  state.componentBaselineHistory = keep(state.componentBaselineHistory);
  state.componentTransitHistory = keep(state.componentTransitHistory);
  state.componentScatterHistory = keep(state.componentScatterHistory);
}

export function buildVisualizationSetters(
  plot: LightCurvePlot,
  renderer: Canvas2DRenderer,
): VisualizationSetters {
  return {
    setOverlaySeries: (series) => setPlotOverlaySeries(plot, series),
    setWindowOverlays: (overlays) => setPlotWindowOverlays(plot, overlays),
    setMarkers: (markers) => setPlotMarkers(plot, markers),
    setBadges: (badges) => setPlotBadges(plot, badges),
    setComparisonInset: (inset) => setPlotComparisonInset(plot, inset),
    setSceneOverlay: (overlay) => setSceneDidacticOverlayForRenderer(renderer, overlay),
  };
}
