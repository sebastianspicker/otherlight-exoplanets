/** Binds the observatory to live Education state, comparisons, and existing lesson navigation. */
import { resolveDraftPrimaryLimbDarkening } from "../../domain/simulation/v4/migrateModels";
import { uiWarningDetail } from "../../application/runtime/warnings";
import type { BrowserScenarioDraft } from "../../domain/model/types";
import type { UiRefs } from "../shell/refs";
import type { ObservatoryState } from "./observatoryNavigation";
import { invalidateFixedPreview } from "../playback/fixedPreviewCache";
import { updateDidacticComparison } from "../labs/didactics";
import { prepareRadiusComparison, readComparisonRadiusKm } from "./observatoryComparison";
import { COMPARE_INVITATION, createRadiusCurves } from "./radiusCurves";
import { wireObservatoryNavigation } from "./observatoryNavigation";
import { findObservatoryTransit } from "./observatoryTransit";
import { isBinaryModeActive, isLabProductModeActive } from "../scenario/scenarioFlow";

type ObservatoryDeps = {
  state: ObservatoryState;
  refs: UiRefs;
  seekToTime: (timeSec: number, options?: { resetNoise?: boolean }) => void;
  setRunning: (running: boolean) => void;
  invalidate: () => void;
  refitScene: () => void;
  refreshDidacticSignals: () => void;
  signal: AbortSignal;
};

const text = (id: string, value: string): void => {
  const node = document.getElementById(id);
  if (node && node.textContent !== value) node.textContent = value;
};

const format = (value: number): string => value.toLocaleString("en-US", { maximumFractionDigits: 3 });

/** Above this a curve is computed when the slider is released, not while it moves. */
const LIVE_LIMIT_MS = 150;

