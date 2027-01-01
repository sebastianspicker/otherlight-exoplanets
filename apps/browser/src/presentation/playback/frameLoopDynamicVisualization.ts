/**
 * Dynamic (scrolling) light-curve overlays, badges, ghosts, and scene didactics.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { resolveOrbitElements } from "../../domain/simulation/orbits";
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveBadge,
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";
import { getInstrumentCfgFromPhotometry } from "../../application/runtime/noise";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import {
  buildGapWindowOverlays,
  buildLightCurveMarkers,
  buildMeasurementBadges,
  buildSceneDidacticOverlay,
  createGhostGeometry,
  estimateMeasurementSigma,
} from "./visualizationDidactics";
import { finitePositive } from "./frameLoopSamplingConfig";
import { COMPONENT_SERIES_STYLES } from "./visualizationSignals";
import { buildVisualizationSetters, type FrameLoopVisualizationState } from "./frameLoopVisualizationHelpers";

type DynamicBandOverlayResult = {
  series: LightCurveOverlaySeries[];
  hasChromaticLane: boolean;
};

function shouldShowEpochGhost(params: BrowserScenarioDraft): boolean {
  return Boolean(
    params.dynamics?.exomoonTimingShape?.enabled ||
      params.star.photometry?.spotEvolution?.enabled ||
      params.star.photometry?.stellarSurface?.enabled,
  );
}

export function buildEpochGhosts(
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  tSec: number,
): SceneGhostGeometry[] {
  if (!shouldShowEpochGhost(params)) return [];
  let periodSec: number | undefined;
  try {
    periodSec = finitePositive(resolveOrbitElements(params.planet.orbit, tSec, "planet.orbit").period);
  } catch {
    // Fail-open: no resolvable period means no next-epoch ghost; the main frame still renders.
    periodSec = undefined;
  }
  if (!(periodSec && periodSec > 0)) return [];
  try {
    const geometry =
      simulation.occulterGeometryAt?.(tSec + periodSec) ??
      simulation.step(tSec + periodSec).renderSignals.occulterGeometry;
    return [createGhostGeometry("next epoch", geometry, "#a9b2c3")];
  } catch {
    // Fail-open: the ghost is a decoration; a failed look-ahead step must not break the frame.
    return [];
  }
}

/** Rewrites `target` as `source` shifted by `offset`, reusing its point objects across frames. */
function fillShifted(
  target: LightCurveOverlayPoint[],
  source: LightCurveOverlayPoint[],
  offset: number,
): LightCurveOverlayPoint[] {
  target.length = source.length;
  for (let index = 0; index < source.length; index += 1) {
    const point = (target[index] ??= { t: 0, flux: 0 });
    point.t = source[index].t;
    point.flux = source[index].flux + offset;
  }
  return target;
}

function buildNoiseEnvelopeSeries(
  state: FrameLoopVisualizationState,
  measuredHistory: LightCurveOverlayPoint[],
  sigma: number | undefined,
): LightCurveOverlaySeries[] {
  if (!(Number.isFinite(sigma) && (sigma as number) > 0 && measuredHistory.length > 0)) return [];
  state.noiseEnvelope ??= { upper: [], lower: [] };
  const upper = fillShifted(state.noiseEnvelope.upper, measuredHistory, sigma as number);
  const lower = fillShifted(state.noiseEnvelope.lower, measuredHistory, -(sigma as number));
  return [
    {
      id: "noise-upper",
      label: "noise envelope",
      color: "#ffb703",
      style: "dotted",
      alpha: 0.4,
      includeInLegend: true,
      samples: upper,
    },
    {
      id: "noise-lower",
      label: "noise envelope",
      color: "#ffb703",
      style: "dotted",
      alpha: 0.4,
      includeInLegend: false,
      samples: lower,
    },
  ];
}

// The plot only reads overlay samples while drawing, so live histories are passed without copying.
function modeOverlaySeries(
  plotMode: string,
  physicalHistory: LightCurveOverlayPoint[],
  measuredHistory: LightCurveOverlayPoint[],
): LightCurveOverlaySeries[] {
  if (plotMode === "measured" && physicalHistory.length > 0) {
    return [
      {
        id: "physical-truth",
        label: "physical truth",
        color: "#4cc9f0",
        style: "dashed",
        alpha: 0.85,
        samples: physicalHistory,
      },
    ];
  }

  if (plotMode !== "measured" && measuredHistory.length > 0) {
    return [
      {
        id: "measured-trace",
        label: "measured trace",
        color: "#ffb703",
        style: "dashed",
        alpha: 0.8,
        samples: measuredHistory,
      },
    ];
  }

  return [];
}

