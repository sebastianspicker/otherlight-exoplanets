/**
 * Resolves occulter geometry and draws the scene overlays.
 */
import { createLabelPlacer, type LabelPlacer } from "./sceneLabels";
import { PLATE_INK, figureFont, inkFor } from "../canvas/figureInk";
import type { BrowserScenarioDraft } from "../../../domain/model/types";
import type { RenderOcculterGeometry, SimulationFrame } from "../../../domain/simulation/frames";

import { drawGhostGeometry } from "./sceneComparison";
import { drawBody } from "./sceneBodies";
import { atmosphereHaloStyle, drawAtmosphereHalo, drawRingAnnulus, ringColor } from "./sceneAtmosphereRings";
import { drawStarGeometry } from "./sceneStars";
import type { DebugOverlayData } from "./overlays";
import type { SceneDidacticOverlayState, ScratchPoint, ToPxInto } from "./sceneTypes";
import type { StarDiskCache } from "./starDisk";

const labelFont = (): string => figureFont(12);

type EventMarker = SimulationFrame["renderSignals"]["eventMarkers"][number];
type TimingMarker = NonNullable<SimulationFrame["renderSignals"]["timingMarkers"]>[number];
type DidacticLine = NonNullable<SceneDidacticOverlayState["lines"]>[number];
type DidacticPoint = NonNullable<SceneDidacticOverlayState["points"]>[number];
type DidacticBadge = NonNullable<SceneDidacticOverlayState["badges"]>[number];

export function resolveOcculterGeometry(
  params: BrowserScenarioDraft,
  step: SimulationFrame,
): RenderOcculterGeometry[] {
  const fromSignals = step.renderSignals?.occulterGeometry ?? [];
  if (fromSignals.length > 0) return fromSignals;

  const fallback: RenderOcculterGeometry[] = [
    {
      body: "planet",
      kind: "circle",
      center: step.kinematics.planetSky,
      radius: params.planet.r,
    },
  ];
  if (params.moon && step.kinematics.moonSky) {
    fallback.push({
      body: "moon",
      kind: "circle",
      center: step.kinematics.moonSky,
      radius: params.moon.r,
    });
  }
  return fallback;
}

export function fillOverlayData(overlayData: DebugOverlayData, step: SimulationFrame): DebugOverlayData {
  overlayData.nOcculters = overlayDefault(step.debug?.nOcculters, step.renderSignals.occulterGeometry.length);
  overlayData.bPlanet = step.debug?.bPlanet;
  overlayData.bMoon = step.debug?.bMoon;
  overlayData.tdvRatio = step.debug?.tdvRatio;
  overlayData.vPlanetSky = step.debug?.vPlanetSky;
  overlayData.vPlanetSkyRef = step.debug?.vPlanetSkyRef;
  overlayData.baselineFluxUsed = overlayDefault(step.debug?.baselineFluxUsed, step.flux.stellarPreTransit);
  overlayData.displayFluxValue = overlayDefault(step.debug?.displayFluxValue, step.flux.total);
  overlayData.stellarVariabilityFlux = overlayDefault(
    step.debug?.stellarVariabilityFlux,
    step.flux.stellarVariability,
  );
  overlayData.fluxTransitFactor = step.flux.transitFactor;
  overlayData.fluxTotal = step.flux.total;
  return overlayData;
}

const overlayDefault = <T>(value: T | undefined, fallback: T): T => {
  return value ?? fallback;
};

export function drawEventMarkers(args: {
  ctx: CanvasRenderingContext2D;
  cssH: number;
  markers: SimulationFrame["renderSignals"]["eventMarkers"];
  timingMarkers?: SimulationFrame["renderSignals"]["timingMarkers"];
}): void {
  const { ctx, cssH, markers, timingMarkers = [] } = args;
  const activeCount = activeEventMarkerCount(markers);
  const timingCount = finiteTimingMarkerCount(timingMarkers);
  if (activeCount === 0 && timingCount === 0) return;

  const x0 = 10;
  let y = Math.max(20, cssH - 20 - (activeCount + timingCount) * 18);

  ctx.save();
  ctx.font = labelFont();
  for (const marker of markers) {
    if (marker.active) y = drawEventMarkerRow(ctx, marker, x0, y);
  }
  for (const marker of timingMarkers) {
    if (Number.isFinite(marker.seconds)) y = drawTimingMarkerRow(ctx, marker, x0, y);
  }
  ctx.restore();
}

const activeEventMarkerCount = (markers: EventMarker[]): number => {
  let activeCount = 0;
  for (const marker of markers) {
    if (marker.active) activeCount++;
  }
  return activeCount;
};

