/**
 * Draws the star geometry.
 */
import type { BrowserScenarioDraft } from "../../../domain/model/types";
import { toFinitePositiveOr } from "../../../domain/model/units";

import { PLATE_INK } from "../canvas/figureInk";
import { drawStarDisk, type StarDiskCache } from "./starDisk";
import type { ScratchPoint, ToPxInto } from "./sceneTypes";

export function drawStarGeometry(args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  starDiskCache: StarDiskCache;
  params: BrowserScenarioDraft;
  x: number;
  y: number;
  r: number;
  variant: "primary" | "secondary";
  /** Observer time [s] for evolving brightness patches. */
  tSec?: number;
  /** Turn of the sky view [rad]. */
  viewAngle?: number;
  resolveSecondaryStarParams: (r: number) => BrowserScenarioDraft;
}): void {
  const {
    ctx,
    toPxInto,
    scratchPoint,
    pixelsPerUnit,
    starDiskCache,
    params,
    x,
    y,
    r,
    variant,
    tSec,
    viewAngle,
    resolveSecondaryStarParams,
  } = args;
  const centerPx = toPxInto(x, y, scratchPoint);
  const starParams = variant === "primary" ? params : resolveSecondaryStarParams(r);

  drawStarDisk(ctx, starParams, {
    centerPx,
    pixelsPerUnit,
    useLimbDarkening: variant === "primary",
    cache: starDiskCache,
    showPatches: variant === "primary",
    tSec,
    viewAngle,
    drawOutline: true,
    baseColor: variant === "primary" ? PLATE_INK.star : "#cfdcf5",
    highlightColor: variant === "primary" ? "#ffd876" : "#ffffff",
    outlineStyle:
      variant === "primary"
        ? { strokeStyle: "rgba(255, 244, 215, 0.35)", lineWidth: 1.1 }
        : { strokeStyle: "rgba(212, 232, 255, 0.32)", lineWidth: 1 },
  });

  if (variant !== "secondary") return;

  const rr = toFinitePositiveOr(r, 1) * pixelsPerUnit;
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.strokeStyle = "rgba(255,255,255,0.26)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(centerPx.x, centerPx.y, rr * 1.08, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}