function dynamicComponentSeries(state: FrameLoopVisualizationState): LightCurveOverlaySeries[] {
  if ((state.componentBaselineHistory?.length ?? 0) <= 1) return [];
  const histories = [
    state.componentBaselineHistory,
    state.componentTransitHistory,
    state.componentScatterHistory,
  ];
  return COMPONENT_SERIES_STYLES.map((style, index) => ({
    ...style,
    id: `dynamic-${style.id}`,
    samples: histories[index] ?? [],
  }));
}

function dynamicHistoryRange(
  physicalHistory: LightCurveOverlayPoint[],
): { startSec: number; endSec: number } | undefined {
  if (physicalHistory.length <= 1) return undefined;
  return { startSec: physicalHistory[0].t, endSec: physicalHistory[physicalHistory.length - 1].t };
}

function sampleTimesForRange(range: { startSec: number; endSec: number }, sampleCount: number): number[] {
  const spanSec = Math.max(1, range.endSec - range.startSec);
  return Array.from(
    { length: sampleCount },
    (_, index) => range.startSec + (index / Math.max(1, sampleCount - 1)) * spanSec,
  );
}

function dynamicOverlaySeries(args: {
  params: BrowserScenarioDraft;
  plotMode: string;
  state: FrameLoopVisualizationState;
  physicalHistory: LightCurveOverlayPoint[];
  measuredHistory: LightCurveOverlayPoint[];
  range: { startSec: number; endSec: number } | undefined;
}): DynamicBandOverlayResult {
  const overlaySeries: LightCurveOverlaySeries[] = [
    ...modeOverlaySeries(args.plotMode, args.physicalHistory, args.measuredHistory),
    ...dynamicComponentSeries(args.state),
    ...buildNoiseEnvelopeSeries(
      args.state,
      args.measuredHistory,
      estimateMeasurementSigma(args.params, args.state.t),
    ),
    ...(args.state.comparisonCurveSeries ?? []),
  ];
  return { series: overlaySeries, hasChromaticLane: args.state.chromaticOverlay?.hasBands() ?? false };
}

function dynamicBadges(
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  state: FrameLoopVisualizationState,
  hasChromaticLane: boolean,
): LightCurveBadge[] {
  const badges = [...buildMeasurementBadges(params, step, state.t), ...(state.comparisonBadges ?? [])];
  if (hasChromaticLane && !badges.some((badge) => badge.label === "chromatic lane")) {
    badges.push({ label: "chromatic lane", color: "#ffb703" });
  }
  return badges;
}

function dynamicSceneGhosts(
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  state: FrameLoopVisualizationState,
): SceneGhostGeometry[] {
  const ghosts = state.comparisonGhosts ?? [];
  return state.labScene ? ghosts : [...ghosts, ...buildEpochGhosts(simulation, params, state.t)];
}

export type ApplyDynamicVisualizationStateArgs = {
  simulation: AppSimulationRuntime;
  params: BrowserScenarioDraft;
  step: SimulationFrame;
  plotMode: string;
  state: FrameLoopVisualizationState;
  plot: LightCurvePlot;
  renderer: Canvas2DRenderer;
};

export function applyDynamicVisualizationState(args: ApplyDynamicVisualizationStateArgs): void {
  const { simulation, params, step, plotMode, state, plot, renderer } = args;
  const setters = buildVisualizationSetters(plot, renderer);
  const physicalHistory = state.physicalHistory ?? [];
  const measuredHistory = state.measuredHistory ?? [];
  const range = dynamicHistoryRange(physicalHistory);
  const overlays = dynamicOverlaySeries({ params, plotMode, state, physicalHistory, measuredHistory, range });
  const badges = dynamicBadges(params, step, state, overlays.hasChromaticLane);

  const times = range ? sampleTimesForRange(range, Math.min(96, Math.max(24, physicalHistory.length))) : [];
  if (state.chromaticOverlay) state.chromaticOverlay.compose(overlays.series, times, false);
  else setters.setOverlaySeries(overlays.series);
  setters.setWindowOverlays(
    buildGapWindowOverlays(getInstrumentCfgFromPhotometry(params.star.photometry)?.observer, range),
  );
  setters.setBadges(badges);
  setters.setMarkers(buildLightCurveMarkers(step));
  setters.setComparisonInset(state.comparisonInset);
  setters.setSceneOverlay(
    buildSceneDidacticOverlay({
      params,
      step,
      tSec: state.t,
      ghosts: dynamicSceneGhosts(simulation, params, state),
      extraBadges: badges,
      lab: state.labScene,
    }),
  );
}
