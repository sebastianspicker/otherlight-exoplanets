/**
 * Draws bodies and their occlusion hints.
 */
import { PLATE_INK } from "../canvas/figureInk";
import { toFinitePositiveOr } from "../../../domain/model/units";
import type { RenderOcculterGeometry } from "../../../domain/simulation/frames";

import type { ScratchPoint, ToPxInto } from "./sceneTypes";

type SilhouetteGeometry = Extract<RenderOcculterGeometry, { kind: "circle" | "ellipse" }>;

type BodyDrawArgs = {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  geometry: SilhouetteGeometry;
  rStar: number;
};

const semiAxes = (geometry: SilhouetteGeometry): { rx: number; ry: number; angle: number } =>
  geometry.kind === "circle" ? { rx: geometry.radius, ry: geometry.radius, angle: 0 } : geometry;

/** Adds the body outline to the current path. */
function traceSilhouette(args: BodyDrawArgs): void {
  const { ctx, toPxInto, scratchPoint, pixelsPerUnit, geometry } = args;
  const { rx, ry, angle } = semiAxes(geometry);
  const p = toPxInto(geometry.center.x, geometry.center.y, scratchPoint);
  const rxPx = toFinitePositiveOr(rx, 1e-6) * pixelsPerUnit;
  const ryPx = toFinitePositiveOr(ry, 1e-6) * pixelsPerUnit;
  // Canvas y points down; physics angles rotate the rx axis from +x toward +y (up).
  const rotation = Number.isFinite(angle) ? -angle : 0;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, rxPx, ryPx, rotation, 0, Math.PI * 2);
}

/** Fills the body: a dark silhouette while it covers the star, otherwise an outlined grey disc. */
export function drawBody(args: BodyDrawArgs): void {
  const { ctx, geometry, rStar } = args;
  const { x, y, z } = geometry.center;
  const { rx, ry } = semiAxes(geometry);
  const transitSilhouette = z >= 0 && Math.hypot(x, y) < rStar + Math.max(rx, ry);
  ctx.save();
  traceSilhouette(args);
  ctx.fillStyle = transitSilhouette ? PLATE_INK.sky : bodyColor(geometry.body);
  ctx.fill();
  if (!transitSilhouette) {
    ctx.strokeStyle = PLATE_INK.ink3;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/** Dashed outline of a body hidden behind the star; drawn after the star, which would cover it. */
export function drawOcclusionHint(args: BodyDrawArgs): void {
  const { ctx, geometry, rStar } = args;
  const { x, y, z } = geometry.center;
  if (!(z < 0 && Math.hypot(x, y) < toFinitePositiveOr(rStar, 1))) return;
  ctx.save();
  ctx.globalAlpha = 0.6;
  ctx.strokeStyle = PLATE_INK.sky;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  traceSilhouette(args);
  ctx.stroke();
  ctx.restore();
}

function bodyColor(body: "planet" | "moon" | "star"): string {
  if (body === "star") return PLATE_INK.star;
  return body === "planet" ? PLATE_INK.line : PLATE_INK.ink3;
}
