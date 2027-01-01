/** Tells the figures what the open lab phase lets them show. */
import { isCurveCovered, PHASE_CURVE_LESSON_ID } from "../../domain/education";
import type { LabScene } from "../playback/labSceneTypes";
import { isLabProductModeActive } from "../scenario/scenarioFlow";
import type { UiRefs } from "../shell/refs";
import type { DidacticsRuntimeState } from "./didactics";

export function currentLabScene(
  refs: UiRefs,
  { learning, responses, latestSignals }: DidacticsRuntimeState,
): LabScene | undefined {
  if (!isLabProductModeActive(refs)) return undefined;
  const phase = latestSignals?.phaseType;
  return {
    covered: isCurveCovered(learning, responses),
    wholeOrbit: learning.lessonId === PHASE_CURVE_LESSON_ID,
    marksContacts: phase === "observe" || phase === "explain",
  };
}
