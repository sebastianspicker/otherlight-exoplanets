/**
 * Creates the Education lesson engine and advances learning state.
 */
import type {
  BrowserScenarioDraft,
  DidacticSignals,
  LearningState,
  LessonPhaseSpec,
  StepResult,
} from "../model/types";
import { toFiniteNumber } from "../model/units";
import { DEFAULT_LESSON_ID, getLessonById, getLessonStepPhases } from "./lessons";
import {
  buildHintLevels,
  buildInterpretation,
  buildMisconceptions,
  collectNumericSignals,
  evaluateChecks,
  evaluateRubricV2,
} from "./engineSupport";
import { resolveLearningState } from "./learningState";
import type { StepCredit } from "./lessonCredit";

type FormulaCards = NonNullable<DidacticSignals["formulas"]>;
type ActiveLesson = NonNullable<ReturnType<typeof getLessonById>>;

export { resolveLearningState } from "./learningState";

function misconceptionSignals(
  system: BrowserScenarioDraft,
  bPlanetFinite: boolean,
  numeric: ReturnType<typeof collectNumericSignals>,
): DidacticSignals["misconceptions"] {
  return system.didactics?.misconceptionChecks?.enabled !== false
    ? buildMisconceptions({
        bPlanetFinite,
        depthApprox: numeric.depthApprox,
        depthObserved: numeric.depthObserved,
      })
    : [];
}

function currentPhase(lesson: ActiveLesson, state: LearningState): LessonPhaseSpec | undefined {
  const phases = getLessonStepPhases(lesson, state.stepIndex);
  const maxPhaseIndex = Math.max(phases.length - 1, 0);
  return phases[Math.max(0, Math.min(state.phaseIndex ?? 0, maxPhaseIndex))];
}

// Never show a formula row without a finite value (e.g. no transit geometry yet).
function formulaCards(lessonId: string, numeric: ReturnType<typeof collectNumericSignals>): FormulaCards {
  return allFormulaCards(lessonId, numeric).filter((card) => Number.isFinite(card.value));
}

function allFormulaCards(lessonId: string, numeric: ReturnType<typeof collectNumericSignals>): FormulaCards {
  return [
    {
      id: "depth-approx",
      title: "Geometric depth approximation",
      relation: numeric.moonCoveredFraction > 0 ? "depth ≈ (Rp/R★)² + (Rm/R★)²" : "depth ≈ (Rp/R★)²",
      value: numeric.depthApprox,
    },
    {
      id: "depth-observed",
      title: "Physical transit depth",
      relation: "depth = 1 − transit flux",
      value: numeric.depthObserved,
    },
    {
      id: "impact-parameter",
      title: "Transit impact parameter",
      relation: "b = smallest √(x² + y²) / R★ during the transit",
      value: numeric.bPlanet,
    },
    ...moonFormulaCards(numeric),
    ...binaryFormulaCards(lessonId, numeric),
  ];
}

function moonFormulaCards(numeric: ReturnType<typeof collectNumericSignals>): FormulaCards {
  const formulas: FormulaCards = [];
  if (Number.isFinite(numeric.bMoon)) {
    formulas.push({
      id: "moon-impact-parameter",
      title: "Moon transit impact parameter",
      relation: "b = smallest √(x² + y²) / R★ of the moon",
      value: numeric.bMoon,
    });
  }
  if (Number.isFinite(numeric.moonLeadLagSec)) {
    formulas.push({
      id: "moon-lead-lag",
      title: "Moon lead/lag relative to planet",
      relation: "Δt = moon centre − planet centre",
      value: numeric.moonLeadLagSec,
      unit: "s",
    });
  }
  return formulas;
}

function binaryFormulaCards(
  lessonId: string,
  numeric: ReturnType<typeof collectNumericSignals>,
): FormulaCards {
  if (lessonId !== "binary-eclipse-lab") return [];
  return [
    {
      id: "combined-flux-drop",
      title: "Combined binary eclipse depth",
      relation: "depth = 1 − total flux / baseline flux",
      value: numeric.combinedFluxDrop,
    },
  ];
}