const finiteTimingMarkerCount = (markers: TimingMarker[]): number => {
  let timingCount = 0;
  for (const marker of markers) {
    if (Number.isFinite(marker.seconds)) timingCount++;
  }
  return timingCount;
};

const drawEventMarkerRow = (
  ctx: CanvasRenderingContext2D,
  marker: EventMarker,
  x0: number,
  y: number,
): number => {
  drawMarkerRow(ctx, `event: ${marker.label}`, PLATE_INK.ink, x0, y);
  return y + 16;
};

const drawTimingMarkerRow = (
  ctx: CanvasRenderingContext2D,
  marker: TimingMarker,
  x0: number,
  y: number,
): number => {
  drawMarkerRow(ctx, `${marker.id}: ${(marker.seconds as number).toFixed(0)} s`, PLATE_INK.ink, x0, y);
  return y + 16;
};

const drawMarkerRow = (
  ctx: CanvasRenderingContext2D,
  text: string,
  color: string,
  x0: number,
  y: number,
): void => {
  ctx.fillStyle = "rgba(0,0,0,0.72)";
  ctx.fillRect(x0 - 4, y - 10, ctx.measureText(text).width + 12, 14);
  ctx.fillStyle = color;
  ctx.fillText(text, x0, y);
};

export function drawDidacticOverlay(args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  cssW: number;
  cssH: number;
  /** First badge row [CSS px]; lower while the observer gizmo takes the corner. */
  badgesTop?: number;
  overlay?: SceneDidacticOverlayState;
}): void {
  const { ctx, toPxInto, scratchPoint, pixelsPerUnit, cssW, cssH, badgesTop = 12, overlay } = args;
  if (!overlay) return;

  drawDidacticGhosts({ ctx, toPxInto, scratchPoint, pixelsPerUnit, cssW, cssH, overlay });
  const nameAt = createLabelPlacer(ctx);
  drawDidacticLines({ ctx, toPxInto, scratchPoint, overlay, nameAt });
  drawDidacticPoints({ ctx, toPxInto, scratchPoint, overlay, nameAt });
  drawDidacticBadges(ctx, overlay, cssW, badgesTop);
}

const drawDidacticGhosts = (args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  cssW: number;
  cssH: number;
  overlay: SceneDidacticOverlayState;
}): void => {
  const { ctx, toPxInto, scratchPoint, pixelsPerUnit, cssW, cssH, overlay } = args;
  for (const [labelIndex, ghost] of (overlay.ghosts ?? []).entries()) {
    drawGhostGeometry({ ctx, toPxInto, scratchPoint, pixelsPerUnit, ghost, labelIndex, cssW, cssH });
  }
};

const drawDidacticLines = (args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  overlay: SceneDidacticOverlayState;
  nameAt: LabelPlacer;
}): void => {
  const { ctx, toPxInto, scratchPoint, overlay, nameAt } = args;
  for (const line of overlay.lines ?? []) {
    drawDidacticLine(ctx, toPxInto, scratchPoint, line, nameAt);
  }
};

const drawDidacticLine = (
  ctx: CanvasRenderingContext2D,
  toPxInto: ToPxInto,
  scratchPoint: ScratchPoint,
  line: DidacticLine,
  nameAt: LabelPlacer,
): void => {
  // The scratch point is reused for the second end, so the first one is copied.
  const p0 = { ...toPxInto(line.x1, line.y1, scratchPoint) };
  const p1 = toPxInto(line.x2, line.y2, scratchPoint);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(p1.x, p1.y);
  // The dark casing keeps the line readable on the bright star.
  ctx.strokeStyle = PLATE_INK.sky;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = inkFor(line.color ?? PLATE_INK.ink3, "plate");
  ctx.lineWidth = 1.5;
  if (line.dashed) ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.setLineDash([]);
  if (line.label) nameAt(line.label, 0.5 * (p0.x + p1.x), Math.min(p0.y, p1.y) - 4, "center");
  ctx.restore();
};

const drawDidacticPoints = (args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  overlay: SceneDidacticOverlayState;
  nameAt: LabelPlacer;
}): void => {
  const { ctx, toPxInto, scratchPoint, overlay, nameAt } = args;
  for (const point of overlay.points ?? []) {
    drawDidacticPoint(ctx, toPxInto, scratchPoint, point, nameAt);
  }
};

const drawDidacticPoint = (
  ctx: CanvasRenderingContext2D,
  toPxInto: ToPxInto,
  scratchPoint: ScratchPoint,
  point: DidacticPoint,
  nameAt: LabelPlacer,
): void => {
  const p = toPxInto(point.x, point.y, scratchPoint);
  ctx.save();
  ctx.fillStyle = inkFor(point.color ?? PLATE_INK.ink, "plate");
  ctx.beginPath();
  ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
  ctx.fill();
  if (point.label) nameAt(point.label, p.x + 5, p.y - 4, "left");
  ctx.restore();
};

