/**
 * Connects the didactics controller to its UI.
 */
import type { BrowserScenarioDraft } from "../../domain/model/types";
import { interpretDidacticComparison, PHASE_CURVE_LESSON_ID, stepCredit } from "../../domain/education";
import { compareScenarioConfigsAtTime, nearestPrimaryTransitCentreSec } from "../../domain/education/compare";
import {
  isBinaryHypothesis,
  isHypothesisLocked,
  revealSky,
  setHypothesis,
  type BinaryLabState,
} from "../../domain/education/binaryLab";
import type { ComputedWindow } from "../playback/transitWindow";
import type { UiRefs } from "../shell/refs";
import type {
  LightCurveBadge,
  LightCurveComparisonInset,
  LightCurveOverlaySeries,
} from "../render/lightCurve/lightCurvePlotTypes";
import type { SceneGhostGeometry } from "../render/sky/sceneTypes";
import {
  advanceLessonFlow,
  ensureDidacticsConfig,
  exportDidacticReport,
  nextHintLevel,
  onDidacticSignals,
  populateDidacticsControls,
  previousHintLevel,
  renderDidacticComparison,
  renderDidacticSignals,
  resolveSelectedDidacticEventTime,
  retreatLessonFlow,
  switchDidacticsLesson,
  syncDidacticsControlsFromParams,
  updateDidacticComparison,
  updateDidacticHypothesis,
  updateDidacticResponse,
  type DidacticsRuntimeState,
} from "./didactics";
import { comparisonScenarioB } from "../../application/catalog/comparisonScenarios";
import { DEFAULT_BINARY_LAB_CONFIG_V4 } from "../../application/catalog/binaryLab";
import { toEducationScenarioV4 } from "../../application/browserScenarioAdapter";
import { currentDidacticSignals } from "../../application/runtime/didacticSignals";
import { brightPlanetTimeSec, lessonEventTiming } from "../../application/runtime/lessonEventTiming";
import { renderBinaryVerdict } from "./binaryVerdictView";
import { runWithErrorHandling } from "../shell/runWithErrorHandling";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";

type DidacticsUiState = {
  params: BrowserScenarioDraft;
  didacticsRuntime: DidacticsRuntimeState;
  binaryLabState: BinaryLabState;
  t: number;
  computedWindow?: ComputedWindow;
  comparisonCurveSeries?: LightCurveOverlaySeries[];
  comparisonInset?: LightCurveComparisonInset;
  comparisonGhosts?: SceneGhostGeometry[];
  comparisonBadges?: LightCurveBadge[];
};

export type WireDidacticsUiDeps = {
  invalidate?: () => void;
  refs: UiRefs;
  state: DidacticsUiState;
  getSimulation: () => AppSimulationRuntime;
  currentLessonSimMode: () => "preset-lab" | "binary-lab";
  seekToTime: (targetSec: number, opts?: { resetNoise?: boolean }) => void;
  syncBinaryUi: () => void;
  warnEl: HTMLElement | null;
  getSuccessMessage: () => string;
  provenance: () => string[];
  signal?: AbortSignal;
};

type ListenerOptions = AddEventListenerOptions | undefined;
type DidacticsWireContext = WireDidacticsUiDeps & {
  listenerOptions: ListenerOptions;
};
type HintLevel = "L1" | "L2" | "L3";

function announceDidacticResult(message: string): void {
  const region = typeof document === "undefined" ? null : document.getElementById("didAnnouncement");
  if (region) region.textContent = message;
}

function focusPhaseHeading(): void {
  const heading = typeof document === "undefined" ? null : document.getElementById("didPhaseTitle");
  heading?.focus();
}

export function wireDidacticsUi(deps: WireDidacticsUiDeps): void {
  const context: DidacticsWireContext = {
    ...deps,
    listenerOptions: deps.signal ? { signal: deps.signal } : undefined,
  };

  initializeDidacticsUi(context);
  wireLessonSelection(context);
  wireResponseInputs(context);
  wireHintControls(context);
  wireAssessmentControls(context);
  wireLessonNavigation(context);
  wireReportAndJumpControls(context);
  wireComparisonControl(context);
  wireBinaryLabControls(context);
}

function initializeDidacticsUi(context: DidacticsWireContext): void {
  const { refs, state, currentLessonSimMode } = context;
  populateDidacticsControls(refs, currentLessonSimMode());
  syncDidacticsControlsFromParams(state.params, refs, currentLessonSimMode());
}

