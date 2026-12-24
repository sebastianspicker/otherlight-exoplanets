// Canvas2D sky-plane renderer; visual-only contract: do not mutate simulation state and keep the
// shared observer/sky.z convention with display-only limb darkening.

import { PLATE_INK } from "../canvas/figureInk";
import type { BrowserScenarioDraft } from "../../../domain/model/types";
import { toFinitePositiveOr } from "../../../domain/model/units";
import type { Vec3 } from "../../../domain/orbits/vec3";
import type { RenderOcculterGeometry, SimulationFrame } from "../../../domain/simulation/frames";

import { attachCanvasResizeObserver, ensureHiDPICanvas, type SizeInfo } from "../canvas/canvasUtil";
import { StarDiskCache } from "./starDisk";
import { compareDrawables, type Drawable } from "./canvas2dOrbitProjector";
import { drawOcclusionHint } from "./sceneBodies";
import { drawStarGeometry } from "./sceneStars";
import { observerGizmoBottom } from "./observerGizmoInset";
import {
  drawDidacticOverlay,
  drawEventMarkers,
  drawOcculterGeometry,
  fillOverlayData,
  resolveOcculterGeometry,
} from "./sceneOverlays";
import {
  defaultDebugOverlayToggles,
  normalizeObserverDirSafe,
  drawDebugOverlay,
  type DebugOverlayData,
  type DebugOverlayToggles,
} from "./overlays";
import type { SceneDidacticOverlayState } from "./sceneTypes";
import { drawSharedContacts, drawSharedTimeLine } from "./sharedAxisLines";
import type { SharedTimeAxis, SkyView } from "./timeAlignment";
import { rotateGeometry, rotateOverlay } from "./viewRotation";

export type { DebugOverlayData, DebugOverlayToggles } from "./overlays";

export type Canvas2DRendererOptions = {
  /**
   * If true, recompute the scene scale every frame.
   * Default: false (fit once, then keep scale stable until invalidated).
   */
  autoFitScene?: boolean;
};

type ScreenPoint = { x: number; y: number };

function getCanvas2DContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas2DRenderer: 2D context unavailable.");
  return ctx;
}

function rendererOptionDefault<T>(value: T | undefined, fallback: T): T {
  return value ?? fallback;
}

function rendererCssSize(
  size: SizeInfo | undefined,
  canvas: HTMLCanvasElement,
): { cssW: number; cssH: number } {
  return {
    cssW: rendererOptionDefault(size?.cssW, rendererOptionDefault(canvas.clientWidth, canvas.width)),
    cssH: rendererOptionDefault(size?.cssH, rendererOptionDefault(canvas.clientHeight, canvas.height)),
  };
}

/** Half width and half height of the scene in metres. */
type SceneExtent = { x: number; y: number };

function sceneExtent(params: BrowserScenarioDraft, geometries: RenderOcculterGeometry[]): SceneExtent {
  const rStar = toFinitePositiveOr(params.star?.r, 1);
  const extent = { x: orbitReach(params, rStar), y: rStar };
  for (const geometry of geometries) {
    const radii = geometryExtentRadii(geometry);
    extent.x = Math.max(extent.x, finiteAbs(geometry.center.x) + radii.x);
    extent.y = Math.max(extent.y, finiteAbs(geometry.center.y) + radii.y);
  }
  return extent;
}

/** Beyond this many star radii a wide orbit would shrink the star to a dot. */
const MAX_REACH_IN_STAR_RADII = 8;

/** How far the planet gets from the star, so that it stays in view after the scale is fitted once. */
function orbitReach(params: BrowserScenarioDraft, rStar: number): number {
  const orbit = params.planet?.orbit;
  if (!orbit || typeof orbit === "function") return rStar;
  const apoapsis = toFinitePositiveOr(orbit.a, rStar) * (1 + finiteAbs(orbit.e)) + params.planet.r;
  return Math.max(rStar, Math.min(apoapsis, MAX_REACH_IN_STAR_RADII * rStar));
}

const finiteAbs = (value: number): number => (Number.isFinite(value) ? Math.abs(value) : 0);

function geometryExtentRadii(geometry: RenderOcculterGeometry): { x: number; y: number } {
  if (geometry.kind === "circle") {
    const r = toFinitePositiveOr(geometry.radius, 1e-6);
    return { x: r, y: r };
  }
  if (geometry.kind === "ellipse") {
    return {
      x: toFinitePositiveOr(geometry.rx, 1e-6),
      y: toFinitePositiveOr(geometry.ry, 1e-6),
    };
  }
  const r = toFinitePositiveOr(geometry.outerRadius, 1e-6);
  return { x: r, y: r };
}

