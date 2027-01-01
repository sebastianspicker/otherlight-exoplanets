/**
 * Draws the light-curve plot.
 */
import { ensureHiDPICanvas, type SizeInfo } from "../canvas/canvasUtil";
import { figureFont, figureInk, figureText } from "../canvas/figureInk";
import type { VisibleWindow } from "./lightCurvePlotMath";
import { drawLightCurveSeries } from "./lightCurvePlotSeries";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveHistoryState,
  LightCurveMarker,
  LightCurveOverlaySeries,
  LightCurveWindowOverlay,
  ResolvedLightCurvePlotOptions,
} from "./lightCurvePlotTypes";
import { drawAxes, fluxAxisWidth, type TimeScaleInfo, xOfTime } from "./lightCurvePlotAxes";
import { drawContacts, drawCursor } from "./lightCurvePlotCursor";
import {
  badgeRowHeight,
  drawComparisonInset,
  drawLegend,
  drawMarkers,
  drawOverlaySeries,
  drawWindowOverlays,
  hasRadiusLegend,
  layoutBadges,
  type PlacedBadge,
} from "./lightCurvePlotAnnotations";
import { resolveFluxRange, resolvePlotScale, type PlotLayout, type PlotScale } from "./lightCurvePlotScale";

type DrawLightCurvePlotArgs = {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  size?: SizeInfo;
  state: LightCurveHistoryState;
  opts: ResolvedLightCurvePlotOptions;
  visibleWindow: VisibleWindow;
  overlaySeries?: LightCurveOverlaySeries[];
  markers?: LightCurveMarker[];
  windowOverlays?: LightCurveWindowOverlay[];
  badges?: LightCurveBadge[];
  comparisonInset?: LightCurveComparisonInset;
  /** Current time, drawn as a line with a dot on each model. */
  cursorSec?: number;
  /** The curve is drawn up to this time only. */
  revealSec?: number;
  /** First and last contact of the transit in the window. */
  contacts?: readonly number[];
  /** Mid-transit, from which the time axis then counts. */
  timeOriginSec?: number;
};

export type LightCurveDrawResult = { size: SizeInfo; timeInfo?: TimeScaleInfo };

type LightCurveRenderState = {
  visibleStart: number;
  sampleCount: number;
  fluxValues: number[];
  timeValues: number[];
  timeInfo: TimeScaleInfo;
  scale: PlotScale;
};

/** Shown instead of the curve while a lesson waits for the learner's prediction. */
export const COVERED_CURVE_TEXT = "The light curve appears after you have written your prediction.";

export function drawLightCurvePlot(args: DrawLightCurvePlotArgs): LightCurveDrawResult {
  const {
    canvas,
    ctx,
    state,
    opts,
    visibleWindow,
    overlaySeries = [],
    markers = [],
    windowOverlays = [],
    badges = [],
    comparisonInset,
  } = args;
  const size = ensureHiDPICanvas(canvas, ctx, args.size);
  const headerBadges = layoutBadges(ctx, badges, size.cssW);
  let layout = resolvePlotLayout(size, headerBadges, hasRadiusLegend(overlaySeries));

  if (!isDrawableLayout(layout)) return { size };

  drawPlotBackground(ctx, layout, opts.title);

  if (visibleSampleCount(visibleWindow) < 1) {
    drawAwaitingData(ctx, layout, "No samples yet \u2014 start the simulation or jump to a transit.");
    return { size };
  }

  const resolveState = (): LightCurveRenderState | null =>
    resolveLightCurveRenderState({ state, opts, visibleWindow, overlaySeries, layout });
  let renderState = resolveState();
  if (!renderState) return { size };
  const axisWidth = fluxAxisWidth(ctx, renderState.scale.lo, renderState.scale.hi, layout.plotH);
  if (axisWidth > layout.marginLeft) {
    // The flux range does not depend on the plot width, so one more pass settles the layout.
    layout = { ...layout, marginLeft: axisWidth, plotW: Math.max(1, layout.w - axisWidth - MARGIN_RIGHT) };
    renderState = resolveState() ?? renderState;
  }

  const { timeOriginSec, revealSec } = args;
  drawPlotFrame({ ctx, layout, renderState, opts, timeOriginSec });
  const traces = resolveTraces(overlaySeries, opts.showsModelA);
  const legend = {
    ctx,
    overlaySeries: traces.legendSeries,
    badges: headerBadges,
    w: layout.w,
    marginTop: layout.marginTop,
  };
  // Inside the frame the curve may cross the legend; above it the time lines must not.
  const legendAboveFrame = hasRadiusLegend(overlaySeries);
  if (!legendAboveFrame) drawLegend(legend);
  // A lesson marks the contacts itself, with more detail.
  if (args.contacts && markers.length === 0) {
    drawContacts({ ctx, contacts: args.contacts, timeInfo: renderState.timeInfo, frame: layout });
  }
  drawClippedPlotContent({
    ctx,
    layout,
    renderState,
    traces,
    windowOverlays,
    markers,
    revealSec,
  });
  drawCurrentTime({ ctx, layout, renderState, traces, tSec: args.cursorSec });
  if (legendAboveFrame) drawLegend(legend);
  if (revealSec === Number.NEGATIVE_INFINITY) drawAwaitingData(ctx, layout, COVERED_CURVE_TEXT);
  drawComparisonInset({
    ctx,
    inset: comparisonInset,
    marginLeft: layout.marginLeft,
    marginTop: layout.marginTop,
    plotW: layout.plotW,
    plotH: layout.plotH,
    timeInfo: renderState.timeInfo,
  });

  return { size, timeInfo: renderState.timeInfo };
}

