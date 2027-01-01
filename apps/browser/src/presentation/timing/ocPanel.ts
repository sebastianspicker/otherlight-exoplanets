/**
 * Creates the O-C panel controller and its history rendering.
 */
import type { UiRefs } from "../shell/refs";
import { runWithErrorHandling } from "../shell/runWithErrorHandling";
import {
  exportOcCsv,
  formatOcFitSummary,
  formatOcPanelStats,
  renderOcHistoryCanvas,
  type OcBody,
  type OcTrendMode,
  type OcUnit,
} from "./ocPlot";
import {
  formatTransitHistorySummary,
  clearTransitHistoryState,
  type TransitHistoryState,
} from "../../application/runtime/transitHistory";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { attachCanvasResizeObserver } from "../render/canvas/canvasUtil";
import { resolveOrbitElements } from "../../domain/simulation/orbits";

type BootstrapOcPanelState = {
  transitHistory: TransitHistoryState;
  params?: BrowserScenarioDraft;
};

/**
 * Planet orbital period of the active scenario. It defines the O-C epoch numbers for both
 * series: a moon crosses the star once per planet orbit, together with its planet.
 */
function ocEpochPeriodSec(params: BrowserScenarioDraft | undefined): number | undefined {
  if (!params) return undefined;
  try {
    const { period } = resolveOrbitElements(params.planet.orbit, 0, "planet.orbit");
    return Number.isFinite(period) && period > 0 ? period : undefined;
  } catch {
    // Without a resolvable period the plot falls back to recorded-event ordinals.
    return undefined;
  }
}

type BootstrapOcPanelDeps = {
  refs: UiRefs;
  state: BootstrapOcPanelState;
  warnEl: HTMLElement | null | undefined;
  getSuccessMessage: () => string;
  setStatus: (message: string) => void;
  getTimeSec: () => number;
  provenance?: () => string[];
  signal?: AbortSignal;
};

export function createBootstrapOcPanelController(deps: BootstrapOcPanelDeps): {
  renderOcPanel: () => void;
  wireOcControls: () => void;
} {
  const { refs, state, warnEl, getSuccessMessage, setStatus, getTimeSec, signal } = deps;
  const {
    ocBodySelect,
    ocCanvas,
    ocClearBtn,
    ocExportBtn,
    ocFitVal,
    ocStatsVal,
    ocTrendModeSelect,
    ocUnitSelect,
    timingHistoryVal,
  } = refs;
  const listenerOptions = signal ? { signal } : undefined;

  let ocBody: OcBody = "planet";
  let ocUnit: OcUnit = "s";
  let ocTrendMode: OcTrendMode = "raw";
  let clearedHistory: TransitHistoryState | null = null;
  let postClearHistory: TransitHistoryState | null = null;
  const undoClearBtn = document.getElementById("ocUndoClearBtn") as HTMLButtonElement | null;

  const cloneHistory = (history: TransitHistoryState): TransitHistoryState => ({
    maxEvents: history.maxEvents,
    planet: { ...history.planet, events: history.planet.events.map((event) => ({ ...event })) },
    moon: { ...history.moon, events: history.moon.events.map((event) => ({ ...event })) },
  });

  const ocOptions = () => ({
    unit: ocUnit,
    trendMode: ocTrendMode,
    periodSec: ocEpochPeriodSec(state.params),
  });

  // A timeline reset replaces the history object and new transits append to it; either makes the snapshot stale.
  const discardStaleUndo = (): void => {
    if (!clearedHistory || !postClearHistory) return;
    const stale =
      state.transitHistory !== postClearHistory ||
      postClearHistory.planet.events.length > 0 ||
      postClearHistory.moon.events.length > 0;
    if (!stale) return;
    clearedHistory = null;
    postClearHistory = null;
    if (undoClearBtn) undoClearBtn.hidden = true;
  };

  const renderOcPanel = (): void => {
    discardStaleUndo();
    const options = ocOptions();
    renderOcHistoryCanvas(ocCanvas, state.transitHistory, ocBody, options);
    if (ocStatsVal) ocStatsVal.textContent = formatOcPanelStats(state.transitHistory, ocBody, options);
    if (ocFitVal) ocFitVal.textContent = formatOcFitSummary(state.transitHistory, ocBody, options);
  };

  const wireOcControls = (): void => {
    if (ocCanvas) {
      // The plot is first drawn inside a closed section, where the canvas has no size.
      const detach = attachCanvasResizeObserver(ocCanvas, renderOcPanel);
      signal?.addEventListener("abort", detach, { once: true });
    }
    if (ocBodySelect) {
      ocBody = ocBodySelect.value === "moon" ? "moon" : "planet";
      ocBodySelect.addEventListener(
        "change",
        () => {
          ocBody = ocBodySelect.value === "moon" ? "moon" : "planet";
          renderOcPanel();
        },
        listenerOptions,
      );
    }
    if (ocUnitSelect) {
      ocUnit = ocUnitSelect.value === "ms" ? "ms" : "s";
      ocUnitSelect.addEventListener(
        "change",
        () => {
          ocUnit = ocUnitSelect.value === "ms" ? "ms" : "s";
          renderOcPanel();
        },
        listenerOptions,
      );
    }
    if (ocTrendModeSelect) {
      ocTrendMode =
        ocTrendModeSelect.value === "fit"
          ? "fit"
          : ocTrendModeSelect.value === "detrended"
            ? "detrended"
            : "raw";
      ocTrendModeSelect.addEventListener(
        "change",
        () => {
          ocTrendMode =
            ocTrendModeSelect.value === "fit"
              ? "fit"
              : ocTrendModeSelect.value === "detrended"
                ? "detrended"
                : "raw";
          renderOcPanel();
        },
        listenerOptions,
      );
    }

    ocExportBtn?.addEventListener(
      "click",
      () => {
        runWithErrorHandling(
          () => exportOcCsv(state.transitHistory, ocBody, ocOptions(), deps.provenance?.()),
          {
            statusEl: warnEl ?? null,
            getSuccessMessage,
            errorPrefix: "Export failed: ",
          },
        );
      },
      listenerOptions,
    );

    ocClearBtn?.addEventListener(
      "click",
      () => {
        discardStaleUndo();
        // Clearing an already empty history keeps a still-valid undo instead of replacing it with nothing.
        if (state.transitHistory.planet.events.length > 0 || state.transitHistory.moon.events.length > 0) {
          clearedHistory = cloneHistory(state.transitHistory);
        }
        state.transitHistory = clearTransitHistoryState(state.transitHistory, getTimeSec());
        postClearHistory = state.transitHistory;
        if (timingHistoryVal) {
          timingHistoryVal.textContent = formatTransitHistorySummary(state.transitHistory);
        }
        if (undoClearBtn) undoClearBtn.hidden = clearedHistory === null;
        renderOcPanel();
      },
      listenerOptions,
    );

    undoClearBtn?.addEventListener(
      "click",
      () => {
        discardStaleUndo();
        if (!clearedHistory) return;
        state.transitHistory = clearedHistory;
        clearedHistory = null;
        postClearHistory = null;
        undoClearBtn.hidden = true;
        if (timingHistoryVal)
          timingHistoryVal.textContent = formatTransitHistorySummary(state.transitHistory);
        renderOcPanel();
        // The button that had the focus is gone; Clear is its neighbour and the opposite action.
        ocClearBtn?.focus();
        setStatus("O-C history restored.");
      },
      listenerOptions,
    );
  };

  return { renderOcPanel, wireOcControls };
}
