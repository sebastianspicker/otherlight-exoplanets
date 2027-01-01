/** Decides what a learner has to write before a lesson step counts and before its result is shown. */
import type { DidacticResponseStore, LearningState, LessonPhaseSpec, LessonSpec } from "../model/types";
import { getLessonById } from "./lessons";

type Step = LessonSpec["steps"][number];
export type StepCredit = {
  /** The checks of the step may pass it now. */
  earned: boolean;
  /** The learner has committed to a prediction, or the step asks for none. */
  attempted: boolean;
  /** Titles of the phases that still need an answer. */
  missing: string[];
  /** The first earlier step that has not passed; this step cannot count before it. */
  blockedBy?: string;
};

const activeStep = (learning: LearningState): { lesson: LessonSpec; step: Step } | undefined => {
  const lesson = getLessonById(learning.lessonId);
  const step = lesson?.steps[learning.stepIndex];
  return lesson && step ? { lesson, step } : undefined;
};

const responseKey = (lesson: LessonSpec, step: Step, phase: LessonPhaseSpec): string =>
  phase.responseMode === "hypothesis-select"
    ? `${lesson.id}:hypothesis`
    : `${lesson.id}:${step.id}:${phase.id}`;

const isAnswered = (
  lesson: LessonSpec,
  step: Step,
  phase: LessonPhaseSpec,
  responses: DidacticResponseStore,
): boolean => Boolean(responses[responseKey(lesson, step, phase)]?.primary?.trim());

/**
 * A scenario can meet the checks of a step before the learner has done anything. A step counts only
 * with the learner's prediction and explanation and after the steps before it; a step that asks for
 * neither counts when the learner checks it.
 */
export function stepCredit(
  learning: LearningState,
  responses: DidacticResponseStore,
  checkRequested = false,
): StepCredit {
  const active = activeStep(learning);
  if (!active) return { earned: false, attempted: false, missing: [] };
  const { lesson, step } = active;
  const needed = (step.phases ?? []).filter(({ type }) => type === "predict" || type === "explain");
  const open = needed.filter((phase) => !isAnswered(lesson, step, phase, responses));
  const blocking = lesson.steps
    .slice(0, learning.stepIndex)
    .find(({ id }) => !learning.passedStepIds.includes(id));
  const passed = learning.passedStepIds.includes(step.id);
  return {
    earned: open.length === 0 && !blocking && (needed.length > 0 || checkRequested),
    attempted: passed || !open.some(({ type }) => type === "predict"),
    missing: open.map(({ title }) => title),
    ...(blocking && !passed ? { blockedBy: blocking.title } : {}),
  };
}

/** True until the learner has answered or moved past the written prediction that the curve would give away. */
export function isCurveCovered(learning: LearningState, responses: DidacticResponseStore): boolean {
  const active = activeStep(learning);
  if (!active || learning.passedStepIds.includes(active.step.id)) return false;
  const phases = active.step.phases ?? [];
  const index = phases.findIndex(({ type }) => type === "predict");
  const prediction = phases[index];
  // The binary hypothesis is read from the curve itself.
  if (!prediction || prediction.responseMode === "hypothesis-select") return false;
  return (
    (learning.phaseIndex ?? 0) <= index && !isAnswered(active.lesson, active.step, prediction, responses)
  );
}
