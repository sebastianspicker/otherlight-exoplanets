/**
 * Computes layered atmospheric optical depth and transmission.
 */
import type { AtmosphereRTLayer, AtmosphereRTParams } from "../../model/types";
import { gaussianFeatureStrength } from "./gaussianFeatures";

function finiteOr(v: unknown, fb: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fb;
}

function hasValidLayerScale(layer: AtmosphereRTLayer): boolean {
  return Number.isFinite(layer.r0) && layer.r0 > 0 && Number.isFinite(layer.H) && layer.H > 0;
}

function hasValidLayerOpacity(layer: AtmosphereRTLayer): boolean {
  return Number.isFinite(layer.tau0) && layer.tau0 >= 0;
}

function isValidAtmosphereLayer(layer: AtmosphereRTLayer | undefined): layer is AtmosphereRTLayer {
  return (
    Boolean(layer) &&
    hasValidLayerScale(layer as AtmosphereRTLayer) &&
    hasValidLayerOpacity(layer as AtmosphereRTLayer)
  );
}

function wavelengthScale(params: {
  lambdaNm?: number;
  lambdaRefNm?: number;
  alpha: number;
  hazeSlope: number;
}): number {
  const wl = finiteOr(params.lambdaNm, finiteOr(params.lambdaRefNm, 550));
  const wlRef = Math.max(1e-6, finiteOr(params.lambdaRefNm, 550));
  return Math.pow(Math.max(1e-6, wl) / wlRef, -(params.alpha + params.hazeSlope));
}

function layerCoreOpticalDepth(params: {
  rho: number;
  layer: AtmosphereRTLayer;
  lambdaNm?: number;
  lambdaRefNm?: number;
}): number {
  const alpha = finiteOr(params.layer.alpha, 0);
  const hazeSlope = finiteOr(params.layer.hazeSlope, 0);
  const scale = wavelengthScale({
    lambdaNm: params.lambdaNm,
    lambdaRefNm: params.lambdaRefNm,
    alpha,
    hazeSlope,
  });
  return params.layer.tau0 * Math.exp(-(params.rho - params.layer.r0) / params.layer.H) * scale;
}

function layerOpticalDepthAtRadius(params: {
  rho: number;
  layer: AtmosphereRTLayer;
  lambdaNm?: number;
  lambdaRefNm?: number;
}): number {
  const rho = params.rho;
  const layer = params.layer;
  if (!(Number.isFinite(rho) && rho >= 0)) return 0;
  if (!isValidAtmosphereLayer(layer)) return 0;
  // Points at or inside the solid body surface are fully opaque (not transparent).
  // Return a large optical depth so that exp(-tau) ≈ 0.
  if (!(rho > layer.r0)) return 100;

  const core = layerCoreOpticalDepth(params);
  const cloud = Math.max(0, finiteOr(layer.cloudOpacity, 0));
  return Math.max(0, core + cloud);
}

export function totalAtmosphereTransmission(params: {
  rho: number;
  config: AtmosphereRTParams;
  lambdaNm?: number;
}): number {
  const cfg = params.config;
  const layers = Array.isArray(cfg.layers) ? cfg.layers : [];
  if (layers.length === 0) return 1;
  let tau = 0;
  for (const layer of layers) {
    tau += layerOpticalDepthAtRadius({
      rho: params.rho,
      layer,
      lambdaNm: params.lambdaNm,
      lambdaRefNm: cfg.lambdaRefNm,
    });
  }

  if (cfg.cloudHaze?.enabled) {
    tau += Math.max(0, finiteOr(cfg.cloudHaze.cloudDeckTau, 0));
    const hazeTau = Math.max(0, finiteOr(cfg.cloudHaze.hazeTau, 0));
    const slope = finiteOr(cfg.cloudHaze.hazeSlope, 0);
    const wl = finiteOr(params.lambdaNm, finiteOr(cfg.lambdaRefNm, 550));
    const wlRef = Math.max(1e-6, finiteOr(cfg.lambdaRefNm, 550));
    tau += hazeTau * Math.pow(Math.max(1e-6, wl) / wlRef, -slope);
  }

  tau += gaussianFeatureStrength(params.lambdaNm, cfg.molecularFeatures);

  return Math.exp(-Math.max(0, tau));
}

export function spectralContaminationWeight(params: {
  lambdaNm: number;
  config: AtmosphereRTParams | undefined;
}): number {
  const lambdaNm = params.lambdaNm;
  if (!(Number.isFinite(lambdaNm) && lambdaNm > 0)) return 1;
  const cfg = params.config;
  if (!cfg?.spectralContamination?.enabled) return 1;
  const loss = gaussianFeatureStrength(lambdaNm, cfg.spectralContamination);
  return Math.max(0, Math.exp(-Math.max(0, loss)));
}
