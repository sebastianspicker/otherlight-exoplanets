/** Computes reflected and thermal body phase-curve flux contributions. */
//
// Reflection + thermal emission phase-curve utilities.
//
// Scientific scope (intentionally simple, robust, and simulator-friendly):
// - Computes an additive body flux contribution (reflection + thermal + constant floor) in
//   stellar baseline flux units (dimensionless), suitable for adding to a normalized stellar flux.
// - Uses canonical phase-geometry + phase functions from dayNightVisibility.ts so that sign
//   conventions cannot silently diverge.
//
// IMPORTANT physical meaning of amplitudes (reflAmp/thermAmp/constant):
// - If physicalScaling is enabled (default):
//   * reflAmp is treated like a geometric-albedo-like scale and is multiplied by (R_body / r)^2.
//   * thermAmp and constant are multiplied by (R_body / R_star)^2.
// - If physicalScaling is disabled: amplitudes are interpreted as raw stellar-flux units.
//
// Conventions (consistent with sim.ts):
// - observerDir points from the star toward the observer.
// - rBody is the body position vector in inertial coordinates (star at origin).
// - Secondary eclipse gating (body hidden by star) is not applied here; sim.ts handles that.
// - Phase offsets and the thermal lag are signed orbital shifts: with the body velocity (vBody) the
//   body is rotated along its orbit, so a positive shift moves the peak after superior conjunction.
//
// Design goals:
// - bodyPhaseFlux(...) is the primary API.
// - This file does NOT re-implement phase angle or phase functions; it delegates to dayNightVisibility.ts.

import { clamp01, isFiniteNumber } from "../model/units";

import type { ReflectedPhaseModel, ThermalPhaseModel } from "./dayNightVisibility";
import { reflectedLightGeometricWeight, thermalLightGeometricWeight } from "./dayNightVisibility";
import type { BodyPhaseGeometry } from "./phaseCurveGeometry";
import {
  bodyPhaseGeometry,
  clampWeightsFor,
  phaseAlphaWithShift,
  reflectedModelFor,
  thermalModelFor,
} from "./phaseCurveGeometry";
import {
  effectiveThermalInertia,
  finiteOrDefault,
  nonNegativeFiniteOrZero,
  phaseCurvePhysicalScales,
  thermalAdvancedBoost,
} from "./phaseCurveScaling";
import type {
  BodyPhaseFluxParams,
  NormalizedPhaseCurveModel,
  NormalizedThermalInertia,
  PhaseCurveModel,
} from "./phaseCurveTypes";
export type { BodyPhaseFluxParams } from "./phaseCurveTypes";

function normalizeThermalInertia(
  inertia: PhaseCurveModel["thermalInertia"] | undefined,
): NormalizedThermalInertia {
  return {
    enabled: Boolean(inertia?.enabled),
    albedo: clamp01(finiteOrDefault(inertia?.albedo, 0)),
    emissivity: clamp01(finiteOrDefault(inertia?.emissivity, 1)),
    tauSec: nonNegativeFiniteOrZero(inertia?.thermalTimescaleSec),
    redistribution: clamp01(finiteOrDefault(inertia?.redistribution, 0)),
  };
}

/**
 * Normalized/sanitized PhaseCurveModel used internally.
 * This keeps behavior deterministic and protects against NaNs in user presets.
 */
function normalizePhaseCurveModel(model: PhaseCurveModel | undefined): NormalizedPhaseCurveModel {
  return {
    enabled: Boolean(model?.enabled),
    reflAmp: nonNegativeFiniteOrZero(model?.reflAmp),
    thermAmp: nonNegativeFiniteOrZero(model?.thermAmp),
    reflOffset: finiteOrDefault(model?.reflOffset, 0),
    thermOffset: finiteOrDefault(model?.thermOffset, 0),
    lambertian: Boolean(model?.lambertian),
    constant: nonNegativeFiniteOrZero(model?.constant),
    reflModel: model?.reflModel,
    thermalModel: model?.thermalModel,
    clamp: model?.clamp !== false,
    physicalScaling: model?.physicalScaling !== false,
    thermalInertia: normalizeThermalInertia(model?.thermalInertia),
  };
}