const drawDidacticBadges = (
  ctx: CanvasRenderingContext2D,
  overlay: SceneDidacticOverlayState,
  cssW: number,
  top: number,
): void => {
  const badges = overlay.badges ?? [];
  if (badges.length === 0) return;

  let x = didacticBadgeRowStart(cssW);
  let y = top;
  ctx.save();
  ctx.font = labelFont();
  for (const badge of badges) {
    const next = drawDidacticBadge(ctx, badge, x, y, cssW);
    x = next.x;
    y = next.y;
  }
  ctx.restore();
};

const drawDidacticBadge = (
  ctx: CanvasRenderingContext2D,
  badge: DidacticBadge,
  x: number,
  y: number,
  cssW: number,
): { x: number; y: number } => {
  const width = ctx.measureText(badge.label).width + 16;
  const pos = didacticBadgePosition(x, y, width, cssW);
  ctx.fillStyle = "rgba(0,0,0,0.72)";
  ctx.fillRect(pos.x, pos.y, width, 16);
  ctx.fillStyle = inkFor(badge.color ?? PLATE_INK.ink, "plate");
  ctx.fillText(badge.label, pos.x + 8, pos.y + 12);
  return { x: pos.x + width + 6, y: pos.y };
};

const didacticBadgePosition = (
  x: number,
  y: number,
  width: number,
  cssW: number,
): { x: number; y: number } => {
  const rowStart = didacticBadgeRowStart(cssW);
  // A badge already at the row start stays: wrapping it would only leave this row empty.
  if (x + width <= cssW - 12 || x <= rowStart) return { x, y };
  return { x: rowStart, y: y + 18 };
};

const didacticBadgeRowStart = (cssW: number): number => {
  return Math.max(12, cssW - 320);
};

export function drawOcculterGeometry(args: {
  ctx: CanvasRenderingContext2D;
  toPxInto: ToPxInto;
  scratchPoint: ScratchPoint;
  pixelsPerUnit: number;
  starDiskCache: StarDiskCache;
  secondaryStarParamsScratch: BrowserScenarioDraft;
  params: BrowserScenarioDraft;
  geometry: RenderOcculterGeometry;
  rStar: number;
  resolveSecondaryStarParams: (r: number) => BrowserScenarioDraft;
}): void {
  const {
    ctx,
    toPxInto,
    scratchPoint,
    pixelsPerUnit,
    starDiskCache,
    secondaryStarParamsScratch,
    params,
    geometry,
    rStar,
    resolveSecondaryStarParams,
  } = args;

  if (geometry.body === "star" && geometry.kind === "circle") {
    drawStarGeometry({
      ctx,
      toPxInto,
      scratchPoint,
      pixelsPerUnit,
      starDiskCache,
      params: secondaryStarParamsScratch,
      x: geometry.center.x,
      y: geometry.center.y,
      r: geometry.radius,
      variant: "secondary",
      resolveSecondaryStarParams,
    });
    return;
  }

  if (geometry.kind === "circle") {
    const halo =
      geometry.body === "planet" || geometry.body === "moon"
        ? atmosphereHaloStyle(params, geometry.body, geometry.radius)
        : null;
    if (halo) {
      drawAtmosphereHalo({
        ctx,
        toPxInto,
        scratchPoint,
        pixelsPerUnit,
        x: geometry.center.x,
        y: geometry.center.y,
        innerRadius: geometry.radius,
        outerRadius: halo.outerRadius,
        innerColor: halo.innerColor,
        outerColor: halo.outerColor,
        alphaScale: halo.alphaScale,
      });
    }
  }

  if (geometry.kind !== "ring") {
    drawBody({ ctx, toPxInto, scratchPoint, pixelsPerUnit, geometry, rStar });
    return;
  }

  drawRingAnnulus({
    ctx,
    toPxInto,
    scratchPoint,
    pixelsPerUnit,
    x: geometry.center.x,
    y: geometry.center.y,
    innerRadius: geometry.innerRadius,
    outerRadius: geometry.outerRadius,
    inclination: geometry.inclination,
    angle: geometry.angle,
    opacity: geometry.opacity,
    // In front of the star the ring dims it by its opacity, like the light curve.
    color:
      geometry.center.z >= 0 &&
      Math.hypot(geometry.center.x, geometry.center.y) < rStar + geometry.outerRadius
        ? PLATE_INK.sky
        : ringColor(geometry.body),
  });
}
