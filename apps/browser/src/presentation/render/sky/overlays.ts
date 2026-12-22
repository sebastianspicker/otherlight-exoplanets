/** Renders non-physical scene overlays separately from celestial-body drawing. */
//
// Canvas2D overlay helpers (debug HUD, observer gizmo, marker).
//
// Design goals:
// - Visualization only: never mutate simulation state.
// - Robust against NaN/Infinity / near-zero vectors.
// - Keep conventions consistent with core/types.ts and render/canvas2d.ts:
//   observer.dir points from star to observer; larger sky.z means closer to observer. [file:100][file:119]

import { FIGURE_FONTS } from "../canvas/figureInk";
import type { Vec3 } from "../../../domain/orbits/vec3";
import { vIsFinite, vNormalizeOrThrow } from "../../../domain/orbits/vec3";
import type { SizeInfo } from "../canvas/canvasUtil";
import { drawObserverGizmoInsetResolved } from "./observerGizmoInset";
import type { OverlayTheme } from "./overlayTypes";

export type DebugOverlayToggles = {
  enabled?: boolean;

  /** Draw inset gizmo + textual observer direction readout. */
  showObserverDir?: boolean;

  /** Show number of occulters currently considered (from step.meta.nOcculters). */
  showOcculters?: boolean;

  /** Show front-of-star projected impact parameters b = sqrt(x^2 + y^2) / R*. */
  showImpactParams?: boolean;

  /** Show TDV-related diagnostics (from step.meta.*). */
  showTDV?: boolean;

  /** Show flux decomposition diagnostics (fluxTransitFactor, fluxTotal, baselineFluxUsed, ...). */
  showFluxDecomposition?: boolean;
};

export type RequiredDebugOverlayToggles = Required<DebugOverlayToggles>;

export type DebugOverlayData = {
  nOcculters?: number;
  bPlanet?: number;
  bMoon?: number;
  tdvRatio?: number;
  vPlanetSky?: number;
  vPlanetSkyRef?: number;
  baselineFluxUsed?: number;
  displayFluxValue?: number;
  stellarVariabilityFlux?: number;
  fluxTransitFactor?: number;
  fluxTotal?: number;
};

type DebugLineWriter = (s: string) => void;

const DEFAULT_THEME: OverlayTheme = {
  textColor: "rgba(223,228,238,0.82)",
  panelFill: "rgba(3,5,10,0.72)",
  panelStroke: "rgba(160,176,214,0.22)",
  accent: "rgba(138,180,255,0.95)",
  warn: "rgba(255,143,134,0.95)",
  font: `12px ${FIGURE_FONTS.mono}`,
  fontSmall: `11px ${FIGURE_FONTS.mono}`,
};

export function defaultDebugOverlayToggles(): RequiredDebugOverlayToggles {
  return {
    enabled: true,
    showObserverDir: true,
    showOcculters: true,
    showImpactParams: true,
    showTDV: true,
    showFluxDecomposition: false,
  };
}

function resolveDebugOverlayToggles(t?: DebugOverlayToggles): RequiredDebugOverlayToggles {
  const d = defaultDebugOverlayToggles();
  return {
    enabled: overlayDefault(t?.enabled, d.enabled),
    showObserverDir: overlayDefault(t?.showObserverDir, d.showObserverDir),
    showOcculters: overlayDefault(t?.showOcculters, d.showOcculters),
    showImpactParams: overlayDefault(t?.showImpactParams, d.showImpactParams),
    showTDV: overlayDefault(t?.showTDV, d.showTDV),
    showFluxDecomposition: overlayDefault(t?.showFluxDecomposition, d.showFluxDecomposition),
  };
}

function overlayDefault<T>(value: T | undefined, fallback: T): T {
  return value ?? fallback;
}

export function normalizeObserverDirSafe(dir: Vec3 | undefined): Vec3 {
  const fallback: Vec3 = { x: 0, y: 0, z: 1 };
  const d = dir ?? fallback;
  if (!vIsFinite(d)) return fallback;

  try {
    return vNormalizeOrThrow(d, 1e-15, "observer.dir must be non-zero.");
  } catch {
    // Fail-open: degenerate observer direction; fall back to default +Z view direction.
    return fallback;
  }
}

function canvasSizeValid(size: SizeInfo): boolean {
  return Number.isFinite(size.cssW) && Number.isFinite(size.cssH) && size.cssW >= 1 && size.cssH >= 1;
}

export function drawDebugOverlay(
  ctx: CanvasRenderingContext2D,
  size: SizeInfo,
  data: DebugOverlayData,
  /** Unit vector (see `normalizeObserverDirSafe`). */
  observerDir: Vec3,
  toggles?: DebugOverlayToggles,
): void {
  const dbg = resolveDebugOverlayToggles(toggles);
  if (!debugOverlayReady(dbg, size)) return;

  drawObserverGizmoIfEnabled(ctx, size, observerDir, DEFAULT_THEME, dbg);
  drawDebugTextBlock({ ctx, data, observerDir, dbg, theme: DEFAULT_THEME });
}

