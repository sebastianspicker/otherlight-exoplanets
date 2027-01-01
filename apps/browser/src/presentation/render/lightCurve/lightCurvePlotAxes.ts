/**
 * Axis and tick rendering for the light-curve plot: the frame, inward ticks, flux lines and labels,
 * and the time scale the other drawing steps share.
 */

import { figureFont, figureInk } from "../canvas/figureInk";
import { computeTickValues, formatTickValues } from "./lightCurvePlotSeries";

/** Inward tick length in CSS pixels. */
const TICK = 5;

export type TimeScaleInfo = {
  haveTime: boolean;
  tMin: number;
  tMax: number;
  tSpan: number;
  timeScale: number;
  xTimeOffset: number;
  plotW: number;
  marginLeft: number;
};

export function xOfTime(timeInfo: TimeScaleInfo, tSec: number): number {
  return timeInfo.xTimeOffset + tSec * timeInfo.timeScale;
}

/** A sample with finite time and flux, inside the time domain when one is given. */
export function isFiniteTimedFlux(
  sample: { t: number; flux: number },
  timeDomain: { tMin: number; tMax: number } | null,
): boolean {
  if (!(Number.isFinite(sample.t) && Number.isFinite(sample.flux))) return false;
  return !timeDomain || (sample.t >= timeDomain.tMin && sample.t <= timeDomain.tMax);
}

/** Counts time from mid-transit in hours; without an origin the axis shows plain time in a unit that fits. */
function timeUnit(
  originSec: number | undefined,
  spanSec: number,
): { origin: number; seconds: number; title: string } {
  if (originSec !== undefined) return { origin: originSec, seconds: 3600, title: "Hours from mid-transit" };
  return spanSec >= 2 * 86_400
    ? { origin: 0, seconds: 86_400, title: "Time (days)" }
    : spanSec >= 3 * 3600
      ? { origin: 0, seconds: 3600, title: "Time (hours)" }
      : { origin: 0, seconds: 1, title: "Time (s)" };
}

const fluxTicks = (lo: number, hi: number, plotH: number): number[] =>
  computeTickValues(lo, hi, Math.min(6, Math.floor(plotH / 36)));

/** The left margin that holds the widest flux label. */
export function fluxAxisWidth(ctx: CanvasRenderingContext2D, lo: number, hi: number, plotH: number): number {
  const ticks = fluxTicks(lo, hi, plotH);
  if (ticks.length === 0) return 0;
  ctx.font = figureFont(12);
  const widest = Math.max(...formatTickValues(ticks, hi - lo).map((label) => ctx.measureText(label).width));
  return Math.ceil(widest + 14);
}

export function drawAxes(args: {
  ctx: CanvasRenderingContext2D;
  lo: number;
  hi: number;
  yRange: number;
  yOf: (flux: number) => number;
  timeInfo: TimeScaleInfo;
  marginLeft: number;
  marginTop: number;
  plotW: number;
  plotH: number;
  h: number;
  /** Mid-transit when the axis counts from it. */
  timeOriginSec?: number;
}): void {
  const { ctx, lo, hi, yRange, yOf, timeInfo, marginLeft, marginTop, plotW, plotH, h } = args;
  const ink = figureInk();

  // A closed frame with inward ticks on all four sides, as in a published figure.
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeRect(marginLeft + 0.5, marginTop + 0.5, plotW - 1, plotH - 1);

  const yTicks = fluxTicks(lo, hi, plotH);
  const yLabels = formatTickValues(yTicks, yRange);
  ctx.font = figureFont(12);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  for (const [index, tickVal] of yTicks.entries()) {
    const yPos = Math.round(yOf(tickVal)) + 0.5;
    if (yPos < marginTop + 2 || yPos > marginTop + plotH - 2) continue;

    ctx.beginPath();
    ctx.strokeStyle = ink.grid;
    ctx.moveTo(marginLeft, yPos);
    ctx.lineTo(marginLeft + plotW, yPos);
    ctx.stroke();

    ctx.beginPath();
    ctx.strokeStyle = ink.frame;
    ctx.moveTo(marginLeft, yPos);
    ctx.lineTo(marginLeft + TICK, yPos);
    ctx.moveTo(marginLeft + plotW - TICK, yPos);
    ctx.lineTo(marginLeft + plotW, yPos);
    ctx.stroke();

    ctx.fillStyle = ink.ink3;
    ctx.fillText(yLabels[index]!, marginLeft - 6, yPos);
  }

  const unit = timeUnit(args.timeOriginSec, timeInfo.tMax - timeInfo.tMin);
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  if (timeInfo.haveTime) {
    const inUnits = (tSec: number): number => (tSec - unit.origin) / unit.seconds;
    const first = inUnits(timeInfo.tMin);
    const xTicks = computeTickValues(first, inUnits(timeInfo.tMax), Math.min(8, Math.floor(plotW / 95)));
    const tickSpan = Math.max(1e-12, inUnits(timeInfo.tMax) - first);
    const tickScale = plotW / tickSpan;
    const tickOffset = marginLeft - first * tickScale;
    const xLabels = formatTickValues(xTicks, tickSpan);
    for (const [index, tickVal] of xTicks.entries()) {
      const xPos = Math.round(tickOffset + tickVal * tickScale) + 0.5;
      if (xPos < marginLeft + 2 || xPos > marginLeft + plotW - 2) continue;

      ctx.beginPath();
      ctx.strokeStyle = ink.frame;
      ctx.moveTo(xPos, marginTop + plotH);
      ctx.lineTo(xPos, marginTop + plotH - TICK);
      ctx.moveTo(xPos, marginTop);
      ctx.lineTo(xPos, marginTop + TICK);
      ctx.stroke();

      ctx.fillStyle = ink.ink3;
      ctx.fillText(xLabels[index]!, xPos, marginTop + plotH + 6);
    }
  }

  if (timeInfo.haveTime) {
    ctx.fillStyle = ink.ink2;
    ctx.font = figureFont(12);
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText(unit.title, marginLeft + plotW * 0.5, h - 1);
  }
}
