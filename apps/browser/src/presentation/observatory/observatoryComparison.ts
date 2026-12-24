/** Prepares a single-variable Education comparison without mutating accepted authoring state. */
import { cloneParams } from "../../domain/model/clone";
import { setPlanetRadius } from "../../domain/model/planetRadius";
import { compareScenariosAtTime, interpretDidacticComparison } from "../../domain/education";
import { toPreviewScenarioV4 } from "../../application/browserScenarioAdapter";
import { createSimulationV4, sampleFluxComponents } from "../../domain/simulation/v4";
import { displayFluxValueForConfig } from "../../domain/simulation/v4/binaryBaseline";
import { transitHalfWindowSec, type PlotWindow } from "../playback/transitWindow";
import type {
  LightCurveOverlayPoint,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { BrowserScenarioDraft } from "../../domain/model/types";

/** Wide enough for the larger planet; without a transit, an hour on each side. */
function comparisonWindow(params: BrowserScenarioDraft, radiusKm: number, timeSec: number): PlotWindow {
  const halves = [params, withPlanetRadius(params, radiusKm)].map(
    (draft) =>
      transitHalfWindowSec(params.star.r, createSimulationV4(toPreviewScenarioV4(draft)).step(timeSec)) ??
      3600,
  );
  const half = Math.max(...halves);
  return { startSec: timeSec - half, endSec: timeSec + half };
}

export function readComparisonRadiusKm(text: string, minKm: number, maxKm: number): number {
  const radius = Number(text);
  if (text.trim() === "" || !Number.isFinite(radius) || radius < minKm || radius > maxKm) {
    throw new Error(
      `Enter a planet radius between ${minKm.toLocaleString("en-US")} and ${maxKm.toLocaleString("en-US")} km.`,
    );
  }
  return radius;
}

const CURVE_SAMPLES = 256;

const withPlanetRadius = (params: BrowserScenarioDraft, radiusKm: number): BrowserScenarioDraft => {
  const alternate = cloneParams(params);
  setPlanetRadius(alternate, radiusKm * 1000);
  return alternate;
};

/** The computed Education light curve of one model across the plotted window. */
export function sampleModelCurve(params: BrowserScenarioDraft, window: PlotWindow): LightCurveOverlayPoint[] {
  const config = toPreviewScenarioV4(params);
  const runtime = createSimulationV4(config);
  const { startSec, endSec } = window;
  return Array.from({ length: CURVE_SAMPLES }, (_, index) => {
    const t = startSec + ((endSec - startSec) * index) / (CURVE_SAMPLES - 1);
    return { t, flux: displayFluxValueForConfig(config, sampleFluxComponents(runtime, t).total) };
  });
}

/** Model B is model A with another planet radius. */
export const sampleRadiusCurve = (
  params: BrowserScenarioDraft,
  radiusKm: number,
  window: PlotWindow,
): LightCurveOverlayPoint[] => sampleModelCurve(withPlanetRadius(params, radiusKm), window);

export function radiusCurveSeries(
  params: BrowserScenarioDraft,
  radiusKm: number,
  samplesA: LightCurveOverlayPoint[],
  samplesB: LightCurveOverlayPoint[],
): LightCurveOverlaySeries[] {
  const label = (km: number): string => `${km.toLocaleString("en-US", { maximumFractionDigits: 0 })} km`;
  return [
    {
      id: "radius-a",
      label: `A  ${label(params.planet.r / 1000)}`,
      color: "#9ddcff",
      style: "dashed",
      samples: samplesA,
    },
    { id: "radius-b", label: `B  ${label(radiusKm)}`, color: "#f3cf87", style: "solid", samples: samplesB },
  ];
}

export function prepareRadiusComparison(
  params: BrowserScenarioDraft,
  radiusKm: number,
  timeSec: number,
  window: PlotWindow = comparisonWindow(params, radiusKm, timeSec),
) {
  const alternate = withPlanetRadius(params, radiusKm);
  const comparison = compareScenariosAtTime(params, alternate, timeSec);
  const visual = comparison.visual;
  if (visual) {
    visual.curveSeries = radiusCurveSeries(
      params,
      radiusKm,
      sampleModelCurve(params, window),
      sampleModelCurve(alternate, window),
    ).map((series) => ({ ...series, style: series.style ?? "solid" }));
    visual.sceneGhosts = visual.sceneGhosts.map((ghost, index) => ({
      ...ghost,
      label: index === 0 ? "A" : "B",
      color: index === 0 ? "#9ddcff" : "#f3cf87",
    }));
  }
  const estimateA = (params.planet.r / params.star.r) ** 2;
  const estimateB = (alternate.planet.r / params.star.r) ** 2;
  const text = [
    `Radius comparison at ${timeSec.toFixed(1)} s (Education model).`,
    `A radius: ${params.planet.r / 1000} km; B radius: ${radiusKm} km; star radius: ${params.star.r / 1000} km.`,
    `Geometric reference depths: A ${(estimateA * 100).toFixed(3)}%, B ${(estimateB * 100).toFixed(3)}% (uniform star, full overlap).`,
    interpretDidacticComparison(comparison),
  ].join("\n");
  return { comparison, text, estimateA, estimateB };
}