function sceneScaleForSize(cssW: number, cssH: number, extent: SceneExtent): number {
  const usable = 0.5 * (1 - 0.12);
  return Math.max(1e-12, Math.min((cssW * usable) / extent.x, (cssH * usable) / extent.y));
}

export class Canvas2DRenderer {
  private ctx: CanvasRenderingContext2D;
  private size?: SizeInfo;
  private scratchPoint0 = { x: 0, y: 0 };
  private viewportCx = 0;
  private viewportCy = 0;
  private overlayDataScratch: DebugOverlayData = {};
  private secondaryStarParamsScratch: BrowserScenarioDraft = {
    observer: { dir: { x: 0, y: 0, z: 1 } },
    star: { r: 1 },
    planet: {
      r: 1,
      orbit: { a: 1, e: 0, inc: 0, Omega: 0, omega: 0, period: 1, t0: 0 },
    },
  };

  /**
   * World -> CSS pixel scale (simulation length units to pixels).
   * Keep this purely visual; it must not be fed back into physics.
   */
  public pixelsPerUnit = 1.2;
  private basePixelsPerUnit = 1.2;
  /** Scene size the scale was fitted for, kept to rescale with the canvas. */
  private fittedExtent?: SceneExtent;
  private view: SkyView = { viewAngle: 0 };
  private zoomMultiplier = 1;

  /** Debug overlay toggles (visual-only). */
  public debug: DebugOverlayToggles = defaultDebugOverlayToggles();

  private starDiskCache = new StarDiskCache();
  // Bound once: the draw helpers take these per body per frame.
  private readonly boundToPxInto = this.toPxInto.bind(this);
  private readonly boundResolveSecondaryStarParams = this.resolveSecondaryStarParams.bind(this);
  private drawList: Drawable[] = [];
  private autoFitScene = false;
  private hasSceneScale = false;
  private didacticOverlay?: SceneDidacticOverlayState;
  private detachResizeObserver: () => void = () => {};
  /** Set by the composition root so a paused scene repaints after a container resize. */
  onResize?: () => void;

  constructor(
    private canvas: HTMLCanvasElement,
    opts: Canvas2DRendererOptions = {},
  ) {
    this.ctx = getCanvas2DContext(canvas);
    this.autoFitScene = opts.autoFitScene ?? false;

    this.detachResizeObserver = attachCanvasResizeObserver(this.canvas, () => this.onResize?.());
    this.size = ensureHiDPICanvas(this.canvas, this.ctx, this.size);
    this.updateViewportCenter();
  }

  /** Disconnect the ResizeObserver. Call when the renderer is permanently discarded. */
  public dispose(): void {
    this.detachResizeObserver();
  }

  public setAutoFitScene(enabled: boolean): void {
    this.autoFitScene = enabled;
    if (enabled) this.hasSceneScale = false;
  }

  public invalidateSceneScale(): void {
    this.hasSceneScale = false;
  }

  public setZoomMultiplier(multiplier: number): number {
    const next = Number.isFinite(multiplier) ? Math.min(512, Math.max(0.125, multiplier)) : 1;
    this.zoomMultiplier = next;
    this.pixelsPerUnit = this.basePixelsPerUnit * this.zoomMultiplier;
    return this.zoomMultiplier;
  }

  public getZoomMultiplier(): number {
    return this.zoomMultiplier;
  }

  public resetZoom(): void {
    this.setZoomMultiplier(1);
  }

  /** Turns the view with the motion and, near a transit, takes its scale from the plot below. */
  public setView(view: SkyView): void {
    const turned = view.viewAngle !== this.view.viewAngle;
    const leavesSharedAxis = this.view.shared !== undefined && view.shared === undefined;
    if (turned || leavesSharedAxis) this.hasSceneScale = false;
    this.view = view;
  }

  /** Manual zoom breaks the shared scale, so the view then keeps its own. */
  private sharedAxis(): SharedTimeAxis | undefined {
    return this.zoomMultiplier === 1 ? this.view.shared : undefined;
  }

  public setDidacticOverlay(overlay?: SceneDidacticOverlayState): void {
    this.didacticOverlay = overlay;
  }

  private updateViewportCenter(): void {
    const { cssW, cssH } = rendererCssSize(this.size, this.canvas);
    this.viewportCx = cssW * 0.5;
    this.viewportCy = cssH * 0.5;
  }

  /** Convert sky-plane world coords (x,y) to CSS pixel coords. */
  private toPxInto(x: number, y: number, out: ScreenPoint): ScreenPoint {
    // Convention: world +y is up; canvas +y is down.
    out.x = this.viewportCx + x * this.pixelsPerUnit;
    out.y = this.viewportCy - y * this.pixelsPerUnit;
    return out;
  }