export function computeDidacticSignals(
  system: BrowserScenarioDraft,
  step: StepResult,
  options: { skyHidden?: boolean } = {},
): DidacticSignals | undefined {
  if (!system.didactics?.enabled) return undefined;

  const lesson =
    getLessonById(system.didactics.activeLessonId ?? DEFAULT_LESSON_ID) ?? getLessonById(DEFAULT_LESSON_ID)!;
  const state = resolveLearningState(system, toFiniteNumber(step.meta?.t, 0));
  const binary = lesson.simMode === "binary-lab";
  const collected = collectNumericSignals(system, step, { binary });
  // The binary lab asks for an inference from the curve alone: b and 1 + k would give the hidden sky away.
  const skyHidden = binary && options.skyHidden === true;
  const numeric = skyHidden
    ? { ...collected, bPlanet: Number.NaN, transitContactLimit: Number.NaN }
    : collected;
  const evalResult = evaluateChecks(lesson, state.stepIndex, numeric);
  const phase = currentPhase(lesson, state);
  const bPlanetFinite = Number.isFinite(collected.bPlanet);
  const checksFailed = !evalResult.allChecksPassed;
  const hintLevels = buildHintLevels({
    checksFailed,
    bPlanetFinite,
    depthApprox: numeric.depthApprox,
    depthObserved: numeric.depthObserved,
    waitsForReveal:
      skyHidden && Boolean(lesson.steps[state.stepIndex]?.checks.some(({ signal }) => signal === "bPlanet")),
  });
  const misconceptions = misconceptionSignals(system, bPlanetFinite, numeric);
  const rubricV2 = evaluateRubricV2({
    rubric: system.didactics.assessmentRubricV2,
    checksScore: evalResult.score,
    depthApprox: numeric.depthApprox,
    depthObserved: numeric.depthObserved,
    tdvRatio: numeric.tdvRatio,
  });
  const interpretation = buildInterpretation(lesson, evalResult, numeric);

  return {
    lessonId: lesson.id,
    lessonTitle: lesson.title,
    lessonFamily: lesson.family,
    lessonSummary: lesson.summary,
    teachingGoal: lesson.teachingGoal,
    signalSurface: lesson.signalSurface,
    recommendedUiMode: lesson.recommendedUiMode,
    focusControls: lesson.focusControls,
    eventTargets: lesson.eventTargets,
    learnerVocabulary: lesson.learnerVocabulary,
    comparisonPrompt: lesson.comparisonPrompt,
    stepId: evalResult.stepId,
    stepTitle: evalResult.stepTitle,
    phaseId: phase?.id,
    phaseType: phase?.type,
    phaseTitle: phase?.title,
    phasePrompt: phase?.prompt,
    phaseChecklist: phase?.checklist,
    phaseEventTarget: phase?.eventTarget,
    responseMode: phase?.responseMode,
    responsePrimaryLabel: phase?.primaryLabel,
    responseSecondaryLabel: phase?.secondaryLabel,
    responsePrimaryPlaceholder: phase?.primaryPlaceholder,
    responseSecondaryPlaceholder: phase?.secondaryPlaceholder,
    workedExample: phase?.workedExample,
    prompt: evalResult.prompt,
    hintLevels,
    misconceptions,
    interpretation,
    rubricV2,
    score: evalResult.score,
    allChecksPassed: evalResult.allChecksPassed,
    checks: evalResult.checks,
    formulas: formulaCards(lesson.id, numeric),
  };
}

/**
 * Records a score once the learner has attempted the step, and the step itself once it is earned.
 * Met checks alone are not enough: many starting scenarios meet them already.
 */
export function advanceLearningState(
  state: LearningState,
  didacticSignals: DidacticSignals | undefined,
  tSec: number,
  credit: Pick<StepCredit, "earned" | "attempted">,
): LearningState {
  if (!didacticSignals) return state;
  // Signals graded for another lesson must never write into this lesson's progress.
  if (didacticSignals.lessonId !== undefined && didacticSignals.lessonId !== state.lessonId) return state;
  const next = {
    ...state,
    lastScore: credit.attempted ? didacticSignals.score : state.lastScore,
    updatedAtSec: tSec,
  };
  const stepId = didacticSignals.stepId;
  if (credit.earned && didacticSignals.allChecksPassed && stepId && !next.passedStepIds.includes(stepId)) {
    next.passedStepIds = [...next.passedStepIds, stepId];
  }
  return next;
}