/**
 * Reflected-light contribution (stellar units):
 *   f_refl = reflAmp * Φ(alpha_eff)
 *
 * where Φ is chosen by the reflected phase model and alpha_eff is optionally offset.
 */
function reflectedFluxTerm(params: {
  geometry: BodyPhaseGeometry;
  reflAmp: number;
  model: ReflectedPhaseModel;
  reflOffset?: number;
  clamp?: boolean;
}): number {
  const { geometry, reflAmp, model } = params;

  if (!Number.isFinite(geometry.alpha)) return 0;
  if (!Number.isFinite(reflAmp) || reflAmp <= 0) return 0;

  const off = isFiniteNumber(params.reflOffset) ? params.reflOffset : 0;
  const aEff = phaseAlphaWithShift(geometry, off);

  const w = reflectedLightGeometricWeight(aEff, model);
  const ww = params.clamp === false ? w : clamp01(w);

  return Number.isFinite(ww) ? reflAmp * ww : 0;
}

type ThermalFluxTermParams = {
  geometry: BodyPhaseGeometry;
  thermAmp: number;
  model: ThermalPhaseModel;
  thermOffset?: number;
  clamp?: boolean;
  thermalInertia?: NormalizedThermalInertia;
  orbitPeriodSec?: number;
};

function positiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function phaseOffsetOrZero(value: number | undefined): number {
  return isFiniteNumber(value) ? value : 0;
}

function thermalAmplitude(params: ThermalFluxTermParams): number {
  const inertia = params.thermalInertia;
  const thermScale = inertia?.enabled ? inertia.emissivity * (1 - inertia.albedo) : 1;
  return params.thermAmp * thermScale;
}

function phaseWeightWithClamp(alpha: number, model: ThermalPhaseModel, doClamp: boolean): number {
  const w = thermalLightGeometricWeight(alpha, model);
  return doClamp ? clamp01(w) : w;
}

function inertiaResponse(period: number, inertia: NormalizedThermalInertia): { lag: number; gain: number } {
  const x = ((2 * Math.PI) / period) * inertia.tauSec;
  return {
    lag: Math.atan(x),
    gain: 1 / Math.sqrt(1 + x * x),
  };
}

function shouldUseThermalInertia(
  model: ThermalPhaseModel,
  inertia: NormalizedThermalInertia | undefined,
  period: number | undefined,
): period is number {
  return Boolean(
    inertia?.enabled && model !== "constant" && Number.isFinite(period) && (period as number) > 0,
  );
}

const ORBIT_MEAN_SAMPLES = 48;

/**
 * Mean phase weight over a circular orbit seen at this inclination. The projected orbit radius
 * follows from the current position and direction of motion; without a velocity it is edge-on.
 */
function orbitMeanPhaseWeight(
  geometry: BodyPhaseGeometry,
  model: ThermalPhaseModel,
  doClamp: boolean,
): number {
  const quarter = geometry.vBody ? phaseAlphaWithShift(geometry, Math.PI / 2) : Math.PI / 2;
  const reach = geometry.vBody ? Math.min(1, Math.hypot(Math.cos(geometry.alpha), Math.cos(quarter))) : 1;
  let sum = 0;
  for (let k = 0; k < ORBIT_MEAN_SAMPLES; k += 1) {
    const cosAlpha = reach * Math.cos((2 * Math.PI * (k + 0.5)) / ORBIT_MEAN_SAMPLES);
    sum += phaseWeightWithClamp(Math.acos(cosAlpha), model, doClamp);
  }
  return sum / ORBIT_MEAN_SAMPLES;
}