function wireLessonSelection(context: DidacticsWireContext): void {
  const { refs, state, currentLessonSimMode, listenerOptions } = context;
  const select = refs.didLessonSelect;
  select?.addEventListener(
    "change",
    () => {
      // In place: a new params object reads as a model change to the Observatory compare.
      state.params.didactics = ensureDidacticsConfig(state.params).didactics;
      state.didacticsRuntime = switchDidacticsLesson(
        state.params,
        state.didacticsRuntime,
        select.value,
        state.t,
        currentLessonSimMode(),
      );
      // A comparison belongs to the lesson it was made in.
      state.comparisonCurveSeries = undefined;
      state.comparisonInset = undefined;
      state.comparisonGhosts = undefined;
      state.comparisonBadges = undefined;
      renderDidacticComparison(refs, "");
      const centreSec = state.computedWindow?.centreSec;
      if (centreSec !== undefined) context.seekToTime(centreSec, { resetNoise: false });
      renderAfterLessonMove(context);
      announceDidacticResult(
        `Lesson changed. ${state.didacticsRuntime.latestSignals?.phaseTitle ?? "First phase"}.`,
      );
    },
    listenerOptions,
  );
}

function wireResponseInputs(context: DidacticsWireContext): void {
  const { refs, state, listenerOptions } = context;
  const primary = refs.didPrimaryResponseInput;
  const secondary = refs.didSecondaryResponseInput;

  primary?.addEventListener(
    "input",
    () => {
      state.didacticsRuntime = updateDidacticResponse(
        state.didacticsRuntime,
        { primary: primary.value },
        state.t,
      );
    },
    listenerOptions,
  );

  secondary?.addEventListener(
    "input",
    () => {
      state.didacticsRuntime = updateDidacticResponse(
        state.didacticsRuntime,
        { secondary: secondary.value },
        state.t,
      );
    },
    listenerOptions,
  );

  // A finished answer can complete the step and uncover the curve, so both follow at once.
  for (const field of [primary, secondary])
    field?.addEventListener(
      "change",
      () => {
        renderAfterLessonMove(context);
      },
      listenerOptions,
    );
}

function wireHintControls(context: DidacticsWireContext): void {
  const { refs, listenerOptions } = context;
  refs.didHintLevelSelect?.addEventListener(
    "change",
    () => setHintLevel(context, normalizedHintLevel(refs.didHintLevelSelect?.value)),
    listenerOptions,
  );
  refs.didHintLessBtn?.addEventListener(
    "click",
    () => setHintLevel(context, previousHintLevel(currentHintLevel(context.state.params))),
    listenerOptions,
  );
  refs.didHintMoreBtn?.addEventListener(
    "click",
    () => {
      setHintLevel(context, nextHintLevel(currentHintLevel(context.state.params)));
      showLessonEvidence();
    },
    listenerOptions,
  );
}

function normalizedHintLevel(value: string | undefined): HintLevel {
  if (value === "L3") return "L3";
  if (value === "L2") return "L2";
  return "L1";
}

function currentHintLevel(params: BrowserScenarioDraft): HintLevel {
  return normalizedHintLevel(params.didactics?.hintLevel);
}

/** Hints and check results sit in a closed section; asking for them opens it. */
function showLessonEvidence(): void {
  const evidence = document.querySelector<HTMLDetailsElement>(".lesson-evidence");
  if (evidence) evidence.open = true;
}

function setHintLevel(context: DidacticsWireContext, nextLevel: HintLevel): void {
  const { refs, state } = context;
  state.params.didactics = { ...ensureDidacticsConfig(state.params).didactics, hintLevel: nextLevel };
  if (refs.didHintLevelSelect) refs.didHintLevelSelect.value = nextLevel;
  renderDidacticSignals(refs, state.didacticsRuntime);
}

function wireAssessmentControls(context: DidacticsWireContext): void {
  const { refs, state, listenerOptions } = context;
  refs.didAutoAssess?.addEventListener(
    "input",
    () => {
      state.params.didactics = {
        ...ensureDidacticsConfig(state.params).didactics,
        autoAssess: refs.didAutoAssess!.checked,
      };
    },
    listenerOptions,
  );
  wireCheckButton(context);
}

/**
 * Rebuilds lesson signals for the current phase at the current time. The frame loop only
 * resamples while time advances, so paused navigation must refresh signals itself.
 */
function refreshLessonSignals(context: DidacticsWireContext, checkRequested = false): void {
  const { state, getSimulation } = context;
  // Grade against the live lesson/step in app state; the runtime's didactics
  // config is a build-time clone that lesson navigation does not update.
  const simulation = getSimulation();
  const frame = simulation.step(state.t);
  state.didacticsRuntime = onDidacticSignals(
    state.params,
    state.didacticsRuntime,
    currentDidacticSignals(state.params, frame, { skyHidden: !state.binaryLabState.skyVisible }),
    lessonEventTiming(simulation, frame, state.didacticsRuntime.learning.lessonId),
    state.t,
    { checkRequested },
  );
}

