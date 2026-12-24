/** Names points and lines on the sky, readable on the bright star and clear of each other. */
import { PLATE_INK, figureFont, figureText } from "../canvas/figureInk";

type Box = { left: number; right: number; top: number; bottom: number };

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** Draws labels of one frame; each new one moves up, then down, until it is free. */
export function createLabelPlacer(ctx: CanvasRenderingContext2D) {
  const placed: Box[] = [];
  const height = figureText(14);

  return (text: string, x: number, y: number, align: "left" | "center"): void => {
    ctx.save();
    ctx.font = figureFont(12);
    const width = ctx.measureText(text).width;
    const left = align === "center" ? x - width / 2 : x;
    const boxAt = (step: number): Box => {
      const bottom = y - step * height;
      return { left: left - 3, right: left + width + 3, top: bottom - height, bottom };
    };
    const free = [0, 1, 2, 3, 4, 5, -2, -3, -4]
      .map(boxAt)
      .find((box) => box.top >= 0 && !placed.some((other) => overlaps(box, other)));
    const box = free ?? boxAt(0);
    placed.push(box);
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.lineJoin = "round";
    ctx.strokeStyle = PLATE_INK.sky;
    ctx.lineWidth = 4;
    ctx.strokeText(text, left, box.bottom);
    ctx.fillStyle = PLATE_INK.ink;
    ctx.fillText(text, left, box.bottom);
    ctx.restore();
  };
}

export type LabelPlacer = ReturnType<typeof createLabelPlacer>;