function drawCurrentTime(args: {
  ctx: CanvasRenderingContext2D;
  layout: PlotLayout;
  renderState: LightCurveRenderState;
  traces: PlotTraces;
  tSec: number | undefined;
}): void {
  const { ctx, layout, renderState, traces, tSec } = args;
  if (tSec === undefined) return;
  const { visibleStart, sampleCount, timeValues, fluxValues, timeInfo, scale } = renderState;
  drawCursor({
    ctx,
    tSec,
    timeInfo,
    frame: layout,
    yOf: scale.yOf,
    times: timeValues.slice(visibleStart, visibleStart + sampleCount),
    fluxes: fluxValues.slice(visibleStart, visibleStart + sampleCount),
    color: traces.primaryColor,
    comparison: traces.overlays.find((series) => series.id === "radius-b"),
  });
}

const MARGIN_LEFT = 62;
const MARGIN_RIGHT = 12;

/** The title, the badge rows and the A/B legend each take their own height above the frame. */
function resolvePlotLayout(size: SizeInfo, badges: PlacedBadge[], radiusLegend: boolean): PlotLayout {
  const marginLeft = MARGIN_LEFT;
  const marginRight = MARGIN_RIGHT;
  const lastBadge = badges[badges.length - 1];
  const header = lastBadge ? lastBadge.y + badgeRowHeight() + 4 + (radiusLegend ? figureText(22) : 0) : 0;
  const marginTop = Math.max(figureText(size.cssW < 600 && radiusLegend ? 44 : 28), header);
  const marginBottom = figureText(40);
  return {
    w: size.cssW,
    h: size.cssH,
    marginLeft,
    marginTop,
    plotW: Math.max(1, size.cssW - marginLeft - marginRight),
    plotH: Math.max(1, size.cssH - marginTop - marginBottom),
  };
}

function isDrawableLayout(layout: PlotLayout): boolean {
  return Number.isFinite(layout.w) && layout.w >= 1 && Number.isFinite(layout.h) && layout.h >= 1;
}

function drawPlotBackground(ctx: CanvasRenderingContext2D, layout: PlotLayout, title: string): void {
  ctx.clearRect(0, 0, layout.w, layout.h);
  const ink = figureInk();
  ctx.fillStyle = ink.paper;
  ctx.fillRect(0, 0, layout.w, layout.h);

  ctx.fillStyle = ink.ink2;
  ctx.font = figureFont(12);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(title, MARGIN_LEFT, figureText(16));
}

function visibleSampleCount(visibleWindow: VisibleWindow): number {
  return Math.max(0, visibleWindow.end - visibleWindow.start);
}

function drawAwaitingData(ctx: CanvasRenderingContext2D, layout: PlotLayout, text: string): void {
  ctx.fillStyle = figureInk().ink3;
  ctx.font = figureFont(14);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = wrapCanvasText(ctx, text, Math.max(1, layout.plotW - 24));
  const lineHeight = figureText(18);
  const firstY = layout.marginTop + layout.plotH * 0.5 - ((lines.length - 1) * lineHeight) / 2;
  const centerX = layout.marginLeft + layout.plotW * 0.5;
  lines.forEach((line, index) => ctx.fillText(line, centerX, firstY + index * lineHeight));
}

