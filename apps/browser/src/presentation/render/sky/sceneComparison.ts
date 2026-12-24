/** Draws labelled comparison outlines without changing physical geometry. */
import { PLATE_INK, figureFont, figureText, inkFor } from "../canvas/figureInk";
import type { SceneGhostGeometry, ScratchPoint, ToPxInto } from "./sceneTypes";

export const drawGhostGeometry = (args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  ghost: SceneGhostGeometry;
  labelIndex: number;
  /** Canvas size in CSS pixels; labels stay inside it. */
  cssW: number;
  cssH: number;
}): void => {
  const { ctx, toPxInto, scratchPoint, pixelsPerUnit, ghost, labelIndex, cssW } = args;
  const color = ghost.color ? inkFor(ghost.color, "plate") : PLATE_INK.ink3;
  for (const geometry of ghost.geometry) {
    const p = toPxInto(geometry.center.x, geometry.center.y, scratchPoint);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(labelIndex % 2 === 0 ? [5, 4] : []);
    ctx.globalAlpha = 1;
    ctx.beginPath();
    if (geometry.kind === "circle") {
      ctx.arc(p.x, p.y, geometry.radius * pixelsPerUnit, 0, Math.PI * 2);
    } else if (geometry.kind === "ellipse") {
      ctx.ellipse(
        p.x,
        p.y,
        geometry.rx * pixelsPerUnit,
        geometry.ry * pixelsPerUnit,
        -geometry.angle,
        0,
        Math.PI * 2,
      );
    } else {
      const q = Math.max(
        0.05,
        Math.abs(Math.cos(Number.isFinite(geometry.inclination) ? geometry.inclination : 0)),
      );
      ctx.ellipse(
        p.x,
        p.y,
        geometry.outerRadius * pixelsPerUnit,
        geometry.outerRadius * pixelsPerUnit * q,
        -geometry.angle,
        0,
        Math.PI * 2,
      );
      const innerRx = geometry.innerRadius * pixelsPerUnit;
      // Start the inner edge where its rotated ellipse begins, so no connector line is stroked.
      ctx.moveTo(p.x + innerRx * Math.cos(-geometry.angle), p.y + innerRx * Math.sin(-geometry.angle));
      ctx.ellipse(p.x, p.y, innerRx, innerRx * q, -geometry.angle, 0, Math.PI * 2);
    }
    ctx.strokeStyle = PLATE_INK.sky;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
  drawGhostLabel(args, color, cssW);
};

/** Names a ghost once, beside its first body, on the side its index gives and never off the canvas. */
function drawGhostLabel(args: Parameters<typeof drawGhostGeometry>[0], color: string, cssW: number): void {
  const { ctx, toPxInto, scratchPoint, ghost, labelIndex } = args;
  const anchor = ghost.geometry[0]?.center;
  if (!anchor) return;
  const p = toPxInto(anchor.x, anchor.y, scratchPoint);
  const side = labelIndex % 2 === 0 ? -1 : 1;
  ctx.save();
  const isModelName = ghost.label.length === 1;
  ctx.font = figureFont(isModelName ? 16 : 12, "sans", "600");
  const width = ctx.measureText(ghost.label).width;
  const reach = isModelName ? 145 : 70;
  const edge = 8 + width + 5;
  const labelX = Math.min(cssW - edge, Math.max(edge, p.x + side * reach));
  // Above the body, or below it when the canvas edge is too close.
  const rise = p.y - 48 >= 24 ? -1 : 1;
  const labelY = Math.min(p.y + rise * 48, args.cssH - figureText(18));
  // A dark casing keeps the leader and the name readable on the bright star as well as on the sky.
  ctx.beginPath();
  ctx.moveTo(p.x + side * 12, p.y + rise * 12);
  ctx.lineTo(labelX, labelY);
  ctx.lineJoin = "round";
  ctx.strokeStyle = PLATE_INK.sky;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = side < 0 ? "right" : "left";
  ctx.textBaseline = rise < 0 ? "bottom" : "top";
  ctx.strokeStyle = PLATE_INK.sky;
  ctx.lineWidth = 4;
  ctx.strokeText(ghost.label, labelX + side * 5, labelY);
  ctx.fillStyle = color;
  ctx.fillText(ghost.label, labelX + side * 5, labelY);
  ctx.restore();
}
