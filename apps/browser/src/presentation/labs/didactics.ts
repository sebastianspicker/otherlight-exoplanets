/**
 * Runs the didactics state, controls, lesson flow, and learner responses.
 */
import type {
  DidacticResponseStore,
  DidacticSignals,
  LearningState,
  LessonSimMode,
  BrowserScenarioDraft,
} from "../../domain/model/types";
import type { LessonEventTiming } from "../../application/runtime/lessonEventTiming";
import { comparisonOptions } from "../../application/catalog/comparisonScenarios";
import {
  advanceLearningState,
  DEFAULT_LESSON_ID,
  getDefaultLessonIdForSimMode,
  getLessonById,
  getLessonStepPhases,
  getLessonsForSimMode,
  resolveLearningState,
  stepCredit,
} from "../../domain/education";
import { normalizeLearningState } from "../../domain/education/learningState";
import type { DidacticComparison } from "../../domain/education/compare";
import type { UiRefs } from "../shell/refs";
import {
  exportDidacticReportView,
  renderDidacticComparisonView,
  renderDidacticSignalsView,
} from "./didacticsView";
import { currentResponseKey } from "./didacticsViewNavigation";

export type DidacticsRuntimeState = {
  learning: LearningState;
  /**
   * In-memory progress of lessons visited earlier in this session, keyed by lesson ID, so
   * A -> B -> A restores A. Workspaces still serialize only the active lesson's `learning`.
   */
  learningByLesson?: Readonly<Record<string, LearningState>>;
  responses: DidacticResponseStore;
  latestSignals?: DidacticSignals;
  latestTiming?: LessonEventTiming;
  latestComparison?: DidacticComparison;
  latestComparisonText?: string;
};

export function ensureDidacticsConfig(system: BrowserScenarioDraft): BrowserScenarioDraft {
  return {
    ...system,
    didactics: didacticsConfigWithDefaults(system.didactics),
  };
}

function defaultWhenMissing<T>(value: T | undefined, fallback: T): T {
  return value ?? fallback;
}

function didacticsConfigWithDefaults(
  prev: BrowserScenarioDraft["didactics"],
): NonNullable<BrowserScenarioDraft["didactics"]> {
  const didactics = prev ?? {};
  return {
    ...didactics,
    enabled: defaultWhenMissing(didactics.enabled, true),
    activeLessonId: defaultWhenMissing(didactics.activeLessonId, DEFAULT_LESSON_ID),
    autoAssess: defaultWhenMissing(didactics.autoAssess, true),
    hintLevel: defaultWhenMissing(didactics.hintLevel, "L1"),
    misconceptionChecks: misconceptionChecksWithDefaults(didactics.misconceptionChecks),
  };
}

function misconceptionChecksWithDefaults(
  prev: NonNullable<BrowserScenarioDraft["didactics"]>["misconceptionChecks"],
): NonNullable<NonNullable<BrowserScenarioDraft["didactics"]>["misconceptionChecks"]> {
  return { enabled: defaultWhenMissing(prev?.enabled, true) };
}

export function initDidacticsRuntime(system: BrowserScenarioDraft, tSec: number): DidacticsRuntimeState {
  const learning = resolveLearningState(system, tSec);
  if (system.didactics) {
    system.didactics = { ...system.didactics, learningState: learning };
  }
  return { learning, responses: {} };
}

function activeLesson(runtime: DidacticsRuntimeState) {
  return getLessonById(runtime.learning.lessonId) ?? getLessonById(DEFAULT_LESSON_ID)!;
}

function normalizeLessonForSimMode(system: BrowserScenarioDraft, simMode: LessonSimMode): string {
  const allowed = getLessonsForSimMode(simMode);
  const current = system.didactics?.activeLessonId ?? DEFAULT_LESSON_ID;
  const next = allowed.some((lesson) => lesson.id === current)
    ? current
    : getDefaultLessonIdForSimMode(simMode);
  if (system.didactics) {
    system.didactics = { ...system.didactics, activeLessonId: next };
  }
  return next;
}

export function syncDidacticsControlsFromParams(
  system: BrowserScenarioDraft,
  refs: UiRefs,
  simMode: LessonSimMode = "preset-lab",
): void {
  const select = refs.didLessonSelect;
  const auto = refs.didAutoAssess;
  const normalizedLessonId = normalizeLessonForSimMode(system, simMode);
  if (select) {
    populateDidacticsControls(refs, simMode);
    select.value = normalizedLessonId;
  }
  if (auto) auto.checked = Boolean(system.didactics?.autoAssess ?? true);
  if (refs.didHintLevelSelect) refs.didHintLevelSelect.value = system.didactics?.hintLevel ?? "L1";
  syncComparisonOptions(system, refs, simMode);
}

