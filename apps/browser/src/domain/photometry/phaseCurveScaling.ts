/**
 * Scales phase-curve terms to physical units.
 */
import { clamp01, isFiniteNumber } from "../model/units";
import { vLen } from "../orbits/vec3";
import type {
  BodyPhaseFluxParams,
  NormalizedPhaseCurveModel,
  NormalizedThermalInertia,
} from "./phaseCurveTypes";

type PhaseCurveScales = {
  reflScale: number;
  thermScale: number;
};

export function finiteOrDefault(value: number | undefined, fallback: number): number {
  return isFiniteNumber(value) ? value : fallback;
}

export function nonNegativeFiniteOrZero(value: number | undefined): number {
  return isFiniteNumber(value) ? Math.max(0, value) : 0;
}

function positiveFiniteOrUndefined(value: number | undefined): number | undefined {
  return Number.isFinite(value) && (value as number) > 0 ? (value as number) : undefined;
}

export function phaseCurvePhysicalScales(
  norm: NormalizedPhaseCurveModel,
  params: BodyPhaseFluxParams,
): PhaseCurveScales {
  if (!norm.physicalScaling) return { reflScale: 1, thermScale: 1 };
  const rBodyRadius = positiveFiniteOrUndefined(params.rBodyRadius);
  if (rBodyRadius === undefined) return { reflScale: 1, thermScale: 1 };

  const r = vLen(params.rBody);
  const rStarRadius = positiveFiniteOrUndefined(params.rStarRadius);
  return {
    reflScale: r > 0 ? (rBodyRadius * rBodyRadius) / (r * r) : 0,
    thermScale: rStarRadius ? (rBodyRadius * rBodyRadius) / (rStarRadius * rStarRadius) : 1,
  };
}

/**
 * The advanced thermal model is the thermal-inertia path with albedo 0 and emissivity 1: `tauSec`
 * lags and damps the phase variation, `redistribution` (default 0) is the night-side floor.
 * `thermAmp` is already the body's flux ratio, so no extra irradiation factor applies.
 */
export function effectiveThermalInertia(
  norm: NormalizedPhaseCurveModel,
  thermalModelAdvanced: BodyPhaseFluxParams["thermalModelAdvanced"],
): NormalizedThermalInertia {
  if (!thermalModelAdvanced?.enabled) return norm.thermalInertia;
  return {
    enabled: true,
    albedo: 0,
    emissivity: 1,
    tauSec: nonNegativeFiniteOrZero(thermalModelAdvanced.tauSec),
    redistribution: clamp01(finiteOrDefault(thermalModelAdvanced.redistribution, 0)),
  };
}

/** `equilibriumScale` multiplies the thermal flux of the advanced model. */
export function thermalAdvancedBoost(params: BodyPhaseFluxParams): number {
  const adv = params.thermalModelAdvanced;
  return adv?.enabled ? Math.max(0, finiteOrDefault(adv.equilibriumScale, 1)) : 1;
}