function wrapCanvasText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && ctx.measureText(candidate).width > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function resolveLightCurveRenderState(args: {
  state: LightCurveHistoryState;
  opts: ResolvedLightCurvePlotOptions;
  visibleWindow: VisibleWindow;
  overlaySeries: LightCurveOverlaySeries[];
  layout: PlotLayout;
}): LightCurveRenderState | null {
  const { state, opts, visibleWindow, overlaySeries, layout } = args;
  const sampleCount = visibleSampleCount(visibleWindow);
  const visibleStart = state.startIndex + visibleWindow.start;
  const visibleEnd = state.startIndex + visibleWindow.end;
  const timeInfo = resolveTimeInfo(visibleWindow, layout);
  const range = resolveFluxRange({
    state,
    opts,
    overlaySeries,
    timeInfo,
    visibleStart,
    visibleEnd,
    sampleCount,
  });
  if (!range) return null;

  return {
    visibleStart,
    sampleCount,
    fluxValues: state.flux,
    timeValues: state.t,
    timeInfo,
    scale: resolvePlotScale(range, opts, layout),
  };
}

function resolveTimeInfo(visibleWindow: VisibleWindow, layout: PlotLayout): TimeScaleInfo {
  const timeDomain = visibleWindow.timeDomain;
  if (!timeDomain) {
    return {
      haveTime: false,
      tMin: 0,
      tMax: 0,
      tSpan: 1e-12,
      timeScale: 0,
      xTimeOffset: 0,
      plotW: layout.plotW,
      marginLeft: layout.marginLeft,
    };
  }

  const tSpan = Math.max(1e-12, timeDomain.tMax - timeDomain.tMin);
  const timeScale = layout.plotW / tSpan;
  return {
    haveTime: true,
    tMin: timeDomain.tMin,
    tMax: timeDomain.tMax,
    tSpan,
    timeScale,
    xTimeOffset: layout.marginLeft - timeDomain.tMin * timeScale,
    plotW: layout.plotW,
    marginLeft: layout.marginLeft,
  };
}

const drawPlotFrame = (args: {
  ctx: CanvasRenderingContext2D;
  layout: PlotLayout;
  renderState: LightCurveRenderState;
  opts: ResolvedLightCurvePlotOptions;
  timeOriginSec?: number;
}): void => {
  const { ctx, layout, renderState, opts, timeOriginSec } = args;
  const { scale, timeInfo } = renderState;
  drawAxes({
    ctx,
    lo: scale.lo,
    hi: scale.hi,
    yRange: scale.yRange,
    yOf: scale.yOf,
    timeInfo,
    marginLeft: layout.marginLeft,
    marginTop: layout.marginTop,
    plotW: layout.plotW,
    plotH: layout.plotH,
    h: layout.h,
    timeOriginSec,
  });

  drawUnityBaseline(ctx, layout, scale, opts.showUnityBaseline);
};

const drawUnityBaseline = (
  ctx: CanvasRenderingContext2D,
  layout: PlotLayout,
  scale: PlotScale,
  enabled: boolean,
): void => {
  if (!enabled) return;
  const y1 = scale.yOf(1);
  if (!isYInPlot(y1, layout)) return;

  const ink = figureInk();
  drawHorizontalGuide(ctx, layout, y1, ink.frame, [1, 3]);
};

const isYInPlot = (y: number, layout: PlotLayout): boolean => {
  return y >= layout.marginTop && y <= layout.marginTop + layout.plotH;
};

const drawHorizontalGuide = (
  ctx: CanvasRenderingContext2D,
  layout: PlotLayout,
  y: number,
  strokeStyle: string,
  dash: number[],
): void => {
  ctx.beginPath();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = 1;
  ctx.setLineDash(dash);
  ctx.moveTo(layout.marginLeft, y);
  ctx.lineTo(layout.marginLeft + layout.plotW, y);
  ctx.stroke();
  ctx.setLineDash([]);
};

