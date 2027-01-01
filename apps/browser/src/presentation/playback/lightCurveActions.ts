/**
 * Wires the light-curve toolbar actions.
 */
import { downloadBlob } from "../shell/download";
import {
  invalidateFixedPreview,
  type FixedPreviewKey,
  type FixedPreviewPresentation,
} from "./fixedPreviewCache";
import { csvHeader } from "../shell/csvHeader";
import type { ChromaticOverlay } from "./chromaticOverlay";
import type { LightCurvePlot } from "../render/lightCurve/lightCurvePlot";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";

/** Every overlay history the dynamic visualization redraws next to the primary trace. */
const OVERLAY_HISTORY_KEYS = [
  "physicalHistory",
  "measuredHistory",
  "componentBaselineHistory",
  "componentTransitHistory",
  "componentScatterHistory",
] as const;

type OverlayHistoryKey = (typeof OVERLAY_HISTORY_KEYS)[number];
type OverlayHistories = Partial<Record<OverlayHistoryKey, LightCurveOverlayPoint[]>>;

type LightCurveActionState = OverlayHistories & {
  fixedPreviewKey?: FixedPreviewKey;
  fixedPreviewPresentation?: FixedPreviewPresentation;
  previewGeneration?: number;
  chromaticOverlay?: ChromaticOverlay;
  lastPlotTrackingMode?: string | null;
  comparisonCurveSeries?: LightCurveOverlaySeries[];
  displayFluxTitle: string;
  noise: { noiseSeed: number };
  lastPlottedT: number;
  lastPlotMode: string | null;
  fixedPlotYRange?: { lo: number; hi: number };
  fixedPlotYRangeMode?: string | null;
};

type BootstrapLightCurveActionDeps = {
  plot: LightCurvePlot;
  state: LightCurveActionState;
  clearButton: HTMLButtonElement;
  undoButton: HTMLButtonElement | null;
  exportButton: HTMLButtonElement | null;
  plotMode: HTMLSelectElement | null;
  invalidate: () => void;
  setStatus: (message: string) => void;
  /** Where the numbers come from, for the first lines of the file. */
  provenance: () => string[];
  signal: AbortSignal;
};

