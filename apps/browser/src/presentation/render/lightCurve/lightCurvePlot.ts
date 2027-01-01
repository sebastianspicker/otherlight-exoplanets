/** Composes the light-curve plotting surface from axes, series, and annotations. */

//
// Light-curve plotter (Canvas2D).
//
// Design goals:
// - Visual-only: does not affect simulation state.
// - HiDPI-correct: uses ensureHiDPICanvas() so drawing uses CSS pixels.
// - Robust scaling: avoid axis blow-ups from rare outliers (instrument noise spikes etc.).
//
// Notes on "scientific correctness" in this context:
// - We do not "modify" the flux. The plot displays the provided flux samples.
// - Autoscaling uses robust quantiles by default (display choice, not a data change).
// - Samples are placed by their time; an observing gap leaves a gap in the trace.

import type { SizeInfo } from "../canvas/canvasUtil";
import { attachCanvasResizeObserver } from "../canvas/canvasUtil";
import {
  clearLightCurveHistory,
  createLightCurveHistoryState,
  pushLightCurveSample,
} from "./lightCurvePlotBuffer";
import type { VisibleWindow } from "./lightCurvePlotMath";
import type { TimeScaleInfo } from "./lightCurvePlotAxes";
import { drawLightCurvePlot } from "./lightCurvePlotRenderer";
import type { PlotTimeAxis } from "../sky/timeAlignment";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveHistoryState,
  LightCurveMarker,
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
  LightCurveWindowOverlay,
  LightCurvePlotOptions,
  ResolvedLightCurvePlotOptions,
} from "./lightCurvePlotTypes";
import { interpolateFlux } from "./interpolateFlux";
import { getVisibleWindowInfo } from "./lightCurvePlotViewport";

export type { LightCurvePlotOptions } from "./lightCurvePlotTypes";

export type LightCurveAccessibleSnapshot = {
  sampleCount: number;
  timeMinSec?: number;
  timeMaxSec?: number;
  fluxMin?: number;
  fluxMax?: number;
  latestFlux?: number;
};

export type LightCurveHistorySnapshot = {
  flux: number[];
  timeSec: number[];
};

/** The transit in the window, from which the time axis counts. */
export type LightCurveTransit = { centreSec: number; ingressSec: number; egressSec: number };

type LightCurveTrackingOptions = Pick<ResolvedLightCurvePlotOptions, "trackingMode" | "liveWindowSamples">;
type LightCurveScaleOptions = Pick<ResolvedLightCurvePlotOptions, "yQuantiles" | "yPadFrac" | "manualYRange">;
type LightCurveDisplayOptions = Pick<
  ResolvedLightCurvePlotOptions,
  "showUnityBaseline" | "title" | "showsModelA"
>;

/** Smallest flux range shown during a lesson, so that a flat start does not look like a signal. */
const MIN_REVEALED_SPAN = 0.01;

export class LightCurvePlot {
  private ctx: CanvasRenderingContext2D;
  private size?: SizeInfo;
  private state: LightCurveHistoryState;
  private opts: ResolvedLightCurvePlotOptions;
  private overlaySeries: LightCurveOverlaySeries[] = [];
  private markers: LightCurveMarker[] = [];
  private windowOverlays: LightCurveWindowOverlay[] = [];
  private badges: LightCurveBadge[] = [];
  private comparisonInset?: LightCurveComparisonInset;
  private cursorSec?: number;
  private revealSec?: number;
  private transit?: LightCurveTransit;
  private timeInfo?: TimeScaleInfo;
  private detachResizeObserver: () => void;
  /** Set by the composition root so a paused plot repaints after a container resize. */
  onResize?: () => void;

  constructor(
    private canvas: HTMLCanvasElement,
    capacity = 2000,
    opts: LightCurvePlotOptions = {},
  ) {
    this.ctx = getLightCurveContext(canvas);
    this.opts = resolveLightCurvePlotOptions(opts);
    this.state = createLightCurveHistoryState(capacity);
    this.detachResizeObserver = attachCanvasResizeObserver(canvas, () => this.onResize?.());
  }

