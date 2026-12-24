/** Draws the current time and the transit contacts, which continue into the sky view above. */
import { figureFont, figureInk, figureText } from "../canvas/figureInk";
import { type TimeScaleInfo, xOfTime } from "./lightCurvePlotAxes";
import type { LightCurveOverlaySeries } from "./lightCurvePlotTypes";

type PlotFrame = { marginLeft: number; marginTop: number; plotW: number; plotH: number };

/** Where a line crosses the plot, or undefined outside it. */
function visibleX(timeInfo: TimeScaleInfo, frame: PlotFrame, tSec: number): number | undefined {
  if (!timeInfo.haveTime || !Number.isFinite(tSec)) return undefined;
  const x = xOfTime(timeInfo, tSec);
  return x < frame.marginLeft - 0.5 || x > frame.marginLeft + frame.plotW + 0.5 ? undefined : x;
}

function verticalLine(ctx: CanvasRenderingContext2D, x: number, bottom: number): void {
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, bottom);
  ctx.stroke();
}

/** First and last contact, named at the foot of the plot, where the curve outside the dip never runs. */
export function drawContacts(args: {
  ctx: CanvasRenderingContext2D;
  contacts: readonly number[];
  timeInfo: TimeScaleInfo;
  frame: PlotFrame;
}): void {
  const { ctx, contacts, timeInfo, frame } = args;
  const ink = figureInk();
  ctx.save();
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = 1;
  ctx.font = figureFont(12);
  ctx.textBaseline = "bottom";
  for (const [index, tSec] of contacts.entries()) {
    const x = visibleX(timeInfo, frame, tSec);
    if (x === undefined) continue;
    verticalLine(ctx, Math.round(x) + 0.5, frame.marginTop + frame.plotH);
    const name = index === 0 ? "First contact" : "Last contact";
    const side = index === 0 ? -1 : 1;
    const room = index === 0 ? x - frame.marginLeft : frame.marginLeft + frame.plotW - x;
    if (ctx.measureText(name).width + 12 > room) continue;
    ctx.fillStyle = ink.ink3;
    ctx.textAlign = side < 0 ? "right" : "left";
    ctx.fillText(name, x + side * 6, frame.marginTop + frame.plotH - figureText(6));
  }
  ctx.restore();
}

/** Flux of a series at a time between two of its samples. */
function fluxAt(times: readonly number[], fluxes: readonly number[], tSec: number): number {
  let low = 0;
  let high = times.length - 1;
  if (high < 0 || tSec < times[low]! || tSec > times[high]!) return Number.NaN;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle]! <= tSec) low = middle;
    else high = middle;
  }
  const span = times[high]! - times[low]!;
  const share = span > 0 ? (tSec - times[low]!) / span : 0;
  return fluxes[low]! + share * (fluxes[high]! - fluxes[low]!);
}

/** The current time with a dot on model A and, in a comparison, on model B. */
export function drawCursor(args: {
  ctx: CanvasRenderingContext2D;
  tSec: number;
  timeInfo: TimeScaleInfo;
  frame: PlotFrame;
  yOf: (flux: number) => number;
  times: readonly number[];
  fluxes: readonly number[];
  color: string;
  comparison?: LightCurveOverlaySeries;
}): void {
  const { ctx, tSec, timeInfo, frame, yOf, times, fluxes, color: primaryColor, comparison } = args;
  const x = visibleX(timeInfo, frame, tSec);
  if (x === undefined) return;
  const ink = figureInk();
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = ink.ink;
  ctx.lineWidth = 1.25;
  verticalLine(ctx, x, frame.marginTop + frame.plotH);
  const dots: Array<[number, string]> = [[fluxAt(times, fluxes, tSec), primaryColor]];
  if (comparison) {
    const { samples } = comparison;
    const flux = fluxAt(
      samples.map((sample) => sample.t),
      samples.map((sample) => sample.flux),
      tSec,
    );
    dots.push([flux, ink.traceB]);
  }
  for (const [flux, color] of dots) {
    if (!Number.isFinite(flux)) continue;
    ctx.beginPath();
    ctx.arc(x, yOf(flux), 5, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.strokeStyle = ink.paper;
    ctx.lineWidth = 2;
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}
