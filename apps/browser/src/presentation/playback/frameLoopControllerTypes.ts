/**
 * Shared frame-loop controller types used by reset/seek/frame orchestration.
 */
import type { LabScene } from "./labSceneTypes";
import type { ChromaticSampler } from "../../application/runtime/chromaticSampler";
import type { FixedPreviewKey, FixedPreviewPresentation } from "./fixedPreviewCache";
import type { ChromaticOverlay } from "./chromaticOverlay";
import type { ComputedWindow } from "./transitWindow";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import type { ApplyDynamicVisualizationStateArgs } from "./frameLoopDynamicVisualization";
import type { NoiseState } from "../../application/runtime/noise";
import type { TransitHistoryState } from "../../application/runtime/transitHistory";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import type { BinaryLabState } from "../../domain/education/binaryLab";
import type { Canvas2DRenderer } from "../render/sky/canvas2d";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";
import type { UiRefs } from "../shell/refs";

export type FrameLoopState = {
  running: boolean;
  t: number;
  last: number;
  lastPlottedT: number;
  /** Time of the last frame handed to lessons and the transit history. */
  lastReportedT?: number;
  lastPlotMode: string | null;
  lastPlotTrackingMode: string | null;
  lastFluxForPlot: number;
  lastValidFrame: SimulationFrame | null;
  /** Last automatic warning text written to the status line, so frames write only on change. */
  lastUiWarning?: string;
  displayFluxScale: number;
  displayFluxTitle: string;
  fixedPreviewKey?: FixedPreviewKey;
  /** Inputs whose fixed-preview rebuild failed; the frame loop does not retry them every frame. */
  fixedPreviewFailedKey?: FixedPreviewKey;
  fixedPreviewPresentation?: FixedPreviewPresentation;
  previewGeneration?: number;
  /** Time window of the computed curve and the transit in it. */
  computedWindow?: ComputedWindow;
  /** Set for each frame while a guided lab is open. */
  labScene?: LabScene;
  chromaticOverlay?: ChromaticOverlay;
  fixedPlotYRange?: { lo: number; hi: number };
  fixedPlotYRangeMode?: string | null;
  noise: NoiseState;
  transitHistory: TransitHistoryState;
  physicalHistory: LightCurveOverlayPoint[];
  measuredHistory: LightCurveOverlayPoint[];
  componentBaselineHistory: LightCurveOverlayPoint[];
  componentTransitHistory: LightCurveOverlayPoint[];
  componentScatterHistory: LightCurveOverlayPoint[];
  comparisonCurveSeries?: LightCurveOverlaySeries[];
  comparisonInset?: LightCurveComparisonInset;
  comparisonGhosts?: SceneGhostGeometry[];
  comparisonBadges?: LightCurveBadge[];
  /** Radius of planet B over planet A while the A/B curves are shown. */
  comparisonRadiusRatio?: number;
};

export type FrameLoopDeps = {
  chromaticSampler?: ChromaticSampler;
  refs: UiRefs;
  renderer: Canvas2DRenderer;
  plot: LightCurvePlot;
  state: FrameLoopState;
  getSimulation: () => AppSimulationRuntime;
  getParams: () => BrowserScenarioDraft;
  getBinaryLabState: () => BinaryLabState;
  isBinaryModeActive: () => boolean;
  uiWarningText: (p: BrowserScenarioDraft) => string | undefined;
  onSampleStep: (step: SimulationFrame, tSec: number) => void;
  renderOcPanel: () => void;
  /** Whether a guided lab is open, which reveals the curve only as time passes. */
  isLabActive?: () => boolean;
  /** What the open lab phase lets the figures show; undefined outside a guided lab. */
  labScene?: () => LabScene | undefined;
  /** Playback stopped at the end of the plotted window. */
  onWindowEnd?: () => void;
};

export type FrameLoopControllerApi = {
  frame: (now: number) => void;
  start: () => void;
  dispose: () => void;
  setRunning: (next: boolean) => void;
  /** Starts playback; in the simulation it begins inside the plotted window. */
  play: () => void;
  /** Moves to a time inside the plotted window without computing the curve again. */
  scrubTo: (tSec: number) => void;
  resetSimTimeAndLC: (opts?: { resetNoise?: boolean }) => void;
  seekToTime: (targetSec: number, opts?: { resetNoise?: boolean }) => void;
  invalidate: () => void;
};

/** What a plot sample needs of a step: a full frame, or only its flux. */
export type SampledFlux = Pick<SimulationFrame, "tObsSec" | "debug"> & {
  flux: { total: number; transitFactor?: number };
};

export type SampleFluxForPlot = (
  simulation: AppSimulationRuntime,
  params: BrowserScenarioDraft,
  plotMode: string,
  tSec: number,
  dtSec: number,
  noiseState?: NoiseState["noiseState"],
  stepAtTime?: SampledFlux,
) => number;

export type FrameLoopContext = FrameLoopDeps & {
  applyDynamicVisualizationStateSafely: (args: ApplyDynamicVisualizationStateArgs) => string | undefined;
  queueNextFrame: () => void;
  sampleFluxForPlot: SampleFluxForPlot;
  setRunning: (next: boolean) => void;
};

export type PlotModes = {
  plotMode: string;
  trackingMode: string;
};

export type StepAttempt = { ok: true; step: SimulationFrame } | { ok: false; errorMessage: string };

export type FrameSampleResult = {
  fluxForPlot: number;
  shouldSample: boolean;
};