/** Offers what the current scenario can be compared with and keeps a choice that is still offered. */
function syncComparisonOptions(system: BrowserScenarioDraft, refs: UiRefs, simMode: LessonSimMode): void {
  const select = refs.didComparePreset;
  if (!select) return;
  const previous = select.value;
  const options = comparisonOptions(system, simMode);
  select.replaceChildren(
    ...options.map(({ id, label }) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = label;
      return option;
    }),
  );
  select.value = options.some(({ id }) => id === previous) ? previous : (options[0]?.id ?? "");
}

export function populateDidacticsControls(refs: UiRefs, simMode: LessonSimMode = "preset-lab"): void {
  const lessonSelect = refs.didLessonSelect;
  if (lessonSelect) {
    lessonSelect.replaceChildren();
    for (const lesson of getLessonsForSimMode(simMode)) {
      const opt = document.createElement("option");
      opt.value = lesson.id;
      const modeTag =
        lesson.simMode === "binary-lab"
          ? "Binary"
          : lesson.recommendedUiMode === "expert"
            ? "Advanced"
            : "Essential";
      opt.textContent = `${lesson.title} [${modeTag}]`;
      lessonSelect.appendChild(opt);
    }
  }
}

export function onDidacticSignals(
  system: BrowserScenarioDraft,
  runtime: DidacticsRuntimeState,
  signals: DidacticSignals | undefined,
  timing: LessonEventTiming | undefined,
  tSec: number,
  options: { checkRequested?: boolean } = {},
): DidacticsRuntimeState {
  if (!system.didactics?.enabled) return runtime;
  const credit = stepCredit(runtime.learning, runtime.responses, options.checkRequested);
  // With automatic assessment off, only the learner's own check counts.
  if (!options.checkRequested && system.didactics.autoAssess === false) credit.earned = false;
  const nextLearning = advanceLearningState(runtime.learning, signals, tSec, credit);
  system.didactics.learningState = nextLearning;
  return {
    ...runtime,
    learning: nextLearning,
    latestSignals: signals,
    latestTiming: timing,
  };
}

export function switchDidacticsLesson(
  system: BrowserScenarioDraft,
  runtime: DidacticsRuntimeState,
  nextLessonId: string,
  tSec: number,
  simMode: LessonSimMode = "preset-lab",
): DidacticsRuntimeState {
  const learningByLesson = { ...runtime.learningByLesson, [runtime.learning.lessonId]: runtime.learning };
  system.didactics = {
    ...(system.didactics ?? {}),
    activeLessonId: nextLessonId,
  };
  const normalizedLessonId = normalizeLessonForSimMode(system, simMode);
  system.didactics = {
    ...system.didactics,
    activeLessonId: normalizedLessonId,
    learningState: learningByLesson[normalizedLessonId],
  };
  const learning = resolveLearningState(system, tSec);
  system.didactics.learningState = learning;
  return {
    learning,
    learningByLesson,
    responses: runtime.responses,
  };
}

/**
 * Moves the learner into newly loaded parameters: the lesson, its progress, the other lessons'
 * progress, the answers and the lesson settings stay. A lesson the new lab does not offer is stashed
 * and replaced by that lab's own.
 */
export function carryDidacticsRuntime(
  system: BrowserScenarioDraft,
  previousSystem: BrowserScenarioDraft,
  runtime: DidacticsRuntimeState,
  tSec: number,
  simMode: LessonSimMode,
): DidacticsRuntimeState {
  const { autoAssess, hintLevel } = previousSystem.didactics ?? {};
  system.didactics = {
    ...system.didactics,
    ...(autoAssess === undefined ? {} : { autoAssess }),
    ...(hintLevel === undefined ? {} : { hintLevel }),
  };
  return switchDidacticsLesson(system, runtime, runtime.learning.lessonId, tSec, simMode);
}

const clampedLessonPhaseIndex = (phaseIndex: number | undefined, phaseCount: number): number =>
  Math.max(0, Math.min(phaseIndex ?? 0, Math.max(phaseCount - 1, 0)));

// Restored progress may carry an out-of-range step or phase; clamp before navigating.
const withNormalizedLearning = (runtime: DidacticsRuntimeState): DidacticsRuntimeState => {
  const learning = normalizeLearningState(runtime.learning);
  return learning === runtime.learning ? runtime : { ...runtime, learning };
};

const commitLessonLearning = (
  system: BrowserScenarioDraft,
  runtime: DidacticsRuntimeState,
  learning: LearningState,
): DidacticsRuntimeState => {
  if (system.didactics) system.didactics.learningState = learning;
  return { ...runtime, learning };
};