export function wireObservatory(deps: ObservatoryDeps) {
  const navigation = wireObservatoryNavigation(deps);
  const form = document.getElementById("radiusComparisonForm") as HTMLFormElement;
  const inputA = document.getElementById("observatoryRadiusA") as HTMLInputElement;
  const inputB = document.getElementById("observatoryRadiusB") as HTMLInputElement;
  const sliderB = document.getElementById("observatoryRadiusBRange") as HTMLInputElement | null;
  const compareButton = document.getElementById("observatoryCompareBtn") as HTMLButtonElement;
  const clearButton = document.getElementById("observatoryClearComparisonBtn") as HTMLButtonElement;
  const jumpButton = document.getElementById("observatoryJumpBtn") as HTMLButtonElement | null;
  let source: BrowserScenarioDraft | undefined;
  let sourceRadius: number | undefined;
  let busy = false;
  const curves = createRadiusCurves({
    state: deps.state,
    refs: deps.refs,
    seekToTime: deps.seekToTime,
    invalidate: deps.invalidate,
    signal: deps.signal,
    isBusy: () => busy,
    chosenRadiusKm: () => Number(inputB.value),
    renderEstimates,
    announce: (summary) => text("observatoryComparisonSummary", summary),
    onAutomaticRun: () => sync(),
  });

  function syncScenarioName(): void {
    const { refs } = deps;
    const select = isBinaryModeActive(refs)
      ? refs.simModeSelect
      : refs.realSystemSelect?.value
        ? refs.realSystemSelect
        : refs.presetSelect;
    const name = select?.selectedOptions?.[0]?.textContent?.trim();
    if (name) text("scenarioNow", name);
  }

  function syncSystemMode(binary: boolean): void {
    form.hidden = binary;
    document.body.dataset.observatorySystem = binary ? "binary" : "transit";
    const radiusSection = document.querySelector<HTMLElement>(".radius-comparison");
    if (radiusSection) radiusSection.hidden = binary;
    const relationship = document.querySelector<HTMLElement>(".radius-relationship");
    if (relationship) relationship.hidden = binary;
    text("radiusComparisonTitle", binary ? "Detached binary system" : "Planet radius");
    const heading = headingFor(binary, isLabProductModeActive(deps.refs));
    text("observatoryTitle", heading.title);
    text("observatorySubtitle", heading.subtitle);
  }

  function syncComparisonSource(params: BrowserScenarioDraft): void {
    if (source === params) return;
    source = params;
    // A and B share one notation (km, at most 3 decimals, no grouping) so the pair reads as one column.
    const km = (value: number) =>
      value.toLocaleString("en-US", { maximumFractionDigits: 3, useGrouping: false });
    inputA.value = km(params.planet.r / 1000);
    inputB.min = String(Number(deps.refs.planetR.min) / 1000);
    inputB.max = String(Number(deps.refs.planetR.max) / 1000);
    // Another change of the model leaves the learner's radius B alone. At first it is half of A,
    // which blocks a quarter of the light and can be checked by hand.
    if (sourceRadius !== params.planet.r) {
      inputB.value = km(Math.max(params.planet.r / 2000, Number(inputB.min)));
    }
    sourceRadius = params.planet.r;
    syncSlider();
    inputB.removeAttribute("aria-invalid");
    text("radiusComparisonStatus", "");
    text("observatoryComparisonSummary", COMPARE_INVITATION);
    renderEstimates(params, Number(inputB.value));
    const detail = uiWarningDetail(params);
    text("warnDetailText", detail ?? "");
    const details = document.getElementById("warnDetails");
    if (details) details.hidden = detail === undefined;
    text("observatoryStarRadius", `${format(params.star.r / 1000)} km`);
    const law = resolveDraftPrimaryLimbDarkening(params);
    const darkened = law && Object.entries(law).some(([key, value]) => key !== "kind" && value !== 0);
    text("observatoryStellarDisk", darkened ? "Limb darkened" : "Uniform limb law");
  }

  function syncSlider(): void {
    if (!sliderB) return;
    sliderB.min = inputB.min;
    sliderB.max = inputB.max;
    sliderB.value = inputB.value;
    describeSlider(sliderB);
  }

  /** Follows the slider or the number field; heavy scenarios wait for the release. */
  function followRadius(final: boolean): void {
    let radiusKm: number;
    try {
      radiusKm = readComparisonRadiusKm(inputB.value, Number(inputB.min), Number(inputB.max));
    } catch (error) {
      if (!final) return;
      inputB.setAttribute("aria-invalid", "true");
      text("radiusComparisonStatus", (error as Error).message);
      return;
    }
    inputB.removeAttribute("aria-invalid");
    renderEstimates(deps.state.params, radiusKm);
    if (isLabProductModeActive(deps.refs)) {
      // The curve of B would answer the lesson, and the report records what Compare computed.
      if (final) text("radiusComparisonStatus", "Press Compare to compute the curve of this radius.");
      return;
    }
    const heavy = curves.costMs() > LIVE_LIMIT_MS;
    if (heavy && !final) {
      text("radiusComparisonStatus", "This scenario takes longer: the curve updates when you let go.");
      return;
    }
    const shown = curves.show(radiusKm, false);
    if (final) {
      const depth = document.getElementById("observatoryDepthB")?.textContent ?? "";
      text("radiusComparisonStatus", shown ? `B is ${format(radiusKm)} km. Geometric depth ${depth}.` : "");
      sync();
    }
  }

  function syncActions(binary: boolean): void {
    compareButton.disabled = busy || binary;
    clearButton.hidden = !curves.areShown();
    clearButton.disabled = busy;
    if (jumpButton) jumpButton.disabled = binary;
  }

  function sync(): void {
    navigation.sync();
    const binary = isBinaryModeActive(deps.refs);
    syncSystemMode(binary);
    syncScenarioName();
    syncComparisonSource(deps.state.params);
    if (curves.dropReplaced()) text("radiusComparisonStatus", "");
    if (!binary) curves.followWindow();
    syncActions(binary);
    if (isLabProductModeActive(deps.refs)) curves.hideInLab();
    else curves.scheduleAutomaticRun();
  }

  /** The entered radius, or undefined after naming the fault and returning focus to the field. */
  function acceptedRadiusKm(): number | undefined {
    try {
      const radiusKm = readComparisonRadiusKm(inputB.value, Number(inputB.min), Number(inputB.max));
      inputB.removeAttribute("aria-invalid");
      return radiusKm;
    } catch (error) {
      inputB.setAttribute("aria-invalid", "true");
      text("radiusComparisonStatus", (error as Error).message);
      inputB.focus();
      return undefined;
    }
  }

  function runComparison(accepted: BrowserScenarioDraft, radiusKm: number): void {
    const { state } = deps;
    const window = state.computedWindow;
    const transitTime = window?.track?.centreSec ?? findObservatoryTransit(accepted, state.t);
    const time = transitTime ?? state.t;
    const result = prepareRadiusComparison(accepted, radiusKm, time, window);
    state.comparisonRadiusRatio = (radiusKm * 1000) / accepted.planet.r;
    publishComparison(deps, result, time);
    curves.markPublished();
    renderEstimates(accepted, radiusKm);
    text(
      "radiusComparisonStatus",
      `Comparison ready at ${format(time)} s. ${transitTime === undefined ? "No transit estimate found; compared at the current time." : "At the estimated transit center."} Only the planet radius differs.`,
    );
    text(
      "observatoryComparisonSummary",
      `Computed Education comparison: B − A transit flux ${result.comparison.fluxTransitDelta.toExponential(3)} at ${format(time)} s.`,
    );
  }

  async function compare(): Promise<void> {
    if (busy || isBinaryModeActive(deps.refs)) return;
    const radiusKm = acceptedRadiusKm();
    if (radiusKm === undefined) return;
    busy = true;
    sync();
    form.setAttribute("aria-busy", "true");
    text("radiusComparisonStatus", "Computing the two Education scenarios…");
    const accepted = deps.state.params;
    await new Promise((resolve) => setTimeout(resolve, 0));
    const stale = accepted !== deps.state.params;
    try {
      if (!stale && !deps.signal.aborted) runComparison(accepted, radiusKm);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      text("radiusComparisonStatus", `Comparison failed: ${reason}. The accepted model is unchanged.`);
    } finally {
      busy = false;
      form.setAttribute("aria-busy", "false");
    }
    if (deps.signal.aborted) return;
    sync();
    // After sync(): re-sourcing the form to the new model would otherwise clear this message.
    if (stale) text("radiusComparisonStatus", "The model changed while comparing; press Compare again.");
  }

  form.addEventListener(
    "submit",
    (event) => {
      event.preventDefault();
      void compare();
    },
    { signal: deps.signal },
  );
  wireRadiusFields({ inputB, sliderB, followRadius, signal: deps.signal });
  clearButton.addEventListener(
    "click",
    () => {
      const { state } = deps;
      curves.dismiss();
      state.comparisonGhosts = undefined;
      state.comparisonInset = undefined;
      state.comparisonBadges = undefined;
      state.didacticsRuntime.latestComparison = undefined;
      state.didacticsRuntime.latestComparisonText = undefined;
      if (deps.refs.didCompareOut) deps.refs.didCompareOut.textContent = "";
      deps.seekToTime(state.t, { resetNoise: false });
      text("radiusComparisonStatus", "Model B is hidden. Move its slider or press Compare to show it again.");
      text("observatoryComparisonSummary", COMPARE_INVITATION);
      sync();
      compareButton.focus();
    },
    { signal: deps.signal },
  );
  jumpButton?.addEventListener("click", () => jumpToTransit(deps), { signal: deps.signal });
  sync();
  return { sync, isLearningVisible: navigation.isLearningVisible };
}