function debugOverlayReady(dbg: RequiredDebugOverlayToggles, size: SizeInfo): boolean {
  return dbg.enabled && canvasSizeValid(size);
}

function drawObserverGizmoIfEnabled(
  ctx: CanvasRenderingContext2D,
  size: SizeInfo,
  observerDir: Vec3,
  th: OverlayTheme,
  dbg: RequiredDebugOverlayToggles,
): void {
  if (dbg.showObserverDir) drawObserverGizmoInsetResolved(ctx, size, observerDir, th);
}

function drawDebugTextBlock(args: {
  ctx: CanvasRenderingContext2D;
  data: DebugOverlayData;
  observerDir: Vec3;
  dbg: RequiredDebugOverlayToggles;
  theme: OverlayTheme;
}): void {
  const { ctx, data, observerDir, dbg, theme } = args;
  ctx.save();
  ctx.fillStyle = theme.textColor;
  ctx.font = theme.font;
  const line = debugLineWriter(ctx);
  writeObserverDirectionLine(dbg, observerDir, line);
  writeOcculterLine(dbg, data, line);
  writeImpactParamLines(dbg, data, line);
  writeTdvLines(dbg, data, line);
  writeFluxDecompositionLines(dbg, data, line);
  ctx.restore();
}

function debugLineWriter(ctx: CanvasRenderingContext2D): DebugLineWriter {
  let y = 18;
  return (s: string) => {
    ctx.fillText(s, 10, y);
    y += 16;
  };
}

function writeObserverDirectionLine(
  dbg: RequiredDebugOverlayToggles,
  observerDir: Vec3,
  line: DebugLineWriter,
): void {
  if (!dbg.showObserverDir) return;
  line(
    `Observer dir = (${observerDir.x.toFixed(2)}, ${observerDir.y.toFixed(2)}, ${observerDir.z.toFixed(2)})`,
  );
}

function writeOcculterLine(
  dbg: RequiredDebugOverlayToggles,
  data: DebugOverlayData,
  line: DebugLineWriter,
): void {
  if (!dbg.showOcculters) return;
  writeFiniteDebugNumber(data.nOcculters, line, (nOcc) => `Occulters = ${nOcc}`);
}

function writeImpactParamLines(
  dbg: RequiredDebugOverlayToggles,
  data: DebugOverlayData,
  line: DebugLineWriter,
): void {
  if (!dbg.showImpactParams) return;
  writeFiniteDebugNumber(data.bPlanet, line, (bP) => `b_planet(front) = ${bP.toFixed(3)}`);
  writeFiniteDebugNumber(data.bMoon, line, (bM) => `b_moon(front)   = ${bM.toFixed(3)}`);
}

function writeTdvLines(
  dbg: RequiredDebugOverlayToggles,
  data: DebugOverlayData,
  line: DebugLineWriter,
): void {
  if (!dbg.showTDV) return;
  writeFiniteDebugNumber(data.tdvRatio, line, (tdv) => `TDV ratio = ${tdv.toFixed(4)}`);
  writeFiniteDebugNumber(data.vPlanetSky, line, (vSky) => `v_sky(t)   = ${vSky.toFixed(6)}`);
  writeFiniteDebugNumber(data.vPlanetSkyRef, line, (vRef) => `v_sky(ref) = ${vRef.toFixed(6)}`);
}

function writeFluxDecompositionLines(
  dbg: RequiredDebugOverlayToggles,
  data: DebugOverlayData,
  line: DebugLineWriter,
): void {
  if (!dbg.showFluxDecomposition) return;
  writeFiniteDebugNumber(data.baselineFluxUsed, line, (baseline) => `baselineFlux = ${baseline.toFixed(6)}`);
  writeFiniteDebugNumber(
    data.stellarVariabilityFlux,
    line,
    (svar) => `stellarVar   = ${svar.toExponential(3)}`,
  );
  writeFiniteDebugNumber(data.fluxTransitFactor, line, (ft) => `F_transit    = ${ft.toFixed(6)}`);
  writeFiniteDebugNumber(data.fluxTotal, line, (f) => `F_total      = ${f.toFixed(6)}`);
  writeFiniteDebugNumber(data.displayFluxValue, line, (fDisplay) => `F_display    = ${fDisplay.toFixed(6)}`);
}

function writeFiniteDebugNumber(
  value: number | undefined,
  line: DebugLineWriter,
  format: (value: number) => string,
): void {
  if (typeof value === "number" && Number.isFinite(value)) line(format(value));
}