export function advanceLessonFlow(
  system: BrowserScenarioDraft,
  current: DidacticsRuntimeState,
  tSec: number,
): DidacticsRuntimeState {
  const runtime = withNormalizedLearning(current);
  const lesson = activeLesson(runtime);
  const phases = getLessonStepPhases(lesson, runtime.learning.stepIndex);
  const currentPhaseIndex = clampedLessonPhaseIndex(runtime.learning.phaseIndex, phases.length);
  const atLastPhase = currentPhaseIndex >= phases.length - 1;
  const atLastStep = runtime.learning.stepIndex >= lesson.steps.length - 1;
  const nextLearning = atLastPhase
    ? {
        ...runtime.learning,
        stepIndex: atLastStep ? 0 : runtime.learning.stepIndex + 1,
        phaseIndex: 0,
        updatedAtSec: tSec,
      }
    : {
        ...runtime.learning,
        phaseIndex: currentPhaseIndex + 1,
        updatedAtSec: tSec,
      };
  return commitLessonLearning(system, runtime, nextLearning);
}

export function retreatLessonFlow(
  system: BrowserScenarioDraft,
  current: DidacticsRuntimeState,
  tSec: number,
): DidacticsRuntimeState {
  const runtime = withNormalizedLearning(current);
  const lesson = activeLesson(runtime);
  const phases = getLessonStepPhases(lesson, runtime.learning.stepIndex);
  const currentPhaseIndex = clampedLessonPhaseIndex(runtime.learning.phaseIndex, phases.length);
  let nextLearning: LearningState;
  if (currentPhaseIndex > 0) {
    nextLearning = {
      ...runtime.learning,
      phaseIndex: currentPhaseIndex - 1,
      updatedAtSec: tSec,
    };
  } else if (runtime.learning.stepIndex > 0) {
    const prevStepIndex = runtime.learning.stepIndex - 1;
    const prevPhases = getLessonStepPhases(lesson, prevStepIndex);
    nextLearning = {
      ...runtime.learning,
      stepIndex: prevStepIndex,
      phaseIndex: Math.max(prevPhases.length - 1, 0),
      updatedAtSec: tSec,
    };
  } else {
    nextLearning = runtime.learning;
  }
  return commitLessonLearning(system, runtime, nextLearning);
}

export function updateDidacticResponse(
  runtime: DidacticsRuntimeState,
  patch: { primary?: string; secondary?: string },
  tSec: number,
): DidacticsRuntimeState {
  const key = currentResponseKey(runtime);
  const prev = runtime.responses[key] ?? {};
  return {
    ...runtime,
    responses: {
      ...runtime.responses,
      [key]: {
        primary: patch.primary ?? prev.primary,
        secondary: patch.secondary ?? prev.secondary,
        updatedAtSec: tSec,
      },
    },
  };
}

/**
 * Stores the binary-lab hypothesis under its own lesson-scoped key so it never replaces the
 * learner's note for the current phase.
 */
export function updateDidacticHypothesis(
  runtime: DidacticsRuntimeState,
  hypothesis: string,
  tSec: number,
): DidacticsRuntimeState {
  return {
    ...runtime,
    responses: {
      ...runtime.responses,
      [`${runtime.learning.lessonId}:hypothesis`]: { primary: hypothesis, updatedAtSec: tSec },
    },
  };
}

export function updateDidacticComparison(
  runtime: DidacticsRuntimeState,
  comparison: DidacticComparison,
  text: string,
): DidacticsRuntimeState {
  return {
    ...runtime,
    latestComparison: comparison,
    latestComparisonText: text,
  };
}

export function renderDidacticSignals(refs: UiRefs, runtime: DidacticsRuntimeState): void {
  renderDidacticSignalsView(refs, runtime);
}

/** Renders the lab didactics surface, hiding signals/timing outside lab mode. */
export const renderLabDidacticsSurface = (
  refs: UiRefs,
  runtime: DidacticsRuntimeState,
  labModeActive: boolean,
): void => {
  if (labModeActive) {
    renderDidacticSignals(refs, runtime);
    return;
  }
  renderDidacticSignals(refs, { ...runtime, latestSignals: undefined, latestTiming: undefined });
};

export function exportDidacticReport(
  system: BrowserScenarioDraft,
  runtime: DidacticsRuntimeState,
  provenance: readonly string[],
): void {
  exportDidacticReportView(system, runtime, provenance);
}

export function renderDidacticComparison(refs: UiRefs, text: string): void {
  renderDidacticComparisonView(refs, text);
}

export function nextHintLevel(level: "L1" | "L2" | "L3"): "L1" | "L2" | "L3" {
  if (level === "L1") return "L2";
  if (level === "L2") return "L3";
  return "L3";
}

export function previousHintLevel(level: "L1" | "L2" | "L3"): "L1" | "L2" | "L3" {
  if (level === "L3") return "L2";
  if (level === "L2") return "L1";
  return "L1";
}

export { resolveSelectedDidacticEventTime } from "./didacticsViewNavigation";