function headingFor(binary: boolean, lab: boolean): { title: string; subtitle: string } {
  if (binary)
    return { title: "Eclipses of a double star", subtitle: "Two stars cover each other twice per orbit." };
  if (lab)
    return {
      title: "Reading a transit",
      subtitle: "Answer each phase from the sky view and the light curve.",
    };
  return {
    title: "Planet size and transit depth",
    subtitle: "Change the radius of planet B and compare its light curve with planet A.",
  };
}

function describeSlider(slider: HTMLInputElement | null): void {
  slider?.setAttribute("aria-valuetext", `${format(Math.round(Number(slider.value)))} km`);
}

/** Slider and number field are two views of one value; the newest input wins within a frame. */
function wireRadiusFields(args: {
  inputB: HTMLInputElement;
  sliderB: HTMLInputElement | null;
  followRadius: (final: boolean) => void;
  signal: AbortSignal;
}): void {
  const { inputB, sliderB, followRadius, signal } = args;
  let pending: number | undefined;
  const follow = (): void => {
    if (pending !== undefined) return;
    pending = requestAnimationFrame(() => {
      pending = undefined;
      if (!signal.aborted) followRadius(false);
    });
  };
  const finish = (): void => {
    if (pending !== undefined) cancelAnimationFrame(pending);
    pending = undefined;
    followRadius(true);
  };
  const pairs: Array<[HTMLInputElement, HTMLInputElement | null]> = [[inputB, sliderB]];
  if (sliderB) pairs.push([sliderB, inputB]);
  for (const [source, mirror] of pairs) {
    source.addEventListener(
      "input",
      () => {
        // A slider moves in fractions of a kilometre, which would fill the number field with decimals.
        if (source === sliderB) source.value = String(Math.round(Number(source.value)));
        if (mirror) mirror.value = source.value;
        describeSlider(sliderB);
        follow();
      },
      { signal },
    );
    source.addEventListener("change", finish, { signal });
  }
}