const drawClippedPlotContent = (args: {
  ctx: CanvasRenderingContext2D;
  layout: PlotLayout;
  renderState: LightCurveRenderState;
  traces: PlotTraces;
  windowOverlays: LightCurveWindowOverlay[];
  markers: LightCurveMarker[];
  revealSec?: number;
}): void => {
  const { ctx, layout, renderState, traces, windowOverlays, markers, revealSec } = args;
  const shownW =
    revealSec === undefined
      ? layout.plotW
      : Math.max(0, Math.min(layout.plotW, xOfTime(renderState.timeInfo, revealSec) - layout.marginLeft));
  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.marginLeft, layout.marginTop, shownW, layout.plotH);
  ctx.clip();

  drawWindowOverlays({
    ctx,
    windows: windowOverlays,
    timeInfo: renderState.timeInfo,
    marginLeft: layout.marginLeft,
    marginTop: layout.marginTop,
    plotW: layout.plotW,
    plotH: layout.plotH,
  });
  const { yOf } = renderState.scale;
  for (const series of traces.overlays)
    drawOverlaySeries({ ctx, series, yOf, timeInfo: renderState.timeInfo });
  if (traces.primaryIsDashedA) ctx.setLineDash([7, 4]);
  drawPrimarySeries(ctx, layout, renderState, traces.primaryColor);
  ctx.restore();

  // The name of an event at the current time would be cut off where the revealed part ends.
  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.marginLeft, layout.marginTop, layout.plotW, layout.plotH);
  ctx.clip();
  drawPlotMarkers(ctx, layout, renderState, markers);
  ctx.restore();
};

type PlotTraces = {
  overlays: LightCurveOverlaySeries[];
  legendSeries: LightCurveOverlaySeries[];
  primaryColor: string;
  primaryIsDashedA: boolean;
};

/** In an A/B comparison the plotted samples either are model A or stand beside it as a third line. */
function resolveTraces(overlaySeries: LightCurveOverlaySeries[], showsModelA: boolean): PlotTraces {
  const ink = figureInk();
  const compared = overlaySeries.some((series) => series.id === "radius-a");
  if (!compared || showsModelA) {
    const overlays = overlaySeries.filter((series) => series.id !== "radius-a");
    return {
      overlays,
      legendSeries: overlaySeries,
      primaryColor: ink.traceA,
      primaryIsDashedA: compared,
    };
  }
  const plotted: LightCurveOverlaySeries = {
    id: "plotted-series",
    label: "Plotted series",
    color: ink.ink2,
    samples: [],
  };
  return {
    overlays: overlaySeries,
    legendSeries: [...overlaySeries, plotted],
    primaryColor: ink.ink2,
    primaryIsDashedA: false,
  };
}

const drawPrimarySeries = (
  ctx: CanvasRenderingContext2D,
  layout: PlotLayout,
  renderState: LightCurveRenderState,
  color: string,
): void => {
  if (renderState.sampleCount === 1) {
    drawSingleSample(ctx, renderState, color);
    return;
  }

  drawLightCurveSeries({
    ctx,
    fluxValues: renderState.fluxValues,
    timeValues: renderState.timeValues,
    visibleStart: renderState.visibleStart,
    n: renderState.sampleCount,
    yOffset: renderState.scale.yOffset,
    yScale: renderState.scale.yScale,
    xTimeOffset: renderState.timeInfo.xTimeOffset,
    timeScale: renderState.timeInfo.timeScale,
    plotW: layout.plotW,
    color,
  });
};

const drawSingleSample = (
  ctx: CanvasRenderingContext2D,
  renderState: LightCurveRenderState,
  color: string,
): void => {
  const firstFlux = renderState.fluxValues[renderState.visibleStart];
  const x = xOfTime(renderState.timeInfo, renderState.timeValues[renderState.visibleStart]);
  const y = renderState.scale.yOffset + firstFlux * renderState.scale.yScale;
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(x, y, 3, 0, Math.PI * 2);
  ctx.fill();
};

const drawPlotMarkers = (
  ctx: CanvasRenderingContext2D,
  layout: PlotLayout,
  renderState: LightCurveRenderState,
  markers: LightCurveMarker[],
): void => {
  drawMarkers({
    ctx,
    markers,
    timeInfo: renderState.timeInfo,
    yOf: renderState.scale.yOf,
    marginLeft: layout.marginLeft,
    marginTop: layout.marginTop,
    plotW: layout.plotW,
    plotH: layout.plotH,
  });
};