  private fitSceneScale(params: BrowserScenarioDraft, geometries: RenderOcculterGeometry[]): void {
    const { cssW, cssH } = rendererCssSize(this.size, this.canvas);
    if (!(cssW > 0 && cssH > 0)) return;
    this.fittedExtent = sceneExtent(params, geometries);
    this.applyFittedScale(cssW, cssH, this.fittedExtent);
  }

  private applyFittedScale(cssW: number, cssH: number, extent: SceneExtent): void {
    this.basePixelsPerUnit = sceneScaleForSize(cssW, cssH, extent);
    this.pixelsPerUnit = this.basePixelsPerUnit * this.zoomMultiplier;
  }

  /** Keeps the fitted extent in view across a resize. */
  private rescaleSceneToCanvas(): void {
    const { cssW, cssH } = rendererCssSize(this.size, this.canvas);
    if (cssW > 0 && cssH > 0 && this.fittedExtent) this.applyFittedScale(cssW, cssH, this.fittedExtent);
  }

  private drawStar(params: BrowserScenarioDraft, tSec: number): void {
    drawStarGeometry({
      ctx: this.ctx,
      toPxInto: this.boundToPxInto,
      scratchPoint: this.scratchPoint0,
      pixelsPerUnit: this.pixelsPerUnit,
      starDiskCache: this.starDiskCache,
      params,
      x: 0,
      y: 0,
      r: params.star.r,
      viewAngle: this.view.viewAngle,
      variant: "primary",
      tSec,
      resolveSecondaryStarParams: this.boundResolveSecondaryStarParams,
    });
  }

  private resolveSecondaryStarParams(r: number): BrowserScenarioDraft {
    const params = this.secondaryStarParamsScratch;
    params.star.r = r;
    params.star.photometry = undefined;
    return params;
  }

  private toOverlayData(step: SimulationFrame): DebugOverlayData {
    return fillOverlayData(this.overlayDataScratch, step);
  }

  private drawEventMarkers(step: SimulationFrame): void {
    if (!this.debug.enabled) return;
    drawEventMarkers({
      ctx: this.ctx,
      cssH: this.size?.cssH ?? 0,
      markers: step.renderSignals.eventMarkers,
      timingMarkers: step.renderSignals.timingMarkers,
    });
  }

  private drawOcculterGeometry(
    params: BrowserScenarioDraft,
    geometry: RenderOcculterGeometry,
    rStar: number,
  ): void {
    drawOcculterGeometry({
      ctx: this.ctx,
      toPxInto: this.boundToPxInto,
      scratchPoint: this.scratchPoint0,
      pixelsPerUnit: this.pixelsPerUnit,
      starDiskCache: this.starDiskCache,
      secondaryStarParamsScratch: this.secondaryStarParamsScratch,
      params,
      geometry,
      rStar,
      resolveSecondaryStarParams: this.boundResolveSecondaryStarParams,
    });
  }

  private prepareFrame(params: BrowserScenarioDraft, geometries: RenderOcculterGeometry[]): SizeInfo {
    this.size = ensureHiDPICanvas(this.canvas, this.ctx, this.size);
    this.updateViewportCenter();
    const shared = this.sharedAxis();
    if (shared) {
      this.pixelsPerUnit = shared.pixelsPerUnit;
      this.viewportCx = shared.starX;
    } else {
      this.updateSceneScaleIfNeeded(params, geometries);
    }
    return this.size;
  }

  private updateSceneScaleIfNeeded(params: BrowserScenarioDraft, geometries: RenderOcculterGeometry[]): void {
    if (!(this.autoFitScene || !this.hasSceneScale)) return this.rescaleSceneToCanvas();
    this.fitSceneScale(params, geometries);
    this.hasSceneScale = true;
  }

  private drawFrameBackground(cssW: number, cssH: number): void {
    this.ctx.fillStyle = PLATE_INK.sky;
    this.ctx.fillRect(0, 0, cssW, cssH);
  }

  /** The body whose motion sets the view: the planet, or the companion star of a binary. */
  private viewGeometries(params: BrowserScenarioDraft, step: SimulationFrame): RenderOcculterGeometry[] {
    const { viewAngle } = this.view;
    const geometries = resolveOcculterGeometry(params, step);
    return viewAngle === 0 ? geometries : geometries.map((item) => rotateGeometry(item, viewAngle));
  }

