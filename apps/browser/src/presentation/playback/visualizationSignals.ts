/** Connects visualization interactions to simulation and UI update signals. */
//
// Overlay series builders produce LightCurveOverlaySeries data
// from simulation runtimes, band variants, or sample arrays.

import type { SimulationFrame } from "../../domain/simulation/frames";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";

type FluxComponents = SimulationFrame["renderSignals"]["fluxComponents"];

/** Styles of the three component curves, shared by the fixed preview and the dynamic history. */
export const COMPONENT_SERIES_STYLES: ReadonlyArray<Omit<LightCurveOverlaySeries, "samples">> = [
  { id: "stellar-baseline", label: "stellar baseline", color: "#6c757d", style: "dashed", alpha: 0.65 },
  { id: "transit-attenuation", label: "transit attenuation", color: "#8ecae6", style: "dotted", alpha: 0.78 },
  {
    id: "scatter-shoulder",
    label: "scatter/refraction shoulder",
    color: "#ffb703",
    style: "solid",
    alpha: 0.8,
  },
];

/** Baseline, transit-attenuated and scatter/refraction-shoulder flux, in `COMPONENT_SERIES_STYLES` order. */
export function componentFluxes(c: FluxComponents): [number, number, number] {
  const transit = c.stellarPreTransit * c.transitFactor;
  const refraction = Number.isFinite(c.refraction) ? (c.refraction as number) : 0;
  return [c.stellarPreTransit, transit, transit + c.forwardScattering + c.ringScattering + refraction];
}

export function componentOverlaySeriesFromSamples(
  samples: Array<{ t: number; step: SimulationFrame }>,
): LightCurveOverlaySeries[] {
  const series = COMPONENT_SERIES_STYLES.map((style) => ({
    ...style,
    samples: [] as LightCurveOverlayPoint[],
  }));
  for (const sample of samples) {
    componentFluxes(sample.step.renderSignals.fluxComponents).forEach((flux, index) =>
      series[index].samples.push({ t: sample.t, flux }),
    );
  }
  return series;
}