  /** Disconnect the ResizeObserver. Call when the plot is permanently discarded. */
  dispose(): void {
    this.detachResizeObserver();
  }

  setOptions(next: LightCurvePlotOptions): void {
    this.opts = {
      ...this.opts,
      ...next,
      yQuantiles: {
        lo: next.yQuantiles?.lo ?? this.opts.yQuantiles.lo,
        hi: next.yQuantiles?.hi ?? this.opts.yQuantiles.hi,
      },
    };
  }

  push(flux: number, tSec: number): void {
    pushLightCurveSample(this.state, { flux, t: tSec });
  }

  clear(): void {
    clearLightCurveHistory(this.state);
  }

  createHistorySnapshot(): LightCurveHistorySnapshot {
    return {
      flux: this.state.flux.slice(this.state.startIndex),
      timeSec: this.state.t.slice(this.state.startIndex),
    };
  }

  restoreHistorySnapshot(snapshot: LightCurveHistorySnapshot): void {
    clearLightCurveHistory(this.state);
    const count = Math.min(snapshot.flux.length, snapshot.timeSec.length);
    for (let index = 0; index < count; index++) {
      pushLightCurveSample(this.state, { flux: snapshot.flux[index], t: snapshot.timeSec[index] });
    }
  }

  getAccessibleSnapshot(): LightCurveAccessibleSnapshot {
    const { flux, t, startIndex } = this.state;
    const snapshot: LightCurveAccessibleSnapshot = { sampleCount: 0 };
    for (let index = startIndex; index < flux.length; index++) {
      const value = flux[index];
      if (!Number.isFinite(value) || !this.isRevealed(t[index])) continue;
      snapshot.sampleCount++;
      snapshot.timeMinSec ??= t[index];
      snapshot.timeMaxSec = t[index];
      snapshot.fluxMin = Math.min(snapshot.fluxMin ?? value, value);
      snapshot.fluxMax = Math.max(snapshot.fluxMax ?? value, value);
      snapshot.latestFlux = value;
    }
    return snapshot;
  }

  /** The plotted samples. Curve B, when given, is read at the same times and left empty outside its own. */
  buildCsv(curveB?: readonly LightCurveOverlayPoint[]): string {
    const snapshot = this.createHistorySnapshot();
    const rows = snapshot.flux.flatMap((flux, index) => {
      const time = snapshot.timeSec[index];
      if (!Number.isFinite(flux) || !this.isRevealed(time)) return [];
      return [curveB ? `${time},${flux},${interpolateFlux(curveB, time) ?? ""}` : `${time},${flux}`];
    });
    return `time_s,flux${curveB ? ",flux_b" : ""}\n${rows.join("\n")}${rows.length > 0 ? "\n" : ""}`;
  }

  setOverlaySeries(series: LightCurveOverlaySeries[]): void {
    this.overlaySeries = Array.isArray(series) ? [...series] : [];
  }

  setMarkers(markers: LightCurveMarker[]): void {
    this.markers = Array.isArray(markers) ? [...markers] : [];
  }

  setWindowOverlays(overlays: LightCurveWindowOverlay[]): void {
    this.windowOverlays = Array.isArray(overlays) ? [...overlays] : [];
  }

  setBadges(badges: LightCurveBadge[]): void {
    this.badges = Array.isArray(badges) ? [...badges] : [];
  }

  setComparisonInset(inset?: LightCurveComparisonInset): void {
    this.comparisonInset = inset;
  }

  /** Marks the current time in the plot; undefined where the newest sample already is it. */
  setCursor(tSec: number | undefined): void {
    this.cursorSec = tSec;
  }

  /**
   * Shows a computed curve only up to a time, so that a lesson does not give its answer away.
   * Negative infinity covers all of it and says why.
   */
  setReveal(tSec: number | undefined): void {
    this.revealSec = tSec;
  }

  setTransit(transit: LightCurveTransit | undefined): void {
    this.transit = transit;
  }