/** One-pole relaxation: it lags and damps the variation around the orbit mean, which it leaves alone. */
function thermalInertiaFluxTerm(
  params: ThermalFluxTermParams,
  amp: number,
  inertia: NormalizedThermalInertia,
  period: number,
): number {
  const { lag, gain } = inertiaResponse(period, inertia);
  const off = phaseOffsetOrZero(params.thermOffset);
  const aEff = phaseAlphaWithShift(params.geometry, off + lag);
  const doClamp = params.clamp !== false;
  const w = phaseWeightWithClamp(aEff, params.model, doClamp);
  if (!Number.isFinite(w)) return 0;
  const mean = gain < 1 ? orbitMeanPhaseWeight(params.geometry, params.model, doClamp) : w;
  const wVar = mean + gain * (w - mean);
  const wEff = inertia.redistribution + (1 - inertia.redistribution) * wVar;
  const ww = params.clamp === false ? wEff : clamp01(wEff);
  return Number.isFinite(ww) ? amp * ww : 0;
}

function directThermalFluxTerm(params: ThermalFluxTermParams, amp: number): number {
  const aEff = phaseAlphaWithShift(params.geometry, phaseOffsetOrZero(params.thermOffset));
  const ww = phaseWeightWithClamp(aEff, params.model, params.clamp !== false);
  return Number.isFinite(ww) ? amp * ww : 0;
}

/**
 * Thermal emission contribution (stellar units):
 *   f_therm = thermAmp * W(alpha_eff)
 *
 * - For model="constant", W=1.
 * - Otherwise uses the thermal geometric weight from dayNightVisibility.ts.
 */
function thermalFluxTerm(params: ThermalFluxTermParams): number {
  if (!Number.isFinite(params.geometry.alpha)) return 0;
  if (!positiveFinite(params.thermAmp)) return 0;

  const inertia = params.thermalInertia;
  const amp = thermalAmplitude(params);
  if (!positiveFinite(amp)) return 0;
  if (inertia && shouldUseThermalInertia(params.model, inertia, params.orbitPeriodSec)) {
    return thermalInertiaFluxTerm(params, amp, inertia, params.orbitPeriodSec);
  }
  return directThermalFluxTerm(params, amp);
}

/**
 * Primary API: generic body phase-curve contribution (reflection + thermal + constant),
 * in stellar baseline flux units (dimensionless).
 *
 * Intended for sim.ts for both planet and moon.
 */
export function bodyPhaseFlux(params: BodyPhaseFluxParams): number {
  const norm = normalizePhaseCurveModel(params.model);
  if (!norm.enabled) return 0;

  const geometry = bodyPhaseGeometry(params);
  if (geometry === undefined) return 0;
  const dn = params.dayNightVisibility;
  const clampWeights = clampWeightsFor(norm, dn);
  const scales = phaseCurvePhysicalScales(norm, params);

  const refl = reflectedFluxTerm({
    geometry,
    reflAmp:
      norm.reflAmp *
      scales.reflScale *
      (isFiniteNumber(params.reflectedFluxScale) ? Math.max(0, params.reflectedFluxScale) : 1),
    model: reflectedModelFor(norm, dn),
    reflOffset: norm.reflOffset,
    clamp: clampWeights,
  });

  const therm = thermalFluxTerm({
    geometry,
    thermAmp: norm.thermAmp * scales.thermScale,
    model: thermalModelFor(norm, dn),
    thermOffset: norm.thermOffset,
    clamp: clampWeights,
    thermalInertia: effectiveThermalInertia(norm, params.thermalModelAdvanced),
    orbitPeriodSec: params.orbitPeriodSec,
  });

  const constant = norm.physicalScaling ? norm.constant * scales.thermScale : norm.constant;
  const total = refl + therm * thermalAdvancedBoost(params) + constant;
  return Number.isFinite(total) ? Math.max(0, total) : 0;
}
