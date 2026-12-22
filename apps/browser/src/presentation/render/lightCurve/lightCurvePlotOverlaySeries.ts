/** Renders a single overlay series on the light-curve plot. */

import { inkFor } from "../canvas/figureInk";
import { type TimeScaleInfo, xOfTime } from "./lightCurvePlotAxes";
import { addLoneSample } from "./lightCurvePlotSeries";
import type { LightCurveOverlaySeries } from "./lightCurvePlotTypes";

export function drawOverlaySeries(args: {
  ctx: CanvasRenderingContext2D;
  series: LightCurveOverlaySeries;
  yOf: (flux: number) => number;
  timeInfo: TimeScaleInfo;
}): void {
  const { ctx, series, yOf, timeInfo } = args;
  if (!canDrawOverlaySeries(series, timeInfo)) return;

  ctx.save();
  configureOverlayStroke(ctx, series);
  ctx.beginPath();
  drawOverlayPath({ series, yOf, timeInfo, ctx });
  ctx.stroke();
  ctx.restore();
}

function canDrawOverlaySeries(series: LightCurveOverlaySeries, timeInfo: TimeScaleInfo): boolean {
  return Array.isArray(series.samples) && series.samples.length > 0 && timeInfo.haveTime;
}

function configureOverlayStroke(ctx: CanvasRenderingContext2D, series: LightCurveOverlaySeries): void {
  ctx.strokeStyle = inkFor(series.color, "figure");
  ctx.globalAlpha = Number.isFinite(series.alpha) ? Math.min(1, Math.max(0.1, series.alpha as number)) : 0.9;
  ctx.lineWidth = Number.isFinite(series.width) ? Math.max(0.75, series.width as number) : 1.3;
  if (series.style === "dashed") ctx.setLineDash([7, 4]);
  else if (series.style === "dotted") ctx.setLineDash([2, 5]);
}

type Sample = { t: number; flux: number };

/** How far the line runs on past the frame, in pixels, so its cut end stays outside the clip. */
const OVERRUN = 3;

/** Draws the runs between observing gaps, each cut at the frame rather than at its last visible sample. */
function drawOverlayPath(args: {
  ctx: CanvasRenderingContext2D;
  series: LightCurveOverlaySeries;
  yOf: (flux: number) => number;
  timeInfo: TimeScaleInfo;
}): void {
  const { ctx, series, yOf, timeInfo } = args;
  const overrunSec = OVERRUN / timeInfo.timeScale;
  let run: Sample[] = [];
  const drawRun = (): void => {
    const points = cutToWindow(run, timeInfo.tMin - overrunSec, timeInfo.tMax + overrunSec);
    run = [];
    const [first, ...rest] = points.map(({ t, flux }) => ({ x: xOfTime(timeInfo, t), y: yOf(flux) }));
    if (!first) return;
    if (rest.length === 0) addLoneSample(ctx, first.x, first.y);
    else ctx.moveTo(first.x, first.y);
    for (const { x, y } of rest) ctx.lineTo(x, y);
  };
  for (const sample of series.samples) {
    // A non-finite flux marks an observing gap, which the line must not bridge.
    if (Number.isFinite(sample.t) && Number.isFinite(sample.flux)) run.push(sample);
    else drawRun();
  }
  drawRun();
}

/**
 * Cuts a run at the time window. Leaving that to the canvas clip would make it lay out the dashes of
 * a curve that can be thousands of times wider than the plot.
 */
function cutToWindow(run: readonly Sample[], from: number, to: number): Sample[] {
  const points: Sample[] = [];
  run.forEach((here, index) => {
    if (here.t >= from && here.t <= to) points.push(here);
    const next = run[index + 1];
    if (!next) return;
    if (here.t < from && next.t > from) points.push(between(here, next, from));
    if (here.t < to && next.t > to) points.push(between(here, next, to));
  });
  return points;
}

const between = (a: Sample, b: Sample, t: number): Sample => ({
  t,
  flux: a.flux + ((b.flux - a.flux) * (t - a.t)) / (b.t - a.t),
});
