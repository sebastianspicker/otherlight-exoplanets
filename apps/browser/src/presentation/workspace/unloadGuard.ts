/**
 * Warns before the tab closes or reloads while work exists only in memory:
 * Guided Lab answers and passed steps since the last workspace save or open,
 * applied parameters that no file holds, or edits that were never applied.
 */
import type { DidacticResponseStore } from "../../domain/model/types";
import type { DidacticsRuntimeState } from "../labs/didactics";

export type LessonWork = Pick<DidacticsRuntimeState, "responses" | "learning" | "learningByLesson">;

type UnloadGuardArgs = {
  lessonWork: () => LessonWork;
  hasUnappliedEdits: () => boolean;
  hasUnsavedParameters: () => boolean;
  signal: AbortSignal;
};

export type UnloadGuard = {
  /** Records the current lesson work as saved, after a workspace save or open. */
  markSaved: () => void;
  /** True when answers were written or steps passed since the last save or open. */
  hasUnsavedLessonWork: () => boolean;
};

/** Response text only: timestamps change on every edit and do not count as work. */
function responseText(responses: DidacticResponseStore): string {
  const written = Object.entries(responses)
    .map(([key, entry]) => [key, entry.primary?.trim() ?? "", entry.secondary?.trim() ?? ""])
    .filter(([, primary, secondary]) => primary !== "" || secondary !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify(written);
}

/** Passed steps of every lesson of this session, without lessons that have none. */
function passedSteps({ learning, learningByLesson }: LessonWork): Array<[string, string[]]> {
  return Object.entries({ ...learningByLesson, [learning.lessonId]: learning })
    .map(([lessonId, state]): [string, string[]] => [lessonId, [...(state?.passedStepIds ?? [])].sort()])
    .filter(([, steps]) => steps.length > 0)
    .sort(([a], [b]) => a.localeCompare(b));
}

/** A workspace file holds the steps of the current lesson only. */
export const hasProgressOutsideFile = (work: LessonWork): boolean =>
  passedSteps(work).some(([lessonId]) => lessonId !== work.learning.lessonId);

export const lessonWorkText = (work: LessonWork): string =>
  JSON.stringify([responseText(work.responses), passedSteps(work)]);

export function wireUnloadGuard(args: UnloadGuardArgs): UnloadGuard {
  let savedText = lessonWorkText(args.lessonWork());
  const hasUnsavedLessonWork = (): boolean => lessonWorkText(args.lessonWork()) !== savedText;
  window.addEventListener(
    "beforeunload",
    (event) => {
      if (!args.hasUnappliedEdits() && !args.hasUnsavedParameters() && !hasUnsavedLessonWork()) return;
      event.preventDefault();
    },
    { signal: args.signal },
  );
  return {
    markSaved: () => {
      savedText = lessonWorkText(args.lessonWork());
    },
    hasUnsavedLessonWork,
  };
}
