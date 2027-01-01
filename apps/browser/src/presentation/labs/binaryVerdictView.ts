/** Shows, once the sky is revealed, what the computed curve says about the learner's hypothesis. */
import {
  binaryVerdictText,
  measureBinaryEclipses,
  type BinaryEclipses,
} from "../../application/runtime/binaryVerdict";
import type { AppSimulationRuntime } from "../../application/runtime/v4Runtime";
import { isHypothesisLocked, type BinaryLabState } from "../../domain/education/binaryLab";
import { setTextIfChanged } from "./didacticsViewRebuild";

/** The eclipses belong to one model; the verdict is asked for on every render of the lesson. */
const measured = new WeakMap<AppSimulationRuntime, { eclipses: BinaryEclipses | undefined }>();

function eclipsesOf(simulation: AppSimulationRuntime): BinaryEclipses | undefined {
  let entry = measured.get(simulation);
  if (!entry) {
    entry = { eclipses: measureBinaryEclipses(simulation) };
    measured.set(simulation, entry);
  }
  return entry.eclipses;
}

export function renderBinaryVerdict(state: BinaryLabState, simulation: AppSimulationRuntime): string {
  const element = document.getElementById("didHypothesisVerdict");
  const isShown = isHypothesisLocked(state) && simulation.getConfig().bodies.planets.length === 0;
  const text = isShown ? binaryVerdictText(state.hypothesis, eclipsesOf(simulation)) : "";
  if (element) {
    element.hidden = text === "";
    setTextIfChanged(element, text);
  }
  return text;
}
