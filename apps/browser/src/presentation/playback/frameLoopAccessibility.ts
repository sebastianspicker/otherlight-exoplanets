/**
 * Updates the accessible visualization summary each frame.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { SimulationFrame } from "../../domain/simulation/frames";
import {
  buildVisualizationAccessibleSnapshot,
  formatLightCurveAccessibleSummary,
} from "./visualizationAccessible";
import { COVERED_CURVE_TEXT } from "../render/lightCurve/lightCurvePlotRenderer";
import type { FrameLoopContext } from "./frameLoopControllerTypes";

const accessibleSummaryKeys = new WeakMap<HTMLElement, string>();

type AccessibleSummaryElements = {
  skySummary: HTMLElement | null;
  lcSummary: HTMLElement | null;
};

const accessibleSummaryElements = (): AccessibleSummaryElements | undefined => {
  if (typeof document === "undefined") return undefined;
  const skySummary = document.getElementById("skySummary");
  const lcSummary = document.getElementById("lcSummary");
  return skySummary || lcSummary ? { skySummary, lcSummary } : undefined;
};

let lastSummary = { content: "", atMs: Number.NEGATIVE_INFINITY };

const accessibleSummaryKey = (
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  plotMode: string,
): string =>
  [
    step.debug?.nOcculters ?? 0,
    plotMode,
    params.star.r,
    params.planet.r,
    params.moon?.r ?? "none",
    params.binaryStars?.secondary ? "binary" : "planetary",
  ].join(":");

const hasCurrentAccessibleSummaries = (
  { skySummary, lcSummary }: AccessibleSummaryElements,
  key: string,
): boolean =>
  (!skySummary || accessibleSummaryKeys.get(skySummary) === key) &&
  (!lcSummary || accessibleSummaryKeys.get(lcSummary) === key);

const updateAccessibleSummary = (element: HTMLElement | null, key: string, summary: string): void => {
  if (!element || accessibleSummaryKeys.get(element) === key) return;
  element.textContent = summary;
  accessibleSummaryKeys.set(element, key);
};

export const updateAccessibleVisualizationSummary = (
  ctx: FrameLoopContext,
  params: BrowserScenarioDraft,
  step: SimulationFrame,
  { plotMode, covered }: { plotMode: string; covered: boolean },
): void => {
  const elements = accessibleSummaryElements();
  if (!elements) return;
  const skyHidden = ctx.refs.skyCanvas?.classList.contains("skyCanvas--hidden") ?? false;
  // The generation changes with every new model, also where its radii stay the same.
  const content = `${accessibleSummaryKey(params, step, plotMode)}:${skyHidden}:${covered}:${ctx.state.previewGeneration ?? 0}`;
  const key = `${content}:${Math.floor(ctx.state.t / 30)}`;
  if (hasCurrentAccessibleSummaries(elements, key)) return;
  // Fast playback passes 30 simulated seconds every frame; while only the time moves on, once a
  // second is enough for a reader. A paused view always shows its own time.
  const now = performance.now();
  if (ctx.state.running && content === lastSummary.content && now - lastSummary.atMs < 1000) return;
  lastSummary = { content, atMs: now };
  const snapshot = buildVisualizationAccessibleSnapshot({
    params,
    step,
    timeSec: ctx.state.t,
    plotMode,
    plot: ctx.plot.getAccessibleSnapshot(),
  });
  updateAccessibleSummary(
    elements.skySummary,
    key,
    skyHidden
      ? "Detached-binary sky-plane geometry is hidden. Select a hypothesis and reveal the sky to inspect it."
      : snapshot.sceneGeometry,
  );
  updateAccessibleSummary(
    elements.lcSummary,
    key,
    covered ? COVERED_CURVE_TEXT : formatLightCurveAccessibleSummary(snapshot),
  );
};
