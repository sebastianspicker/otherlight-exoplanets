/** Draws the contact times and the current time where the sky view meets the light curve. */
import { PLATE_INK } from "../canvas/figureInk";
import type { SharedTimeAxis } from "./timeAlignment";

/** The last pixels above the plot, where the line bends to the exact time. */
const BEND = 18;

/** Contact times as lines that run on through the light curve. */
export function drawSharedContacts(
  ctx: CanvasRenderingContext2D,
  { contactX }: SharedTimeAxis,
  cssH: number,
): void {
  ctx.save();
  ctx.strokeStyle = PLATE_INK.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const x of contactX) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, cssH);
  }
  ctx.stroke();
  ctx.restore();
}

/** Runs down from the planet and meets the plot at the current time. */
export function drawSharedTimeLine(
  ctx: CanvasRenderingContext2D,
  { cursorX }: SharedTimeAxis,
  planet: { x: number; y: number },
  cssH: number,
): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(planet.x, planet.y);
  ctx.lineTo(planet.x, cssH - BEND);
  ctx.lineTo(cursorX, cssH);
  // The dark casing keeps the line readable on the bright star.
  for (const [strokeStyle, lineWidth] of [
    [PLATE_INK.sky, 4],
    [PLATE_INK.ink, 1.25],
  ] as const) {
    ctx.strokeStyle = strokeStyle;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
  ctx.restore();
}