function renderAfterLessonMove(context: DidacticsWireContext): void {
  // Another phase can cover or uncover the curve.
  context.invalidate?.();
  runWithErrorHandling(() => refreshLessonSignals(context), { statusEl: context.warnEl });
  renderDidacticSignals(context.refs, context.state.didacticsRuntime);
}

function wireCheckButton(context: DidacticsWireContext): void {
  const { refs, state, warnEl, getSuccessMessage, listenerOptions } = context;
  refs.didCheckBtn?.addEventListener(
    "click",
    () => {
      runWithErrorHandling(
        () => {
          refreshLessonSignals(context, true);
          renderDidacticSignals(refs, state.didacticsRuntime);
          showLessonEvidence();
          const checks = state.didacticsRuntime.latestSignals?.checks ?? [];
          const passed = checks.filter((check) => check.passed).length;
          const { missing, blockedBy } = stepCredit(
            state.didacticsRuntime.learning,
            state.didacticsRuntime.responses,
          );
          const open =
            missing.length > 0 ? ` The step counts once these are answered: ${missing.join(", ")}.` : "";
          const blocked = blockedBy ? ` It counts once the earlier step has passed: ${blockedBy}.` : "";
          announceDidacticResult(
            `Check complete. ${passed} of ${checks.length} criteria are on target.${open}${blocked}`,
          );
        },
        { statusEl: warnEl, getSuccessMessage },
      );
    },
    listenerOptions,
  );
}

function wireLessonNavigation(context: DidacticsWireContext): void {
  const { refs, state, listenerOptions } = context;
  refs.didPrevBtn?.addEventListener(
    "click",
    () => {
      state.didacticsRuntime = retreatLessonFlow(state.params, state.didacticsRuntime, state.t);
      renderAfterLessonMove(context);
      announceDidacticResult(
        `Moved to ${state.didacticsRuntime.latestSignals?.phaseTitle ?? "the previous phase"}.`,
      );
      focusPhaseHeading();
    },
    listenerOptions,
  );
  refs.didNextBtn?.addEventListener(
    "click",
    () => {
      state.didacticsRuntime = advanceLessonFlow(state.params, state.didacticsRuntime, state.t);
      renderAfterLessonMove(context);
      announceDidacticResult(
        `Moved to ${state.didacticsRuntime.latestSignals?.phaseTitle ?? "the next phase"}.`,
      );
      focusPhaseHeading();
    },
    listenerOptions,
  );
}

function wireReportAndJumpControls(context: DidacticsWireContext): void {
  const { refs, state, warnEl, getSuccessMessage, seekToTime, listenerOptions } = context;
  refs.didExportBtn?.addEventListener(
    "click",
    () => {
      runWithErrorHandling(
        () => exportDidacticReport(state.params, state.didacticsRuntime, context.provenance()),
        {
          statusEl: document.getElementById("didExportStatus") ?? warnEl,
          getSuccessMessage: () =>
            "Report download started. Check your browser downloads. Save the workspace separately.",
          errorPrefix: "Export failed: ",
        },
      );
    },
    listenerOptions,
  );
  refs.didJumpEventBtn?.addEventListener(
    "click",
    () => {
      runWithErrorHandling(
        () => {
          const targetTime = resolveSelectedDidacticEventTime(state.didacticsRuntime, refs);
          if (!Number.isFinite(targetTime)) throw new Error("No timed lesson event is available yet.");
          seekToTime(Number(targetTime), { resetNoise: false });
        },
        { statusEl: warnEl, getSuccessMessage },
      );
    },
    listenerOptions,
  );
}

function wireComparisonControl(context: DidacticsWireContext): void {
  const { refs, state, listenerOptions } = context;
  refs.didCompareBtn?.addEventListener(
    "click",
    () => {
      runWithErrorHandling(
        () => {
          const comparison = runDidacticComparison(context);
          renderDidacticComparison(refs, comparison.text);
          applyDidacticComparisonState(state, comparison);
          context.invalidate?.();
        },
        { statusEl: refs.didCompareOut, errorPrefix: "Compare failed: " },
      );
    },
    listenerOptions,
  );
}

type DidacticComparisonResult = ReturnType<typeof compareScenarioConfigsAtTime>;

