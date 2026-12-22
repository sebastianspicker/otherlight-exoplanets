/** Connects visualization interactions to simulation and UI update signals. */
//
// Overlay series builders produce LightCurveOverlaySeries data
// from simulation runtimes, band variants, or sample arrays.

import { scaleFluxForDisplay } from "../../application/runtime/displayFlux";
import type { FluxComponents } from "../../domain/simulation/frames";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";

/** Styles of the three component curves, shared by the fixed preview and the dynamic history. */
export const COMPONENT_SERIES_STYLES: ReadonlyArray<Omit<LightCurveOverlaySeries, "samples">> = [
  { id: "stellar-baseline", label: "stellar baseline", color: "#a3adbd", style: "dashed", alpha: 0.8 },
  { id: "transit-attenuation", label: "transit attenuation", color: "#8ecae6", style: "dotted", alpha: 0.78 },
  {
    id: "scatter-shoulder",
    label: "scatter/refraction shoulder",
    color: "#ffb703",
    style: "solid",
    alpha: 0.8,
  },
];

/**
 * Baseline, transit-attenuated and scatter/refraction-shoulder flux, in `COMPONENT_SERIES_STYLES`
 * order and on the same display scale as the total flux trace.
 */
export function componentFluxes(c: FluxComponents, displayFluxScale: number): [number, number, number] {
  const transit = c.stellarPreTransit * c.transitFactor;
  const refraction = Number.isFinite(c.refraction) ? (c.refraction as number) : 0;
  const shoulder = transit + c.forwardScattering + c.ringScattering + refraction;
  return [
    scaleFluxForDisplay(c.stellarPreTransit, displayFluxScale),
    scaleFluxForDisplay(transit, displayFluxScale),
    scaleFluxForDisplay(shoulder, displayFluxScale),
  ];
}

export function componentOverlaySeriesFromSamples(
  samples: Array<{ t: number; components: FluxComponents }>,
  displayFluxScale: number,
): LightCurveOverlaySeries[] {
  const series = COMPONENT_SERIES_STYLES.map((style) => ({
    ...style,
    samples: [] as LightCurveOverlayPoint[],
  }));
  for (const sample of samples) {
    componentFluxes(sample.components, displayFluxScale).forEach((flux, index) =>
      series[index].samples.push({ t: sample.t, flux }),
    );
  }
  return series;
}
