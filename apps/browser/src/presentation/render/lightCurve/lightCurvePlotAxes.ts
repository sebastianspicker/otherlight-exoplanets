/**
 * Axis and tick rendering for the light-curve plot.
 *
 * Exports:
 *  - `TimeScaleInfo`: shared layout descriptor used by axes and annotations.
 *  - `xOfTime`: converts a time value to a canvas x-coordinate.
 *  - `drawAxes`: draws the framed figure, inward ticks, faint flux rules and labels.
 */

import { FIGURE_FONTS, figureInk } from "../canvas/figureInk";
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

const TICK_FONT = `11px ${FIGURE_FONTS.mono}`;
/** Room for the rotated axis title: its half height, its distance from the edge and a gap. */
const Y_TITLE_ROOM = 24;

const fluxTicks = (lo: number, hi: number, plotH: number): number[] =>
  computeTickValues(lo, hi, Math.min(6, Math.floor(plotH / 36)));

/** The left margin that keeps the widest flux label clear of the axis title. */
export function fluxAxisWidth(ctx: CanvasRenderingContext2D, lo: number, hi: number, plotH: number): number {
  const ticks = fluxTicks(lo, hi, plotH);
  if (ticks.length === 0) return 0;
  ctx.font = TICK_FONT;
  const widest = Math.max(...formatTickValues(ticks, hi - lo).map((label) => ctx.measureText(label).width));
  return Math.ceil(Y_TITLE_ROOM + widest + 6);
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
}): void {
  const { ctx, lo, hi, yRange, yOf, timeInfo, marginLeft, marginTop, plotW, plotH, h } = args;
  const ink = figureInk();

  // Journal figure: a closed frame with inward ticks on all four sides.
  ctx.strokeStyle = ink.frame;
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.strokeRect(marginLeft + 0.5, marginTop + 0.5, plotW - 1, plotH - 1);

  const yTicks = fluxTicks(lo, hi, plotH);
  const yLabels = formatTickValues(yTicks, yRange);
  ctx.font = TICK_FONT;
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
    ctx.strokeStyle = ink.tick;
    ctx.moveTo(marginLeft, yPos);
    ctx.lineTo(marginLeft + TICK, yPos);
    ctx.moveTo(marginLeft + plotW - TICK, yPos);
    ctx.lineTo(marginLeft + plotW, yPos);
    ctx.stroke();

    ctx.fillStyle = ink.ink3;
    ctx.fillText(yLabels[index]!, marginLeft - 6, yPos);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  if (timeInfo.haveTime) {
    const xTicks = computeTickValues(timeInfo.tMin, timeInfo.tMax, Math.min(8, Math.floor(plotW / 95)));
    const tickSpan = Math.max(1e-12, timeInfo.tMax - timeInfo.tMin);
    const tickScale = plotW / tickSpan;
    const tickOffset = marginLeft - timeInfo.tMin * tickScale;
    const xLabels = formatTickValues(xTicks, tickSpan);
    for (const [index, tickVal] of xTicks.entries()) {
      const xPos = Math.round(tickOffset + tickVal * tickScale) + 0.5;
      if (xPos < marginLeft + 2 || xPos > marginLeft + plotW - 2) continue;

      ctx.beginPath();
      ctx.strokeStyle = ink.tick;
      ctx.moveTo(xPos, marginTop + plotH);
      ctx.lineTo(xPos, marginTop + plotH - TICK);
      ctx.moveTo(xPos, marginTop);
      ctx.lineTo(xPos, marginTop + TICK);
      ctx.stroke();

      ctx.fillStyle = ink.ink3;
      ctx.fillText(xLabels[index]!, xPos, marginTop + plotH + 6);
    }
  }

  ctx.save();
  ctx.fillStyle = ink.ink;
  ctx.font = `italic 14px ${FIGURE_FONTS.serif}`;
  ctx.translate(13, marginTop + plotH * 0.5);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("F / F\u2080", 0, 0);
  ctx.restore();

  if (timeInfo.haveTime) {
    ctx.fillStyle = ink.ink;
    ctx.font = `italic 14px ${FIGURE_FONTS.serif}`;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    const cx = marginLeft + plotW * 0.5;
    ctx.fillText("t", cx - 1, h - 1);
    ctx.font = `14px ${FIGURE_FONTS.serif}`;
    ctx.textAlign = "left";
    ctx.fillText(" [s]", cx, h - 1);
  }
}