function renderEstimates(params: BrowserScenarioDraft, radiusKm: number): void {
  const ratio = (radiusKm * 1000) / params.planet.r;
  const depth = (radius: number) =>
    radius <= params.star.r
      ? `${format(100 * (radius / params.star.r) ** 2)}%`
      : "Outside full-overlap reference";
  text("observatoryDepthA", depth(params.planet.r));
  text("observatoryDepthB", depth(radiusKm * 1000));
  text("observatoryRadiusRatio", `${format(ratio)}× the radius covers ${format(ratio ** 2)}× the area.`);
}

function publishComparison(
  deps: ObservatoryDeps,
  result: ReturnType<typeof prepareRadiusComparison>,
  time: number,
): void {
  const { state, refs } = deps;
  const visual = result.comparison.visual;
  state.didacticsRuntime = updateDidacticComparison(state.didacticsRuntime, result.comparison, result.text);
  state.comparisonCurveSeries = visual?.curveSeries;
  state.fixedPlotYRange = undefined;
  invalidateFixedPreview(state);
  state.comparisonGhosts = visual?.sceneGhosts;
  state.comparisonInset = undefined;
  state.comparisonBadges = undefined;
  if (refs.didCompareOut) refs.didCompareOut.textContent = result.text;
  if (refs.plotTrackingMode) {
    refs.plotTrackingMode.value = "fixed";
    refs.plotTrackingMode.dispatchEvent(new Event("change", { bubbles: true }));
  }
  deps.setRunning(false);
  deps.refitScene();
  deps.seekToTime(time, { resetNoise: false });
  deps.invalidate();
}

function jumpToTransit(deps: ObservatoryDeps): void {
  try {
    const time = findObservatoryTransit(deps.state.params, deps.state.t);
    if (time === undefined || !Number.isFinite(time)) {
      text(
        "radiusComparisonStatus",
        "No transit estimate found in a bounded orbit search. Try another time or inspect the geometry.",
      );
      return;
    }
    deps.setRunning(false);
    deps.refitScene();
    deps.seekToTime(time, { resetNoise: false });
    text("radiusComparisonStatus", `At estimated planet mid-transit: ${format(time)} s.`);
  } catch (error) {
    text(
      "radiusComparisonStatus",
      `Transit unavailable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
