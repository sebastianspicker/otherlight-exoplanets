/** Shared normalized and public configuration types for phase-curve evaluation. */
import type { DayNightVisibilityParams, PhaseCurveParams, ThermalModelAdvancedParams } from "../model/types";
import type { Vec3 } from "../orbits/vec3";
import type { ReflectedPhaseModel, ThermalPhaseModel } from "./dayNightVisibility";

/**
 * Phase-curve configuration (phenomenological).
 *
 * With `physicalScaling` (the default) reflAmp is an albedo-like factor times (R_body / r)^2, and
 * thermAmp and constant are flux ratios times (R_body / R_star)^2. Without it all three are plain
 * stellar flux units.
 *
 * Backwards-compatibility:
 * - Fields mirror coretypes.PhaseCurveParams to keep JSON presets stable.
 */
export type PhaseCurveModel = PhaseCurveParams;

export type NormalizedThermalInertia = {
  enabled: boolean;
  albedo: number;
  emissivity: number;
  tauSec: number;
  redistribution: number;
};

export type NormalizedPhaseCurveModel = {
  enabled: boolean;
  reflAmp: number;
  thermAmp: number;
  reflOffset: number;
  thermOffset: number;
  lambertian: boolean;
  constant: number;
  reflModel?: ReflectedPhaseModel;
  thermalModel?: ThermalPhaseModel;
  clamp: boolean;
  physicalScaling: boolean;
  thermalInertia: NormalizedThermalInertia;
};

export type BodyPhaseFluxParams = {
  rBody: Vec3;
  /**
   * Optional body velocity relative to its star. When present, phase offsets and the thermal lag
   * rotate the body along its orbit (shifting the peak); when absent they shift alpha and clamp.
   */
  vBody?: Vec3;
  rBodyRadius?: number;
  rStarRadius?: number;
  observerDir: Vec3;
  orbitPeriodSec?: number;
  model?: PhaseCurveModel;
  dayNightVisibility?: DayNightVisibilityParams;
  thermalModelAdvanced?: ThermalModelAdvancedParams;
  /** Optional multiplicative correction applied only to reflected-light flux. */
  reflectedFluxScale?: number;
};