// A blank time field means "the primary transit or eclipse of scenario A".
function comparisonTimeSec(
  refs: UiRefs,
  configA: ReturnType<AppSimulationRuntime["getConfig"]>,
  tNowSec: number,
): number {
  const raw = refs.didCompareTime?.value.trim() ?? "";
  const typed = raw === "" ? Number.NaN : Number(raw);
  if (Number.isFinite(typed)) return typed;
  // Not written back: the field stays blank so the next compare follows the current scenario's transit.
  return nearestPrimaryTransitCentreSec(configA, tNowSec);
}

const showsWholeOrbit = (state: DidacticsUiState): boolean =>
  state.didacticsRuntime.learning.lessonId === PHASE_CURVE_LESSON_ID;

/** A lesson on the whole orbit compares where the planet is bright, unless the learner names a time. */
function brightPlanetTime(context: DidacticsWireContext): number | undefined {
  const { refs, state } = context;
  const centreSec = state.computedWindow?.centreSec;
  const named = refs.didCompareTime?.value.trim();
  if (!showsWholeOrbit(state) || centreSec === undefined || named) return undefined;
  return brightPlanetTimeSec(context.getSimulation(), centreSec);
}

function runDidacticComparison(context: DidacticsWireContext): {
  comparison: DidacticComparisonResult;
  text: string;
} {
  const { refs, state, getSimulation, currentLessonSimMode } = context;
  // Scenario A is the live runtime's config; B goes through the same adapter path (incl. binary).
  const configA = getSimulation().getConfig();
  const configB = toEducationScenarioV4({
    system: comparisonScenarioB(refs.didComparePreset?.value ?? "default", state.params),
    binaryMode: currentLessonSimMode() === "binary-lab",
    runtimeMode: configA.runtime?.mode ?? "realtime",
    binaryLabDefaults: DEFAULT_BINARY_LAB_CONFIG_V4.binaryLab,
  });
  const comparison = compareScenarioConfigsAtTime(
    configA,
    configB,
    brightPlanetTime(context) ?? comparisonTimeSec(refs, configA, state.t),
    showsWholeOrbit(state) ? state.computedWindow : undefined,
  );
  return {
    comparison,
    text: interpretDidacticComparison(comparison, {
      comparisonPrompt: state.didacticsRuntime.latestSignals?.comparisonPrompt,
    }),
  };
}

function applyDidacticComparisonState(
  state: DidacticsUiState,
  result: { comparison: DidacticComparisonResult; text: string },
): void {
  state.didacticsRuntime = updateDidacticComparison(state.didacticsRuntime, result.comparison, result.text);
  state.comparisonCurveSeries = result.comparison.visual?.curveSeries;
  state.comparisonInset = result.comparison.visual?.comparisonInset;
  state.comparisonGhosts = result.comparison.visual?.sceneGhosts;
  state.comparisonBadges = result.comparison.visual?.badges;
}

function wireBinaryLabControls(context: DidacticsWireContext): void {
  const { refs, state, syncBinaryUi, warnEl, listenerOptions } = context;
  refs.didHypothesisSelect?.addEventListener(
    "change",
    () => {
      const select = refs.didHypothesisSelect!;
      if (isHypothesisLocked(state.binaryLabState)) {
        // The pre-reveal claim is frozen once the sky is visible.
        select.value = state.binaryLabState.hypothesis ?? "";
        syncHypothesisLock(refs, state.binaryLabState);
        return;
      }
      const selected = select.value;
      const hypothesis = isBinaryHypothesis(selected) ? selected : undefined;
      state.binaryLabState = hypothesis
        ? setHypothesis(state.binaryLabState, hypothesis)
        : { ...state.binaryLabState, hypothesis: undefined };
      state.didacticsRuntime = updateDidacticHypothesis(state.didacticsRuntime, hypothesis ?? "", state.t);
      if (hypothesis && warnEl) warnEl.textContent = "";
      syncBinaryUi();
      renderAfterLessonMove(context);
    },
    listenerOptions,
  );
  refs.didRevealSkyBtn?.addEventListener(
    "click",
    () => {
      state.binaryLabState = revealSky(state.binaryLabState);
      syncBinaryUi();
      syncHypothesisLock(refs, state.binaryLabState);
      renderAfterLessonMove(context);
      const verdict = renderBinaryVerdict(state.binaryLabState, context.getSimulation());
      announceDidacticResult(`Sky geometry revealed. ${verdict}`);
    },
    listenerOptions,
  );
}

function syncHypothesisLock(refs: UiRefs, binaryLabState: BinaryLabState): void {
  if (refs.didHypothesisSelect && isHypothesisLocked(binaryLabState))
    refs.didHypothesisSelect.disabled = true;
}