export function wireBootstrapLightCurveActions(deps: BootstrapLightCurveActionDeps): void {
  const { plot, state, clearButton, undoButton, exportButton, plotMode, invalidate, setStatus, signal } =
    deps;
  let clearedLightCurve: ReturnType<LightCurvePlot["createHistorySnapshot"]> | null = null;
  let clearedMetadata:
    | {
        key?: FixedPreviewKey;
        presentation?: FixedPreviewPresentation;
        generation?: number;
        mode: string | null;
        tracking?: string | null;
        range?: { lo: number; hi: number };
        rangeMode?: string | null;
        overlay?: ReturnType<ChromaticOverlay["snapshot"]>;
        histories: OverlayHistories;
      }
    | undefined;
  const options = { signal };

  clearButton.addEventListener(
    "click",
    () => {
      const snapshot = plot.createHistorySnapshot();
      // Clearing an already empty plot keeps a still-valid undo instead of replacing it with nothing.
      const keepPending =
        snapshot.flux.length === 0 &&
        clearedLightCurve !== null &&
        clearedMetadata?.generation === state.previewGeneration;
      if (!keepPending) {
        clearedLightCurve = snapshot;
        clearedMetadata = {
          key: state.fixedPreviewKey,
          presentation: state.fixedPreviewPresentation,
          mode: state.lastPlotMode,
          tracking: state.lastPlotTrackingMode,
          range: state.fixedPlotYRange,
          rangeMode: state.fixedPlotYRangeMode,
          overlay: state.chromaticOverlay?.snapshot(),
          histories: takeOverlayHistories(state),
        };
      }
      invalidateFixedPreview(state);
      state.fixedPreviewPresentation = undefined;
      if (clearedMetadata) clearedMetadata.generation = state.previewGeneration;
      state.chromaticOverlay?.clear();
      plot.clear();
      plot.setOptions({ manualYRange: undefined });
      state.lastPlottedT = Number.NaN;
      state.lastPlotMode = null;
      state.fixedPlotYRange = undefined;
      state.fixedPlotYRangeMode = null;
      if (undoButton) undoButton.hidden = !clearedLightCurve || clearedLightCurve.flux.length === 0;
      const summary = document.getElementById("lcSummary");
      if (summary) summary.textContent = "Light-curve history cleared. Use Undo clear to restore it.";
      setStatus("Light-curve history cleared. Undo is available until another clear.");
      invalidate();
    },
    options,
  );

  undoButton?.addEventListener(
    "click",
    () => {
      if (!clearedLightCurve) return;
      if (!clearedMetadata || clearedMetadata.generation !== state.previewGeneration) {
        clearedLightCurve = null;
        clearedMetadata = undefined;
        undoButton.hidden = true;
        setStatus("Cleared history expired after the simulation changed.");
        return;
      }
      plot.restoreHistorySnapshot(clearedLightCurve);
      {
        state.fixedPreviewKey = clearedMetadata.key
          ? { ...clearedMetadata.key, generation: state.previewGeneration ?? 0 }
          : undefined;
        state.fixedPreviewPresentation = clearedMetadata.presentation;
        state.lastPlotMode = clearedMetadata.mode;
        state.lastPlotTrackingMode = clearedMetadata.tracking;
        state.fixedPlotYRange = clearedMetadata.range;
        state.fixedPlotYRangeMode = clearedMetadata.rangeMode;
        plot.setOptions({ manualYRange: clearedMetadata.range });
        if (clearedMetadata.overlay) state.chromaticOverlay?.restore(clearedMetadata.overlay);
        Object.assign(state, clearedMetadata.histories);
      }
      clearedMetadata = undefined;
      plot.draw();
      clearedLightCurve = null;
      undoButton.hidden = true;
      const summary = plot.getAccessibleSnapshot();
      const summaryEl = document.getElementById("lcSummary");
      if (summaryEl) {
        summaryEl.textContent = `${summary.sampleCount} restored light-curve samples. The active series is ${plotMode?.value === "measured" ? "measured" : "physical"} flux.`;
      }
      setStatus("Light-curve history restored.");
      // The undo button has just been hidden with the focus on it.
      clearButton.focus();
      invalidate();
    },
    options,
  );

  exportButton?.addEventListener(
    "click",
    () => {
      const snapshot = plot.getAccessibleSnapshot();
      if (snapshot.sampleCount === 0) {
        setStatus("No light-curve samples are available to export.");
        return;
      }
      const series = plotMode?.value === "measured" ? "measured" : "physical";
      const curves = state.comparisonCurveSeries ?? [];
      const curveB = curves.length === 2 ? curves[1] : undefined;
      const header = csvHeader([
        ...deps.provenance(),
        "Time: seconds from the epoch of the model",
        `Flux: ${state.displayFluxTitle}, ${series}`,
        ...(series === "measured" ? [`Noise seed: ${state.noise.noiseSeed}`] : []),
        ...(curveB
          ? [`flux_b: computed curve ${curveB.label}, interpolated linearly to the times of the first curve`]
          : []),
      ]);
      const csv = plot.buildCsv(curveB?.samples);
      downloadCsv(header + csv, series);
      setStatus(
        `${snapshot.sampleCount} samples of the ${series} fluxexported as CSV.${curveB ? ` Curve B has a value in ${rowsWithLastColumn(csv)} of them.` : ""}`,
      );
    },
    options,
  );
}

/** Data rows whose last column is filled; curve B can cover less time than the plot. */
const rowsWithLastColumn = (csv: string): number =>
  csv
    .trim()
    .split("\n")
    .slice(1)
    .filter((row) => !row.trimEnd().endsWith(",")).length;

/** Detaches the overlay histories for undo and leaves empty ones behind. */
function takeOverlayHistories(state: OverlayHistories): OverlayHistories {
  const taken: OverlayHistories = {};
  for (const key of OVERLAY_HISTORY_KEYS) {
    taken[key] = state[key];
    state[key] = [];
  }
  return taken;
}

function downloadCsv(csv: string, series: "measured" | "physical"): void {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  downloadBlob(blob, `transit-light-curve-${series}.csv`);
}