  /** The horizontal scale of the last drawing, for the sky view above it. */
  timeAxis(): PlotTimeAxis | undefined {
    if (!this.timeInfo?.haveTime) return undefined;
    const { tMin, tMax, timeScale, xTimeOffset, plotW } = this.timeInfo;
    return { tMin, tMax, pxPerSec: timeScale, xAtZero: xTimeOffset, plotW };
  }

  /** While a lesson reveals the curve, its hidden depth must not show in the axis either. */
  private revealedOptions(): ResolvedLightCurvePlotOptions {
    if (this.revealSec === undefined) return this.opts;
    const { fluxMin, fluxMax } = this.getAccessibleSnapshot();
    // With nothing revealed, an automatic range would still print the depth on the axis.
    if (fluxMin === undefined || fluxMax === undefined)
      return { ...this.opts, manualYRange: { lo: 0.98, hi: 1.002 } };
    const span = Math.max(fluxMax - fluxMin, MIN_REVEALED_SPAN * Math.abs(fluxMax));
    return { ...this.opts, manualYRange: { lo: fluxMax - 1.08 * span, hi: fluxMax + 0.08 * span } };
  }

  private isRevealed(tSec: number): boolean {
    return this.revealSec === undefined || tSec <= this.revealSec;
  }

  private getVisibleWindowInfo(): VisibleWindow {
    return getVisibleWindowInfo(this.state, this.opts);
  }

  draw(): void {
    const { transit } = this;
    const drawn = drawLightCurvePlot({
      canvas: this.canvas,
      ctx: this.ctx,
      size: this.size,
      state: this.state,
      opts: this.revealedOptions(),
      visibleWindow: this.getVisibleWindowInfo(),
      overlaySeries: this.overlaySeries,
      markers: this.markers.filter((marker) => this.isRevealed(marker.tSec)),
      windowOverlays: this.windowOverlays,
      badges: this.badges,
      comparisonInset: this.comparisonInset,
      cursorSec: this.cursorSec,
      revealSec: this.revealSec,
      contacts: transit && [transit.ingressSec, transit.egressSec].filter((t) => this.isRevealed(t)),
      timeOriginSec: transit?.centreSec,
    });
    this.size = drawn.size;
    this.timeInfo = drawn.timeInfo;
  }
}

function getLightCurveContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("LightCurvePlot: 2D context unavailable.");
  return ctx;
}

function resolveLightCurvePlotOptions(opts: LightCurvePlotOptions): ResolvedLightCurvePlotOptions {
  return {
    ...resolveLightCurveTrackingOptions(opts),
    ...resolveLightCurveScaleOptions(opts),
    ...resolveLightCurveDisplayOptions(opts),
  };
}

function resolveLightCurveTrackingOptions(opts: LightCurvePlotOptions): LightCurveTrackingOptions {
  return {
    trackingMode: defaultOption(opts.trackingMode, "fixed"),
    liveWindowSamples: defaultOption(opts.liveWindowSamples, 300),
  };
}

function resolveLightCurveScaleOptions(opts: LightCurvePlotOptions): LightCurveScaleOptions {
  return {
    yQuantiles: resolveLightCurveYQuantiles(opts.yQuantiles),
    yPadFrac: defaultOption(opts.yPadFrac, 0.15),
    manualYRange: opts.manualYRange,
  };
}

function resolveLightCurveDisplayOptions(opts: LightCurvePlotOptions): LightCurveDisplayOptions {
  return {
    showUnityBaseline: defaultOption(opts.showUnityBaseline, true),
    showsModelA: defaultOption(opts.showsModelA, true),
    title: defaultOption(opts.title, "Flux (normalized)"),
  };
}

function resolveLightCurveYQuantiles(
  yQuantiles: LightCurvePlotOptions["yQuantiles"],
): ResolvedLightCurvePlotOptions["yQuantiles"] {
  return {
    lo: defaultOption(yQuantiles?.lo, 0.01),
    hi: defaultOption(yQuantiles?.hi, 0.99),
  };
}

function defaultOption<T>(value: T | undefined, fallback: T): T {
  return value ?? fallback;
}
