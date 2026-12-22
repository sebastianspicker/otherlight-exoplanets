/** Renders the comparison-model inset for the light-curve plot. */

import { FIGURE_FONTS, figureInk, inkFor } from "../canvas/figureInk";
import { isFiniteTimedFlux, type TimeScaleInfo } from "./lightCurvePlotAxes";
import type { LightCurveComparisonInset } from "./lightCurvePlotTypes";

type InsetRect = { x0: number; y0: number; w: number; h: number };
type InsetExtent = { lo: number; hi: number; tMin: number; tMax: number; peak: number };

type ComparisonInsetDrawArgs = {
  ctx: CanvasRenderingContext2D;
  inset: LightCurveComparisonInset | undefined;
  marginLeft: number;
  marginTop: number;
  plotW: number;
  plotH: number;
  timeInfo: TimeScaleInfo;
};

export function drawComparisonInset(args: ComparisonInsetDrawArgs): void {
  const { ctx, inset, timeInfo } = args;
  if (!canDrawComparisonInset(inset, timeInfo)) return;

  const rect = comparisonInsetRect(args);
  const extent = comparisonInsetExtent(inset);
  if (!extent) return;

  ctx.save();
  drawComparisonInsetPanel(ctx, inset.title, extent.peak, rect);
  drawZeroLine(ctx, rect, extent);
  for (const series of inset.series) {
    drawComparisonInsetSeries({ ctx, series, rect, extent });
  }
  ctx.restore();
}

function canDrawComparisonInset(
  inset: LightCurveComparisonInset | undefined,
  timeInfo: TimeScaleInfo,
): inset is LightCurveComparisonInset {
  return Boolean(inset && timeInfo.haveTime && inset.series.length > 0);
}

function comparisonInsetRect(args: ComparisonInsetDrawArgs): InsetRect {
  const { marginLeft, marginTop, plotW, plotH } = args;
  const w = Math.min(240, plotW * 0.36);
  const h = Math.min(86, plotH * 0.34);
  return {
    x0: marginLeft + plotW - w - 10,
    y0: marginTop + plotH - h - 10,
    w,
    h,
  };
}

/** The samples' own time span and a flux range that always contains zero. */
function comparisonInsetExtent(inset: LightCurveComparisonInset): InsetExtent | null {
  const samples = inset.series
    .flatMap((series) => series.samples)
    .filter((sample) => isFiniteTimedFlux(sample, null));
  if (samples.length === 0) return null;
  const fluxes = samples.map((sample) => sample.flux);
  const times = samples.map((sample) => sample.t);
  const lo = Math.min(0, ...fluxes);
  const hi = Math.max(0, ...fluxes);
  const pad = Math.max(1e-8, hi - lo) * 0.15;
  return {
    lo: lo - pad,
    hi: hi + pad,
    tMin: Math.min(...times),
    tMax: Math.max(...times),
    peak: fluxes.reduce((peak, flux) => (Math.abs(flux) > Math.abs(peak) ? flux : peak), 0),
  };
}

function drawZeroLine(ctx: CanvasRenderingContext2D, rect: InsetRect, extent: InsetExtent): void {
  const { y } = comparisonInsetPoint({ t: extent.tMin, flux: 0 }, rect, extent);
  ctx.save();
  ctx.strokeStyle = figureInk().ink3;
  ctx.lineWidth = 1;
  ctx.setLineDash([1, 3]);
  ctx.beginPath();
  ctx.moveTo(rect.x0, y);
  ctx.lineTo(rect.x0 + rect.w, y);
  ctx.stroke();
  ctx.restore();
}

function drawComparisonInsetPanel(
  ctx: CanvasRenderingContext2D,
  title: string,
  peak: number,
  rect: InsetRect,
): void {
  const { x0, y0, w, h } = rect;
  const ink = figureInk();
  ctx.fillStyle = ink.paper;
  ctx.fillRect(x0, y0, w, h);
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
  ctx.fillStyle = ink.ink2;
  ctx.font = `11px ${FIGURE_FONTS.sans}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  // The largest difference gives the curve its scale; the panel is too small for an axis.
  const scale = `peak ${peak.toExponential(1)}`;
  const heading = `${title}, ${scale}`;
  ctx.fillText(ctx.measureText(heading).width <= w - 12 ? heading : scale, x0 + 6, y0 + 4);
}

function drawComparisonInsetSeries(args: {
  ctx: CanvasRenderingContext2D;
  series: LightCurveComparisonInset["series"][number];
  rect: InsetRect;
  extent: InsetExtent;
}): void {
  const { ctx, series, rect, extent } = args;
  ctx.save();
  ctx.strokeStyle = inkFor(series.color, "figure");
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  const started = drawComparisonInsetPath({ ctx, series, rect, extent });
  if (started) ctx.stroke();
  ctx.restore();
}

function drawComparisonInsetPath(args: {
  ctx: CanvasRenderingContext2D;
  series: LightCurveComparisonInset["series"][number];
  rect: InsetRect;
  extent: InsetExtent;
}): boolean {
  const { ctx, series, rect, extent } = args;
  let started = false;
  for (const sample of series.samples) {
    if (!isFiniteTimedFlux(sample, null)) continue;
    const point = comparisonInsetPoint(sample, rect, extent);
    if (!started) {
      ctx.moveTo(point.x, point.y);
      started = true;
    } else {
      ctx.lineTo(point.x, point.y);
    }
  }
  return started;
}

function comparisonInsetPoint(
  sample: { t: number; flux: number },
  rect: InsetRect,
  extent: InsetExtent,
): { x: number; y: number } {
  return {
    x: rect.x0 + ((sample.t - extent.tMin) / Math.max(1e-12, extent.tMax - extent.tMin)) * rect.w,
    y: rect.y0 + rect.h - ((sample.flux - extent.lo) / Math.max(1e-12, extent.hi - extent.lo)) * rect.h,
  };
}