  private resolveFrameObserverDir(params: BrowserScenarioDraft, step: SimulationFrame): Vec3 {
    return normalizeObserverDirSafe(step.renderSignals.orbitFrames.observerDir ?? params.observer?.dir);
  }

  private prepareSceneDrawList(geometries: RenderOcculterGeometry[]): Drawable[] {
    const drawList = this.drawList;
    let drawCount = 0;
    this.setStarDrawItem(drawList, drawCount);
    drawCount++;
    for (const geometry of geometries) {
      this.setOcculterDrawItem(drawList, drawCount, geometry);
      drawCount++;
    }
    drawList.length = drawCount;
    this.sortSceneDrawList(drawList, drawCount);
    return drawList;
  }

  private setStarDrawItem(drawList: Drawable[], index: number): void {
    const drawItem = drawList[index] ?? { kind: "star", z: 0 };
    drawItem.kind = "star";
    drawItem.z = 0;
    drawItem.geometry = undefined;
    drawList[index] = drawItem;
  }

  private setOcculterDrawItem(drawList: Drawable[], index: number, geometry: RenderOcculterGeometry): void {
    const drawItem = drawList[index] ?? { kind: "occulter", z: 0, geometry };
    drawItem.kind = "occulter";
    drawItem.z = Number.isFinite(geometry.center.z) ? geometry.center.z : 0;
    drawItem.geometry = geometry;
    drawList[index] = drawItem;
  }

  private sortSceneDrawList(drawList: Drawable[], drawCount: number): void {
    if (drawCount === 2 && compareDrawables(drawList[0], drawList[1]) > 0) {
      const first = drawList[0];
      drawList[0] = drawList[1];
      drawList[1] = first;
      return;
    }
    if (drawCount > 2) drawList.sort(compareDrawables);
  }

  private drawSceneDrawList(drawList: Drawable[], params: BrowserScenarioDraft, tSec: number): void {
    for (const item of drawList) {
      if (item.kind === "star") {
        this.drawStar(params, tSec);
        continue;
      }
      if (item.geometry) this.drawOcculterGeometry(params, item.geometry, params.star.r);
    }
    for (const { geometry } of drawList) {
      if (!geometry || geometry.kind === "ring" || geometry.body === "star") continue;
      drawOcclusionHint({
        ctx: this.ctx,
        toPxInto: this.boundToPxInto,
        scratchPoint: this.scratchPoint0,
        pixelsPerUnit: this.pixelsPerUnit,
        geometry,
        rStar: params.star.r,
      });
    }
  }

  private drawDidacticOverlayForFrame({ cssW, cssH }: SizeInfo): void {
    const showsGizmo = this.debug.enabled !== false && this.debug.showObserverDir !== false;
    drawDidacticOverlay({
      ctx: this.ctx,
      toPxInto: this.boundToPxInto,
      scratchPoint: this.scratchPoint0,
      pixelsPerUnit: this.pixelsPerUnit,
      cssW,
      cssH,
      badgesTop: showsGizmo ? observerGizmoBottom(cssH) + 8 : 12,
      overlay: rotateOverlay(this.didacticOverlay, this.view.viewAngle),
    });
  }

  /** Joins the planet to its moment on the time axis below. */
  private drawTimeLine(shared: SharedTimeAxis, geometries: RenderOcculterGeometry[], cssH: number): void {
    const planet = geometries.find((geometry) => geometry.body === "planet");
    if (!planet) return;
    const { x, y } = this.toPxInto(planet.center.x, planet.center.y, this.scratchPoint0);
    drawSharedTimeLine(this.ctx, shared, { x, y }, cssH);
  }

  private drawDebugOverlayForFrame(size: SizeInfo, observerDir: Vec3, step: SimulationFrame): void {
    drawDebugOverlay(this.ctx, size, this.toOverlayData(step), observerDir, this.debug);
  }

  /** Render one canonical simulation frame. */
  drawFrame(params: BrowserScenarioDraft, step: SimulationFrame): void {
    const geometries = this.viewGeometries(params, step);
    const size = this.prepareFrame(params, geometries);
    this.drawFrameBackground(size.cssW, size.cssH);
    const shared = this.sharedAxis();
    if (shared) drawSharedContacts(this.ctx, shared, size.cssH);

    const observerDir = this.resolveFrameObserverDir(params, step);
    this.drawSceneDrawList(this.prepareSceneDrawList(geometries), params, step.tObsSec);
    if (shared) this.drawTimeLine(shared, geometries, size.cssH);
    this.drawEventMarkers(step);
    this.drawDidacticOverlayForFrame(size);
    this.drawDebugOverlayForFrame(size, observerDir, step);
  }
}
